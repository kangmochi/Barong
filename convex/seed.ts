import { internalMutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

type Tier = "budget" | "balanced" | "designer";

interface SeedProduct {
  kind: "match" | "dupe";
  tier: Tier;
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
}

interface SeedPin {
  pinNumber: number;
  label: string;
  category: string;
  styleNotes: string;
  xPercent: number;
  yPercent: number;
  searchQuery: string;
  products: SeedProduct[];
}

interface SeedRoom {
  slug: string;
  title: string;
  mode: "sourcing" | "staging";
  imageUrl: string;
  roomStyleSummary: string;
  currency: string;
  budgetLimitUsd: number;
  pins: SeedPin[];
}

const UNSPLASH = (id: string, width = 900) =>
  `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${width}&q=80`;

const IMG = {
  pendant: UNSPLASH("1513506003901-1e6a229e2d15"),
  lampWarm: UNSPLASH("1549497538-303791108f95"),
  sofaRattan: UNSPLASH("1555041469-a586c61ea9bc"),
  sofaLinen: UNSPLASH("1540574163026-643ea20ade25"),
  tableTeak: UNSPLASH("1532372320572-cda25653a26d"),
  interiorWarm: UNSPLASH("1616486338812-3dadae4b4ace"),
  interiorSofa: UNSPLASH("1618221195710-dd6b41faaea6"),
  interiorTable: UNSPLASH("1600210492486-724fe5c67fb0"),
  interiorDecor: UNSPLASH("1595428774223-ef52624120d2"),
  bedLinen: UNSPLASH("1505693416388-ac5ce068fe85"),
};

function savings(matchPrice: number, dupePrice: number): number {
  return Math.max(0, Math.round((1 - dupePrice / matchPrice) * 100));
}

const BALE_BALI_MATCH_PRICES = {
  lamp: 99.99,
  daybed: 1799,
  table: 299,
};

const JOGLO_MATCH_PRICES = {
  pendant: 99.99,
  sofa: 1799,
  table: 299,
};

const DEMO_ROOMS: SeedRoom[] = [
  {
    slug: "bale-bali-living-pavilion",
    title: "Bale Bali Living Pavilion",
    mode: "sourcing",
    imageUrl: "/images/hero-bale-bali.jpg",
    roomStyleSummary:
      "Open-air Balinese living pavilion with woven rattan, carved teak, linen upholstery and warm tropical daylight.",
    currency: "USD",
    budgetLimitUsd: 2500,
    pins: [
      {
        pinNumber: 1,
        label: "Woven Rattan Pendant Lamp",
        category: "lighting",
        styleNotes: "Layered handwoven rattan dome, warm ambient glow",
        xPercent: 50.0,
        yPercent: 20.6,
        searchQuery: "woven rattan pendant lamp dome",
        products: [
          {
            kind: "match",
            tier: "designer",
            title: "SINNERLIG Pendant Lamp, Bamboo Handmade (20\")",
            storeName: "IKEA",
            productUrl:
              "https://www.ikea.com/us/en/p/sinnerlig-pendant-lamp-bamboo-handmade-70315030/",
            imageUrl: IMG.pendant,
            priceUsd: BALE_BALI_MATCH_PRICES.lamp,
            inStock: true,
            dimensions: '20"W x 21"H',
          },
          {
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
            savingsPercent: savings(BALE_BALI_MATCH_PRICES.lamp, 79.99),
          },
          {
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
            savingsPercent: savings(BALE_BALI_MATCH_PRICES.lamp, 29.99),
          },
        ],
      },
      {
        pinNumber: 2,
        label: "Carved Teak Daybed",
        category: "sofa",
        styleNotes: "Low-profile carved teak frame with ivory linen cushions",
        xPercent: 28.3,
        yPercent: 78.5,
        searchQuery: "carved teak daybed sofa linen cushion",
        products: [
          {
            kind: "match",
            tier: "designer",
            title: "STOCKHOLM Sofa, Seglora Natural Leather",
            storeName: "IKEA",
            productUrl:
              "https://www.ikea.com/us/en/p/stockholm-sofa-seglora-natural-20245049/",
            imageUrl: IMG.sofaRattan,
            priceUsd: BALE_BALI_MATCH_PRICES.daybed,
            inStock: true,
            dimensions: '83"L x 34"W x 31"H',
          },
          {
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
            savingsPercent: savings(BALE_BALI_MATCH_PRICES.daybed, 849),
          },
          {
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
            savingsPercent: savings(BALE_BALI_MATCH_PRICES.daybed, 299),
          },
        ],
      },
      {
        pinNumber: 3,
        label: "Solid Teak Coffee Table",
        category: "table",
        styleNotes: "Chunky solid teak slab top with softened edges",
        xPercent: 50.0,
        yPercent: 82.3,
        searchQuery: "solid teak slab coffee table",
        products: [
          {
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
          },
          {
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
            savingsPercent: savings(299, 199.99),
          },
          {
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
            savingsPercent: savings(299, 49.99),
          },
        ],
      },
    ],
  },
  {
    slug: "joglo-jawa-pendopo",
    title: "Joglo Jawa Pendopo",
    mode: "sourcing",
    imageUrl: "/images/demo-joglo.jpg",
    roomStyleSummary:
      "Traditional Javanese joglo pavilion with carved teak pillars, hammered brass lighting, batik-pattern linen and deep shadow.",
    currency: "USD",
    budgetLimitUsd: 3200,
    pins: [
      {
        pinNumber: 1,
        label: "Hammered Brass Pendant",
        category: "lighting",
        styleNotes: "Hand-hammered brass shade, amber glow under joglo beam",
        xPercent: 49.9,
        yPercent: 33.5,
        searchQuery: "hammered brass pendant light",
        products: [
          {
            kind: "match",
            tier: "designer",
            title: "SINNERLIG Pendant Lamp, Bamboo Handmade (20\")",
            storeName: "IKEA",
            productUrl:
              "https://www.ikea.com/us/en/p/sinnerlig-pendant-lamp-bamboo-handmade-70315030/",
            imageUrl: IMG.pendant,
            priceUsd: JOGLO_MATCH_PRICES.pendant,
            inStock: true,
            dimensions: '20"W x 21"H',
          },
          {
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
            savingsPercent: savings(JOGLO_MATCH_PRICES.pendant, 49.99),
          },
          {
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
            savingsPercent: savings(JOGLO_MATCH_PRICES.pendant, 29.99),
          },
        ],
      },
      {
        pinNumber: 2,
        label: "Linen Batik Sofa",
        category: "sofa",
        styleNotes: "Low linen sofa with indigo batik cushions and teak legs",
        xPercent: 30.4,
        yPercent: 77.4,
        searchQuery: "linen sofa batik cushions teak legs",
        products: [
          {
            kind: "match",
            tier: "designer",
            title: "STOCKHOLM Sofa, Seglora Natural Leather",
            storeName: "IKEA",
            productUrl:
              "https://www.ikea.com/us/en/p/stockholm-sofa-seglora-natural-20245049/",
            imageUrl: IMG.sofaLinen,
            priceUsd: JOGLO_MATCH_PRICES.sofa,
            inStock: true,
            dimensions: '83"L x 34"W x 31"H',
          },
          {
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
            savingsPercent: savings(JOGLO_MATCH_PRICES.sofa, 989.99),
          },
          {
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
            savingsPercent: savings(JOGLO_MATCH_PRICES.sofa, 849),
          },
        ],
      },
      {
        pinNumber: 3,
        label: "Antique Carved Teak Table",
        category: "table",
        styleNotes: "Low carved teak coffee table in classic Javanese pendopo style",
        xPercent: 50.3,
        yPercent: 80.3,
        searchQuery: "antique carved teak coffee table",
        products: [
          {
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
          },
          {
            kind: "dupe",
            tier: "balanced",
            title: "ÖRTRÄSK Coffee Table, Brown Ash Veneer",
            storeName: "IKEA",
            productUrl:
              "https://www.ikea.com/us/en/p/oertraesk-coffee-table-brown-ash-veneer-10635845/",
            imageUrl: IMG.interiorTable,
            priceUsd: 199.99,
            inStock: true,
            savingsPercent: savings(299, 199.99),
          },
          {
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
            savingsPercent: savings(299, 49.99),
          },
        ],
      },
    ],
  },
  {
    slug: "empty-studio-room",
    title: "Empty Studio Room",
    mode: "staging",
    imageUrl: "/images/demo-empty-room.jpg",
    roomStyleSummary:
      "Bright empty studio with warm-white plaster walls, sunlit hardwood floors, and tropical garden views, ready for virtual staging.",
    currency: "USD",
    budgetLimitUsd: 2000,
    pins: [],
  },
];

/**
 * Idempotent seed for the 3 demo rooms. Existing slugs are skipped so it is
 * safe to call repeatedly.
 */
export const seedDemoRooms = internalMutation({
  args: {},
  handler: async (
    ctx
  ): Promise<{ created: string[]; skipped: string[] }> => {
    const created: string[] = [];
    const skipped: string[] = [];
    const now = Date.now();

    for (const spec of DEMO_ROOMS) {
      const existing = await ctx.db
        .query("rooms")
        .withIndex("by_slug", (q) => q.eq("slug", spec.slug))
        .first();
      if (existing) {
        skipped.push(spec.slug);
        continue;
      }

      const roomId: Id<"rooms"> = await ctx.db.insert("rooms", {
        slug: spec.slug,
        title: spec.title,
        mode: spec.mode,
        isDemo: true,
        isPublic: true,
        collaboratorIds: [],
        imageUrl: spec.imageUrl,
        roomStyleSummary: spec.roomStyleSummary,
        scanStatus: "ready",
        currency: spec.currency,
        budgetLimitUsd: spec.budgetLimitUsd,
        createdAt: now,
        updatedAt: now,
      });

      for (const pinSpec of spec.pins) {
        const productIds: Array<{
          kind: "match" | "dupe";
          id: Id<"products">;
        }> = [];

        // Insert the pin first without a selected product, then products, then
        // patch the selection.
        const pinId: Id<"pins"> = await ctx.db.insert("pins", {
          roomId,
          pinNumber: pinSpec.pinNumber,
          label: pinSpec.label,
          category: pinSpec.category,
          styleNotes: pinSpec.styleNotes,
          xPercent: pinSpec.xPercent,
          yPercent: pinSpec.yPercent,
          searchQuery: pinSpec.searchQuery,
          sourcingStatus: "pending",
          createdAt: now,
        });

        for (const productSpec of pinSpec.products) {
          const doc: {
            pinId: Id<"pins">;
            roomId: Id<"rooms">;
            kind: "match" | "dupe";
            tier: Tier;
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
            sourceProvider: "demo_seed";
            createdAt: number;
          } = {
            pinId,
            roomId,
            kind: productSpec.kind,
            tier: productSpec.tier,
            title: productSpec.title,
            storeName: productSpec.storeName,
            productUrl: productSpec.productUrl,
            priceUsd: productSpec.priceUsd,
            sourceProvider: "demo_seed",
            createdAt: now,
          };
          if (productSpec.imageUrl) doc.imageUrl = productSpec.imageUrl;
          if (productSpec.originalPriceText) {
            doc.originalPriceText = productSpec.originalPriceText;
          }
          if (productSpec.inStock !== undefined) doc.inStock = productSpec.inStock;
          if (productSpec.rentFriendly !== undefined) {
            doc.rentFriendly = productSpec.rentFriendly;
          }
          if (productSpec.dimensions) doc.dimensions = productSpec.dimensions;
          if (productSpec.savingsPercent !== undefined) {
            doc.savingsPercent = productSpec.savingsPercent;
          }
          const productId = await ctx.db.insert("products", doc);
          productIds.push({ kind: productSpec.kind, id: productId });
        }

        const match = productIds.find((entry) => entry.kind === "match");
        await ctx.db.patch("pins", pinId, {
          sourcingStatus: "ready",
          ...(match ? { selectedProductId: match.id } : {}),
        });
      }

      created.push(spec.slug);
    }

    return { created, skipped };
  },
});

/**
 * Refresh the 3 demo rooms cleanly (replaces stale demo seed rooms, pins, and
 * products so updated coordinates, real store URLs, and the empty room photo
 * take effect immediately).
 */
export const resetDemoRooms = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ refreshed: string[] }> => {
    const refreshed: string[] = [];
    const now = Date.now();

    for (const spec of DEMO_ROOMS) {
      const existing = await ctx.db
        .query("rooms")
        .withIndex("by_slug", (q) => q.eq("slug", spec.slug))
        .first();
      if (existing) {
        while (true) {
          const oldPins = await ctx.db
            .query("pins")
            .withIndex("by_room", (q) => q.eq("roomId", existing._id))
            .take(200);
          if (oldPins.length === 0) break;
          for (const p of oldPins) await ctx.db.delete("pins", p._id);
        }

        while (true) {
          const oldProducts = await ctx.db
            .query("products")
            .withIndex("by_room", (q) => q.eq("roomId", existing._id))
            .take(200);
          if (oldProducts.length === 0) break;
          for (const prod of oldProducts) await ctx.db.delete("products", prod._id);
        }

        while (true) {
          const oldVotes = await ctx.db
            .query("votes")
            .withIndex("by_room", (q) => q.eq("roomId", existing._id))
            .take(200);
          if (oldVotes.length === 0) break;
          for (const vote of oldVotes) await ctx.db.delete("votes", vote._id);
        }

        while (true) {
          const oldVerifications = await ctx.db
            .query("browserVerifications")
            .withIndex("by_room", (q) => q.eq("roomId", existing._id))
            .take(200);
          if (oldVerifications.length === 0) break;
          for (const ver of oldVerifications) {
            if (ver.screenshotStorageId) {
              await ctx.storage.delete(ver.screenshotStorageId).catch(() => {});
            }
            await ctx.db.delete("browserVerifications", ver._id);
          }
        }

        await ctx.db.delete("rooms", existing._id);
      }

      const roomId = await ctx.db.insert("rooms", {
        slug: spec.slug,
        title: spec.title,
        mode: spec.mode,
        isDemo: true,
        isPublic: true,
        collaboratorIds: [],
        imageUrl: spec.imageUrl,
        roomStyleSummary: spec.roomStyleSummary,
        scanStatus: "ready",
        currency: spec.currency,
        budgetLimitUsd: spec.budgetLimitUsd,
        createdAt: now,
        updatedAt: now,
      });

      for (const pinSpec of spec.pins) {
        const pinId = await ctx.db.insert("pins", {
          roomId,
          pinNumber: pinSpec.pinNumber,
          label: pinSpec.label,
          category: pinSpec.category,
          styleNotes: pinSpec.styleNotes,
          xPercent: pinSpec.xPercent,
          yPercent: pinSpec.yPercent,
          searchQuery: pinSpec.searchQuery,
          sourcingStatus: "ready",
          createdAt: now,
        });

        const productIds: Array<{ kind: "match" | "dupe"; id: Id<"products"> }> = [];
        for (const productSpec of pinSpec.products) {
          const doc: {
            pinId: Id<"pins">;
            roomId: Id<"rooms">;
            kind: "match" | "dupe";
            tier: Tier;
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
            sourceProvider: "demo_seed";
            createdAt: number;
          } = {
            pinId,
            roomId,
            kind: productSpec.kind,
            tier: productSpec.tier,
            title: productSpec.title,
            storeName: productSpec.storeName,
            productUrl: productSpec.productUrl,
            priceUsd: productSpec.priceUsd,
            sourceProvider: "demo_seed",
            createdAt: now,
          };
          if (productSpec.imageUrl) doc.imageUrl = productSpec.imageUrl;
          if (productSpec.originalPriceText) {
            doc.originalPriceText = productSpec.originalPriceText;
          }
          if (productSpec.inStock !== undefined) doc.inStock = productSpec.inStock;
          if (productSpec.rentFriendly !== undefined) {
            doc.rentFriendly = productSpec.rentFriendly;
          }
          if (productSpec.dimensions) doc.dimensions = productSpec.dimensions;
          if (productSpec.savingsPercent !== undefined) {
            doc.savingsPercent = productSpec.savingsPercent;
          }
          const productId = await ctx.db.insert("products", doc);
          productIds.push({ kind: productSpec.kind, id: productId });
        }

        const match = productIds.find((entry) => entry.kind === "match");
        await ctx.db.patch("pins", pinId, {
          sourcingStatus: "ready",
          ...(match ? { selectedProductId: match.id } : {}),
        });
      }

      refreshed.push(spec.slug);
    }

    return { refreshed };
  },
});
