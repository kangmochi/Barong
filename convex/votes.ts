import { v } from "convex/values";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { isValidGuestSession } from "./guestAuth";

export const DEFAULT_VOTE_RECONCILE_JOB_KEY = "vote_count_reconcile:live";
const DEFAULT_LEASE_DURATION_MS = 15 * 60 * 1000;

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
    pinsTruncated: boolean;
    productsTruncated: boolean;
    callerVotesTruncated: boolean;
  }> => {
    const room = await ctx.db.get("rooms", args.roomId);
    if (!room) {
      return {
        counts: {},
        myVotedProductIds: [],
        truncated: false,
        pinsTruncated: false,
        productsTruncated: false,
        callerVotesTruncated: false,
      };
    }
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

    const rawPins = await ctx.db
      .query("pins")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .take(101);
    const pinsTruncated = rawPins.length > 100;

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
      truncated: pinsTruncated || productsTruncated || callerVotesTruncated,
      pinsTruncated,
      productsTruncated,
      callerVotesTruncated,
    };
  },
});

export interface VoteDriftEntry {
  productId: string;
  storedCount: number;
  actualCount: number;
}

interface LeaseAcquireResult {
  acquired: boolean;
  resumed: boolean;
  checkpointId: Id<"reconciliationCheckpoints">;
  runId: string;
  activeLeaseOwner: string | null;
  leaseExpiresAt: number | null;
}

