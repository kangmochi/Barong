import { v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";

const SUPPORTED_CURRENCIES = [
  "USD",
  "IDR",
  "EUR",
  "GBP",
  "SGD",
  "AUD",
  "JPY",
  "KRW",
  "CNY",
];

const MAX_BUDGET_USD = 1_000_000;

function slugify(input: string): string {
  const slug = input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || "room";
}

function canViewRoom(
  room: Doc<"rooms">,
  subject?: string
): boolean {
  if (room.isDemo || room.isPublic) return true;
  if (!subject) return false;
  return (
    room.ownerId === subject || room.collaboratorIds.includes(subject)
  );
}

function normalizeCurrency(input?: string): string {
  const code = (input ?? "USD").trim().toUpperCase();
  return SUPPORTED_CURRENCIES.includes(code) ? code : "USD";
}

function validateBudget(input?: number): number | undefined {
  if (input === undefined) return undefined;
  if (!Number.isFinite(input) || input <= 0 || input > MAX_BUDGET_USD) {
    throw new Error(
      `budgetLimitUsd must be between 1 and ${MAX_BUDGET_USD}.`
    );
  }
  return Math.round(input * 100) / 100;
}

function stripPrivateRoomFields(room: Doc<"rooms">) {
  const { guestOwnerKey: _secret, ...publicRoom } = room;
  void _secret;
  return publicRoom;
}

export const listDemoRooms = query({
  args: {},
  handler: async (ctx) => {
    const rooms = await ctx.db
      .query("rooms")
      .withIndex("by_demo", (q) => q.eq("isDemo", true))
      .order("asc")
      .take(20);
    return rooms.map(stripPrivateRoomFields);
  },
});

export const listMyRooms = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const rooms = await ctx.db
      .query("rooms")
      .withIndex("by_owner", (q) => q.eq("ownerId", identity.subject))
      .order("desc")
      .take(50);
    return rooms.map(stripPrivateRoomFields);
  },
});

export const getRoomBySlug = query({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    const slug = args.slug.trim().toLowerCase();
    if (!slug) return null;
    const room = await ctx.db
      .query("rooms")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .first();
    if (!room) return null;
    const identity = await ctx.auth.getUserIdentity();
    if (!canViewRoom(room, identity?.subject)) {
      throw new Error("Not authorized to view this room.");
    }
    return stripPrivateRoomFields(room);
  },
});

