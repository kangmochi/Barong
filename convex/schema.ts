import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * BARONG — Single Source of Truth Convex Schema
 * Stack: Convex + Firecrawl + Anchor Browser + WorkOS + Sentry + Mastra + Mistral Vision
 */
export default defineSchema({
  // 1. Rooms (uploaded by users or seeded Demo Rooms)
  rooms: defineTable({
    slug: v.string(),
    title: v.string(),
    mode: v.union(v.literal("sourcing"), v.literal("staging")),
    isDemo: v.boolean(),
    isPublic: v.boolean(),
    ownerId: v.optional(v.string()), // WorkOS user ID (undefined for guest/demo)
    ownerName: v.optional(v.string()),
    guestOwnerKey: v.optional(v.string()), // Per-browser owner token for guest-created rooms
    collaboratorIds: v.array(v.string()),
    imageStorageId: v.optional(v.id("_storage")),
    imageUrl: v.string(),
    roomStyleSummary: v.optional(v.string()),
    scanStatus: v.union(
      v.literal("idle"),
      v.literal("scanning"),
      v.literal("ready"),
      v.literal("error")
    ),
    scanError: v.optional(v.string()),
    currency: v.string(), // "USD" | "IDR" | "EUR" | etc.
    budgetLimitUsd: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_slug", ["slug"])
    .index("by_owner", ["ownerId"])
    .index("by_demo", ["isDemo"])
    .index("by_image_storage", ["imageStorageId"]),

  // 2. Furniture Pins detected by Mistral Vision or placed by user in Virtual Staging
  pins: defineTable({
    roomId: v.id("rooms"),
    pinNumber: v.number(), // 1, 2, 3...
    label: v.string(),
    category: v.string(), // "sofa" | "table" | "lighting" | "decor" | "rug" | "storage" | "other"
    styleNotes: v.optional(v.string()),
    xPercent: v.number(),
    yPercent: v.number(),
    searchQuery: v.string(),
    sourcingStatus: v.union(
      v.literal("pending"),
      v.literal("searching"),
      v.literal("ready"),
      v.literal("error")
    ),
    selectedProductId: v.optional(v.id("products")),
    createdAt: v.number(),
  })
    .index("by_room", ["roomId"])
    .index("by_room_number", ["roomId", "pinNumber"]),

  // 3. Real Store Products & Cheaper Dupes sourced via Firecrawl + Mastra
  products: defineTable({
    pinId: v.id("pins"),
    roomId: v.id("rooms"),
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
    // Optional Anchor Browser live verification metadata
    verifiedAt: v.optional(v.number()),
    verifiedScreenshotUrl: v.optional(v.string()),
    voteCount: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_pin", ["pinId"])
    .index("by_room", ["roomId"]),

  // 4. Anchor Browser Live Verification Jobs (stock, live price & page screenshot)
  browserVerifications: defineTable({
    roomId: v.id("rooms"),
    productId: v.id("products"),
    requestedByUserId: v.optional(v.string()),
    targetUrl: v.string(),
    status: v.union(
      v.literal("queued"),
      v.literal("running"),
      v.literal("completed"),
      v.literal("no_signal"),
      v.literal("failed")
    ),
    livePriceUsd: v.optional(v.number()),
    inStock: v.optional(v.boolean()),
    screenshotStorageId: v.optional(v.id("_storage")),
    screenshotUrl: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_room", ["roomId"])
    .index("by_product", ["productId"]),

  // 5. Collaborative Votes on Dupes / Products (Realtime Convex)
  votes: defineTable({
    roomId: v.id("rooms"),
    productId: v.id("products"),
    voterKey: v.string(),
    voterName: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_room", ["roomId"])
    .index("by_product", ["productId"])
    .index("by_product_voter", ["productId", "voterKey"])
    .index("by_room_voter", ["roomId", "voterKey"]),

  // 6. Firecrawl Scrape/Search Cache (saves credits & speeds up repeat queries)
  scrapeCache: defineTable({
    cacheKey: v.string(),
    query: v.string(),
    resultsJson: v.string(),
    expiresAt: v.number(),
    createdAt: v.number(),
  }).index("by_key", ["cacheKey"]),

  // 7. Per-User Rate Limits (protects Firecrawl, Mistral, Storage, & Anchor Browser credits)
  rateLimits: defineTable({
    userKey: v.string(),
    action: v.union(
      v.literal("vision_scan"),
      v.literal("firecrawl_search"),
      v.literal("anchor_verify"),
      v.literal("upload_url"),
      v.literal("create_room"),
      v.literal("vote"),
      v.literal("pin_write"),
      v.literal("guest_session")
    ),
    windowStart: v.number(),
    count: v.number(),
  }).index("by_user_action", ["userKey", "action"]),

  // 8. Server-minted Upload Ownership Sessions (cryptographically bound to storageId via HTTP upload)
  uploadSessions: defineTable({
    ownerSubject: v.optional(v.string()),
    guestOwnerKey: v.optional(v.string()),
    consumed: v.boolean(),
    storageId: v.optional(v.id("_storage")),
    roomId: v.optional(v.id("rooms")),
    retryCount: v.optional(v.number()),
    lastCleanupAttemptAt: v.optional(v.number()),
    cleanupState: v.optional(
      v.union(v.literal("active"), v.literal("dead_letter"))
    ),
    nextCleanupAt: v.optional(v.number()),
    lastCleanupError: v.optional(v.string()),
    expiresAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_storage", ["storageId"])
    .index("by_expires", ["expiresAt"])
    .index("by_cleanup_queue", ["cleanupState", "nextCleanupAt"]),

  // 9. Server-minted Guest Sessions (IP-throttled via POST /guest-session)
  guestSessions: defineTable({
    token: v.string(),
    ipHash: v.string(),
    createdAt: v.number(),
    expiresAt: v.number(),
  })
    .index("by_token", ["token"])
    .index("by_expires", ["expiresAt"]),

  // 10. Durable Resumable Maintenance Checkpoints & Leases (RC-07 voteCount reconciliation)
  reconciliationCheckpoints: defineTable({
    jobKey: v.string(),
    runId: v.string(),
    status: v.union(v.literal("in_progress"), v.literal("completed")),
    cursor: v.optional(v.string()),
    inProgressProductId: v.optional(v.id("products")),
    inProgressVoteCursor: v.optional(v.string()),
    inProgressVoteCount: v.optional(v.number()),
    remainingProductIds: v.optional(v.array(v.id("products"))),
    productPagesDone: v.boolean(),
    productsScannedInRun: v.number(),
    productsUpdatedInRun: v.number(),
    driftedCountInRun: v.number(),
    leaseOwner: v.optional(v.string()),
    leaseExpiresAt: v.optional(v.number()),
    startedAt: v.number(),
    updatedAt: v.number(),
    completedAt: v.optional(v.number()),
  }).index("by_job_key", ["jobKey"]),
});
