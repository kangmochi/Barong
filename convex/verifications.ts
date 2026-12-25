import { v } from "convex/values";
import { internalMutation } from "./_generated/server";

export const createBrowserVerification = internalMutation({
  args: {
    roomId: v.id("rooms"),
    productId: v.id("products"),
    requestedByUserId: v.optional(v.string()),
    targetUrl: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    return await ctx.db.insert("browserVerifications", {
      roomId: args.roomId,
      productId: args.productId,
      requestedByUserId: args.requestedByUserId,
      targetUrl: args.targetUrl,
      status: "running",
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const completeBrowserVerification = internalMutation({
  args: {
    verificationId: v.id("browserVerifications"),
    status: v.optional(
      v.union(v.literal("completed"), v.literal("no_signal"))
    ),
    livePriceUsd: v.optional(v.number()),
    inStock: v.optional(v.boolean()),
    screenshotStorageId: v.optional(v.id("_storage")),
    screenshotUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const patch: {
      status: "completed" | "no_signal";
      updatedAt: number;
      livePriceUsd?: number;
      inStock?: boolean;
      screenshotStorageId?: typeof args.screenshotStorageId;
      screenshotUrl?: string;
    } = { status: args.status ?? "completed", updatedAt: Date.now() };
    if (args.livePriceUsd !== undefined) patch.livePriceUsd = args.livePriceUsd;
    if (args.inStock !== undefined) patch.inStock = args.inStock;
    if (args.screenshotStorageId !== undefined) {
      patch.screenshotStorageId = args.screenshotStorageId;
    }
    if (args.screenshotUrl !== undefined) patch.screenshotUrl = args.screenshotUrl;
    await ctx.db.patch("browserVerifications", args.verificationId, patch);
    return null;
  },
});

export const failBrowserVerification = internalMutation({
  args: {
    verificationId: v.id("browserVerifications"),
    errorMessage: v.string(),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch("browserVerifications", args.verificationId, {
      status: "failed",
      errorMessage: args.errorMessage.slice(0, 400),
      updatedAt: Date.now(),
    });
    return null;
  },
});