export const createRoom = mutation({
  args: {
    title: v.string(),
    slug: v.optional(v.string()),
    mode: v.union(v.literal("sourcing"), v.literal("staging")),
    imageStorageId: v.optional(v.id("_storage")),
    imageUrl: v.optional(v.string()),
    ownerName: v.optional(v.string()),
    guestOwnerKey: v.optional(v.string()),
    currency: v.optional(v.string()),
    budgetLimitUsd: v.optional(v.number()),
  },
  handler: async (
    ctx,
    args
  ): Promise<{ roomId: Id<"rooms">; slug: string }> => {
    const title = args.title.replace(/\s+/g, " ").trim();
    if (title.length < 2 || title.length > 120) {
      if (args.imageStorageId) {
        await ctx.storage.delete(args.imageStorageId).catch(() => {});
      }
      throw new Error("Room title must be between 2 and 120 characters.");
    }

    const identity = await ctx.auth.getUserIdentity();
    const guestOwnerKey = args.guestOwnerKey?.trim();
    if (!identity && (!guestOwnerKey || guestOwnerKey.length < 16)) {
      if (args.imageStorageId) {
        await ctx.storage.delete(args.imageStorageId).catch(() => {});
      }
      throw new Error(
        "A valid guest session key (or WorkOS sign-in) is required to create a room."
      );
    }
    // Rate-limit room creation (reuses upload_url window bucket per identity/guest)
    if (!args.imageStorageId) {
      const rlKey = (identity?.subject ?? "guest:global").slice(0, 200);
      const rlNow = Date.now();
      const rlExisting = await ctx.db
        .query("rateLimits")
        .withIndex("by_user_action", (q) =>
          q.eq("userKey", rlKey).eq("action", "upload_url")
        )
        .first();
      const rlLimit = identity ? 40 : 20;
      const rlWindow = 60 * 60 * 1000;
      if (!rlExisting) {
        await ctx.db.insert("rateLimits", {
          userKey: rlKey,
          action: "upload_url",
          windowStart: rlNow,
          count: 1,
        });
      } else if (rlNow - rlExisting.windowStart >= rlWindow) {
        await ctx.db.patch("rateLimits", rlExisting._id, {
          windowStart: rlNow,
          count: 1,
        });
      } else if (rlExisting.count >= rlLimit) {
        throw new Error("Room creation rate limit reached. Try again later.");
      } else {
        await ctx.db.patch("rateLimits", rlExisting._id, {
          count: rlExisting.count + 1,
        });
      }
    }

    const ALLOWED_STORAGE_MIME = new Set([
      "image/jpeg",
      "image/png",
      "image/webp",
    ]);
    const MAX_STORAGE_BYTES = 10 * 1024 * 1024;

    let imageUrl = args.imageUrl?.trim() ?? "";
    if (args.imageStorageId) {
      const meta = await ctx.db.system.get(args.imageStorageId);
      if (!meta) {
        throw new Error("Uploaded image not found in storage.");
      }
      const ct = (meta.contentType ?? "").toLowerCase().split(";")[0].trim();
      if (!ALLOWED_STORAGE_MIME.has(ct) || meta.size > MAX_STORAGE_BYTES) {
        await ctx.storage.delete(args.imageStorageId);
        throw new Error(
          "Uploaded room photo must be JPG, PNG, or WebP and at most 10 MB."
        );
      }
      // Always use the verified Convex storage URL whenever imageStorageId is provided
      imageUrl = (await ctx.storage.getUrl(args.imageStorageId)) ?? "";
    } else if (imageUrl) {
      const isAllowedLocal =
        /^\/images\/[a-z0-9._-]+\.(jpg|jpeg|png|webp)$/i.test(imageUrl);
      let isAllowedHttps = false;
      try {
        const parsed = new URL(imageUrl);
        isAllowedHttps =
          parsed.protocol === "https:" &&
          parsed.hostname.includes(".") &&
          !/\.svg(\/|$)/i.test(parsed.pathname);
      } catch {
        isAllowedHttps = false;
      }
      if (!isAllowedLocal && !isAllowedHttps) {
        throw new Error(
          "Room imageUrl must be a valid https:// raster URL or bundled /images/* asset."
        );
      }
    }
    if (!imageUrl) {
      throw new Error("A room image is required (imageStorageId or imageUrl).");
    }

    const baseSlug = slugify(args.slug?.trim() || title);
    let slug = baseSlug;
    let uniqueFound = false;
    for (let attempt = 1; attempt <= 25; attempt += 1) {
      const existing = await ctx.db
        .query("rooms")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .first();
      if (!existing) {
        uniqueFound = true;
        break;
      }
      slug = `${baseSlug}-${attempt + 1}`;
    }
    if (!uniqueFound) {
      slug = `${baseSlug}-${Date.now().toString(36)}`;
    }

    const now = Date.now();
    let budgetLimitUsd: number | undefined;
    try {
      budgetLimitUsd = validateBudget(args.budgetLimitUsd);
    } catch (err) {
      if (args.imageStorageId) {
        await ctx.storage.delete(args.imageStorageId).catch(() => {});
      }
      throw err;
    }
    const doc: {
      slug: string;
      title: string;
      mode: "sourcing" | "staging";
      isDemo: boolean;
      isPublic: boolean;
      ownerId?: string;
      ownerName?: string;
      guestOwnerKey?: string;
      collaboratorIds: string[];
      imageStorageId?: Id<"_storage">;
      imageUrl: string;
      scanStatus: "idle";
      currency: string;
      budgetLimitUsd?: number;
      createdAt: number;
      updatedAt: number;
    } = {
      slug,
      title,
      mode: args.mode,
      isDemo: false,
      isPublic: true,
      collaboratorIds: [],
      imageUrl,
      scanStatus: "idle",
      currency: normalizeCurrency(args.currency),
      createdAt: now,
      updatedAt: now,
    };
    if (identity?.subject) {
      doc.ownerId = identity.subject;
    } else if (guestOwnerKey) {
      doc.guestOwnerKey = guestOwnerKey.slice(0, 160);
    }
    const ownerName = args.ownerName?.trim() || identity?.name;
    if (ownerName) doc.ownerName = ownerName.slice(0, 80);
    if (args.imageStorageId) doc.imageStorageId = args.imageStorageId;
    if (budgetLimitUsd !== undefined) doc.budgetLimitUsd = budgetLimitUsd;

    const roomId = await ctx.db.insert("rooms", doc);
    return { roomId, slug };
  },
});

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    const userKey = (identity?.subject ?? "guest:global").slice(0, 200);
    const now = Date.now();
    const limit = identity ? 40 : 20;
    const windowMs = 60 * 60 * 1000;

    const existing = await ctx.db
      .query("rateLimits")
      .withIndex("by_user_action", (q) =>
        q.eq("userKey", userKey).eq("action", "upload_url")
      )
      .first();

    if (!existing) {
      await ctx.db.insert("rateLimits", {
        userKey,
        action: "upload_url",
        windowStart: now,
        count: 1,
      });
    } else if (now - existing.windowStart >= windowMs) {
      await ctx.db.patch("rateLimits", existing._id, {
        windowStart: now,
        count: 1,
      });
    } else if (existing.count >= limit) {
      const waitSeconds = Math.max(
        1,
        Math.ceil((existing.windowStart + windowMs - now) / 1000)
      );
      throw new Error(
        `Upload rate limit reached. Try again in ${waitSeconds}s.`
      );
    } else {
      await ctx.db.patch("rateLimits", existing._id, {
        count: existing.count + 1,
      });
    }

    return await ctx.storage.generateUploadUrl();
  },
});

