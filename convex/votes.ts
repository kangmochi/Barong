import { v } from "convex/values";
import {
  internalAction,
  internalMutation,
  mutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { isValidGuestSession } from "./guestAuth";

function canViewRoom(room: Doc<"rooms">, subject?: string): boolean {
  if (room.isDemo || room.isPublic) return true;
  if (!subject) return false;
  return room.ownerId === subject || room.collaboratorIds.includes(subject);
}

/**
 * Realtime collaborative voting on a product.
 * Signed-in users vote with their WorkOS subject; guests pass a stable
 * per-browser `voterKey` stored in localStorage.
 */
export const toggleVote = mutation({
  args: {
    roomId: v.id("rooms"),
    productId: v.id("products"),
    voterKey: v.optional(v.string()),
    voterName: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args
  ): Promise<{ voted: boolean; voteId?: string }> => {
    const room = await ctx.db.get("rooms", args.roomId);
    if (!room) throw new Error("Room not found.");
    // Shared demo rooms are strictly read-only on the server so visitors cannot
    // mutate shared demo state. Demo votes stay local in the visitor's session.
    if (room.isDemo) {
      throw new Error(
        "Demo rooms are read-only previews. Upload your own room for collaborative voting."
      );
    }
    const identity = await ctx.auth.getUserIdentity();
    if (!canViewRoom(room, identity?.subject)) {
      throw new Error("Not authorized to vote on this room.");
    }

    const voterKey = identity?.subject
      ? identity.subject.slice(0, 160)
      : (args.voterKey?.trim() ?? "").slice(0, 128);
    const now = Date.now();
    if (!identity) {
      const validGuest = await isValidGuestSession(ctx, voterKey);
      if (!validGuest) {
        throw new Error(
          "A valid server-issued guest session or WorkOS sign-in is required to vote."
        );
      }
    }

    const product = await ctx.db.get("products", args.productId);
    if (!product || product.roomId !== args.roomId) {
      throw new Error("Product does not belong to this room.");
    }

    // Server-side rate limit against vote stuffing (checked AFTER validating
    // server-minted guest session and product).
    const rlWindowMs = 60 * 60 * 1000;
    const buckets: Array<{ key: string; limit: number }> = identity
      ? [{ key: identity.subject.slice(0, 200), limit: 120 }]
      : [
          { key: `guest_actor:${voterKey}`.slice(0, 200), limit: 30 },
          { key: `guest_room:${String(args.roomId)}`.slice(0, 200), limit: 120 },
          { key: "guest:global_ceiling", limit: 600 },
        ];
    for (const bucket of buckets) {
      const rlRow = await ctx.db
        .query("rateLimits")
        .withIndex("by_user_action", (q) =>
          q.eq("userKey", bucket.key).eq("action", "vote")
        )
        .first();
      if (!rlRow) {
        await ctx.db.insert("rateLimits", {
          userKey: bucket.key,
          action: "vote",
          windowStart: now,
          count: 1,
        });
      } else if (now - rlRow.windowStart >= rlWindowMs) {
        await ctx.db.patch("rateLimits", rlRow._id, { windowStart: now, count: 1 });
      } else if (rlRow.count >= bucket.limit) {
        throw new Error("Voting rate limit reached. Please try again later.");
      } else {
        await ctx.db.patch("rateLimits", rlRow._id, { count: rlRow.count + 1 });
      }
    }

    const existing = await ctx.db
      .query("votes")
      .withIndex("by_product_voter", (q) =>
        q.eq("productId", args.productId).eq("voterKey", voterKey)
      )
      .first();

    if (existing) {
      await ctx.db.delete("votes", existing._id);
      await ctx.db.patch("products", args.productId, {
        voteCount: Math.max(0, (product.voteCount ?? 1) - 1),
      });
      return { voted: false };
    }

    // Never trust client-supplied voterName for unauthenticated guests.
    const voterName = (identity?.name ?? "").trim().slice(0, 60);
    const doc: {
      roomId: typeof args.roomId;
      productId: typeof args.productId;
      voterKey: string;
      voterName?: string;
      createdAt: number;
    } = {
      roomId: args.roomId,
      productId: args.productId,
      voterKey,
      createdAt: Date.now(),
    };
    if (voterName.length > 0) doc.voterName = voterName;
    const voteId = await ctx.db.insert("votes", doc);
    await ctx.db.patch("products", args.productId, {
      voteCount: (product.voteCount ?? 0) + 1,
    });
    return { voted: true, voteId };
  },
});

/**
 * Privacy-safe realtime vote summary:
 * - Reads exact O(1) denormalized `voteCount` from each product row (never
 *   truncates even with > 1,000 votes).
 * - Reads only the caller's own votes via `by_room_voter` index so
 *   `myVotedProductIds` is complete regardless of total room vote volume.
 */
export const listRoomVotes = query({
  args: {
    roomId: v.id("rooms"),
    voterKey: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args
  ): Promise<{
    counts: Record<string, number>;
    myVotedProductIds: string[];
    truncated: boolean;
  }> => {
    const room = await ctx.db.get("rooms", args.roomId);
    if (!room) return { counts: {}, myVotedProductIds: [], truncated: false };
    const identity = await ctx.auth.getUserIdentity();
    if (!canViewRoom(room, identity?.subject)) {
      throw new Error("Not authorized to view this room.");
    }

    let callerKey = "";
    if (identity?.subject) {
      callerKey = identity.subject.slice(0, 160);
    } else if (args.voterKey?.trim()) {
      // Only expose myVotedProductIds for verified server-minted guest sessions
      // so fabricated client keys cannot probe another guest's vote state.
      const validGuest = await isValidGuestSession(ctx, args.voterKey);
      if (validGuest) {
        callerKey = args.voterKey.trim().slice(0, 160);
      }
    }

    const rawProducts = await ctx.db
      .query("products")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .take(201);
    const productsTruncated = rawProducts.length > 200;
    const products = productsTruncated ? rawProducts.slice(0, 200) : rawProducts;

    const counts: Record<string, number> = {};
    for (const prod of products) {
      if (typeof prod.voteCount === "number" && prod.voteCount > 0) {
        counts[String(prod._id)] = prod.voteCount;
      }
    }

    const mine = new Set<string>();
    let callerVotesTruncated = false;
    if (callerKey) {
      const rawCallerVotes = await ctx.db
        .query("votes")
        .withIndex("by_room_voter", (q) =>
          q.eq("roomId", args.roomId).eq("voterKey", callerKey)
        )
        .take(201);
      callerVotesTruncated = rawCallerVotes.length > 200;
      const callerVotes = callerVotesTruncated
        ? rawCallerVotes.slice(0, 200)
        : rawCallerVotes;
      for (const vote of callerVotes) {
        mine.add(String(vote.productId));
      }
    }

    return {
      counts,
      myVotedProductIds: [...mine],
      truncated: productsTruncated || callerVotesTruncated,
    };
  },
});

export interface VoteDriftEntry {
  productId: string;
  storedCount: number;
  actualCount: number;
}

interface BackfillStepResult {
  productsScanned: number;
  productsUpdated: number;
  votePagesRead: number;
  drifted: VoteDriftEntry[];
  nextCursor: string | null;
  inProgressProductId: Id<"products"> | null;
  inProgressVoteCursor: string | null;
  inProgressVoteCount: number;
  remainingProductIds: Id<"products">[];
  productPagesDone: boolean;
  isDone: boolean;
}

/**
 * Internal maintenance: bounded, resumable, cursor-batched backfill &
 * reconciliation of `products.voteCount` against actual `votes` rows.
 *
 * Strictly bounds vote pages read per transaction (`maxVotePagesPerRun`,
 * 250 votes/page) and preserves lossless continuation checkpoints
 * (`inProgressProductId`, `inProgressVoteCursor`, `remainingProductIds`) so
 * even a single product with >10,000 votes cannot exceed Convex transaction limits.
 */
export const backfillProductVoteCounts = internalMutation({
  args: {
    cursor: v.optional(v.string()),
    batchSize: v.optional(v.number()),
    maxVotePagesPerRun: v.optional(v.number()),
    inProgressProductId: v.optional(v.id("products")),
    inProgressVoteCursor: v.optional(v.string()),
    inProgressVoteCount: v.optional(v.number()),
    remainingProductIds: v.optional(v.array(v.id("products"))),
    productPagesDone: v.optional(v.boolean()),
    dryRun: v.optional(v.boolean()),
  },
  handler: async (
    ctx,
    args
  ): Promise<BackfillStepResult> => {
    const numItems = Math.min(
      50,
      Math.max(1, Math.floor(args.batchSize ?? 25))
    );
    const maxVotePages = Math.min(
      20,
      Math.max(1, Math.floor(args.maxVotePagesPerRun ?? 10))
    );
    const dryRun = Boolean(args.dryRun);

    let votePagesRead = 0;
    let productsScanned = 0;
    let productsUpdated = 0;
    const drifted: VoteDriftEntry[] = [];

    let nextCursor: string | null = args.cursor ?? null;
    let productPagesDone = Boolean(args.productPagesDone);
    const queue: Id<"products">[] = [...(args.remainingProductIds ?? [])];

    const reconcileSingleProduct = async (
      productId: Id<"products">,
      startVoteCursor: string | null,
      startVoteCount: number
    ): Promise<
      | { completed: true }
      | { completed: false; voteCursor: string; voteCount: number }
    > => {
      let runningCount = startVoteCount;
      let voteCursor = startVoteCursor;
      while (votePagesRead < maxVotePages) {
        const votePage = await ctx.db
          .query("votes")
          .withIndex("by_product", (q) => q.eq("productId", productId))
          .paginate({ cursor: voteCursor, numItems: 250 });
        votePagesRead += 1;
        runningCount += votePage.page.length;
        if (votePage.isDone) {
          const product = await ctx.db.get("products", productId);
          productsScanned += 1;
          if (product) {
            const storedCount = product.voteCount ?? 0;
            if (storedCount !== runningCount) {
              drifted.push({
                productId: String(productId),
                storedCount,
                actualCount: runningCount,
              });
              if (!dryRun) {
                await ctx.db.patch("products", productId, {
                  voteCount: runningCount,
                });
                productsUpdated += 1;
              }
            }
          }
          return { completed: true };
        }
        voteCursor = votePage.continueCursor;
      }
      return {
        completed: false,
        voteCursor: voteCursor ?? "",
        voteCount: runningCount,
      };
    };

    // 1. Finish any product paused mid-vote-scan from the prior batch.
    if (args.inProgressProductId) {
      const resumed = await reconcileSingleProduct(
        args.inProgressProductId,
        args.inProgressVoteCursor ?? null,
        args.inProgressVoteCount ?? 0
      );
      if (!resumed.completed) {
        return {
          productsScanned,
          productsUpdated,
          votePagesRead,
          drifted,
          nextCursor,
          inProgressProductId: args.inProgressProductId,
          inProgressVoteCursor: resumed.voteCursor,
          inProgressVoteCount: resumed.voteCount,
          remainingProductIds: queue,
          productPagesDone,
          isDone: false,
        };
      }
    }

    // 2. If queue is empty and more product pages remain, fetch the next page.
    if (queue.length === 0 && !productPagesDone && votePagesRead < maxVotePages) {
      const page = await ctx.db
        .query("products")
        .paginate({ cursor: nextCursor, numItems });
      for (const product of page.page) {
        queue.push(product._id);
      }
      nextCursor = page.isDone ? null : page.continueCursor;
      productPagesDone = page.isDone;
    }

    // 3. Process queued products within the vote-page budget.
    while (queue.length > 0 && votePagesRead < maxVotePages) {
      const productId = queue.shift()!;
      const res = await reconcileSingleProduct(productId, null, 0);
      if (!res.completed) {
        return {
          productsScanned,
          productsUpdated,
          votePagesRead,
          drifted,
          nextCursor,
          inProgressProductId: productId,
          inProgressVoteCursor: res.voteCursor,
          inProgressVoteCount: res.voteCount,
          remainingProductIds: queue,
          productPagesDone,
          isDone: false,
        };
      }
    }

    const isDone = productPagesDone && queue.length === 0;
    return {
      productsScanned,
      productsUpdated,
      votePagesRead,
      drifted,
      nextCursor,
      inProgressProductId: null,
      inProgressVoteCursor: null,
      inProgressVoteCount: 0,
      remainingProductIds: queue,
      productPagesDone,
      isDone,
    };
  },
});

/**
 * Executable operator & scheduled cron runner (RC-07):
 * Loops `backfillProductVoteCounts` across bounded batches, records drift,
 * and logs an auditable reconciliation summary.
 */
export const runVoteBackfillAndReconcile = internalAction({
  args: {
    maxBatches: v.optional(v.number()),
    batchSize: v.optional(v.number()),
    maxVotePagesPerRun: v.optional(v.number()),
    dryRun: v.optional(v.boolean()),
  },
  handler: async (
    ctx,
    args
  ): Promise<{
    batchesExecuted: number;
    totalProductsScanned: number;
    totalProductsUpdated: number;
    totalVotePagesRead: number;
    driftedCount: number;
    driftedSample: VoteDriftEntry[];
    isDone: boolean;
    dryRun: boolean;
  }> => {
    const maxBatches = Math.min(
      100,
      Math.max(1, Math.floor(args.maxBatches ?? 25))
    );
    const batchSize = Math.min(
      50,
      Math.max(1, Math.floor(args.batchSize ?? 25))
    );
    const maxVotePagesPerRun = Math.min(
      20,
      Math.max(1, Math.floor(args.maxVotePagesPerRun ?? 10))
    );
    const dryRun = Boolean(args.dryRun);

    let cursor: string | undefined;
    let inProgressProductId: Id<"products"> | undefined;
    let inProgressVoteCursor: string | undefined;
    let inProgressVoteCount = 0;
    let remainingProductIds: Id<"products">[] = [];
    let productPagesDone = false;

    let batchesExecuted = 0;
    let totalProductsScanned = 0;
    let totalProductsUpdated = 0;
    let totalVotePagesRead = 0;
    let driftedCount = 0;
    const driftedSample: VoteDriftEntry[] = [];
    let isDone = false;

    while (batchesExecuted < maxBatches) {
      const step: BackfillStepResult = await ctx.runMutation(
        internal.votes.backfillProductVoteCounts,
        {
          ...(cursor ? { cursor } : {}),
          batchSize,
          maxVotePagesPerRun,
          ...(inProgressProductId ? { inProgressProductId } : {}),
          ...(inProgressVoteCursor ? { inProgressVoteCursor } : {}),
          ...(inProgressProductId ? { inProgressVoteCount } : {}),
          ...(remainingProductIds.length > 0 ? { remainingProductIds } : {}),
          productPagesDone,
          dryRun,
        }
      );

      batchesExecuted += 1;
      totalProductsScanned += step.productsScanned;
      totalProductsUpdated += step.productsUpdated;
      totalVotePagesRead += step.votePagesRead;
      driftedCount += step.drifted.length;
      for (const entry of step.drifted) {
        if (driftedSample.length < 20) driftedSample.push(entry);
      }

      cursor = step.nextCursor ?? undefined;
      inProgressProductId = step.inProgressProductId ?? undefined;
      inProgressVoteCursor = step.inProgressVoteCursor ?? undefined;
      inProgressVoteCount = step.inProgressVoteCount;
      remainingProductIds = step.remainingProductIds;
      productPagesDone = step.productPagesDone;
      isDone = step.isDone;
      if (isDone) break;
    }

    const summary = {
      batchesExecuted,
      totalProductsScanned,
      totalProductsUpdated,
      totalVotePagesRead,
      driftedCount,
      driftedSample,
      isDone,
      dryRun,
    };
    if (driftedCount > 0 || !isDone) {
      console.warn("[barong] voteCount reconciliation report", summary);
    } else {
      console.log("[barong] voteCount reconciliation clean", {
        batchesExecuted,
        totalProductsScanned,
        totalVotePagesRead,
        dryRun,
      });
    }
    return summary;
  },
});
