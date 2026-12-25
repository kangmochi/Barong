/**
 * BARONG — Security & Correctness Regression Checks
 * Verifies:
 * 1. Firecrawl social-host trailing-dot blocking
 * 2. Expanded SSRF URL guard (CGNAT, benchmark, multicast, IPv6 unspecified, loopback)
 * 3. Dot-boundary store naming (`evilikea.com` !== `IKEA`)
 * 4. Locale-safe price parsing (rejects IDR/JPY/KRW; handles US & EU decimals)
 * 5. Image & external URL sanitizers (`//host`, `/\host`, `.svg/`)
 * 6. Mastra budget optimizer selecting cheaper alternative when match exceeds budget
 *
 * Run with: `npx tsx scripts/security-check.ts`
 */
import assert from "node:assert/strict";
import {
  assertSafePublicUrl,
  isBlockedSocialHost,
  parsePriceValue,
  storeNameFromUrl,
} from "../src/lib/ai/firecrawl";
import { optimizeBudgetSelection } from "../src/lib/ai/mastra-agent";
import { sanitizeExternalUrl, sanitizeImageUrl } from "../src/components/product/url";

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

// 2. Expanded SSRF guard (must reject loopback, RFC1918, CGNAT, benchmark, multicast, IPv6 ::)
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

// 4. Locale-safe price parsing
assert.equal(parsePriceValue("$1,299.00"), 1299);
assert.equal(parsePriceValue("$99.99"), 99.99);
assert.equal(parsePriceValue("€1.299,00"), 1299);
assert.equal(parsePriceValue("1299,00"), 1299);
assert.equal(parsePriceValue("1.299,50"), 1299.5);
assert.equal(parsePriceValue("Rp 1.299.000"), undefined);
assert.equal(parsePriceValue("IDR 2.500.000"), undefined);
assert.equal(parsePriceValue("¥15,000"), undefined);
assert.equal(parsePriceValue("₩150,000"), undefined);

// 5. Image URL sanitizer (blocks //host, /\host, remote & local .svg/)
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

// 6. External URL sanitizer
assert.equal(sanitizeExternalUrl("http://ikea.com/p/1"), null);
assert.equal(sanitizeExternalUrl("javascript:alert(1)"), null);
assert.equal(
  sanitizeExternalUrl(
    "https://www.ikea.com/us/en/p/sinnerlig-pendant-lamp-bamboo-handmade-70315030/"
  ),
  "https://www.ikea.com/us/en/p/sinnerlig-pendant-lamp-bamboo-handmade-70315030/"
);

// 7. Mastra budget optimizer regression (cheaper dupe recommended when primary match exceeds budget)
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
          title: "Designer Rattan Pendant",
          storeName: "IKEA",
          productUrl: "https://www.ikea.com/us/en/p/designer-pendant-100/",
          priceUsd: 100,
          tier: "balanced",
        },
      ],
      dupes: [
        {
          title: "Budget Rattan Pendant",
          storeName: "IKEA",
          productUrl: "https://www.ikea.com/us/en/p/budget-pendant-50/",
          priceUsd: 50,
          tier: "budget",
          savingsPercent: 50,
        },
      ],
    },
  ],
  60
);
assert.equal(opt.totalUsd, 50, "Optimizer must downgrade to $50 dupe under $60 budget");
assert.equal(opt.withinBudget, true);
assert.equal(
  opt.selections[0]?.productUrl,
  "https://www.ikea.com/us/en/p/budget-pendant-50/"
);

console.log("[PASS] All Barong security & correctness regression checks passed.");
