import type { Id } from "@convex/_generated/dataModel";
import type { PinWithProducts, ProductDoc, RoomDetail, RoomDoc } from "./functions";

/**
 * Local demo fixtures mirroring the `convex/seed.ts` contract owned by Hermes
 * (see docs/HANDOFF_HERMES.md §2.B.4). They keep the frontend fully demoable
 * when no Convex deployment is reachable, and are clearly badged as
 * "Preview data" in the UI. Once the live backend answers, fixtures are
 * ignored entirely.
 */

const CREATED = 1735689600000; // 2025-01-01T00:00:00.000Z

function room(partial: Omit<RoomDoc, "_creationTime" | "createdAt" | "updatedAt" | "collaboratorIds" | "isDemo" | "isPublic" | "scanStatus"> & Partial<RoomDoc>): RoomDoc {
  return {
    _creationTime: CREATED,
    collaboratorIds: [],
    isDemo: true,
    isPublic: true,
    scanStatus: "ready",
    createdAt: CREATED,
    updatedAt: CREATED,
    ...partial,
  };
}

function product(partial: Omit<ProductDoc, "_creationTime" | "createdAt" | "sourceProvider"> & Partial<ProductDoc>): ProductDoc {
  return {
    _creationTime: CREATED,
    createdAt: CREATED,
    sourceProvider: "demo_seed",
    ...partial,
  };
}

const BALE_ROOM_ID = "demo-room-bale-bali" as Id<"rooms">;
const JOGLO_ROOM_ID = "demo-room-joglo" as Id<"rooms">;
const STUDIO_ROOM_ID = "demo-room-empty-studio" as Id<"rooms">;

const balePin1 = "demo-pin-bale-1" as Id<"pins">;
const balePin2 = "demo-pin-bale-2" as Id<"pins">;
const balePin3 = "demo-pin-bale-3" as Id<"pins">;
const jogloPin1 = "demo-pin-joglo-1" as Id<"pins">;
const jogloPin2 = "demo-pin-joglo-2" as Id<"pins">;
const jogloPin3 = "demo-pin-joglo-3" as Id<"pins">;

export const DEMO_ROOMS: RoomDoc[] = [
  room({
    _id: BALE_ROOM_ID,
    slug: "bale-bali-living-pavilion",
    title: "Bale Bali Living Pavilion",
    mode: "sourcing",
    imageUrl: "/images/hero-bale-bali.jpg",
    roomStyleSummary:
      "Warm Balinese open-air pavilion: woven rattan lighting, carved teak daybed and solid teak tables against lime-washed walls.",
    currency: "USD",
    budgetLimitUsd: 2500,
  }),
  room({
    _id: JOGLO_ROOM_ID,
    slug: "joglo-jawa-pendopo",
    title: "Joglo Jawa Pendopo",
    mode: "sourcing",
    imageUrl: "/images/demo-joglo.jpg",
    roomStyleSummary:
      "Javanese pendopo living room with hammered brass lighting, batik linen sofa and antique carved teak tables.",
    currency: "IDR",
    budgetLimitUsd: 1800,
  }),
  room({
    _id: STUDIO_ROOM_ID,
    slug: "empty-studio-room",
    title: "Empty Studio Room",
    mode: "staging",
    imageUrl: "/images/demo-empty-room.jpg",
    roomStyleSummary: "Empty studio canvas ready for virtual staging.",
    currency: "USD",
    scanStatus: "idle",
  }),
];