interface BackfillStepResult {
  checkpointId: Id<"reconciliationCheckpoints"> | null;
  runId: string | null;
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
 * Operator audit helper: inspect the current durable vote reconciliation checkpoint.
 */
export const getReconciliationCheckpoint = internalQuery({
  args: { jobKey: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const jobKey = args.jobKey?.trim() || DEFAULT_VOTE_RECONCILE_JOB_KEY;
    return await ctx.db
      .query("reconciliationCheckpoints")
      .withIndex("by_job_key", (q) => q.eq("jobKey", jobKey))
      .first();
  },
});

/**
 * Acquire an exclusive lease on a durable reconciliation checkpoint.
 * - If another runner holds an unexpired lease, rejects with `acquired: false`
 *   so two runners can never advance the same checkpoint simultaneously.
 * - If the checkpoint is `in_progress`, resumes it cleanly from the last
 *   atomically committed batch position.
 * - If no checkpoint exists or the last pass is `completed`, starts a fresh
 *   pass with a new `runId` (never reusing a stale completed cursor).
 */
export const acquireReconciliationLease = internalMutation({
  args: {
    jobKey: v.string(),
    leaseOwner: v.string(),
    leaseDurationMs: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<LeaseAcquireResult> => {
    const now = Date.now();
    const leaseDurationMs = Math.max(
      1_000,
      Math.floor(args.leaseDurationMs ?? DEFAULT_LEASE_DURATION_MS)
    );
    const existing = await ctx.db
      .query("reconciliationCheckpoints")
      .withIndex("by_job_key", (q) => q.eq("jobKey", args.jobKey))
      .first();

    if (
      existing &&
      existing.leaseOwner &&
      existing.leaseOwner !== args.leaseOwner &&
      (existing.leaseExpiresAt ?? 0) > now
    ) {
      return {
        acquired: false,
        resumed: false,
        checkpointId: existing._id,
        runId: existing.runId,
        activeLeaseOwner: existing.leaseOwner,
        leaseExpiresAt: existing.leaseExpiresAt ?? null,
      };
    }

    const leaseExpiresAt = now + leaseDurationMs;
    if (existing && existing.status === "in_progress") {
      await ctx.db.patch("reconciliationCheckpoints", existing._id, {
        leaseOwner: args.leaseOwner,
        leaseExpiresAt,
        updatedAt: now,
      });
      return {
        acquired: true,
        resumed: true,
        checkpointId: existing._id,
        runId: existing.runId,
        activeLeaseOwner: args.leaseOwner,
        leaseExpiresAt,
      };
    }

    const runId = `reconcile_${now.toString(36)}_${args.leaseOwner.slice(-8)}`;
    if (existing) {
      await ctx.db.patch("reconciliationCheckpoints", existing._id, {
        runId,
        status: "in_progress",
        cursor: undefined,
        inProgressProductId: undefined,
        inProgressVoteCursor: undefined,
        inProgressVoteCount: 0,
        remainingProductIds: [],
        productPagesDone: false,
        productsScannedInRun: 0,
        productsUpdatedInRun: 0,
        driftedCountInRun: 0,
        leaseOwner: args.leaseOwner,
        leaseExpiresAt,
        startedAt: now,
        updatedAt: now,
        completedAt: undefined,
      });
      return {
        acquired: true,
        resumed: false,
        checkpointId: existing._id,
        runId,
        activeLeaseOwner: args.leaseOwner,
        leaseExpiresAt,
      };
    }

    const checkpointId = await ctx.db.insert("reconciliationCheckpoints", {
      jobKey: args.jobKey,
      runId,
      status: "in_progress",
      inProgressVoteCount: 0,
      remainingProductIds: [],
      productPagesDone: false,
      productsScannedInRun: 0,
      productsUpdatedInRun: 0,
      driftedCountInRun: 0,
      leaseOwner: args.leaseOwner,
      leaseExpiresAt,
      startedAt: now,
      updatedAt: now,
    });
    return {
      acquired: true,
      resumed: false,
      checkpointId,
      runId,
      activeLeaseOwner: args.leaseOwner,
      leaseExpiresAt,
    };
  },
});

/**
 * Release a reconciliation lease ONLY if owned by `args.leaseOwner`.
 */
export const releaseReconciliationLease = internalMutation({
  args: {
    jobKey: v.string(),
    leaseOwner: v.string(),
  },
  handler: async (ctx, args): Promise<{ released: boolean }> => {
    const existing = await ctx.db
      .query("reconciliationCheckpoints")
      .withIndex("by_job_key", (q) => q.eq("jobKey", args.jobKey))
      .first();
    if (!existing || existing.leaseOwner !== args.leaseOwner) {
      return { released: false };
    }
    await ctx.db.patch("reconciliationCheckpoints", existing._id, {
      leaseOwner: undefined,
      leaseExpiresAt: undefined,
      updatedAt: Date.now(),
    });
    return { released: true };
  },
});

/**
 * Internal maintenance: bounded, resumable, cursor-batched backfill &
 * reconciliation of `products.voteCount` against actual `votes` rows.
 *
 * When `jobKey` + `leaseOwner` are provided (and `dryRun` is false), reads the
 * durable checkpoint from `reconciliationCheckpoints` AND commits the next
 * checkpoint atomically inside the SAME Convex transaction so crashes between
 * batches never lose progress or create ambiguous resumes.
 *
 * When `dryRun: true`, performs ZERO writes to `products` and ZERO writes to
 * `reconciliationCheckpoints`.
 */
export const backfillProductVoteCounts = internalMutation({
  args: {
    jobKey: v.optional(v.string()),
    leaseOwner: v.optional(v.string()),
    leaseDurationMs: v.optional(v.number()),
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
  handler: async (ctx, args): Promise<BackfillStepResult> => {
    const now = Date.now();
    const numItems = Math.min(
      50,
      Math.max(1, Math.floor(args.batchSize ?? 25))
    );
    const maxVotePages = Math.min(
      20,
      Math.max(1, Math.floor(args.maxVotePagesPerRun ?? 10))
    );
    const dryRun = Boolean(args.dryRun);
    const leaseDurationMs = Math.max(
      1_000,
      Math.floor(args.leaseDurationMs ?? DEFAULT_LEASE_DURATION_MS)
    );

    let checkpoint: Doc<"reconciliationCheckpoints"> | null = null;
    if (!dryRun && args.jobKey) {
      if (!args.leaseOwner) {
        throw new Error(
          "leaseOwner is required when advancing a durable reconciliation checkpoint."
        );
      }
      checkpoint = await ctx.db
        .query("reconciliationCheckpoints")
        .withIndex("by_job_key", (q) => q.eq("jobKey", args.jobKey!))
        .first();
      if (!checkpoint) {
        throw new Error(
          `Reconciliation checkpoint "${args.jobKey}" not found. Acquire lease first.`
        );
      }
      if (
        checkpoint.leaseOwner !== args.leaseOwner ||
        (checkpoint.leaseExpiresAt ?? 0) < now
      ) {
        throw new Error(
          "Reconciliation lease is not held by this runner or has expired."
        );
      }
      if (checkpoint.status === "completed") {
        return {
          checkpointId: checkpoint._id,
          runId: checkpoint.runId,
          productsScanned: 0,
          productsUpdated: 0,
          votePagesRead: 0,
          drifted: [],
          nextCursor: null,
          inProgressProductId: null,
          inProgressVoteCursor: null,
          inProgressVoteCount: 0,
          remainingProductIds: [],
          productPagesDone: true,
          isDone: true,
        };
      }
    }

    let votePagesRead = 0;
    let productsScanned = 0;
    let productsUpdated = 0;
    const drifted: VoteDriftEntry[] = [];

    let nextCursor: string | null = checkpoint
      ? (checkpoint.cursor ?? null)
      : (args.cursor ?? null);
    let productPagesDone = checkpoint
      ? checkpoint.productPagesDone
      : Boolean(args.productPagesDone);
    const queue: Id<"products">[] = checkpoint
      ? [...(checkpoint.remainingProductIds ?? [])]
      : [...(args.remainingProductIds ?? [])];
    const startInProgressProductId = checkpoint
      ? checkpoint.inProgressProductId
      : args.inProgressProductId;
    const startInProgressVoteCursor = checkpoint
      ? (checkpoint.inProgressVoteCursor ?? null)
      : (args.inProgressVoteCursor ?? null);
    const startInProgressVoteCount = checkpoint
      ? (checkpoint.inProgressVoteCount ?? 0)
      : (args.inProgressVoteCount ?? 0);

    const commitAndReturn = async (
      state: Omit<BackfillStepResult, "checkpointId" | "runId">
    ): Promise<BackfillStepResult> => {
      if (checkpoint && !dryRun) {
        const scannedTotal =
          checkpoint.productsScannedInRun + state.productsScanned;
        const updatedTotal =
          checkpoint.productsUpdatedInRun + state.productsUpdated;
        const driftedTotal =
          checkpoint.driftedCountInRun + state.drifted.length;
        await ctx.db.patch("reconciliationCheckpoints", checkpoint._id, {
          status: state.isDone ? "completed" : "in_progress",
          cursor: state.nextCursor ?? undefined,
          inProgressProductId: state.inProgressProductId ?? undefined,
          inProgressVoteCursor: state.inProgressVoteCursor ?? undefined,
          inProgressVoteCount: state.inProgressVoteCount,
          remainingProductIds: state.remainingProductIds,
          productPagesDone: state.productPagesDone,
          productsScannedInRun: scannedTotal,
          productsUpdatedInRun: updatedTotal,
          driftedCountInRun: driftedTotal,
          leaseOwner: state.isDone ? undefined : args.leaseOwner,
          leaseExpiresAt: state.isDone ? undefined : now + leaseDurationMs,
          updatedAt: now,
          ...(state.isDone ? { completedAt: now } : {}),
        });
      }
      return {
        checkpointId: checkpoint?._id ?? null,
        runId: checkpoint?.runId ?? null,
        ...state,
      };
    };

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
    if (startInProgressProductId) {
      const resumed = await reconcileSingleProduct(
        startInProgressProductId,
        startInProgressVoteCursor,
        startInProgressVoteCount
      );
      if (!resumed.completed) {
        return await commitAndReturn({
          productsScanned,
          productsUpdated,
          votePagesRead,
          drifted,
          nextCursor,
          inProgressProductId: startInProgressProductId,
          inProgressVoteCursor: resumed.voteCursor,
          inProgressVoteCount: resumed.voteCount,
          remainingProductIds: queue,
          productPagesDone,
          isDone: false,
        });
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
        return await commitAndReturn({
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
        });
      }
    }

    const isDone = productPagesDone && queue.length === 0;
    return await commitAndReturn({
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
    });
  },
});

export interface VoteReconcileRunSummary {
  jobKey: string;
  checkpointId: Id<"reconciliationCheckpoints"> | null;
  runId: string;
  resumedFromCheckpoint: boolean;
  skippedDueToActiveLease: boolean;
  continuationScheduled: boolean;
  batchesExecuted: number;
  totalProductsScanned: number;
  totalProductsUpdated: number;
  totalVotePagesRead: number;
  driftedCount: number;
  driftedSample: VoteDriftEntry[];
  isDone: boolean;
  dryRun: boolean;
}

/**
 * Executable operator & scheduled cron runner (RC-07):
 * - For live runs (`dryRun: false`): acquires an exclusive lease on the durable
 *   `reconciliationCheckpoints` row, automatically resumes any `in_progress`
 *   checkpoint from a prior run/crash, commits checkpoint progress atomically
 *   with every batch mutation, releases the lease in `finally`, and optionally
 *   schedules a lease-protected continuation when `isDone: false`.
 * - For dry runs (`dryRun: true`): executes completely read-only in memory,
 *   never touching `products.voteCount` or `reconciliationCheckpoints`.
 */
export const runVoteBackfillAndReconcile = internalAction({
  args: {
    maxBatches: v.optional(v.number()),
    batchSize: v.optional(v.number()),
    maxVotePagesPerRun: v.optional(v.number()),
    dryRun: v.optional(v.boolean()),
    jobKey: v.optional(v.string()),
    leaseOwner: v.optional(v.string()),
    leaseDurationMs: v.optional(v.number()),
    scheduleContinuation: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<VoteReconcileRunSummary> => {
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
    const jobKey = args.jobKey?.trim() || DEFAULT_VOTE_RECONCILE_JOB_KEY;
    const leaseOwner =
      args.leaseOwner?.trim() ||
      `runner_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

    if (dryRun) {
      let cursor: string | undefined;
      let inProgressProductId: Id<"products"> | undefined;
      let inProgressVoteCursor: string | undefined;
      let inProgressVoteCount = 0;
      let remainingProductIds: Id<"products">[] = [];
      let productPagesDone = false;

      let batchesExecuted = 0;
      let totalProductsScanned = 0;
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
            dryRun: true,
          }
        );

        batchesExecuted += 1;
        totalProductsScanned += step.productsScanned;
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

      return {
        jobKey,
        checkpointId: null,
        runId: `dry_run_${Date.now().toString(36)}`,
        resumedFromCheckpoint: false,
        skippedDueToActiveLease: false,
        continuationScheduled: false,
        batchesExecuted,
        totalProductsScanned,
        totalProductsUpdated: 0,
        totalVotePagesRead,
        driftedCount,
        driftedSample,
        isDone,
        dryRun: true,
      };
    }

    const lease: LeaseAcquireResult = await ctx.runMutation(
      internal.votes.acquireReconciliationLease,
      {
        jobKey,
        leaseOwner,
        ...(args.leaseDurationMs !== undefined
          ? { leaseDurationMs: args.leaseDurationMs }
          : {}),
      }
    );

    if (!lease.acquired) {
      console.warn(
        "[barong] voteCount reconciliation skipped: active lease held",
        {
          jobKey,
          checkpointId: String(lease.checkpointId),
          runId: lease.runId,
          activeLeaseOwner: lease.activeLeaseOwner,
          leaseExpiresAt: lease.leaseExpiresAt,
        }
      );
      return {
        jobKey,
        checkpointId: lease.checkpointId,
        runId: lease.runId,
        resumedFromCheckpoint: false,
        skippedDueToActiveLease: true,
        continuationScheduled: false,
        batchesExecuted: 0,
        totalProductsScanned: 0,
        totalProductsUpdated: 0,
        totalVotePagesRead: 0,
        driftedCount: 0,
        driftedSample: [],
        isDone: false,
        dryRun: false,
      };
    }

    let batchesExecuted = 0;
    let totalProductsScanned = 0;
    let totalProductsUpdated = 0;
    let totalVotePagesRead = 0;
    let driftedCount = 0;
    const driftedSample: VoteDriftEntry[] = [];
    let isDone = false;

    try {
      while (batchesExecuted < maxBatches) {
        const step: BackfillStepResult = await ctx.runMutation(
          internal.votes.backfillProductVoteCounts,
          {
            jobKey,
            leaseOwner,
            ...(args.leaseDurationMs !== undefined
              ? { leaseDurationMs: args.leaseDurationMs }
              : {}),
            batchSize,
            maxVotePagesPerRun,
            dryRun: false,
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
        isDone = step.isDone;
        if (isDone) break;
      }
    } finally {
      await ctx.runMutation(internal.votes.releaseReconciliationLease, {
        jobKey,
        leaseOwner,
      });
    }

    let continuationScheduled = false;
    if (!isDone && args.scheduleContinuation === true) {
      await ctx.scheduler.runAfter(
        5_000,
        internal.votes.runVoteBackfillAndReconcile,
        {
          jobKey,
          maxBatches,
          batchSize,
          maxVotePagesPerRun,
          dryRun: false,
          scheduleContinuation: true,
        }
      );
      continuationScheduled = true;
    }

    const summary: VoteReconcileRunSummary = {
      jobKey,
      checkpointId: lease.checkpointId,
      runId: lease.runId,
      resumedFromCheckpoint: lease.resumed,
      skippedDueToActiveLease: false,
      continuationScheduled,
      batchesExecuted,
      totalProductsScanned,
      totalProductsUpdated,
      totalVotePagesRead,
      driftedCount,
      driftedSample,
      isDone,
      dryRun: false,
    };
    if (driftedCount > 0 || !isDone) {
      console.warn("[barong] voteCount reconciliation report", summary);
    } else {
      console.log("[barong] voteCount reconciliation clean", {
        jobKey,
        checkpointId: String(lease.checkpointId),
        runId: lease.runId,
        resumedFromCheckpoint: lease.resumed,
        batchesExecuted,
        totalProductsScanned,
        totalVotePagesRead,
      });
    }
    return summary;
  },
});
