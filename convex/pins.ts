import { v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { isValidGuestSession } from "./guestAuth";
import {
  filterAndDedupeProductCandidates,
  productVariantKey,
  resolveSelectedPersistedProductWithMeta,
  type FallbackReason,
} from "../src/lib/ai/product-persistence";

const PIN_CATEGORIES = [
  "sofa",
  "table",
  "lighting",
  "chair",
  "rug",
  "decor",
  "storage",
  "bed",
  "other",
];

function canViewRoom(room: Doc<"rooms">, subject?: string): boolean {
  if (room.isDemo || room.isPublic) return true;
  if (!subject) return false;
  return room.ownerId === subject || room.collaboratorIds.includes(subject);
}

async function canEditPins(
  ctx: Pick<MutationCtx, "db">,
  room: Doc<"rooms">,
  subject?: string,
  guestKey?: string
): Promise<boolean> {
  // Demo rooms are strictly read-only on the server so visitors cannot corrupt
  // shared demo state (interactive swaps/staging on demos stay client-local).
  if (room.isDemo) return false;
  if (room.ownerId) {
    if (!subject) return false;
    return room.ownerId === subject || room.collaboratorIds.includes(subject);
  }
  if (!room.guestOwnerKey || !guestKey || guestKey.trim() !== room.guestOwnerKey) {
    return false;
  }
  // Enforce active server-minted guest session (uniformly rejects expired & legacy keys).
  return await isValidGuestSession(ctx, guestKey);
}

function assertCategory(category: string): void {
  if (!PIN_CATEGORIES.includes(category)) {
    throw new Error(`Unsupported furniture category "${category}".`);
  }
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.round(Math.min(98, Math.max(2, value)) * 10) / 10;
}

export const listPinsForRoom = query({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    const room = await ctx.db.get("rooms", args.roomId);
    if (!room) return [];
    const identity = await ctx.auth.getUserIdentity();
    if (!canViewRoom(room, identity?.subject)) {
      throw new Error("Not authorized to view this room.");
    }
    return await ctx.db
      .query("pins")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .order("asc")
      .take(100);
  },
});

export const listProductsForPin = query({
  args: { pinId: v.id("pins") },
  handler: async (ctx, args) => {
    const pin = await ctx.db.get("pins", args.pinId);
    if (!pin) return [];
    const room = await ctx.db.get("rooms", pin.roomId);
    if (!room) return [];
    const identity = await ctx.auth.getUserIdentity();
    if (!canViewRoom(room, identity?.subject)) {
      throw new Error("Not authorized to view this room.");
    }
    const products = await ctx.db
      .query("products")
      .withIndex("by_pin", (q) => q.eq("pinId", args.pinId))
      .take(50);
    return products.sort((a, b) => a.priceUsd - b.priceUsd);
  },
});

export const listProductsForRoom = query({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    const room = await ctx.db.get("rooms", args.roomId);
    if (!room) return [];
    const identity = await ctx.auth.getUserIdentity();
    if (!canViewRoom(room, identity?.subject)) {
      throw new Error("Not authorized to view this room.");
    }
    return await ctx.db
      .query("products")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .take(200);
  },
});

