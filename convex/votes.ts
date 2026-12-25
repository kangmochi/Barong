import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";

const GUEST_TOKEN_RE = /^gst_[a-f0-9]{32}$/;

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
      if (!GUEST_TOKEN_RE.test(voterKey)) {
        throw new Error(
          "A server-issued guest session or WorkOS sign-in is required to vote."
        );
      }
      const guestSession = await ctx.db
        .query("guestSessions")
        .withIndex("by_token", (q) => q.eq("token", voterKey))
        .first();
      if (!guestSession || guestSession.expiresAt < now) {
        throw new Error(
          "Guest session is invalid or expired. Please refresh to vote."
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

    const callerKey = (identity?.subject ?? args.voterKey?.trim() ?? "").slice(
      0,
      160
    );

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

/**
 * Internal maintenance: backfill `products.voteCount` from existing `votes`
 * rows so legacy records created before atomic counters are 100% consistent.
 */
export const backfillProductVoteCounts = internalMutation({
  args: {},
  handler: async (
    ctx
  ): Promise<{ productsScanned: number; productsUpdated: number }> => {
    const products = await ctx.db.query("products").collect();
    let productsUpdated = 0;
    for (const product of products) {
      const votes = await ctx.db
        .query("votes")
        .withIndex("by_product", (q) => q.eq("productId", product._id))
        .collect();
      const actualCount = votes.length;
      if ((product.voteCount ?? 0) !== actualCount) {
        await ctx.db.patch("products", product._id, { voteCount: actualCount });
        productsUpdated += 1;
      }
    }
    return { productsScanned: products.length, productsUpdated };
  },
});
