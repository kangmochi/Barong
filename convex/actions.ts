"use node";

import { createHash } from "node:crypto";
import { v } from "convex/values";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { SourcedProduct } from "../src/types/barong";
import { scanPointInRoom, scanRoomImage } from "../src/lib/ai/mistral-vision";
import {
  findCheaperDupes,
  sourceProductsForPin,
  type DupeProduct,
} from "../src/lib/ai/firecrawl";
import { verifyProductListing } from "../src/lib/ai/anchor-browser";
import {
  rankDupesBySavings,
  runBarongSourcingWorkflow,
  type SourcingWorkflowOutput,
} from "../src/lib/ai/mastra-agent";
import {
  productVariantKey,
  type FallbackBreakdown,
  type FallbackReason,
} from "../src/lib/ai/product-persistence";

const RATE_LIMITS = {
  vision_scan: { limit: 30, windowMs: 60 * 60 * 1000 },
  // Counts Firecrawl API calls: one pin sourcing = search + up to 2 deep
  // scrapes + dupe search = 4 calls. 180/h leaves headroom for demos & QA.
  firecrawl_search: { limit: 180, windowMs: 60 * 60 * 1000 },
  anchor_verify: { limit: 20, windowMs: 15 * 60 * 1000 },
} as const;

type RateAction = keyof typeof RATE_LIMITS;
const SOURCING_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_WORKFLOW_PINS = 6;
// Convex Node actions cap total arguments at 5 MiB; cap direct inline base64
// below 4 MiB (~3 MiB decoded). Full 10 MiB photos use Convex File Storage.
const MAX_DIRECT_ACTION_BASE64_CHARS = 4 * 1024 * 1024;

/**
 * Per-actor rate-limit key: signed-in subject, or per-browser guest actor key
 * (falling back to a global safety ceiling only when neither is present).
 */
function actorRateLimitKey(subject?: string, guestKey?: string): string {
  if (subject) return subject.slice(0, 160);
  const trimmed = guestKey?.trim();
  if (trimmed && /^[a-zA-Z0-9_-]{16,128}$/.test(trimmed)) {
    return `guest_actor:${trimmed}`.slice(0, 160);
  }
  return "guest:global_ceiling";
}

function buildSourcingCacheKey(parts: {
  searchQuery: string;
  label: string;
  category: string;
  styleNotes?: string;
}): string {
  const canonical = JSON.stringify({
    q: normalizeQuery(parts.searchQuery),
    l: normalizeQuery(parts.label),
    c: parts.category.trim().toLowerCase(),
    s: normalizeQuery(parts.styleNotes ?? ""),
  });
  const digest = createHash("sha256").update(canonical).digest("hex");
  return `source:v2:${digest}`;
}

interface ProductInsertPayload {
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
}

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 380);
}

function normalizeQuery(query: string): string {
  return query.toLowerCase().replace(/\s+/g, " ").trim().slice(0, 140);
}

/**
 * Mutation/action authorization:
 * - Demo rooms: strictly read-only for destructive scans/sourcing; ephemeral
 *   Anchor Browser verification allowed under rate limits.
 * - Signed-in owned rooms (`ownerId` set): ONLY the owner or a collaborator.
 * - Guest-created rooms (`guestOwnerKey` set): ONLY the creator holding an
 *   active, unexpired server-minted `guestSessions` token matching `guestOwnerKey`.
 */
async function assertRoomAccess(
  ctx: ActionCtx,
  room: {
    isDemo: boolean;
    isPublic: boolean;
    ownerId?: string;
    guestOwnerKey?: string;
    collaboratorIds: string[];
  },
  subject?: string,
  options?: {
    destructive?: boolean;
    allowDemoVerify?: boolean;
    guestKey?: string;
  }
): Promise<void> {
  if (room.isDemo) {
    if (options?.allowDemoVerify && !options?.destructive) return;
    throw new Error(
      "Demo rooms are read-only for scans and sourcing. Upload your own room to scan with Mistral Vision."
    );
  }
  if (room.ownerId) {
    if (!subject) {
      throw new Error("Sign in as the room owner to run AI actions on this room.");
    }
    if (room.ownerId !== subject && !room.collaboratorIds.includes(subject)) {
      throw new Error("Only the room owner or a collaborator can run AI actions on this room.");
    }
    return;
  }
  if (
    room.guestOwnerKey &&
    options?.guestKey &&
    options.guestKey.trim() === room.guestOwnerKey
  ) {
    const validGuest = await ctx.runQuery(internal.rooms.verifyGuestSession, {
      token: options.guestKey.trim(),
    });
    if (validGuest) return;
    throw new Error(
      "Guest session expired. Please refresh or sign in to continue editing."
    );
  }
  throw new Error("Only the room creator can run AI actions on this room.");
}

