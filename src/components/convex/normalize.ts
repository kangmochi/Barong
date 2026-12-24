import type { Id } from "@convex/_generated/dataModel";
import type {
  PinWithProducts,
  ProductDoc,
  RoomDetail,
  RoomDoc,
} from "./functions";

/**
 * Defensive normalizers for Convex payloads.
 *
 * Hermes owns the backend modules, so the frontend validates whatever comes
 * back over the wire before it reaches components. Anything malformed is
 * dropped or defaulted instead of crashing the workspace.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asBoolean(value: unknown, fallback = false): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

const ROOM_MODES = new Set(["sourcing", "staging"]);
const SCAN_STATUSES = new Set(["idle", "scanning", "ready", "error"]);
const SOURCING_STATUSES = new Set(["pending", "searching", "ready", "error"]);
const PRODUCT_KINDS = new Set(["match", "dupe"]);
const PRODUCT_TIERS = new Set(["budget", "balanced", "designer"]);
const SOURCE_PROVIDERS = new Set(["firecrawl", "anchorbrowser", "demo_seed"]);

export function normalizeRoom(raw: unknown): RoomDoc | null {
  if (!isRecord(raw)) return null;
  const mode = asString(raw.mode);
  const scanStatus = asString(raw.scanStatus);
  return {
    _id: asString(raw._id) as Id<"rooms">,
    _creationTime: asNumber(raw._creationTime),
    slug: asString(raw.slug),
    title: asString(raw.title, "Untitled room"),
    mode: (ROOM_MODES.has(mode) ? mode : "sourcing") as RoomDoc["mode"],
    isDemo: asBoolean(raw.isDemo),
    isPublic: asBoolean(raw.isPublic),
    ownerId: typeof raw.ownerId === "string" ? raw.ownerId : undefined,
    ownerName: typeof raw.ownerName === "string" ? raw.ownerName : undefined,
    collaboratorIds: asStringArray(raw.collaboratorIds),
    imageStorageId:
      typeof raw.imageStorageId === "string"
        ? (raw.imageStorageId as Id<"_storage">)
        : undefined,
    imageUrl: asString(raw.imageUrl),
    roomStyleSummary:
      typeof raw.roomStyleSummary === "string" ? raw.roomStyleSummary : undefined,
    scanStatus: (SCAN_STATUSES.has(scanStatus) ? scanStatus : "idle") as RoomDoc["scanStatus"],
    scanError: typeof raw.scanError === "string" ? raw.scanError : undefined,
    currency: asString(raw.currency, "USD"),
    budgetLimitUsd:
      typeof raw.budgetLimitUsd === "number" ? raw.budgetLimitUsd : undefined,
    createdAt: asNumber(raw.createdAt),
    updatedAt: asNumber(raw.updatedAt),
  };
}

export function normalizeProduct(raw: unknown): ProductDoc | null {
  if (!isRecord(raw)) return null;
  const kind = asString(raw.kind);
  const tier = asString(raw.tier);
  const sourceProvider = asString(raw.sourceProvider);
  return {
    _id: asString(raw._id) as Id<"products">,
    _creationTime: asNumber(raw._creationTime),
    pinId: asString(raw.pinId) as Id<"pins">,
    roomId: asString(raw.roomId) as Id<"rooms">,
    kind: (PRODUCT_KINDS.has(kind) ? kind : "match") as ProductDoc["kind"],
    tier: (PRODUCT_TIERS.has(tier) ? tier : "balanced") as ProductDoc["tier"],
    title: asString(raw.title, "Untitled product"),
    storeName: asString(raw.storeName, "Unknown store"),
    productUrl: asString(raw.productUrl),
    imageUrl: typeof raw.imageUrl === "string" ? raw.imageUrl : undefined,
    priceUsd: asNumber(raw.priceUsd),
    originalPriceText:
      typeof raw.originalPriceText === "string" ? raw.originalPriceText : undefined,
    inStock: typeof raw.inStock === "boolean" ? raw.inStock : undefined,
    rentFriendly: typeof raw.rentFriendly === "boolean" ? raw.rentFriendly : undefined,
    dimensions: typeof raw.dimensions === "string" ? raw.dimensions : undefined,
    savingsPercent:
      typeof raw.savingsPercent === "number" ? raw.savingsPercent : undefined,
    sourceProvider: (SOURCE_PROVIDERS.has(sourceProvider)
      ? sourceProvider
      : "demo_seed") as ProductDoc["sourceProvider"],
    verifiedAt: typeof raw.verifiedAt === "number" ? raw.verifiedAt : undefined,
    verifiedScreenshotUrl:
      typeof raw.verifiedScreenshotUrl === "string"
        ? raw.verifiedScreenshotUrl
        : undefined,
    createdAt: asNumber(raw.createdAt),
  };
}

export function normalizePin(raw: unknown): PinWithProducts | null {
  if (!isRecord(raw)) return null;
  const sourcingStatus = asString(raw.sourcingStatus);
  const productsRaw = Array.isArray(raw.products) ? raw.products : [];
  const products = productsRaw
    .map((p) => normalizeProduct(p))
    .filter((p): p is ProductDoc => p !== null);
  return {
    _id: asString(raw._id) as Id<"pins">,
    _creationTime: asNumber(raw._creationTime),
    roomId: asString(raw.roomId) as Id<"rooms">,
    pinNumber: asNumber(raw.pinNumber),
    label: asString(raw.label, "Untitled piece"),
    category: asString(raw.category, "other"),
    styleNotes: typeof raw.styleNotes === "string" ? raw.styleNotes : undefined,
    xPercent: asNumber(raw.xPercent, 50),
    yPercent: asNumber(raw.yPercent, 50),
    searchQuery: asString(raw.searchQuery),
    sourcingStatus: (SOURCING_STATUSES.has(sourcingStatus)
      ? sourcingStatus
      : "pending") as PinWithProducts["sourcingStatus"],
    selectedProductId:
      typeof raw.selectedProductId === "string"
        ? (raw.selectedProductId as Id<"products">)
        : undefined,
    createdAt: asNumber(raw.createdAt),
    products,
  };
}

export function normalizeRoomDetail(raw: unknown): RoomDetail | null {
  if (!isRecord(raw)) return null;

  // Preferred shape: { room, pins: [...with products] }
  if (isRecord(raw.room)) {
    const room = normalizeRoom(raw.room);
    if (!room) return null;
    const pinsRaw = Array.isArray(raw.pins) ? raw.pins : [];
    const pins = pinsRaw
      .map((p) => normalizePin(p))
      .filter((p): p is PinWithProducts => p !== null)
      .sort((a, b) => a.pinNumber - b.pinNumber);
    return { room, pins };
  }

  // Tolerated shape: a bare room document (pins queried separately later).
  const room = normalizeRoom(raw);
  if (!room || !room.slug) return null;
  return { room, pins: [] };
}

export function normalizeRoomList(raw: unknown): RoomDoc[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((r) => normalizeRoom(r))
    .filter((r): r is RoomDoc => r !== null && r.slug.length > 0);
}
