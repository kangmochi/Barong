import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";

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
    const identity = await ctx.auth.getUserIdentity();
    if (!canViewRoom(room, identity?.subject)) {
      throw new Error("Not authorized to vote on this room.");
    }

    const voterKey = (identity?.subject ?? args.voterKey?.trim() ?? "").slice(
      0,
      160
    );
    if (voterKey.length < 2) {
      throw new Error("A voterKey or signed-in user is required to vote.");
    }

    // Server-side rate limit against vote stuffing (derived from auth subject or guest bucket)
    const rlUserKey = (identity?.subject ?? "guest:global").slice(0, 200);
    const now = Date.now();
    const rlLimit = identity ? 120 : 60;
    const rlWindowMs = 60 * 60 * 1000;
    const rlRow = await ctx.db
      .query("rateLimits")
      .withIndex("by_user_action", (q) =>
        q.eq("userKey", rlUserKey).eq("action", "vote")
      )
      .first();
    if (!rlRow) {
      await ctx.db.insert("rateLimits", {
        userKey: rlUserKey,
        action: "vote",
        windowStart: now,
        count: 1,
      });
    } else if (now - rlRow.windowStart >= rlWindowMs) {
      await ctx.db.patch("rateLimits", rlRow._id, { windowStart: now, count: 1 });
    } else if (rlRow.count >= rlLimit) {
      throw new Error("Voting rate limit reached. Please try again later.");
    } else {
      await ctx.db.patch("rateLimits", rlRow._id, { count: rlRow.count + 1 });
    }

    const product = await ctx.db.get("products", args.productId);
    if (!product || product.roomId !== args.roomId) {
      throw new Error("Product does not belong to this room.");
    }

    const existing = await ctx.db
      .query("votes")
      .withIndex("by_product_voter", (q) =>
        q.eq("productId", args.productId).eq("voterKey", voterKey)
      )
      .first();

    if (existing) {
      await ctx.db.delete("votes", existing._id);
      return { voted: false };
    }

    const voterName = (identity?.name ?? args.voterName?.trim() ?? "").slice(
      0,
      60
    );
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
    return { voted: true, voteId };
  },
});

/**
 * Privacy-safe realtime vote summary: returns aggregated per-product vote
 * counts and whether the current caller voted, WITHOUT exposing other users'
 * `voterKey` or `voterName` PII.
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
  }> => {
    const room = await ctx.db.get("rooms", args.roomId);
    if (!room) return { counts: {}, myVotedProductIds: [] };
    const identity = await ctx.auth.getUserIdentity();
    if (!canViewRoom(room, identity?.subject)) {
      throw new Error("Not authorized to view this room.");
    }

    const callerKey = (identity?.subject ?? args.voterKey?.trim() ?? "").slice(
      0,
      160
    );
    const votes = await ctx.db
      .query("votes")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .take(500);

    const counts: Record<string, number> = {};
    const mine = new Set<string>();
    for (const vote of votes) {
      const pid = String(vote.productId);
      counts[pid] = (counts[pid] ?? 0) + 1;
      if (callerKey && vote.voterKey === callerKey) {
        mine.add(pid);
      }
    }
    return { counts, myVotedProductIds: [...mine] };
  },
});
