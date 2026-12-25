/**
 * BARONG — Security Regression Checks
 * Verifies Firecrawl social-host trailing-dot blocking & image URL sanitizer.
 * Run with: `npx tsx scripts/security-check.ts`
 */
import assert from "node:assert/strict";
import { isBlockedSocialHost } from "../src/lib/ai/firecrawl";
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
  isBlockedSocialHost("https://www.ikea.com/us/en/p/sinnerlig-pendant-lamp-bamboo-handmade-70315030/"),
  false
);

// 2. Image URL sanitizer (blocks //host, /\host, remote & local .svg/)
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
assert.equal(sanitizeImageUrl("/images/hero-bale-bali.jpg"), "/images/hero-bale-bali.jpg");
assert.equal(sanitizeImageUrl("https://evil.com/x.png"), "https://evil.com/x.png");

// 3. External URL sanitizer
assert.equal(sanitizeExternalUrl("http://ikea.com/p/1"), null);
assert.equal(sanitizeExternalUrl("javascript:alert(1)"), null);
assert.equal(
  sanitizeExternalUrl("https://www.ikea.com/us/en/p/sinnerlig-pendant-lamp-bamboo-handmade-70315030/"),
  "https://www.ikea.com/us/en/p/sinnerlig-pendant-lamp-bamboo-handmade-70315030/"
);

console.log("[PASS] All Barong security regression checks passed.");