const BALE_PINS: PinWithProducts[] = [
  {
    _id: balePin1,
    _creationTime: CREATED,
    roomId: BALE_ROOM_ID,
    pinNumber: 1,
    label: "Woven Rattan Pendant Lamp",
    category: "lighting",
    styleNotes: "Hand-woven rattan dome, warm diffuse light.",
    xPercent: 63,
    yPercent: 22,
    searchQuery: "woven rattan pendant lamp",
    sourcingStatus: "ready",
    selectedProductId: "demo-prod-bale-1-match" as Id<"products">,
    createdAt: CREATED,
    products: [
      product({
        _id: "demo-prod-bale-1-match" as Id<"products">,
        pinId: balePin1,
        roomId: BALE_ROOM_ID,
        kind: "match",
        tier: "balanced",
        title: "VINDKAST Pendant Lamp, woven rattan",
        storeName: "IKEA",
        productUrl: "https://www.ikea.com/us/en/p/vindkast-pendant-lamp-rattan-70408115/",
        priceUsd: 49.99,
        inStock: true,
        rentFriendly: true,
        dimensions: "Ø 16 in",
      }),
      product({
        _id: "demo-prod-bale-1-designer" as Id<"products">,
        pinId: balePin1,
        roomId: BALE_ROOM_ID,
        kind: "match",
        tier: "designer",
        title: "Handwoven Rattan Dome Pendant",
        storeName: "West Elm",
        productUrl: "https://www.westelm.com/products/hub-pendant-h456/",
        priceUsd: 189,
        originalPriceText: "$229",
        inStock: true,
        dimensions: "Ø 20 in",
        verifiedAt: CREATED + 86400000,
      }),
      product({
        _id: "demo-prod-bale-1-dupe" as Id<"products">,
        pinId: balePin1,
        roomId: BALE_ROOM_ID,
        kind: "dupe",
        tier: "budget",
        title: "Rattan-Look Paper Pendant Light",
        storeName: "Target (Threshold)",
        productUrl: "https://www.target.com/p/rattan-pendant-light-threshold/-/A-88223344",
        priceUsd: 24.99,
        inStock: true,
        rentFriendly: true,
        savingsPercent: 50,
      }),
    ],
  },
  {
    _id: balePin2,
    _creationTime: CREATED,
    roomId: BALE_ROOM_ID,
    pinNumber: 2,
    label: "Carved Teak Daybed",
    category: "bed",
    styleNotes: "Low carved teak frame with linen cushions.",
    xPercent: 28,
    yPercent: 60,
    searchQuery: "carved teak daybed",
    sourcingStatus: "ready",
    selectedProductId: "demo-prod-bale-2-match" as Id<"products">,
    createdAt: CREATED,
    products: [
      product({
        _id: "demo-prod-bale-2-match" as Id<"products">,
        pinId: balePin2,
        roomId: BALE_ROOM_ID,
        kind: "match",
        tier: "balanced",
        title: "Carved Teak Daybed with Linen Cushions",
        storeName: "Java Teak Co.",
        productUrl: "https://javateakco.example.com/products/carved-teak-daybed",
        priceUsd: 1299,
        inStock: true,
        dimensions: "78 × 35 × 30 in",
      }),
      product({
        _id: "demo-prod-bale-2-designer" as Id<"products">,
        pinId: balePin2,
        roomId: BALE_ROOM_ID,
        kind: "match",
        tier: "designer",
        title: "Balinese Carved Canopy Daybed",
        storeName: "Bali Boho",
        productUrl: "https://baliboho.example.com/products/canopy-daybed",
        priceUsd: 2499,
        originalPriceText: "$2,999",
        inStock: false,
        dimensions: "84 × 40 × 72 in",
      }),
      product({
        _id: "demo-prod-bale-2-dupe" as Id<"products">,
        pinId: balePin2,
        roomId: BALE_ROOM_ID,
        kind: "dupe",
        tier: "budget",
        title: "Linen-Covered Wooden Daybed",
        storeName: "IKEA",
        productUrl: "https://www.ikea.com/us/en/p/ektorp-daybed-00442217/",
        priceUsd: 399,
        inStock: true,
        rentFriendly: true,
        savingsPercent: 69,
      }),
    ],
  },
  {
    _id: balePin3,
    _creationTime: CREATED,
    roomId: BALE_ROOM_ID,
    pinNumber: 3,
    label: "Solid Teak Coffee Table",
    category: "table",
    styleNotes: "Chunky solid teak slab on carved legs.",
    xPercent: 55,
    yPercent: 80,
    searchQuery: "solid teak coffee table",
    sourcingStatus: "ready",
    createdAt: CREATED,
    products: [
      product({
        _id: "demo-prod-bale-3-match" as Id<"products">,
        pinId: balePin3,
        roomId: BALE_ROOM_ID,
        kind: "match",
        tier: "balanced",
        title: "Solid Teak Coffee Table",
        storeName: "Article",
        productUrl: "https://www.article.com/furniture/teak-coffee-table",
        priceUsd: 599,
        inStock: true,
        dimensions: "47 × 24 × 17 in",
      }),
      product({
        _id: "demo-prod-bale-3-dupe" as Id<"products">,
        pinId: balePin3,
        roomId: BALE_ROOM_ID,
        kind: "dupe",
        tier: "budget",
        title: "Teak-Veneer Coffee Table",
        storeName: "Target (Studio McGee)",
        productUrl: "https://www.target.com/p/teak-coffee-table-studio-mcgee/-/A-55667788",
        priceUsd: 149,
        inStock: true,
        rentFriendly: true,
        savingsPercent: 75,
      }),
    ],
  },
];