async function enforceActorAndGlobalRateLimit(
  ctx: ActionCtx,
  subject: string | undefined,
  guestKey: string | undefined,
  limitAction: RateAction,
  cost = 1
): Promise<string> {
  const actorConfig = RATE_LIMITS[limitAction];
  if (subject) {
    const key = subject.slice(0, 200);
    await enforceRateLimit(ctx, key, limitAction, cost);
    return key;
  }

  const trimmedGuest = guestKey?.trim();
  if (trimmedGuest && /^[a-zA-Z0-9_-]{16,128}$/.test(trimmedGuest)) {
    const actorLimit = Math.max(3, Math.floor(actorConfig.limit / 2));
    const actorKey = `guest_actor:${trimmedGuest}`.slice(0, 200);
    const actorRes = await ctx.runMutation(internal.rateLimits.consumeRateLimit, {
      userKey: actorKey,
      action: limitAction,
      limit: actorLimit,
      windowMs: actorConfig.windowMs,
      cost,
    });
    if (!actorRes.allowed) {
      const waitSeconds = Math.max(1, Math.ceil(actorRes.retryAfterMs / 1000));
      throw new Error(
        `Rate limit reached for ${limitAction}. Try again in ${waitSeconds}s.`
      );
    }
    // High global safety ceiling prevents runaway spend without one guest
    // starving other visitors during normal demos.
    const ceilingRes = await ctx.runMutation(
      internal.rateLimits.consumeRateLimit,
      {
        userKey: "guest:global_ceiling",
        action: limitAction,
        limit: actorConfig.limit * 5,
        windowMs: actorConfig.windowMs,
        cost,
      }
    );
    if (!ceilingRes.allowed) {
      const waitSeconds = Math.max(
        1,
        Math.ceil(ceilingRes.retryAfterMs / 1000)
      );
      throw new Error(
        `Service rate limit reached for ${limitAction}. Try again in ${waitSeconds}s.`
      );
    }
    return actorKey;
  }

  await enforceRateLimit(ctx, "guest:global_ceiling", limitAction, cost);
  return "guest:global_ceiling";
}

async function enforceRateLimit(
  ctx: ActionCtx,
  userKey: string,
  limitAction: RateAction,
  cost = 1
): Promise<void> {
  const config = RATE_LIMITS[limitAction];
  const result: {
    allowed: boolean;
    remaining: number;
    retryAfterMs: number;
  } = await ctx.runMutation(internal.rateLimits.consumeRateLimit, {
    userKey: userKey.slice(0, 200),
    action: limitAction,
    limit: config.limit,
    windowMs: config.windowMs,
    cost,
  });
  if (!result.allowed) {
    const waitSeconds = Math.max(1, Math.ceil(result.retryAfterMs / 1000));
    throw new Error(
      `Rate limit reached for ${limitAction}. Try again in ${waitSeconds}s.`
    );
  }
}

