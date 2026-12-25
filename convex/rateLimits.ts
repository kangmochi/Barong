import { v } from "convex/values";
import { internalMutation } from "./_generated/server";

/**
 * Atomically consume `cost` units of a per-user/action rate limit window.
 * Returns whether the call is allowed and when the window resets.
 *
 * `cost` lets a single function charge for the underlying paid API calls it
 * may make (e.g. one pin sourcing = search + scrapes + dupe search).
 */
export const consumeRateLimit = internalMutation({
  args: {
    userKey: v.string(),
    action: v.union(
      v.literal("vision_scan"),
      v.literal("firecrawl_search"),
      v.literal("anchor_verify"),
      v.literal("upload_url"),
      v.literal("vote")
    ),
    limit: v.number(),
    windowMs: v.number(),
    cost: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<{
    allowed: boolean;
    remaining: number;
    retryAfterMs: number;
  }> => {
    const now = Date.now();
    const userKey = args.userKey.slice(0, 200);
    const limit = Math.max(1, Math.floor(args.limit));
    const windowMs = Math.max(1000, Math.floor(args.windowMs));
    const cost = Math.max(1, Math.ceil(args.cost ?? 1));

    if (cost > limit) {
      return { allowed: false, remaining: 0, retryAfterMs: windowMs };
    }

    const existing = await ctx.db
      .query("rateLimits")
      .withIndex("by_user_action", (q) =>
        q.eq("userKey", userKey).eq("action", args.action)
      )
      .first();

    if (!existing) {
      await ctx.db.insert("rateLimits", {
        userKey,
        action: args.action,
        windowStart: now,
        count: cost,
      });
      return { allowed: true, remaining: limit - cost, retryAfterMs: 0 };
    }

    const windowExpired = now - existing.windowStart >= windowMs;
    if (windowExpired) {
      await ctx.db.patch("rateLimits", existing._id, {
        windowStart: now,
        count: cost,
      });
      return { allowed: true, remaining: limit - cost, retryAfterMs: 0 };
    }

    if (existing.count + cost > limit) {
      return {
        allowed: false,
        remaining: Math.max(0, limit - existing.count),
        retryAfterMs: Math.max(0, existing.windowStart + windowMs - now),
      };
    }

    await ctx.db.patch("rateLimits", existing._id, {
      count: existing.count + cost,
    });
    return {
      allowed: true,
      remaining: Math.max(0, limit - existing.count - cost),
      retryAfterMs: 0,
    };
  },
});
