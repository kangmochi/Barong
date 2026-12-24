import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";

/**
 * Look up a cached Firecrawl result. The caller passes `now` so the check is
 * deterministic (no Date.now() inside a query).
 */
export const getScrapeCache = internalQuery({
  args: { cacheKey: v.string(), now: v.number() },
  handler: async (ctx, args) => {
    const doc = await ctx.db
      .query("scrapeCache")
      .withIndex("by_key", (q) => q.eq("cacheKey", args.cacheKey))
      .first();
    if (!doc) return null;
    if (doc.expiresAt <= args.now) return null;
    return { resultsJson: doc.resultsJson, expiresAt: doc.expiresAt };
  },
});

/**
 * Upsert a cache entry with a TTL (24h for pin sourcing).
 */
export const setScrapeCache = internalMutation({
  args: {
    cacheKey: v.string(),
    query: v.string(),
    resultsJson: v.string(),
    ttlMs: v.number(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const expiresAt = now + Math.max(1000, args.ttlMs);
    const existing = await ctx.db
      .query("scrapeCache")
      .withIndex("by_key", (q) => q.eq("cacheKey", args.cacheKey))
      .first();
    if (existing) {
      await ctx.db.patch("scrapeCache", existing._id, {
        query: args.query,
        resultsJson: args.resultsJson,
        expiresAt,
      });
      return existing._id;
    }
    return await ctx.db.insert("scrapeCache", {
      cacheKey: args.cacheKey,
      query: args.query,
      resultsJson: args.resultsJson,
      expiresAt,
      createdAt: now,
    });
  },
});