export const addManualPin = mutation({
  args: {
    roomId: v.id("rooms"),
    label: v.string(),
    category: v.string(),
    styleNotes: v.optional(v.string()),
    xPercent: v.number(),
    yPercent: v.number(),
    searchQuery: v.optional(v.string()),
    pinNumber: v.optional(v.number()),
    guestKey: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"pins">> => {
    const room = await ctx.db.get("rooms", args.roomId);
    if (!room) throw new Error("Room not found.");
    const identity = await ctx.auth.getUserIdentity();
    if (!(await canEditPins(ctx, room, identity?.subject, args.guestKey))) {
      throw new Error(
        room.isDemo
          ? "Demo rooms are read-only. Upload your own room to save pins."
          : "Only the room creator (with an active session) or a collaborator can add pins."
      );
    }

    // Server-side rate limit on manual pin writes
    const rlKey = (
      identity?.subject ??
      (args.guestKey?.trim() ? `guest_actor:${args.guestKey.trim()}` : "guest:global")
    ).slice(0, 200);
    const rlNow = Date.now();
    const rlLimit = identity ? 80 : 40;
    const rlWindowMs = 60 * 60 * 1000;
    const rlRow = await ctx.db
      .query("rateLimits")
      .withIndex("by_user_action", (q) =>
        q.eq("userKey", rlKey).eq("action", "pin_write")
      )
      .first();
    if (!rlRow) {
      await ctx.db.insert("rateLimits", {
        userKey: rlKey,
        action: "pin_write",
        windowStart: rlNow,
        count: 1,
      });
    } else if (rlNow - rlRow.windowStart >= rlWindowMs) {
      await ctx.db.patch("rateLimits", rlRow._id, {
        windowStart: rlNow,
        count: 1,
      });
    } else if (rlRow.count >= rlLimit) {
      throw new Error("Pin creation rate limit reached. Try again later.");
    } else {
      await ctx.db.patch("rateLimits", rlRow._id, { count: rlRow.count + 1 });
    }

    const label = args.label.replace(/\s+/g, " ").trim().slice(0, 80);
    if (label.length < 2) {
      throw new Error("Pin label must be at least 2 characters.");
    }
    assertCategory(args.category);
    const searchQuery = (args.searchQuery?.trim() || `${label} ${args.category}`).slice(
      0,
      140
    );

    let pinNumber = args.pinNumber;
    const existingPinWithNumber =
      pinNumber !== undefined && Number.isFinite(pinNumber) && pinNumber >= 1
        ? await ctx.db
            .query("pins")
            .withIndex("by_room_number", (q) =>
              q.eq("roomId", args.roomId).eq("pinNumber", Math.floor(pinNumber!))
            )
            .first()
        : null;
    if (pinNumber === undefined || existingPinWithNumber) {
      const lastPin = await ctx.db
        .query("pins")
        .withIndex("by_room_number", (q) => q.eq("roomId", args.roomId))
        .order("desc")
        .first();
      pinNumber = (lastPin?.pinNumber ?? 0) + 1;
    } else if (!Number.isFinite(pinNumber) || pinNumber < 1) {
      throw new Error("pinNumber must be a positive number.");
    }

    const pinDoc: {
      roomId: Id<"rooms">;
      pinNumber: number;
      label: string;
      category: string;
      styleNotes?: string;
      xPercent: number;
      yPercent: number;
      searchQuery: string;
      sourcingStatus: "pending";
      createdAt: number;
    } = {
      roomId: args.roomId,
      pinNumber: Math.floor(pinNumber),
      label,
      category: args.category,
      xPercent: clampPercent(args.xPercent),
      yPercent: clampPercent(args.yPercent),
      searchQuery,
      sourcingStatus: "pending",
      createdAt: Date.now(),
    };
    if (args.styleNotes?.trim()) {
      pinDoc.styleNotes = args.styleNotes.trim().slice(0, 160);
    }

    const pinId = await ctx.db.insert("pins", pinDoc);
    // Per-actor key derived from signed-in subject or verified room guestOwnerKey.
    const userKey = (
      identity?.subject ??
      (room.guestOwnerKey ? `guest_actor:${room.guestOwnerKey}` : `room:${String(room._id)}`)
    ).slice(0, 160);
    await ctx.scheduler.runAfter(0, internal.actions.sourcePin, {
      pinId,
      userKey,
    });
    return pinId;
  },
});

export const selectProductForPin = mutation({
  args: {
    pinId: v.id("pins"),
    productId: v.id("products"),
    guestKey: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const pin = await ctx.db.get("pins", args.pinId);
    if (!pin) throw new Error("Pin not found.");
    const room = await ctx.db.get("rooms", pin.roomId);
    if (!room) throw new Error("Room not found.");
    const identity = await ctx.auth.getUserIdentity();
    if (!(await canEditPins(ctx, room, identity?.subject, args.guestKey))) {
      throw new Error(
        room.isDemo
          ? "Demo rooms are read-only on the server."
          : "Only the room creator (with an active session) or a collaborator can pick products."
      );
    }
    const product = await ctx.db.get("products", args.productId);
    if (!product || product.pinId !== args.pinId) {
      throw new Error("Product does not belong to this pin.");
    }
    await ctx.db.patch("pins", args.pinId, {
      selectedProductId: args.productId,
    });
    return null;
  },
});

export const deletePin = mutation({
  args: {
    pinId: v.id("pins"),
    guestKey: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const pin = await ctx.db.get("pins", args.pinId);
    if (!pin) return null;
    const room = await ctx.db.get("rooms", pin.roomId);
    if (!room) throw new Error("Room not found.");
    const identity = await ctx.auth.getUserIdentity();
    if (!(await canEditPins(ctx, room, identity?.subject, args.guestKey))) {
      throw new Error(
        "Only the room creator (with an active session) or a collaborator can delete pins."
      );
    }

    while (true) {
      const products = await ctx.db
        .query("products")
        .withIndex("by_pin", (q) => q.eq("pinId", args.pinId))
        .take(100);
      if (products.length === 0) break;
      for (const product of products) {
        while (true) {
          const votes = await ctx.db
            .query("votes")
            .withIndex("by_product", (q) => q.eq("productId", product._id))
            .take(200);
          if (votes.length === 0) break;
          for (const vote of votes) {
            await ctx.db.delete("votes", vote._id);
          }
        }
        while (true) {
          const verifications = await ctx.db
            .query("browserVerifications")
            .withIndex("by_product", (q) => q.eq("productId", product._id))
            .take(100);
          if (verifications.length === 0) break;
          for (const verification of verifications) {
            if (verification.screenshotStorageId) {
              await ctx.storage.delete(verification.screenshotStorageId).catch(() => {});
            }
            await ctx.db.delete("browserVerifications", verification._id);
          }
        }
        await ctx.db.delete("products", product._id);
      }
    }
    await ctx.db.delete("pins", args.pinId);
    return null;
  },
});

/**
 * Internal: persist vision scan pins and mark the room scan ready.
 */
export const applyScanResult = internalMutation({
  args: {
    roomId: v.id("rooms"),
    roomStyleSummary: v.optional(v.string()),
    pins: v.array(
      v.object({
        label: v.string(),
        category: v.string(),
        styleNotes: v.optional(v.string()),
        xPercent: v.number(),
        yPercent: v.number(),
        searchQuery: v.string(),
      })
    ),
  },
  handler: async (ctx, args): Promise<Id<"pins">[]> => {
    const room = await ctx.db.get("rooms", args.roomId);
    if (!room) throw new Error("Room not found.");

    // Idempotent rescan: drain all prior pins, products, votes, and
    // verifications in full batches so rescanning never duplicates pins or
    // leaves orphaned child records regardless of table size.
    while (true) {
      const batch = await ctx.db
        .query("pins")
        .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
        .take(200);
      if (batch.length === 0) break;
      for (const row of batch) await ctx.db.delete("pins", row._id);
    }
    while (true) {
      const batch = await ctx.db
        .query("products")
        .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
        .take(200);
      if (batch.length === 0) break;
      for (const row of batch) await ctx.db.delete("products", row._id);
    }
    while (true) {
      const batch = await ctx.db
        .query("votes")
        .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
        .take(200);
      if (batch.length === 0) break;
      for (const row of batch) await ctx.db.delete("votes", row._id);
    }
    while (true) {
      const batch = await ctx.db
        .query("browserVerifications")
        .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
        .take(200);
      if (batch.length === 0) break;
      for (const row of batch) {
        if (row.screenshotStorageId) {
          await ctx.storage.delete(row.screenshotStorageId).catch(() => {});
        }
        await ctx.db.delete("browserVerifications", row._id);
      }
    }

    let nextNumber = 1;
    const now = Date.now();
    const pinIds: Id<"pins">[] = [];

    for (const item of args.pins) {
      const doc: {
        roomId: Id<"rooms">;
        pinNumber: number;
        label: string;
        category: string;
        styleNotes?: string;
        xPercent: number;
        yPercent: number;
        searchQuery: string;
        sourcingStatus: "pending";
        createdAt: number;
      } = {
        roomId: args.roomId,
        pinNumber: nextNumber,
        label: item.label.slice(0, 80),
        category: item.category,
        xPercent: clampPercent(item.xPercent),
        yPercent: clampPercent(item.yPercent),
        searchQuery: item.searchQuery.slice(0, 140),
        sourcingStatus: "pending",
        createdAt: now,
      };
      if (item.styleNotes) doc.styleNotes = item.styleNotes.slice(0, 160);
      const pinId = await ctx.db.insert("pins", doc);
      pinIds.push(pinId);
      nextNumber += 1;
    }

    const patch: {
      scanStatus: "ready";
      updatedAt: number;
      scanError?: string;
      roomStyleSummary?: string;
    } = { scanStatus: "ready", updatedAt: now };
    if (args.roomStyleSummary !== undefined) {
      patch.roomStyleSummary = args.roomStyleSummary.slice(0, 400);
    }
    await ctx.db.patch("rooms", args.roomId, patch);
    return pinIds;
  },
});

/**
 * Internal: insert a single pin from a point-to-scan click.
 */
export const insertSinglePin = internalMutation({
  args: {
    roomId: v.id("rooms"),
    label: v.string(),
    category: v.string(),
    styleNotes: v.optional(v.string()),
    xPercent: v.number(),
    yPercent: v.number(),
    searchQuery: v.string(),
  },
  handler: async (ctx, args): Promise<Id<"pins">> => {
    const room = await ctx.db.get("rooms", args.roomId);
    if (!room) throw new Error("Room not found.");

    const lastPin = await ctx.db
      .query("pins")
      .withIndex("by_room_number", (q) => q.eq("roomId", args.roomId))
      .order("desc")
      .first();
    const doc: {
      roomId: Id<"rooms">;
      pinNumber: number;
      label: string;
      category: string;
      styleNotes?: string;
      xPercent: number;
      yPercent: number;
      searchQuery: string;
      sourcingStatus: "pending";
      createdAt: number;
    } = {
      roomId: args.roomId,
      pinNumber: (lastPin?.pinNumber ?? 0) + 1,
      label: args.label.slice(0, 80),
      category: args.category,
      xPercent: clampPercent(args.xPercent),
      yPercent: clampPercent(args.yPercent),
      searchQuery: args.searchQuery.slice(0, 140),
      sourcingStatus: "pending",
      createdAt: Date.now(),
    };
    if (args.styleNotes) doc.styleNotes = args.styleNotes.slice(0, 160);
    return await ctx.db.insert("pins", doc);
  },
});

/**
 * Internal: load a pin and its room for the sourcing action.
 */
export const getPinForSourcing = internalQuery({
  args: { pinId: v.id("pins") },
  handler: async (ctx, args) => {
    const pin = await ctx.db.get("pins", args.pinId);
    if (!pin) return null;
    const room = await ctx.db.get("rooms", pin.roomId);
    if (!room) return null;
    return { pin, room };
  },
});

export const setPinStatus = internalMutation({
  args: {
    pinId: v.id("pins"),
    sourcingStatus: v.union(
      v.literal("pending"),
      v.literal("searching"),
      v.literal("ready"),
      v.literal("error")
    ),
  },
  handler: async (ctx, args) => {
    const pin = await ctx.db.get("pins", args.pinId);
    if (!pin) return null;
    await ctx.db.patch("pins", args.pinId, {
      sourcingStatus: args.sourcingStatus,
    });
    return null;
  },
});

/**
 * Internal: replace a pin's sourced products (matches + cheaper dupes) and
 * mark the pin ready.
 */
export const storeSourcedProducts = internalMutation({
  args: {
    pinId: v.id("pins"),
    roomId: v.id("rooms"),
    replaceAll: v.optional(v.boolean()),
    recommendedProductUrl: v.optional(v.string()),
    recommendedProductKey: v.optional(
      v.object({
        kind: v.optional(v.union(v.literal("match"), v.literal("dupe"))),
        productUrl: v.string(),
        priceUsd: v.number(),
      })
    ),
    products: v.array(
      v.object({
        kind: v.union(v.literal("match"), v.literal("dupe")),
        tier: v.union(
          v.literal("budget"),
          v.literal("balanced"),
          v.literal("designer")
        ),
        title: v.string(),
        storeName: v.string(),
        productUrl: v.string(),
        imageUrl: v.optional(v.string()),
        priceUsd: v.number(),
        originalPriceText: v.optional(v.string()),
        inStock: v.optional(v.boolean()),
        rentFriendly: v.optional(v.boolean()),
        dimensions: v.optional(v.string()),
        savingsPercent: v.optional(v.number()),
        sourceProvider: v.union(
          v.literal("firecrawl"),
          v.literal("anchorbrowser"),
          v.literal("demo_seed")
        ),
      })
    ),
  },
  handler: async (ctx, args): Promise<{
    productIds: Id<"products">[];
    selectedProductId: Id<"products"> | null;
    selectedPriceUsd: number;
    usedPriceFallback: boolean;
    fallbackReason?: FallbackReason;
    saved: Array<{
      productId: Id<"products">;
      productUrl: string;
      kind: "match" | "dupe";
      priceUsd: number;
    }>;
  }> => {
    const pin = await ctx.db.get("pins", args.pinId);
    if (!pin || pin.roomId !== args.roomId) {
      throw new Error("Pin does not belong to this room.");
    }

    const keptSelected =
      !args.replaceAll && pin.selectedProductId
        ? await ctx.db.get("products", pin.selectedProductId)
        : null;
    const keepId =
      keptSelected && keptSelected.pinId === args.pinId
        ? keptSelected._id
        : undefined;

    // Drain ALL prior non-kept products, votes, verifications, and screenshot blobs.
    while (true) {
      const batch = await ctx.db
        .query("products")
        .withIndex("by_pin", (q) => q.eq("pinId", args.pinId))
        .take(100);
      const toDelete = batch.filter((p) => p._id !== keepId);
      if (toDelete.length === 0) break;
      for (const product of toDelete) {
        while (true) {
          const orphanVotes = await ctx.db
            .query("votes")
            .withIndex("by_product", (q) => q.eq("productId", product._id))
            .take(200);
          if (orphanVotes.length === 0) break;
          for (const ov of orphanVotes) await ctx.db.delete("votes", ov._id);
        }
        while (true) {
          const orphanVerifs = await ctx.db
            .query("browserVerifications")
            .withIndex("by_product", (q) => q.eq("productId", product._id))
            .take(100);
          if (orphanVerifs.length === 0) break;
          for (const ov of orphanVerifs) {
            if (ov.screenshotStorageId) {
              await ctx.storage.delete(ov.screenshotStorageId).catch(() => {});
            }
            await ctx.db.delete("browserVerifications", ov._id);
          }
        }
        await ctx.db.delete("products", product._id);
      }
    }

    const initialKeys =
      keepId && keptSelected
        ? [
            productVariantKey(
              keptSelected.kind,
              keptSelected.productUrl,
              keptSelected.priceUsd
            ),
          ]
        : [];
    const dedupedProducts = filterAndDedupeProductCandidates(
      args.products,
      initialKeys
    );

    const now = Date.now();
    const saved: Array<{
      productId: Id<"products">;
      productUrl: string;
      kind: "match" | "dupe";
      priceUsd: number;
    }> = [];
    if (keepId && keptSelected) {
      saved.push({
        productId: keptSelected._id,
        productUrl: keptSelected.productUrl,
        kind: keptSelected.kind,
        priceUsd: keptSelected.priceUsd,
      });
    }
    for (const item of dedupedProducts) {
      const doc: {
        pinId: Id<"pins">;
        roomId: Id<"rooms">;
        kind: "match" | "dupe";
        tier: "budget" | "balanced" | "designer";
        title: string;
        storeName: string;
        productUrl: string;
        imageUrl?: string;
        priceUsd: number;
        originalPriceText?: string;
        inStock?: boolean;
        rentFriendly?: boolean;
        dimensions?: string;
        savingsPercent?: number;
        sourceProvider: "firecrawl" | "anchorbrowser" | "demo_seed";
        createdAt: number;
      } = {
        pinId: args.pinId,
        roomId: args.roomId,
        kind: item.kind,
        tier: item.tier,
        title: item.title.slice(0, 180),
        storeName: item.storeName.slice(0, 60),
        productUrl: item.productUrl.slice(0, 1000),
        priceUsd: Math.round(item.priceUsd * 100) / 100,
        sourceProvider: item.sourceProvider,
        createdAt: now,
      };
      if (item.imageUrl) doc.imageUrl = item.imageUrl.slice(0, 1000);
      if (item.originalPriceText) {
        doc.originalPriceText = item.originalPriceText.slice(0, 60);
      }
      if (item.inStock !== undefined) doc.inStock = item.inStock;
      if (item.rentFriendly !== undefined) doc.rentFriendly = item.rentFriendly;
      if (item.dimensions) doc.dimensions = item.dimensions.slice(0, 90);
      if (item.savingsPercent !== undefined) {
        doc.savingsPercent = Math.max(0, Math.round(item.savingsPercent));
      }
      const insertedId = await ctx.db.insert("products", doc);
      saved.push({
        productId: insertedId,
        productUrl: doc.productUrl,
        kind: item.kind,
        priceUsd: doc.priceUsd,
      });
    }

    const productIds = saved.map((entry) => entry.productId);
    const recommended =
      args.recommendedProductKey ??
      (args.recommendedProductUrl
        ? { productUrl: args.recommendedProductUrl }
        : undefined);
    const resolution = resolveSelectedPersistedProductWithMeta(saved, {
      recommended,
      keptSelectedId: keepId,
    });
    const selectedEntry = resolution.selected;

    const selectedProductId = selectedEntry?.productId ?? null;
    const selectedPriceUsd = selectedEntry?.priceUsd ?? 0;

    if (selectedProductId) {
      await ctx.db.patch("pins", args.pinId, {
        sourcingStatus: "ready",
        selectedProductId,
      });
    } else {
      await ctx.db.patch("pins", args.pinId, {
        sourcingStatus: "error",
      });
    }
    return {
      productIds,
      selectedProductId,
      selectedPriceUsd,
      usedPriceFallback: resolution.usedPriceFallback,
      ...(resolution.fallbackReason
        ? { fallbackReason: resolution.fallbackReason }
        : {}),
      saved,
    };
  },
});

/**
 * Internal: load a product with its pin and room for verification actions.
 */
export const getProductContext = internalQuery({
  args: { productId: v.id("products") },
  handler: async (ctx, args) => {
    const product = await ctx.db.get("products", args.productId);
    if (!product) return null;
    const pin = await ctx.db.get("pins", product.pinId);
    const room = await ctx.db.get("rooms", product.roomId);
    if (!pin || !room) return null;
    return { product, pin, room };
  },
});

/**
 * Internal: record a completed live verification on the product row.
 */
export const markProductVerified = internalMutation({
  args: {
    productId: v.id("products"),
    verifiedAt: v.number(),
    livePriceUsd: v.optional(v.number()),
    inStock: v.optional(v.boolean()),
    verifiedScreenshotUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const product = await ctx.db.get("products", args.productId);
    if (!product) return null;
    const patch: {
      verifiedAt: number;
      priceUsd?: number;
      inStock?: boolean;
      verifiedScreenshotUrl?: string;
    } = { verifiedAt: args.verifiedAt };
    if (
      args.livePriceUsd !== undefined &&
      Number.isFinite(args.livePriceUsd) &&
      args.livePriceUsd > 0
    ) {
      patch.priceUsd = Math.round(args.livePriceUsd * 100) / 100;
    }
    if (args.inStock !== undefined) patch.inStock = args.inStock;
    if (args.verifiedScreenshotUrl) {
      patch.verifiedScreenshotUrl = args.verifiedScreenshotUrl.slice(0, 1000);
    }
    await ctx.db.patch("products", args.productId, patch);
    return null;
  },
});