async function resolveRoomImage(
  ctx: ActionCtx,
  room: Doc<"rooms">,
  imageBase64?: string,
  mimeType?: string
): Promise<{ base64: string; mimeType: string }> {
  const provided = imageBase64?.trim();
  if (provided) {
    if (provided.length > MAX_DIRECT_ACTION_BASE64_CHARS) {
      throw new Error(
        "Direct inline imageBase64 exceeds the 4 MB action argument limit. Upload via Convex storage for larger photos."
      );
    }
    return {
      base64: provided,
      mimeType: mimeType?.trim() || "image/jpeg",
    };
  }
  if (room.imageStorageId) {
    const blob = await ctx.storage.get(room.imageStorageId);
    if (blob) {
      const buffer = Buffer.from(await blob.arrayBuffer());
      return {
        base64: buffer.toString("base64"),
        mimeType: mimeType?.trim() || blob.type || "image/jpeg",
      };
    }
  }
  // Safe allowlisted fetch for bundled static demo room images (/images/*.jpg|png|webp)
  if (
    room.isDemo &&
    /^\/images\/[a-z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(room.imageUrl)
  ) {
    const origin = (
      process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://barong-nu.vercel.app"
    ).replace(/\/+$/, "");
    const res = await fetch(`${origin}${room.imageUrl}`);
    if (res.ok) {
      const buffer = Buffer.from(await res.arrayBuffer());
      const ct = res.headers.get("content-type")?.split(";")[0] || "image/jpeg";
      return { base64: buffer.toString("base64"), mimeType: ct };
    }
  }
  throw new Error(
    "Room has no uploaded image in Convex storage. Upload a room image first."
  );
}

function toInsertPayload(
  product: SourcedProduct | DupeProduct,
  kind: "match" | "dupe"
): ProductInsertPayload {
  const payload: ProductInsertPayload = {
    kind,
    tier: product.tier,
    title: product.title,
    storeName: product.storeName,
    productUrl: product.productUrl,
    priceUsd: product.priceUsd,
    sourceProvider: "firecrawl",
  };
  if (product.imageUrl) payload.imageUrl = product.imageUrl;
  if (product.originalPriceText) {
    payload.originalPriceText = product.originalPriceText;
  }
  if (product.inStock !== undefined) payload.inStock = product.inStock;
  if (product.rentFriendly !== undefined) {
    payload.rentFriendly = product.rentFriendly;
  }
  if (product.dimensions) payload.dimensions = product.dimensions;
  if (
    "savingsPercent" in product &&
    typeof product.savingsPercent === "number"
  ) {
    payload.savingsPercent = product.savingsPercent;
  }
  return payload;
}

function pickPrimaryMatch(matches: SourcedProduct[]): SourcedProduct | undefined {
  return (
    matches.find((product) => product.tier === "balanced") ??
    matches.find((product) => product.tier === "designer") ??
    matches[0]
  );
}

/**
 * Scan a room photo with Mistral Vision, persist the pins, and schedule
 * parallel Firecrawl sourcing for each pin.
 */
export const scanRoom = action({
  args: {
    roomId: v.id("rooms"),
    imageBase64: v.optional(v.string()),
    mimeType: v.optional(v.string()),
    guestKey: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args
  ): Promise<{
    roomId: Id<"rooms">;
    roomStyleSummary: string;
    isEmptyRoom: boolean;
    pinIds: Id<"pins">[];
    pinCount: number;
  }> => {
    const room = await ctx.runQuery(internal.rooms.getRoomForScan, {
      roomId: args.roomId,
    });
    if (!room) throw new Error("Room not found.");

    const identity = await ctx.auth.getUserIdentity();
    await assertRoomAccess(ctx, room, identity?.subject, {
      destructive: true,
      guestKey: args.guestKey,
    });
    const userKey = await enforceActorAndGlobalRateLimit(
      ctx,
      identity?.subject,
      args.guestKey,
      "vision_scan"
    );
    await ctx.runMutation(internal.rooms.setRoomScanState, {
      roomId: args.roomId,
      scanStatus: "scanning",
    });

    try {
      const image = await resolveRoomImage(
        ctx,
        room,
        args.imageBase64,
        args.mimeType
      );
      const scan = await scanRoomImage(image.base64, image.mimeType);

      const pinPayload = scan.items.map((item) => ({
        label: item.label,
        category: item.category,
        ...(item.styleNotes ? { styleNotes: item.styleNotes } : {}),
        xPercent: item.xPercent,
        yPercent: item.yPercent,
        searchQuery: item.searchQuery,
      }));
      const pinIds: Id<"pins">[] = await ctx.runMutation(
        internal.pins.applyScanResult,
        {
          roomId: args.roomId,
          pins: pinPayload,
          ...(scan.roomStyleSummary
            ? { roomStyleSummary: scan.roomStyleSummary }
            : {}),
        }
      );

      for (const pinId of pinIds) {
        await ctx.scheduler.runAfter(0, internal.actions.sourcePin, {
          pinId,
          userKey,
        });
      }

      return {
        roomId: args.roomId,
        roomStyleSummary: scan.roomStyleSummary,
        isEmptyRoom: scan.isEmptyRoom,
        pinIds,
        pinCount: pinIds.length,
      };
    } catch (error) {
      await ctx.runMutation(internal.rooms.setRoomScanState, {
        roomId: args.roomId,
        scanStatus: "error",
        scanError: errorMessage(error),
      });
      throw error;
    }
  },
});

/**
 * Point-to-scan: identify or stage a single furniture piece at a clicked
 * point (percent coordinates), then source products for it.
 */
export const scanPoint = action({
  args: {
    roomId: v.id("rooms"),
    xPercent: v.number(),
    yPercent: v.number(),
    imageBase64: v.optional(v.string()),
    mimeType: v.optional(v.string()),
    guestKey: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args
  ): Promise<{
    roomId: Id<"rooms">;
    pinId: Id<"pins">;
    item: {
      label: string;
      category: string;
      styleNotes?: string;
      searchQuery: string;
      xPercent: number;
      yPercent: number;
    };
  }> => {
    const room = await ctx.runQuery(internal.rooms.getRoomForScan, {
      roomId: args.roomId,
    });
    if (!room) throw new Error("Room not found.");

    const identity = await ctx.auth.getUserIdentity();
    await assertRoomAccess(ctx, room, identity?.subject, {
      destructive: true,
      guestKey: args.guestKey,
    });
    const userKey = await enforceActorAndGlobalRateLimit(
      ctx,
      identity?.subject,
      args.guestKey,
      "vision_scan"
    );

    const image = await resolveRoomImage(
      ctx,
      room,
      args.imageBase64,
      args.mimeType
    );
    const item = await scanPointInRoom(
      image.base64,
      image.mimeType,
      args.xPercent,
      args.yPercent
    );

    const pinId: Id<"pins"> = await ctx.runMutation(
      internal.pins.insertSinglePin,
      {
        roomId: args.roomId,
        label: item.label,
        category: item.category,
        ...(item.styleNotes ? { styleNotes: item.styleNotes } : {}),
        xPercent: item.xPercent,
        yPercent: item.yPercent,
        searchQuery: item.searchQuery,
      }
    );

    await ctx.scheduler.runAfter(0, internal.actions.sourcePin, {
      pinId,
      userKey,
    });

    const result: {
      roomId: Id<"rooms">;
      pinId: Id<"pins">;
      item: {
        label: string;
        category: string;
        styleNotes?: string;
        searchQuery: string;
        xPercent: number;
        yPercent: number;
      };
    } = {
      roomId: args.roomId,
      pinId,
      item: {
        label: item.label,
        category: item.category,
        searchQuery: item.searchQuery,
        xPercent: item.xPercent,
        yPercent: item.yPercent,
      },
    };
    if (item.styleNotes) result.item.styleNotes = item.styleNotes;
    return result;
  },
});

/**
 * Source products for one pin. Checks the 24h scrapeCache first; on miss
 * runs Firecrawl v2 store sourcing + cheaper dupe search and persists them.
 */
export const sourcePin = internalAction({
  args: {
    pinId: v.id("pins"),
    userKey: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args
  ): Promise<{
    pinId: Id<"pins">;
    status: "ready" | "error";
    productCount: number;
    fromCache: boolean;
  }> => {
    const context = await ctx.runQuery(internal.pins.getPinForSourcing, {
      pinId: args.pinId,
    });
    if (!context) {
      return {
        pinId: args.pinId,
        status: "error",
        productCount: 0,
        fromCache: false,
      };
    }
    const { pin } = context;
    const userKey = args.userKey?.trim()?.slice(0, 160) || "guest:global_ceiling";

    await ctx.runMutation(internal.pins.setPinStatus, {
      pinId: args.pinId,
      sourcingStatus: "searching",
    });

    // Collision-free SHA-256 cache key covering query, label, category, and styleNotes.
    const cacheKey = buildSourcingCacheKey({
      searchQuery: pin.searchQuery,
      label: pin.label,
      category: pin.category,
      styleNotes: pin.styleNotes,
    });

    try {
      let payload: { matches: SourcedProduct[]; dupes: DupeProduct[] } | null =
        null;
      let fromCache = false;

      const cached = await ctx.runQuery(internal.cache.getScrapeCache, {
        cacheKey,
        now: Date.now(),
      });
      if (cached) {
        try {
          const parsed = JSON.parse(cached.resultsJson) as {
            matches?: SourcedProduct[];
            dupes?: DupeProduct[];
          };
          if (Array.isArray(parsed.matches) && Array.isArray(parsed.dupes)) {
            payload = { matches: parsed.matches, dupes: parsed.dupes };
            fromCache = true;
          }
        } catch {
          payload = null;
        }
      }

      // Only consume Firecrawl quota on cache misses, metered by actual HTTP calls made.
      // Enforce BOTH actor bucket AND global ceiling for non-signed-in keys so
      // rotating guest keys cannot bypass total spend limits on progressive sourcing.
      if (!payload) {
        const isGuestBucket =
          userKey.startsWith("guest") || userKey.startsWith("room:");
        try {
          await enforceRateLimit(ctx, userKey, "firecrawl_search", 1);
          if (isGuestBucket && userKey !== "guest:global_ceiling") {
            const ceilingRes = await ctx.runMutation(
              internal.rateLimits.consumeRateLimit,
              {
                userKey: "guest:global_ceiling",
                action: "firecrawl_search",
                limit: RATE_LIMITS.firecrawl_search.limit * 5,
                windowMs: RATE_LIMITS.firecrawl_search.windowMs,
                cost: 1,
              }
            );
            if (!ceilingRes.allowed) {
              throw new Error("Global Firecrawl rate limit reached.");
            }
          }
        } catch {
          await ctx.runMutation(internal.pins.setPinStatus, {
            pinId: args.pinId,
            sourcingStatus: "error",
          });
          return {
            pinId: args.pinId,
            status: "error",
            productCount: 0,
            fromCache: false,
          };
        }

        let actualCalls = 0;
        const onApiCall = () => {
          actualCalls += 1;
        };

        const matches = await sourceProductsForPin(pin.searchQuery, {
          limit: 4,
          scrapeTop: 2,
          maxResults: 6,
          onApiCall,
        });
        const primary = pickPrimaryMatch(matches);
        let dupes: DupeProduct[] = [];
        if (primary) {
          try {
            dupes = rankDupesBySavings(
              await findCheaperDupes(
                pin.label,
                primary.priceUsd,
                pin.styleNotes,
                { limit: 4, maxResults: 4, onApiCall }
              )
            );
          } catch {
            dupes = [];
          }
        }
        // Unconditionally record remaining actual API calls (never silently dropped).
        if (actualCalls > 1) {
          await ctx.runMutation(internal.rateLimits.recordRateLimitUsage, {
            userKey: userKey.slice(0, 200),
            action: "firecrawl_search",
            windowMs: RATE_LIMITS.firecrawl_search.windowMs,
            cost: actualCalls - 1,
          });
          if (isGuestBucket && userKey !== "guest:global_ceiling") {
            await ctx.runMutation(internal.rateLimits.recordRateLimitUsage, {
              userKey: "guest:global_ceiling",
              action: "firecrawl_search",
              windowMs: RATE_LIMITS.firecrawl_search.windowMs,
              cost: actualCalls - 1,
            });
          }
        }
        payload = { matches, dupes };
        await ctx.runMutation(internal.cache.setScrapeCache, {
          cacheKey,
          query: pin.searchQuery,
          resultsJson: JSON.stringify(payload),
          ttlMs: SOURCING_CACHE_TTL_MS,
        });
      }

      const products: ProductInsertPayload[] = [
        ...payload.matches.map((product) =>
          toInsertPayload(product, "match")
        ),
        ...payload.dupes.map((product) => toInsertPayload(product, "dupe")),
      ];

      if (products.length === 0) {
        await ctx.runMutation(internal.pins.setPinStatus, {
          pinId: args.pinId,
          sourcingStatus: "error",
        });
        return {
          pinId: args.pinId,
          status: "error",
          productCount: 0,
          fromCache,
        };
      }

      const stored = await ctx.runMutation(internal.pins.storeSourcedProducts, {
        pinId: args.pinId,
        roomId: pin.roomId,
        products,
      });

      if (stored.saved.length === 0) {
        return {
          pinId: args.pinId,
          status: "error",
          productCount: 0,
          fromCache,
        };
      }

      return {
        pinId: args.pinId,
        status: "ready",
        productCount: stored.saved.length,
        fromCache,
      };
    } catch {
      await ctx.runMutation(internal.pins.setPinStatus, {
        pinId: args.pinId,
        sourcingStatus: "error",
      });
      return {
        pinId: args.pinId,
        status: "error",
        productCount: 0,
        fromCache: false,
      };
    }
  },
});

/**
 * Verify a product listing live with Anchor Browser: checks live price and
 * stock, stores the live screenshot in Convex File Storage, and records the
 * browserVerifications row + products.verifiedAt.
 */
export const verifyProductLive = action({
  args: {
    productId: v.id("products"),
    guestKey: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args
  ): Promise<{
    status: "completed" | "no_signal" | "failed";
    verificationId?: Id<"browserVerifications">;
    productId: Id<"products">;
    livePriceUsd?: number;
    inStock?: boolean;
    screenshotUrl?: string;
    verifiedAt?: number;
    error?: string;
  }> => {
    const context: {
      product: Doc<"products">;
      pin: Doc<"pins">;
      room: Doc<"rooms">;
    } | null = await ctx.runQuery(internal.pins.getProductContext, {
      productId: args.productId,
    });
    if (!context) throw new Error("Product not found.");
    const { product, room } = context;

    const identity = await ctx.auth.getUserIdentity();
    await assertRoomAccess(ctx, room, identity?.subject, {
      allowDemoVerify: true,
      guestKey: args.guestKey,
    });

    // Throws before any Anchor Browser credits are spent when limited.
    await enforceActorAndGlobalRateLimit(
      ctx,
      identity?.subject,
      args.guestKey,
      "anchor_verify"
    );

    // Demo rooms stay strictly read-only on the server: run Anchor Browser live
    // and return ephemeral proof directly to this caller without mutating shared
    // demo products, browserVerifications, or Convex storage.
    if (room.isDemo) {
      try {
        const live = await verifyProductListing(product.productUrl);
        const hasLiveSignal =
          live.livePriceUsd !== undefined || live.inStock !== undefined;
        const runStatus: "completed" | "no_signal" = hasLiveSignal
          ? "completed"
          : "no_signal";
        const dataUrl = `data:${live.screenshotMimeType};base64,${live.screenshotBase64}`;
        return {
          status: runStatus,
          productId: args.productId,
          screenshotUrl: dataUrl,
          ...(hasLiveSignal ? { verifiedAt: live.checkedAt } : {}),
          ...(live.livePriceUsd !== undefined
            ? { livePriceUsd: live.livePriceUsd }
            : {}),
          ...(live.inStock !== undefined ? { inStock: live.inStock } : {}),
        };
      } catch (error) {
        return {
          status: "failed",
          productId: args.productId,
          error: errorMessage(error),
        };
      }
    }

    const verificationId: Id<"browserVerifications"> =
      await ctx.runMutation(internal.verifications.createBrowserVerification, {
        roomId: product.roomId,
        productId: args.productId,
        ...(identity?.subject
          ? { requestedByUserId: identity.subject }
          : {}),
        targetUrl: product.productUrl,
      });

    try {
      const live = await verifyProductListing(product.productUrl);
      const bytes = Buffer.from(live.screenshotBase64, "base64");
      const screenshotStorageId: Id<"_storage"> = await ctx.storage.store(
        new Blob([bytes], { type: live.screenshotMimeType })
      );
      const screenshotUrl =
        (await ctx.storage.getUrl(screenshotStorageId)) ?? undefined;

      const hasLiveSignal =
        live.livePriceUsd !== undefined || live.inStock !== undefined;
      const runStatus: "completed" | "no_signal" = hasLiveSignal
        ? "completed"
        : "no_signal";

      await ctx.runMutation(
        internal.verifications.completeBrowserVerification,
        {
          verificationId,
          status: runStatus,
          screenshotStorageId,
          ...(live.livePriceUsd !== undefined
            ? { livePriceUsd: live.livePriceUsd }
            : {}),
          ...(live.inStock !== undefined ? { inStock: live.inStock } : {}),
          ...(screenshotUrl ? { screenshotUrl } : {}),
        }
      );

      // Only badge the product as "Verified live" (and update price/stock)
      // when we extracted at least one real live price or stock signal.
      if (hasLiveSignal) {
        await ctx.runMutation(internal.pins.markProductVerified, {
          productId: args.productId,
          verifiedAt: live.checkedAt,
          ...(live.livePriceUsd !== undefined
            ? { livePriceUsd: live.livePriceUsd }
            : {}),
          ...(live.inStock !== undefined ? { inStock: live.inStock } : {}),
          ...(screenshotUrl ? { verifiedScreenshotUrl: screenshotUrl } : {}),
        });
      }

      const response: {
        status: "completed" | "no_signal";
        verificationId: Id<"browserVerifications">;
        productId: Id<"products">;
        livePriceUsd?: number;
        inStock?: boolean;
        screenshotUrl?: string;
        verifiedAt?: number;
      } = {
        status: runStatus,
        verificationId,
        productId: args.productId,
      };
      if (hasLiveSignal) {
        response.verifiedAt = live.checkedAt;
      }
      if (live.livePriceUsd !== undefined) {
        response.livePriceUsd = live.livePriceUsd;
      }
      if (live.inStock !== undefined) response.inStock = live.inStock;
      if (screenshotUrl) response.screenshotUrl = screenshotUrl;
      return response;
    } catch (error) {
      const message = errorMessage(error);
      await ctx.runMutation(internal.verifications.failBrowserVerification, {
        verificationId,
        errorMessage: message,
      });
      return {
        status: "failed",
        verificationId,
        productId: args.productId,
        error: message,
      };
    }
  },
});

/**
 * One-shot full pipeline using the Mastra workflow (vision -> sourcing ->
 * dupe ranking -> budget optimization -> optional Anchor verification).
 * Persists pins, products and verification results to Convex.
 */
export const runMastraSourcing = action({
  args: {
    roomId: v.id("rooms"),
    imageBase64: v.optional(v.string()),
    mimeType: v.optional(v.string()),
    maxPins: v.optional(v.number()),
    budgetLimitUsd: v.optional(v.number()),
    verifyLive: v.optional(v.boolean()),
    guestKey: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args
  ): Promise<{
    roomId: Id<"rooms">;
    roomStyleSummary: string;
    isEmptyRoom: boolean;
    pinIds: Id<"pins">[];
    totalUsd: number;
    withinBudget?: boolean;
    verifiedCount: number;
    usedPriceFallbackCount: number;
    fallbackBreakdown: FallbackBreakdown;
  }> => {
    const room = await ctx.runQuery(internal.rooms.getRoomForScan, {
      roomId: args.roomId,
    });
    if (!room) throw new Error("Room not found.");

    const identity = await ctx.auth.getUserIdentity();
    await assertRoomAccess(ctx, room, identity?.subject, {
      destructive: true,
      guestKey: args.guestKey,
    });

    const requestedPins = Math.floor(args.maxPins ?? 4);
    const maxPins = Math.min(
      MAX_WORKFLOW_PINS,
      Math.max(1, Number.isFinite(requestedPins) ? requestedPins : 4)
    );

    // Pre-check 1 vision scan and 1 Firecrawl unit; additional actual Firecrawl
    // calls (after 24h scrapeCache hits) are recorded unconditionally below.
    const actorKey = await enforceActorAndGlobalRateLimit(
      ctx,
      identity?.subject,
      args.guestKey,
      "vision_scan"
    );
    await enforceActorAndGlobalRateLimit(
      ctx,
      identity?.subject,
      args.guestKey,
      "firecrawl_search",
      1
    );
    if (args.verifyLive) {
      await enforceActorAndGlobalRateLimit(
        ctx,
        identity?.subject,
        args.guestKey,
        "anchor_verify"
      );
    }

    await ctx.runMutation(internal.rooms.setRoomScanState, {
      roomId: args.roomId,
      scanStatus: "scanning",
    });

    let actualFirecrawlCalls = 0;
    try {
      const image = await resolveRoomImage(
        ctx,
        room,
        args.imageBase64,
        args.mimeType
      );
      const output: SourcingWorkflowOutput = await runBarongSourcingWorkflow(
        {
          imageBase64: image.base64,
          mimeType: image.mimeType,
          maxPins,
          ...(args.budgetLimitUsd !== undefined
            ? { budgetLimitUsd: args.budgetLimitUsd }
            : {}),
          ...(args.verifyLive !== undefined
            ? { verifyLive: args.verifyLive }
            : {}),
        },
        {
          onFirecrawlCall: () => {
            actualFirecrawlCalls += 1;
          },
          cacheLookup: async (item) => {
            const cacheKey = buildSourcingCacheKey({
              searchQuery: item.searchQuery,
              label: item.label,
              category: item.category,
              styleNotes: item.styleNotes,
            });
            const cached = await ctx.runQuery(internal.cache.getScrapeCache, {
              cacheKey,
              now: Date.now(),
            });
            if (!cached) return null;
            try {
              const parsed = JSON.parse(cached.resultsJson) as {
                matches?: SourcedProduct[];
                dupes?: DupeProduct[];
              };
              if (Array.isArray(parsed.matches) && Array.isArray(parsed.dupes)) {
                return { matches: parsed.matches, dupes: parsed.dupes };
              }
            } catch {
              return null;
            }
            return null;
          },
          cacheStore: async (item, payload) => {
            const cacheKey = buildSourcingCacheKey({
              searchQuery: item.searchQuery,
              label: item.label,
              category: item.category,
              styleNotes: item.styleNotes,
            });
            await ctx.runMutation(internal.cache.setScrapeCache, {
              cacheKey,
              query: item.searchQuery,
              resultsJson: JSON.stringify(payload),
              ttlMs: SOURCING_CACHE_TTL_MS,
            });
          },
        }
      );

      // Record remaining actual Firecrawl calls beyond the 1 pre-checked unit.
      if (actualFirecrawlCalls > 1) {
        await ctx.runMutation(internal.rateLimits.recordRateLimitUsage, {
          userKey: actorKey.slice(0, 200),
          action: "firecrawl_search",
          windowMs: RATE_LIMITS.firecrawl_search.windowMs,
          cost: actualFirecrawlCalls - 1,
        });
        if (!identity?.subject && actorKey !== "guest:global_ceiling") {
          await ctx.runMutation(internal.rateLimits.recordRateLimitUsage, {
            userKey: "guest:global_ceiling",
            action: "firecrawl_search",
            windowMs: RATE_LIMITS.firecrawl_search.windowMs,
            cost: actualFirecrawlCalls - 1,
          });
        }
      }

      const pinPayload = output.pins.map((pin) => ({
        label: pin.item.label,
        category: pin.item.category,
        ...(pin.item.styleNotes
          ? { styleNotes: pin.item.styleNotes }
          : {}),
        xPercent: pin.item.xPercent,
        yPercent: pin.item.yPercent,
        searchQuery: pin.item.searchQuery,
      }));
      const pinIds: Id<"pins">[] = await ctx.runMutation(
        internal.pins.applyScanResult,
        {
          roomId: args.roomId,
          pins: pinPayload,
          ...(output.roomStyleSummary
            ? { roomStyleSummary: output.roomStyleSummary }
            : {}),
        }
      );

      const savedByVariantKey = new Map<string, Id<"products">>();
      let persistedTotalUsd = 0;
      let usedPriceFallbackCount = 0;
      const fallbackBreakdown: FallbackBreakdown = {
        priceMismatch: 0,
        kindMismatch: 0,
        urlNotFound: 0,
      };
      for (let index = 0; index < output.pins.length; index += 1) {
        const pinId = pinIds[index];
        const pin = output.pins[index];
        if (!pinId || !pin) continue;
        const products: ProductInsertPayload[] = [
          ...pin.matches.map((product) => toInsertPayload(product, "match")),
          ...pin.dupes.map((product) => toInsertPayload(product, "dupe")),
        ];
        if (products.length === 0) {
          await ctx.runMutation(internal.pins.setPinStatus, {
            pinId,
            sourcingStatus: "error",
          });
          continue;
        }
        const stored: {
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
        } = await ctx.runMutation(internal.pins.storeSourcedProducts, {
          pinId,
          roomId: args.roomId,
          replaceAll: true,
          ...(pin.recommended && pin.recommendedKind
            ? {
                recommendedProductUrl: pin.recommended.productUrl,
                recommendedProductKey: {
                  kind: pin.recommendedKind,
                  productUrl: pin.recommended.productUrl,
                  priceUsd: pin.recommended.priceUsd,
                },
              }
            : {}),
          products,
        });
        persistedTotalUsd += stored.selectedPriceUsd;
        if (stored.usedPriceFallback) {
          usedPriceFallbackCount += 1;
        }
        if (stored.fallbackReason === "price_mismatch") {
          fallbackBreakdown.priceMismatch += 1;
        } else if (stored.fallbackReason === "kind_mismatch") {
          fallbackBreakdown.kindMismatch += 1;
        } else if (stored.fallbackReason === "url_not_found") {
          fallbackBreakdown.urlNotFound += 1;
        }
        for (const entry of stored.saved) {
          savedByVariantKey.set(
            productVariantKey(entry.kind, entry.productUrl, entry.priceUsd),
            entry.productId
          );
        }
      }

      let verifiedCount = 0;
      for (const verified of output.verified ?? []) {
        const productId = savedByVariantKey.get(verified.variantKey);
        if (!productId) continue;
        try {
          const bytes = Buffer.from(verified.screenshotBase64, "base64");
          const screenshotStorageId: Id<"_storage"> = await ctx.storage.store(
            new Blob([bytes], { type: verified.screenshotMimeType })
          );
          const screenshotUrl =
            (await ctx.storage.getUrl(screenshotStorageId)) ?? undefined;
          const verificationId: Id<"browserVerifications"> =
            await ctx.runMutation(
              internal.verifications.createBrowserVerification,
              {
                roomId: args.roomId,
                productId,
                targetUrl: verified.productUrl,
                ...(identity?.subject
                  ? { requestedByUserId: identity.subject }
                  : {}),
              }
            );
          const hasLiveSignal =
            verified.livePriceUsd !== undefined ||
            verified.inStock !== undefined;
          await ctx.runMutation(
            internal.verifications.completeBrowserVerification,
            {
              verificationId,
              status: hasLiveSignal ? "completed" : "no_signal",
              screenshotStorageId,
              ...(verified.livePriceUsd !== undefined
                ? { livePriceUsd: verified.livePriceUsd }
                : {}),
              ...(verified.inStock !== undefined
                ? { inStock: verified.inStock }
                : {}),
              ...(screenshotUrl ? { screenshotUrl } : {}),
            }
          );
          if (hasLiveSignal) {
            await ctx.runMutation(internal.pins.markProductVerified, {
              productId,
              verifiedAt: verified.checkedAt,
              ...(verified.livePriceUsd !== undefined
                ? { livePriceUsd: verified.livePriceUsd }
                : {}),
              ...(verified.inStock !== undefined
                ? { inStock: verified.inStock }
                : {}),
              ...(screenshotUrl
                ? { verifiedScreenshotUrl: screenshotUrl }
                : {}),
            });
            verifiedCount += 1;
          }
        } catch {
          // Best-effort verification persistence.
        }
      }

      const roundedTotalUsd = Math.round(persistedTotalUsd * 100) / 100;
      const summary: {
        roomId: Id<"rooms">;
        roomStyleSummary: string;
        isEmptyRoom: boolean;
        pinIds: Id<"pins">[];
        totalUsd: number;
        withinBudget?: boolean;
        verifiedCount: number;
        usedPriceFallbackCount: number;
        fallbackBreakdown: FallbackBreakdown;
      } = {
        roomId: args.roomId,
        roomStyleSummary: output.roomStyleSummary,
        isEmptyRoom: output.isEmptyRoom,
        pinIds,
        totalUsd: roundedTotalUsd,
        verifiedCount,
        usedPriceFallbackCount,
        fallbackBreakdown,
      };
      if (args.budgetLimitUsd !== undefined) {
        summary.withinBudget = roundedTotalUsd <= args.budgetLimitUsd;
      }
      return summary;
    } catch (error) {
      await ctx.runMutation(internal.rooms.setRoomScanState, {
        roomId: args.roomId,
        scanStatus: "error",
        scanError: errorMessage(error),
      });
      throw error;
    }
  },
});

/**
 * Pin-scoped sourcing action triggered by "Find alternatives" on a single pin.
 * Refreshes store matches and affordable alternatives ONLY for the chosen pin
 * without rescanning or duplicating pins across the room.
 */
export const sourceAlternativesForPin = action({
  args: {
    pinId: v.id("pins"),
    guestKey: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args
  ): Promise<{
    pinId: Id<"pins">;
    status: "ready" | "error";
    productCount: number;
    fromCache: boolean;
  }> => {
    const context = await ctx.runQuery(internal.pins.getPinForSourcing, {
      pinId: args.pinId,
    });
    if (!context) throw new Error("Pin not found.");

    const identity = await ctx.auth.getUserIdentity();
    await assertRoomAccess(ctx, context.room, identity?.subject, {
      destructive: true,
      guestKey: args.guestKey,
    });
    const userKey = actorRateLimitKey(identity?.subject, args.guestKey);

    return await ctx.runAction(internal.actions.sourcePin, {
      pinId: args.pinId,
      userKey,
    });
  },
});
