import { v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { isValidGuestSession } from "./guestAuth";
import {
  computeCleanupFailureTransition,
  computeLegacyCleanupPlacement,
} from "../src/lib/ai/cleanup-policy";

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
  const {
    guestOwnerKey: _secret,
    imageStorageId: _storageId,
    ...publicRoom
  } = room;
  void _secret;
  void _storageId;
  return publicRoom;
}

async function consumeMutationRateLimit(
  ctx: MutationCtx,
  buckets: Array<{
    userKey: string;
    action: "upload_url" | "create_room";
    limit: number;
    windowMs: number;
  }>,
  errorLabel: string
): Promise<void> {
  const now = Date.now();
  for (const bucket of buckets) {
    const existing = await ctx.db
      .query("rateLimits")
      .withIndex("by_user_action", (q) =>
        q.eq("userKey", bucket.userKey).eq("action", bucket.action)
      )
      .first();
    if (!existing) {
      await ctx.db.insert("rateLimits", {
        userKey: bucket.userKey,
        action: bucket.action,
        windowStart: now,
        count: 1,
      });
    } else if (now - existing.windowStart >= bucket.windowMs) {
      await ctx.db.patch("rateLimits", existing._id, {
        windowStart: now,
        count: 1,
      });
    } else if (existing.count >= bucket.limit) {
      const waitSeconds = Math.max(
        1,
        Math.ceil((existing.windowStart + bucket.windowMs - now) / 1000)
      );
      throw new Error(`${errorLabel} rate limit reached. Try again in ${waitSeconds}s.`);
    } else {
      await ctx.db.patch("rateLimits", existing._id, {
        count: existing.count + 1,
      });
    }
  }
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
  args: {
    cursor: v.optional(v.string()),
    numItems: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return { rooms: [], nextCursor: null as string | null, isDone: true };
    }
    const pageSize = Math.min(50, Math.max(1, Math.floor(args.numItems ?? 24)));
    const page = await ctx.db
      .query("rooms")
      .withIndex("by_owner", (q) => q.eq("ownerId", identity.subject))
      .order("desc")
      .paginate({ cursor: args.cursor ?? null, numItems: pageSize });

    return {
      rooms: page.page.map(stripPrivateRoomFields),
      nextCursor: page.isDone ? null : page.continueCursor,
      isDone: page.isDone,
    };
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
    uploadSessionId: v.optional(v.id("uploadSessions")),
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
    // 1. Validate ALL caller inputs & server-minted guest session BEFORE
    // consuming any rate-limit quota so malformed requests cannot burn budgets.
    const identity = await ctx.auth.getUserIdentity();
    const guestOwnerKey = args.guestOwnerKey?.trim();
    const now = Date.now();
    if (!identity) {
      const validGuest = await isValidGuestSession(ctx, guestOwnerKey);
      if (!validGuest) {
        throw new Error(
          "A valid server-issued guest session (or WorkOS sign-in) is required to create a room."
        );
      }
    }

    const title = args.title.replace(/\s+/g, " ").trim();
    if (title.length < 2 || title.length > 120) {
      throw new Error("Room title must be between 2 and 120 characters.");
    }

    const budgetLimitUsd = validateBudget(args.budgetLimitUsd);

    const ALLOWED_STORAGE_MIME = new Set([
      "image/jpeg",
      "image/png",
      "image/webp",
    ]);
    const MAX_STORAGE_BYTES = 10 * 1024 * 1024;

    let imageUrl = args.imageUrl?.trim() ?? "";
    let verifiedUploadSessionId: Id<"uploadSessions"> | undefined;

    if (args.imageStorageId) {
      // Prove exact server-bound ownership: `uploadSession.storageId` MUST
      // strictly equal `args.imageStorageId` (bound by `POST /upload-room`
      // on the server). `createRoom` NEVER deletes unowned storage blobs.
      if (!args.uploadSessionId) {
        throw new Error(
          "An active uploadSessionId from /upload-room is required."
        );
      }
      const uploadSession = await ctx.db.get(
        "uploadSessions",
        args.uploadSessionId
      );
      if (
        !uploadSession ||
        uploadSession.consumed ||
        uploadSession.expiresAt < now ||
        uploadSession.storageId !== args.imageStorageId
      ) {
        throw new Error(
          "Upload session is invalid, expired, or does not match this uploaded image."
        );
      }
      const ownsSession = identity
        ? uploadSession.ownerSubject === identity.subject ||
          Boolean(guestOwnerKey && uploadSession.guestOwnerKey === guestOwnerKey)
        : Boolean(guestOwnerKey && uploadSession.guestOwnerKey === guestOwnerKey);
      if (!ownsSession) {
        throw new Error("Not authorized to claim this upload session.");
      }

      // Enforce 1-to-1 storageId uniqueness on rooms.
      const existingRoomForBlob = await ctx.db
        .query("rooms")
        .withIndex("by_image_storage", (q) =>
          q.eq("imageStorageId", args.imageStorageId)
        )
        .first();
      if (existingRoomForBlob) {
        throw new Error("This uploaded image is already attached to a room.");
      }

      const meta = await ctx.db.system.get(args.imageStorageId);
      if (!meta) {
        throw new Error("Uploaded image not found in storage.");
      }
      const ct = (meta.contentType ?? "").toLowerCase().split(";")[0].trim();
      if (!ALLOWED_STORAGE_MIME.has(ct) || meta.size > MAX_STORAGE_BYTES) {
        throw new Error(
          "Uploaded room photo must be JPG, PNG, or WebP and at most 10 MB."
        );
      }
      verifiedUploadSessionId = uploadSession._id;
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

    // 2. Rate-limit ALL validated room creation paths (including storage uploads).
    const rlWindow = 60 * 60 * 1000;
    const rlBuckets: Array<{
      userKey: string;
      action: "create_room";
      limit: number;
      windowMs: number;
    }> = identity
      ? [
          {
            userKey: identity.subject.slice(0, 200),
            action: "create_room",
            limit: 40,
            windowMs: rlWindow,
          },
        ]
      : [
          {
            userKey: `guest_actor:${guestOwnerKey}`.slice(0, 200),
            action: "create_room",
            limit: 15,
            windowMs: rlWindow,
          },
          {
            userKey: "guest:global_ceiling",
            action: "create_room",
            limit: 500,
            windowMs: rlWindow,
          },
        ];
    await consumeMutationRateLimit(ctx, rlBuckets, "Room creation");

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
    if (verifiedUploadSessionId && args.imageStorageId) {
      await ctx.db.patch("uploadSessions", verifiedUploadSessionId, {
        consumed: true,
        storageId: args.imageStorageId,
        roomId,
      });
    }
    return { roomId, slug };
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
 * Internal: store a server-minted guest session (24h TTL).
 */
export const createGuestSession = internalMutation({
  args: {
    token: v.string(),
    ipHash: v.string(),
  },
  handler: async (ctx, args): Promise<{ expiresAt: number }> => {
    const now = Date.now();
    const expiresAt = now + 24 * 60 * 60 * 1000;
    await ctx.db.insert("guestSessions", {
      token: args.token,
      ipHash: args.ipHash,
      createdAt: now,
      expiresAt,
    });
    return { expiresAt };
  },
});

/**
 * Internal: verify whether a guest session token exists and is unexpired.
 */
export const verifyGuestSession = internalQuery({
  args: { token: v.string() },
  handler: async (ctx, args): Promise<boolean> => {
    return await isValidGuestSession(ctx, args.token);
  },
});

/**
 * Internal: queue an already-expired uploadSession record when compensating
 * delete fails in `POST /upload-room` so the hourly cron retries cleanup.
 */
export const recordOrphanCleanupFallback = internalMutation({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.insert("uploadSessions", {
      storageId: args.storageId,
      consumed: false,
      retryCount: 1,
      lastCleanupAttemptAt: now,
      cleanupState: "active",
      nextCleanupAt: now,
      lastCleanupError: "Compensating storage.delete failed during /upload-room",
      createdAt: now,
      expiresAt: now - 1000,
    });
    return null;
  },
});

/**
 * Internal: bind a server-stored upload blob to its owner in `uploadSessions`.
 */
export const recordServerUpload = internalMutation({
  args: {
    storageId: v.id("_storage"),
    ownerSubject: v.optional(v.string()),
    guestOwnerKey: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"uploadSessions">> => {
    const now = Date.now();
    const expiresAt = now + 15 * 60 * 1000;
    return await ctx.db.insert("uploadSessions", {
      storageId: args.storageId,
      ...(args.ownerSubject ? { ownerSubject: args.ownerSubject } : {}),
      ...(args.guestOwnerKey
        ? { guestOwnerKey: args.guestOwnerKey.slice(0, 160) }
        : {}),
      consumed: false,
      cleanupState: "active",
      nextCleanupAt: expiresAt,
      createdAt: now,
      expiresAt,
    });
  },
});

/**
 * Internal cron: clean up expired, unconsumed uploadSessions using the
 * `by_cleanup_queue` index (`cleanupState === "active" && nextCleanupAt <= now`).
 *
 * Guarantees zero head-of-line blocking:
 * - Failed rows either advance `nextCleanupAt = now + 50m` (leaving the due
 *   range immediately) or move to `cleanupState: "dead_letter"` after 5
 *   retries (leaving the `"active"` partition permanently with an error log).
 * - Legacy rows lacking `cleanupState` are migrated out of the `undefined`
 *   partition in bounded batches first.
 */
export const cleanupExpiredUploads = internalMutation({
  args: {
    maxActivePerTick: v.optional(v.number()),
  },
  handler: async (
    ctx,
    args
  ): Promise<{
    migratedLegacy: number;
    cleanedUploads: number;
    failedDeletes: number;
    deadLettered: number;
    cleanedGuests: number;
    hasMoreDue: boolean;
  }> => {
    const now = Date.now();
    const maxActive = Math.min(
      200,
      Math.max(1, Math.floor(args.maxActivePerTick ?? 200))
    );
    let migratedLegacy = 0;
    let cleanedUploads = 0;
    let failedDeletes = 0;
    let deadLettered = 0;

    // 1. Migrate legacy rows lacking `cleanupState` into active/dead_letter.
    const legacyRows = await ctx.db
      .query("uploadSessions")
      .withIndex("by_cleanup_queue", (q) => q.eq("cleanupState", undefined))
      .take(100);
    for (const legacy of legacyRows) {
      const placement = computeLegacyCleanupPlacement(legacy, now);
      await ctx.db.patch("uploadSessions", legacy._id, placement);
      migratedLegacy += 1;
    }

    // 2. Drain strictly due active rows (`cleanupState === "active"` and
    // `nextCleanupAt <= now`). Every processed row leaves this range on the
    // spot (deleted, backed off to `now + 50m`, or moved to `dead_letter`).
    let processed = 0;
    let hasMoreDue = false;
    while (processed < maxActive) {
      const remaining = Math.min(50, maxActive - processed);
      const dueBatch = await ctx.db
        .query("uploadSessions")
        .withIndex("by_cleanup_queue", (q) =>
          q.eq("cleanupState", "active").lte("nextCleanupAt", now)
        )
        .take(remaining);
      if (dueBatch.length === 0) break;

      for (const session of dueBatch) {
        processed += 1;
        // Defensive guard: never delete an unexpired session even if nextCleanupAt drifted.
        if (session.expiresAt > now) {
          await ctx.db.patch("uploadSessions", session._id, {
            nextCleanupAt: session.expiresAt,
          });
          continue;
        }

        let storageCleared = true;
        if (!session.consumed && session.storageId) {
          const attachedRoom = await ctx.db
            .query("rooms")
            .withIndex("by_image_storage", (q) =>
              q.eq("imageStorageId", session.storageId)
            )
            .first();
          if (!attachedRoom) {
            try {
              await ctx.storage.delete(session.storageId);
            } catch (err) {
              storageCleared = false;
              const patch = computeCleanupFailureTransition(
                session.retryCount,
                now,
                err
              );
              await ctx.db.patch("uploadSessions", session._id, patch);
              if (patch.cleanupState === "dead_letter") {
                deadLettered += 1;
                console.error(
                  "[barong] uploadSessions cleanup moved to dead_letter",
                  {
                    sessionId: String(session._id),
                    storageId: String(session.storageId),
                    retryCount: patch.retryCount,
                    error: patch.lastCleanupError,
                  }
                );
              } else {
                failedDeletes += 1;
              }
            }
          }
        }
        if (storageCleared) {
          await ctx.db.delete("uploadSessions", session._id);
          cleanedUploads += 1;
        }
      }
    }

    if (processed >= maxActive) {
      const peek = await ctx.db
        .query("uploadSessions")
        .withIndex("by_cleanup_queue", (q) =>
          q.eq("cleanupState", "active").lte("nextCleanupAt", now)
        )
        .first();
      hasMoreDue = peek !== null;
    }

    // 3. Clean expired guestSessions in bounded batches (max 500 per tick).
    let cleanedGuests = 0;
    while (cleanedGuests < 500) {
      const expiredGuests = await ctx.db
        .query("guestSessions")
        .withIndex("by_expires", (q) => q.lt("expiresAt", now))
        .take(100);
      if (expiredGuests.length === 0) break;
      for (const gs of expiredGuests) {
        await ctx.db.delete("guestSessions", gs._id);
        cleanedGuests += 1;
      }
    }

    if (failedDeletes > 0 || deadLettered > 0 || hasMoreDue) {
      console.warn("[barong] cleanupExpiredUploads summary", {
        migratedLegacy,
        cleanedUploads,
        failedDeletes,
        deadLettered,
        cleanedGuests,
        hasMoreDue,
      });
    }

    return {
      migratedLegacy,
      cleanedUploads,
      failedDeletes,
      deadLettered,
      cleanedGuests,
      hasMoreDue,
    };
  },
});

/**
 * Operator reconciliation: inspect dead-lettered upload cleanup rows.
 */
export const listDeadLetterUploads = internalQuery({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const limit = Math.min(100, Math.max(1, Math.floor(args.limit ?? 50)));
    const rows = await ctx.db
      .query("uploadSessions")
      .withIndex("by_cleanup_queue", (q) => q.eq("cleanupState", "dead_letter"))
      .take(limit);
    return rows.map((row) => ({
      sessionId: row._id,
      storageId: row.storageId ?? null,
      retryCount: row.retryCount ?? 0,
      lastCleanupAttemptAt: row.lastCleanupAttemptAt ?? null,
      lastCleanupError: row.lastCleanupError ?? null,
      expiresAt: row.expiresAt,
    }));
  },
});

/**
 * Operator reconciliation: requeue dead-lettered upload rows back into the
 * active cleanup queue after resolving underlying storage issues.
 */
export const requeueDeadLetterUploads = internalMutation({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args): Promise<{ requeued: number }> => {
    const now = Date.now();
    const limit = Math.min(100, Math.max(1, Math.floor(args.limit ?? 50)));
    const rows = await ctx.db
      .query("uploadSessions")
      .withIndex("by_cleanup_queue", (q) => q.eq("cleanupState", "dead_letter"))
      .take(limit);
    let requeued = 0;
    for (const row of rows) {
      await ctx.db.patch("uploadSessions", row._id, {
        cleanupState: "active",
        nextCleanupAt: now,
        retryCount: 0,
      });
      requeued += 1;
    }
    return { requeued };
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