const JOGLO_PINS: PinWithProducts[] = [
  {
    _id: jogloPin1,
    _creationTime: CREATED,
    roomId: JOGLO_ROOM_ID,
    pinNumber: 1,
    label: "Hammered Brass Pendant",
    category: "lighting",
    xPercent: 50,
    yPercent: 18,
    searchQuery: "hammered brass pendant light",
    sourcingStatus: "ready",
    createdAt: CREATED,
    products: [
      product({
        _id: "demo-prod-joglo-1-match" as Id<"products">,
        pinId: jogloPin1,
        roomId: JOGLO_ROOM_ID,
        kind: "match",
        tier: "balanced",
        title: "Hammered Brass Dome Pendant",
        storeName: "Wayfair",
        productUrl: "https://www.wayfair.com/lighting/pdp/hammered-brass-pendant-1144.html",
        priceUsd: 129,
        inStock: true,
      }),
      product({
        _id: "demo-prod-joglo-1-dupe" as Id<"products">,
        pinId: jogloPin1,
        roomId: JOGLO_ROOM_ID,
        kind: "dupe",
        tier: "budget",
        title: "Brass-Finish Metal Pendant",
        storeName: "IKEA",
        productUrl: "https://www.ikea.com/us/en/p/heat-pendant-lamp-brass-80388234/",
        priceUsd: 39.99,
        inStock: true,
        rentFriendly: true,
        savingsPercent: 69,
      }),
    ],
  },
  {
    _id: jogloPin2,
    _creationTime: CREATED,
    roomId: JOGLO_ROOM_ID,
    pinNumber: 2,
    label: "Linen Batik Sofa",
    category: "sofa",
    xPercent: 38,
    yPercent: 62,
    searchQuery: "linen batik print sofa",
    sourcingStatus: "ready",
    createdAt: CREATED,
    products: [
      product({
        _id: "demo-prod-joglo-2-match" as Id<"products">,
        pinId: jogloPin2,
        roomId: JOGLO_ROOM_ID,
        kind: "match",
        tier: "designer",
        title: "Batik Linen Three-Seat Sofa",
        storeName: "Bali Boho",
        productUrl: "https://baliboho.example.com/products/batik-linen-sofa",
        priceUsd: 1899,
        inStock: true,
        dimensions: "86 × 35 × 31 in",
      }),
      product({
        _id: "demo-prod-joglo-2-dupe" as Id<"products">,
        pinId: jogloPin2,
        roomId: JOGLO_ROOM_ID,
        kind: "dupe",
        tier: "budget",
        title: "Linen-Blend Sofa with Throw Pillows",
        storeName: "Target (Project 62)",
        productUrl: "https://www.target.com/p/linen-sofa-project-62/-/A-99001122",
        priceUsd: 699,
        inStock: true,
        savingsPercent: 63,
      }),
    ],
  },
  {
    _id: jogloPin3,
    _creationTime: CREATED,
    roomId: JOGLO_ROOM_ID,
    pinNumber: 3,
    label: "Antique Carved Teak Table",
    category: "table",
    xPercent: 62,
    yPercent: 78,
    searchQuery: "antique carved teak side table",
    sourcingStatus: "ready",
    createdAt: CREATED,
    products: [
      product({
        _id: "demo-prod-joglo-3-match" as Id<"products">,
        pinId: jogloPin3,
        roomId: JOGLO_ROOM_ID,
        kind: "match",
        tier: "balanced",
        title: "Antique Carved Teak Side Table",
        storeName: "Java Teak Co.",
        productUrl: "https://javateakco.example.com/products/antique-teak-table",
        priceUsd: 449,
        inStock: true,
      }),
    ],
  },
];

const DEMO_DETAILS: Record<string, RoomDetail> = {
  "bale-bali-living-pavilion": {
    room: DEMO_ROOMS[0],
    pins: BALE_PINS,
  },
  "joglo-jawa-pendopo": {
    room: DEMO_ROOMS[1],
    pins: JOGLO_PINS,
  },
  "empty-studio-room": {
    room: DEMO_ROOMS[2],
    pins: [],
  },
};

export function getDemoRoomDetail(slug: string): RoomDetail | null {
  return DEMO_DETAILS[slug] ?? null;
}

export const DEFAULT_DEMO_SLUG = "bale-bali-living-pavilion";