export const updateRoomSettings = mutation({
  args: {
    roomId: v.id("rooms"),
    title: v.optional(v.string()),
    currency: v.optional(v.string()),
    budgetLimitUsd: v.optional(v.number()),
    isPublic: v.optional(v.boolean()),
    roomStyleSummary: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error("Sign in to update room settings.");
    }
    const room = await ctx.db.get("rooms", args.roomId);
    if (!room) throw new Error("Room not found.");
    if (room.isDemo) throw new Error("Demo rooms cannot be edited.");
    if (room.ownerId !== identity.subject) {
      throw new Error("Only the room owner can change settings.");
    }

    const patch: {
      updatedAt: number;
      title?: string;
      currency?: string;
      budgetLimitUsd?: number;
      isPublic?: boolean;
      roomStyleSummary?: string;
    } = { updatedAt: Date.now() };

    if (args.title !== undefined) {
      const title = args.title.replace(/\s+/g, " ").trim();
      if (title.length < 2 || title.length > 120) {
        throw new Error("Room title must be between 2 and 120 characters.");
      }
      patch.title = title;
    }
    if (args.currency !== undefined) {
      patch.currency = normalizeCurrency(args.currency);
    }
    if (args.budgetLimitUsd !== undefined) {
      patch.budgetLimitUsd = validateBudget(args.budgetLimitUsd);
    }
    if (args.isPublic !== undefined) {
      patch.isPublic = args.isPublic;
    }
    if (args.roomStyleSummary !== undefined) {
      patch.roomStyleSummary = args.roomStyleSummary.trim().slice(0, 400);
    }

    await ctx.db.patch("rooms", args.roomId, patch);
    return args.roomId;
  },
});

/**
 * Internal: read a room (including imageStorageId) for server actions.
 */
export const getRoomForScan = internalQuery({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    return await ctx.db.get("rooms", args.roomId);
  },
});

/**
 * Internal: update room scan status / style summary from actions.
 */
export const setRoomScanState = internalMutation({
  args: {
    roomId: v.id("rooms"),
    scanStatus: v.union(
      v.literal("idle"),
      v.literal("scanning"),
      v.literal("ready"),
      v.literal("error")
    ),
    scanError: v.optional(v.string()),
    roomStyleSummary: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const room = await ctx.db.get("rooms", args.roomId);
    if (!room) throw new Error("Room not found.");
    const patch: {
      scanStatus: "idle" | "scanning" | "ready" | "error";
      scanError?: string;
      roomStyleSummary?: string;
      updatedAt: number;
    } = {
      scanStatus: args.scanStatus,
      updatedAt: Date.now(),
    };
    if (args.scanError !== undefined) {
      patch.scanError = args.scanError.slice(0, 400);
    }
    if (args.roomStyleSummary !== undefined) {
      patch.roomStyleSummary = args.roomStyleSummary.slice(0, 400);
    }
    await ctx.db.patch("rooms", args.roomId, patch);
    return null;
  },
});
