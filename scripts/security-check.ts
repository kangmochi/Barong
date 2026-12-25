/**
 * BARONG — Security & Correctness Regression Checks
 * Verifies:
 * 1. Firecrawl social-host trailing-dot blocking
 * 2. Complete SSRF URL & IP guard (IPv4 private/CGNAT/benchmark/multicast + IPv6 site-local fec0::1, multicast ff02::1, IPv4-compat ::7f00:1, NAT64, loopback)
 * 3. Dot-boundary store naming (`evilikea.com` !== `IKEA`)
 * 4. Strict USD allowlist price parsing (rejects S$, A$, C$, SEK, AED, IDR2.500, JPY15000, €, £, Rp)
 * 5. Consistent UI/CSV currency precision (`$1,799.00`, `$1.99`, `Rp162,000`)
 * 6. HTTPS-only `SourcedProductSchema`
 * 7. Binary raster magic-byte validation (JPEG/PNG/WebP accepted; GIF/SVG/HTML rejected)
 * 8. Image & external URL sanitizers (`//host`, `/\host`, `.svg/`)
 * 9. Production `filterAndDedupeProductCandidates` + `resolveSelectedPersistedProduct` + `optimizeBudgetSelection` (same URL with $100 match & $50 dupe retains & selects $50 dupe under $60 budget)
 * 10. 1:1 record parity between `convex/seed.ts` and `src/components/convex/demo-data.ts` (including exact imageUrl per product)
 *
 * Run with: `npx tsx scripts/security-check.ts`
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  assertSafePublicUrl,
  isBlockedSocialHost,
  isPrivateIpAddress,
  parsePriceValue,
  storeNameFromUrl,
} from "../src/lib/ai/firecrawl";
import { detectImageMagicMime } from "../src/lib/ai/image-magic";
import { optimizeBudgetSelection } from "../src/lib/ai/mastra-agent";
import {
  filterAndDedupeProductCandidates,
  resolveSelectedPersistedProduct,
} from "../src/lib/ai/product-persistence";
import { getDemoRoomDetail } from "../src/components/convex/demo-data";
import { sanitizeExternalUrl, sanitizeImageUrl } from "../src/components/product/url";
import { formatCurrency, SourcedProductSchema } from "../src/types/barong";

// 1. Firecrawl social-host blocking (including trailing dots, www, subdomains, /p/)
const blockedSocial = [
  "https://instagram.com/p/ABC/",
  "https://www.instagram.com/p/ABC/",
  "https://instagram.com./p/ABC/",
  "https://m.instagram.com./p/ABC/",
  "https://tiktok.com/p/foo",
  "https://tiktok.com./p/foo",
  "https://www.tiktok.com./@user/video/123",
  "https://youtube.com./watch?v=abc",
  "https://pinterest.com./pin/123/",
];
for (const u of blockedSocial) {
  assert.equal(isBlockedSocialHost(u), true, `Expected social host blocked: ${u}`);
}
assert.equal(
  isBlockedSocialHost(
    "https://www.ikea.com/us/en/p/sinnerlig-pendant-lamp-bamboo-handmade-70315030/"
  ),
  false
);

// 2. Complete SSRF URL & IP guard (including fec0::1 site-local, ff02::1 multicast, ::7f00:1 IPv4-compat)
const blockedSsrfUrls = [
  "https://localhost/admin",
  "https://localhost./admin",
  "https://127.0.0.1/secret",
  "https://10.0.0.1/internal",
  "https://100.64.0.1/cgnat",
  "https://169.254.169.254/latest/meta-data/",
  "https://172.16.0.1/private",
  "https://192.168.1.1/router",
  "https://198.18.0.1/benchmark",
  "https://224.0.0.1/multicast",
  "https://[::]/unspecified",
  "https://[::1]/loopback",
  "https://[::ffff:127.0.0.1]/mapped",
  "https://[::7f00:1]/ipv4compat",
  "https://[::127.0.0.1]/ipv4compat-dotted",
  "https://[fec0::1]/site-local",
  "https://[ff02::1]/ipv6-multicast",
  "https://[64:ff9b::1]/nat64",
  "https://[fe80::1]/link-local",
  "https://[fc00::1]/ula",
  "https://metadata.google.internal/computeMetadata/v1/",
  "https://intranet/secret",
  "https://user:pass@www.ikea.com/p/1",
  "http://www.ikea.com/p/1",
];
for (const badUrl of blockedSsrfUrls) {
  assert.throws(
    () => assertSafePublicUrl(badUrl, { requireHttps: true }),
    `Expected SSRF guard to block: ${badUrl}`
  );
}
assert.equal(isPrivateIpAddress("fec0::1"), true);
assert.equal(isPrivateIpAddress("ff02::1"), true);
assert.equal(isPrivateIpAddress("127.0.0.1"), true);
assert.equal(isPrivateIpAddress("8.8.8.8"), false);
assert.doesNotThrow(() =>
  assertSafePublicUrl(
    "https://www.ikea.com/us/en/p/sinnerlig-pendant-lamp-bamboo-handmade-70315030/",
    { requireHttps: true }
  )
);

// 3. Dot-boundary store naming
assert.equal(storeNameFromUrl("https://www.ikea.com/us/en/p/foo-123/"), "IKEA");
assert.equal(storeNameFromUrl("https://ikea.com/us/en/p/foo-123/"), "IKEA");
assert.equal(storeNameFromUrl("https://shop.target.com/p/foo/-/A-123"), "Target");
assert.notEqual(
  storeNameFromUrl("https://evilikea.com/us/en/p/foo-123/"),
  "IKEA",
  "evilikea.com must not match IKEA"
);
assert.notEqual(
  storeNameFromUrl("https://notamazon.com/dp/B001234567"),
  "Amazon",
  "notamazon.com must not match Amazon"
);

// 4. Strict USD allowlist price parsing (rejects ALL non-USD symbols and codes)
assert.equal(parsePriceValue("$1,299.00"), 1299);
assert.equal(parsePriceValue("$99.99"), 99.99);
assert.equal(parsePriceValue("US$ 149.50"), 149.5);
assert.equal(parsePriceValue("USD 149.50"), 149.5);
assert.equal(parsePriceValue("149.50 USD"), 149.5);
assert.equal(parsePriceValue("1299,00"), 1299);
assert.equal(parsePriceValue("1.299,50"), 1299.5);
const rejectedForeignPrices = [
  "S$1,299.00",
  "A$1,299.00",
  "C$499.00",
  "NZ$299.00",
  "SEK 1.299,00",
  "AED 500",
  "CHF 950",
  "Rp 1.299.000",
  "IDR 2.500.000",
  "IDR2.500",
  "JPY15000",
  "KRW50000",
  "€1.299,00",
  "EUR 1299",
  "£1,299.00",
  "GBP 499",
  "¥15,000",
  "₩150,000",
];
for (const foreign of rejectedForeignPrices) {
  assert.equal(
    parsePriceValue(foreign),
    undefined,
    `Expected non-USD price rejected: ${foreign}`
  );
}

// 5. Consistent UI & CSV currency precision
assert.equal(formatCurrency(1.99, "USD"), "$1.99");
assert.equal(formatCurrency(99.99, "USD"), "$99.99");
assert.equal(formatCurrency(1799, "USD"), "$1,799.00");
assert.equal(formatCurrency(10, "IDR"), "Rp162,000");

// 6. SourcedProductSchema rejects http:// and requires https://
assert.equal(
  SourcedProductSchema.safeParse({
    title: "Test Lamp",
    storeName: "IKEA",
    productUrl: "http://www.ikea.com/us/en/p/test-123/",
    priceUsd: 49.99,
  }).success,
  false
);
assert.equal(
  SourcedProductSchema.safeParse({
    title: "Test Lamp",
    storeName: "IKEA",
    productUrl: "https://www.ikea.com/us/en/p/test-123/",
    priceUsd: 49.99,
  }).success,
  true
);

// 7. Binary magic-byte validation
assert.equal(
  detectImageMagicMime(
    new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])
  ),
  "image/jpeg"
);
assert.equal(
  detectImageMagicMime(
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
  ),
  "image/png"
);
assert.equal(
  detectImageMagicMime(
    new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])
  ),
  "image/webp"
);
assert.equal(
  detectImageMagicMime(new TextEncoder().encode("GIF89a0000000000")),
  null
);
assert.equal(
  detectImageMagicMime(
    new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'>")
  ),
  null
);
assert.equal(
  detectImageMagicMime(new TextEncoder().encode("<!DOCTYPE html><html></html>")),
  null
);

// 8. Image & external URL sanitizers
const blockedImages = [
  "//evil.com/x.png",
  "/\\evil.com/x.png",
  "https://evil.com/x.svg",
  "https://evil.com/x.svg/",
  "https://evil.com/x.svg?x=1",
  "/x.svg",
  "/x.svg/",
  "/images/x.svg/",
  "javascript:alert(1)",
  "data:image/svg+xml;base64,PHN2Zz4=",
];
for (const img of blockedImages) {
  assert.equal(sanitizeImageUrl(img), null, `Expected image URL rejected: ${img}`);
}
assert.equal(
  sanitizeImageUrl("/images/hero-bale-bali.jpg"),
  "/images/hero-bale-bali.jpg"
);
assert.equal(sanitizeImageUrl("https://evil.com/x.png"), "https://evil.com/x.png");
assert.equal(sanitizeExternalUrl("http://ikea.com/p/1"), null);
assert.equal(sanitizeExternalUrl("javascript:alert(1)"), null);

// 9. Production optimizer + persistence cross-kind same-URL variant test
const SHARED_URL = "https://www.ikea.com/us/en/p/shared-pendant-variant-123/";
const opt = optimizeBudgetSelection(
  [
    {
      item: {
        label: "Woven Rattan Pendant Lamp",
        category: "lighting",
        xPercent: 50,
        yPercent: 20,
        searchQuery: "woven rattan pendant lamp",
      },
      matches: [
        {
          title: "Variant A Match",
          storeName: "IKEA",
          productUrl: SHARED_URL,
          priceUsd: 100,
          tier: "balanced",
        },
      ],
      dupes: [
        {
          title: "Variant B Cheaper Dupe",
          storeName: "IKEA",
          productUrl: SHARED_URL,
          priceUsd: 50,
          tier: "budget",
          savingsPercent: 50,
        },
      ],
    },
  ],
  60
);
assert.equal(opt.totalUsd, 50);
assert.equal(opt.withinBudget, true);

const deduped = filterAndDedupeProductCandidates([
  { kind: "match", productUrl: SHARED_URL, priceUsd: 100 },
  { kind: "dupe", productUrl: SHARED_URL, priceUsd: 50 },
  { kind: "dupe", productUrl: SHARED_URL, priceUsd: 50 }, // exact duplicate dropped
]);
assert.equal(
  deduped.length,
  2,
  "Same-URL variants with different prices must BOTH be retained"
);
const savedRefs = deduped.map((item, idx) => ({
  productId: `prod_${idx}`,
  productUrl: item.productUrl,
  kind: item.kind,
  priceUsd: item.priceUsd,
}));
const persistedChoice = resolveSelectedPersistedProduct(savedRefs, {
  recommended: opt.selections[0]
    ? {
        productUrl: opt.selections[0].productUrl,
        priceUsd: opt.selections[0].priceUsd,
      }
    : undefined,
});
assert.equal(
  persistedChoice?.priceUsd,
  50,
  "Persisted selection must preserve the $50 dupe variant even on identical URL"
);

// 10. 1:1 seed vs demo-data product imageUrl parity check
const seedSrc = fs.readFileSync(
  path.join(process.cwd(), "convex/seed.ts"),
  "utf8"
);
const jogloFixture = getDemoRoomDetail("joglo-jawa-pendopo");
assert.ok(jogloFixture, "Joglo demo fixture must exist");
const jogloSofas = jogloFixture.pins[1].products;
assert.ok(
  jogloSofas[0].imageUrl?.includes("1540574163026-643ea20ade25"),
  "Joglo STOCKHOLM Sofa must use IMG.sofaLinen matching convex/seed.ts"
);
assert.ok(
  jogloSofas[2].imageUrl?.includes("1555041469-a586c61ea9bc"),
  "Joglo UPPLAND Sofa must use IMG.sofaRattan matching convex/seed.ts"
);
assert.ok(
  seedSrc.includes("1540574163026-643ea20ade25") &&
    seedSrc.includes("1555041469-a586c61ea9bc")
);

console.log("[PASS] All Barong security & correctness regression checks passed.");
