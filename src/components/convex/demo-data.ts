import type { Id } from "@convex/_generated/dataModel";
import type { PinWithProducts, ProductDoc, RoomDetail, RoomDoc } from "./functions";

/**
 * Local demo fixtures synchronized 1:1 with `convex/seed.ts`.
 * They keep the frontend browseable only when no Convex deployment is reachable
 * (badged clearly as "Preview data"). Once live Convex data arrives, fixtures
 * are ignored completely.
 */

const CREATED = 1735689600000;

const UNSPLASH = (id: string, width = 900) =>
  `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${width}&q=80`;

const IMG = {
  pendant: UNSPLASH("1513506003901-1e6a229e2d15"),
  lampWarm: UNSPLASH("1549497538-303791108f95"),
  sofaRattan: UNSPLASH("1555041469-a586c61ea9bc"),
  sofaLinen: UNSPLASH("1540574163026-643ea20ade25"),
  tableTeak: UNSPLASH("1532372320572-cda25653a26d"),
  interiorSofa: UNSPLASH("1618221195710-dd6b41faaea6"),
  interiorTable: UNSPLASH("1600210492486-724fe5c67fb0"),
  interiorDecor: UNSPLASH("1595428774223-ef52624120d2"),
};

function room(
  partial: Omit<
    RoomDoc,
    | "_creationTime"
    | "createdAt"
    | "updatedAt"
    | "collaboratorIds"
    | "isDemo"
    | "isPublic"
    | "scanStatus"
  > &
    Partial<RoomDoc>
): RoomDoc {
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

function product(
  partial: Omit<ProductDoc, "_creationTime" | "createdAt" | "sourceProvider"> &
    Partial<ProductDoc>
): ProductDoc {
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
      "Open-air Balinese living pavilion with woven rattan, carved teak, linen upholstery and warm tropical daylight.",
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
      "Traditional Javanese joglo pavilion with carved teak pillars, hammered brass lighting, batik-pattern linen and deep shadow.",
    currency: "USD",
    budgetLimitUsd: 3200,
  }),
  room({
    _id: STUDIO_ROOM_ID,
    slug: "empty-studio-room",
    title: "Empty Studio Room",
    mode: "staging",
    imageUrl: "/images/demo-empty-room.jpg",
    roomStyleSummary:
      "Bright empty studio with warm-white plaster walls, sunlit hardwood floors, and tropical garden views, ready for virtual staging.",
    currency: "USD",
    budgetLimitUsd: 2000,
    scanStatus: "ready",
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
    styleNotes: "Layered handwoven rattan dome, warm ambient glow",
    xPercent: 50.0,
    yPercent: 20.6,
    searchQuery: "woven rattan pendant lamp dome",
    sourcingStatus: "ready",
    selectedProductId: "demo-prod-bale-1-match" as Id<"products">,
    createdAt: CREATED,
    products: [
      product({
        _id: "demo-prod-bale-1-match" as Id<"products">,
        pinId: balePin1,
        roomId: BALE_ROOM_ID,
        kind: "match",
        tier: "designer",
        title: 'SINNERLIG Pendant Lamp, Bamboo Handmade (20")',
        storeName: "IKEA",
        productUrl:
          "https://www.ikea.com/us/en/p/sinnerlig-pendant-lamp-bamboo-handmade-70315030/",
        imageUrl: IMG.pendant,
        priceUsd: 99.99,
        inStock: true,
        dimensions: '20"W x 21"H',
      }),
      product({
        _id: "demo-prod-bale-1-alt1" as Id<"products">,
        pinId: balePin1,
        roomId: BALE_ROOM_ID,
        kind: "dupe",
        tier: "balanced",
        title: "MISTERHULT Pendant Lamp, Bamboo Handmade",
        storeName: "IKEA",
        productUrl:
          "https://www.ikea.com/us/en/p/misterhult-pendant-lamp-bamboo-handmade-40441025/",
        imageUrl: IMG.lampWarm,
        priceUsd: 79.99,
        originalPriceText: "$99.99",
        inStock: true,
        rentFriendly: true,
        dimensions: '18"W x 16"H',
        savingsPercent: 20,
      }),
      product({
        _id: "demo-prod-bale-1-alt2" as Id<"products">,
        pinId: balePin1,
        roomId: BALE_ROOM_ID,
        kind: "dupe",
        tier: "budget",
        title: "TORARED Pendant Lamp Shade, Sedge Handmade",
        storeName: "IKEA",
        productUrl:
          "https://www.ikea.com/us/en/p/torared-pendant-lamp-shade-sedge-handmade-20430382/",
        imageUrl: IMG.lampWarm,
        priceUsd: 29.99,
        inStock: true,
        rentFriendly: true,
        dimensions: '14"W x 14"H',
        savingsPercent: 70,
      }),
    ],
  },
  {
    _id: balePin2,
    _creationTime: CREATED,
    roomId: BALE_ROOM_ID,
    pinNumber: 2,
    label: "Carved Teak Daybed",
    category: "sofa",
    styleNotes: "Low-profile carved teak frame with ivory linen cushions",
    xPercent: 28.3,
    yPercent: 78.5,
    searchQuery: "carved teak daybed sofa linen cushion",
    sourcingStatus: "ready",
    selectedProductId: "demo-prod-bale-2-match" as Id<"products">,
    createdAt: CREATED,
    products: [
      product({
        _id: "demo-prod-bale-2-match" as Id<"products">,
        pinId: balePin2,
        roomId: BALE_ROOM_ID,
        kind: "match",
        tier: "designer",
        title: "STOCKHOLM Sofa, Seglora Natural Leather",
        storeName: "IKEA",
        productUrl:
          "https://www.ikea.com/us/en/p/stockholm-sofa-seglora-natural-20245049/",
        imageUrl: IMG.sofaRattan,
        priceUsd: 1799,
        inStock: true,
        dimensions: '83"L x 34"W x 31"H',
      }),
      product({
        _id: "demo-prod-bale-2-alt1" as Id<"products">,
        pinId: balePin2,
        roomId: BALE_ROOM_ID,
        kind: "dupe",
        tier: "balanced",
        title: "UPPLAND Sofa, Blekinge White",
        storeName: "IKEA",
        productUrl:
          "https://www.ikea.com/us/en/p/uppland-sofa-blekinge-white-s19384116/",
        imageUrl: IMG.sofaLinen,
        priceUsd: 849,
        inStock: true,
        dimensions: '89"L x 36"W x 36"H',
        savingsPercent: 53,
      }),
      product({
        _id: "demo-prod-bale-2-alt2" as Id<"products">,
        pinId: balePin2,
        roomId: BALE_ROOM_ID,
        kind: "dupe",
        tier: "budget",
        title: "UTAKER Stackable Pine Daybed Frame",
        storeName: "IKEA",
        productUrl:
          "https://www.ikea.com/us/en/p/utaker-stackable-bed-pine-30360487/",
        imageUrl: IMG.sofaLinen,
        priceUsd: 299,
        inStock: true,
        rentFriendly: true,
        savingsPercent: 83,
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
    styleNotes: "Chunky solid teak slab top with softened edges",
    xPercent: 50.0,
    yPercent: 82.3,
    searchQuery: "solid teak slab coffee table",
    sourcingStatus: "ready",
    selectedProductId: "demo-prod-bale-3-match" as Id<"products">,
    createdAt: CREATED,
    products: [
      product({
        _id: "demo-prod-bale-3-match" as Id<"products">,
        pinId: balePin3,
        roomId: BALE_ROOM_ID,
        kind: "match",
        tier: "balanced",
        title: "STOCKHOLM Coffee Table, Walnut Veneer",
        storeName: "IKEA",
        productUrl:
          "https://www.ikea.com/us/en/p/stockholm-coffee-table-walnut-veneer-70239710/",
        imageUrl: IMG.tableTeak,
        priceUsd: 299,
        inStock: true,
        dimensions: '70"L x 23"W x 15"H',
      }),
      product({
        _id: "demo-prod-bale-3-alt1" as Id<"products">,
        pinId: balePin3,
        roomId: BALE_ROOM_ID,
        kind: "dupe",
        tier: "budget",
        title: "ÖRTRÄSK Coffee Table, Brown Ash Veneer",
        storeName: "IKEA",
        productUrl:
          "https://www.ikea.com/us/en/p/oertraesk-coffee-table-brown-ash-veneer-10635845/",
        imageUrl: IMG.interiorTable,
        priceUsd: 199.99,
        inStock: true,
        rentFriendly: true,
        savingsPercent: 33,
      }),
      product({
        _id: "demo-prod-bale-3-alt2" as Id<"products">,
        pinId: balePin3,
        roomId: BALE_ROOM_ID,
        kind: "dupe",
        tier: "budget",
        title: "LACK Coffee Table, White Stained Oak Effect",
        storeName: "IKEA",
        productUrl:
          "https://www.ikea.com/us/en/p/lack-coffee-table-white-stained-oak-effect-50319029/",
        imageUrl: IMG.interiorDecor,
        priceUsd: 49.99,
        inStock: true,
        rentFriendly: true,
        savingsPercent: 83,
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
    styleNotes: "Hand-hammered brass shade, amber glow under joglo beam",
    xPercent: 49.9,
    yPercent: 33.5,
    searchQuery: "hammered brass pendant light",
    sourcingStatus: "ready",
    selectedProductId: "demo-prod-joglo-1-match" as Id<"products">,
    createdAt: CREATED,
    products: [
      product({
        _id: "demo-prod-joglo-1-match" as Id<"products">,
        pinId: jogloPin1,
        roomId: JOGLO_ROOM_ID,
        kind: "match",
        tier: "designer",
        title: 'SINNERLIG Pendant Lamp, Bamboo Handmade (20")',
        storeName: "IKEA",
        productUrl:
          "https://www.ikea.com/us/en/p/sinnerlig-pendant-lamp-bamboo-handmade-70315030/",
        imageUrl: IMG.pendant,
        priceUsd: 99.99,
        inStock: true,
        dimensions: '20"W x 21"H',
      }),
      product({
        _id: "demo-prod-joglo-1-alt1" as Id<"products">,
        pinId: jogloPin1,
        roomId: JOGLO_ROOM_ID,
        kind: "dupe",
        tier: "balanced",
        title: "SOLKLINT Pendant Lamp, Brass & Gray Clear Glass",
        storeName: "IKEA",
        productUrl:
          "https://www.ikea.com/us/en/p/solklint-pendant-lamp-brass-gray-clear-glass-30464098/",
        imageUrl: IMG.lampWarm,
        priceUsd: 49.99,
        inStock: true,
        rentFriendly: true,
        savingsPercent: 50,
      }),
      product({
        _id: "demo-prod-joglo-1-alt2" as Id<"products">,
        pinId: jogloPin1,
        roomId: JOGLO_ROOM_ID,
        kind: "dupe",
        tier: "budget",
        title: "SKURUP Pendant Lamp, Black",
        storeName: "IKEA",
        productUrl:
          "https://www.ikea.com/us/en/p/skurup-pendant-lamp-black-70407124/",
        imageUrl: IMG.lampWarm,
        priceUsd: 29.99,
        inStock: true,
        rentFriendly: true,
        savingsPercent: 70,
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
    styleNotes: "Low linen sofa with indigo batik cushions and teak legs",
    xPercent: 30.4,
    yPercent: 77.4,
    searchQuery: "linen sofa batik cushions teak legs",
    sourcingStatus: "ready",
    selectedProductId: "demo-prod-joglo-2-match" as Id<"products">,
    createdAt: CREATED,
    products: [
      product({
        _id: "demo-prod-joglo-2-match" as Id<"products">,
        pinId: jogloPin2,
        roomId: JOGLO_ROOM_ID,
        kind: "match",
        tier: "designer",
        title: "STOCKHOLM Sofa, Seglora Natural Leather",
        storeName: "IKEA",
        productUrl:
          "https://www.ikea.com/us/en/p/stockholm-sofa-seglora-natural-20245049/",
        imageUrl: IMG.sofaLinen,
        priceUsd: 1799,
        inStock: true,
        dimensions: '83"L x 34"W x 31"H',
      }),
      product({
        _id: "demo-prod-joglo-2-alt1" as Id<"products">,
        pinId: jogloPin2,
        roomId: JOGLO_ROOM_ID,
        kind: "dupe",
        tier: "balanced",
        title: "KIVIK 3-Seat Sofa, Somneryd Light Brown-Beige",
        storeName: "IKEA",
        productUrl:
          "https://www.ikea.com/us/en/p/kivik-3-seat-sofa-somneryd-light-brown-beige-s49637612/",
        imageUrl: IMG.interiorSofa,
        priceUsd: 989.99,
        inStock: true,
        dimensions: '89"L x 37"W x 32"H',
        savingsPercent: 45,
      }),
      product({
        _id: "demo-prod-joglo-2-alt2" as Id<"products">,
        pinId: jogloPin2,
        roomId: JOGLO_ROOM_ID,
        kind: "dupe",
        tier: "budget",
        title: "UPPLAND Sofa, Blekinge White",
        storeName: "IKEA",
        productUrl:
          "https://www.ikea.com/us/en/p/uppland-sofa-blekinge-white-s19384116/",
        imageUrl: IMG.sofaRattan,
        priceUsd: 849,
        inStock: true,
        rentFriendly: true,
        savingsPercent: 53,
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
    styleNotes: "Low carved teak coffee table in classic Javanese pendopo style",
    xPercent: 50.3,
    yPercent: 80.3,
    searchQuery: "antique carved teak coffee table",
    sourcingStatus: "ready",
    selectedProductId: "demo-prod-joglo-3-match" as Id<"products">,
    createdAt: CREATED,
    products: [
      product({
        _id: "demo-prod-joglo-3-match" as Id<"products">,
        pinId: jogloPin3,
        roomId: JOGLO_ROOM_ID,
        kind: "match",
        tier: "designer",
        title: "STOCKHOLM Coffee Table, Walnut Veneer",
        storeName: "IKEA",
        productUrl:
          "https://www.ikea.com/us/en/p/stockholm-coffee-table-walnut-veneer-70239710/",
        imageUrl: IMG.tableTeak,
        priceUsd: 299,
        inStock: true,
        dimensions: '70"L x 23"W x 15"H',
      }),
      product({
        _id: "demo-prod-joglo-3-alt1" as Id<"products">,
        pinId: jogloPin3,
        roomId: JOGLO_ROOM_ID,
        kind: "dupe",
        tier: "balanced",
        title: "ÖRTRÄSK Coffee Table, Brown Ash Veneer",
        storeName: "IKEA",
        productUrl:
          "https://www.ikea.com/us/en/p/oertraesk-coffee-table-brown-ash-veneer-10635845/",
        imageUrl: IMG.interiorTable,
        priceUsd: 199.99,
        inStock: true,
        savingsPercent: 33,
      }),
      product({
        _id: "demo-prod-joglo-3-alt2" as Id<"products">,
        pinId: jogloPin3,
        roomId: JOGLO_ROOM_ID,
        kind: "dupe",
        tier: "budget",
        title: "LACK Coffee Table, White Stained Oak Effect",
        storeName: "IKEA",
        productUrl:
          "https://www.ikea.com/us/en/p/lack-coffee-table-white-stained-oak-effect-50319029/",
        imageUrl: IMG.interiorDecor,
        priceUsd: 49.99,
        inStock: true,
        rentFriendly: true,
        savingsPercent: 83,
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
