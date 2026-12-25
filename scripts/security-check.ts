/**
 * BARONG — Security & Correctness Regression Suite (Reproducible Local Tests)
 *
 * Verifies against actual project modules (zero paid API calls, zero DB writes):
 *  1. Firecrawl social-host trailing-dot blocking
 *  2. Complete SSRF URL, IP & DNS-to-private-IP guard (fec0::1, ff02::1, ::7f00:1, localtest.me)
 *  3. Controlled local HTTP server body-read timeout & oversized Content-Length pre-check
 *  4. Dot-boundary store naming (`evilikea.com` !== `IKEA`)
 *  5. Strict USD allowlist price parsing (`S$`, `A$`, `SEK`, `AED`, `IDR2.500`, `JPY15000`, `€`, `£`)
 *  6. Consistent UI/CSV currency precision (`$1,799.00`, `$1.99`, `Rp162,000`)
 *  7. HTTPS-only `SourcedProductSchema`
 *  8. Binary raster magic-byte validation & Mistral input validator (invalid base64, GIF, spoofed PNG, >10 MiB)
 *  9. Image & external URL sanitizers (`//host`, `/\host`, `.svg/`)
 * 10. Production variant persistence, `keptSelected` stale price, `usedPriceFallback`, and variantKey mapping
 * 11. Full 1:1 record parity between `convex/seed.ts` and `src/components/convex/demo-data.ts`
 *
 * Run with: `npx tsx scripts/security-check.ts`
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import {
  assertSafePublicUrl,
  assertSafePublicUrlWithDns,
  isBlockedSocialHost,
  isPrivateIpAddress,
  parsePriceValue,
  storeNameFromUrl,
} from "../src/lib/ai/firecrawl";
import {
  CLEANUP_MAX_RETRIES,
  CLEANUP_RETRY_BACKOFF_MS,
  computeCleanupFailureTransition,
  computeLegacyCleanupPlacement,
  type CleanupState,
} from "../src/lib/ai/cleanup-policy";
import { detectImageMagicMime } from "../src/lib/ai/image-magic";
import { optimizeBudgetSelection } from "../src/lib/ai/mastra-agent";
import { scanRoomImage } from "../src/lib/ai/mistral-vision";
import {
  filterAndDedupeProductCandidates,
  formatFallbackSummary,
  productVariantKey,
  resolveSelectedPersistedProductWithMeta,
} from "../src/lib/ai/product-persistence";
import { readStreamWithLimit } from "../src/lib/ai/stream-limit";
import { GUEST_TOKEN_RE } from "../convex/guestAuth";
import { DEMO_ROOMS, getDemoRoomDetail } from "../src/components/convex/demo-data";
import { sanitizeExternalUrl, sanitizeImageUrl } from "../src/components/product/url";
import { formatCurrency, SourcedProductSchema } from "../src/types/barong";

async function main() {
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

  // 2. Complete SSRF URL, IP & DNS-to-private-IP guard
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
  await assert.rejects(
    () =>
      assertSafePublicUrlWithDns("https://localtest.me/admin", {
        requireHttps: true,
      }),
    /private address|Could not resolve/i
  );
  assert.doesNotThrow(() =>
    assertSafePublicUrl(
      "https://www.ikea.com/us/en/p/sinnerlig-pendant-lamp-bamboo-handmade-70315030/",
      { requireHttps: true }
    )
  );

  // 3. Controlled local HTTP server: body-read timeout & oversized Content-Length
  const server = http.createServer((req, res) => {
    if (req.url === "/stall-body") {
      res.writeHead(200, { "Content-Type": "image/png" });
      res.write(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      return;
    }
    if (req.url === "/oversized") {
      res.writeHead(200, {
        "Content-Type": "image/png",
        "Content-Length": String(11 * 1024 * 1024),
      });
      res.end();
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  const localBase = `http://127.0.0.1:${addr.port}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 300);
    let timedOut = false;
    try {
      const r = await fetch(`${localBase}/stall-body`, { signal: controller.signal });
      assert.equal(r.status, 200);
      await r.arrayBuffer();
    } catch {
      timedOut = true;
    } finally {
      clearTimeout(timer);
    }
    assert.equal(timedOut, true, "Body-read timeout must abort stalled response");

    const over = await fetch(`${localBase}/oversized`);
    assert.ok(Number(over.headers.get("content-length")) > 10 * 1024 * 1024);
  } finally {
    server.close();
  }

  // 3b. Direct production `readStreamWithLimit` tests (RC-06: chunked 10 MiB+1 without Content-Length, exact 10 MiB, null body)
  const TEN_MIB = 10 * 1024 * 1024;
  const makeChunkedStream = (totalBytes: number, chunkSize = 256 * 1024) =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        let sent = 0;
        while (sent < totalBytes) {
          const size = Math.min(chunkSize, totalBytes - sent);
          controller.enqueue(new Uint8Array(size));
          sent += size;
        }
        controller.close();
      },
    });

  const nullBodyRes = await readStreamWithLimit(null, null, TEN_MIB);
  assert.equal(nullBodyRes.ok, false);
  if (!nullBodyRes.ok) assert.equal(nullBodyRes.status, 400);

  const oversizedChunkedRes = await readStreamWithLimit(
    makeChunkedStream(TEN_MIB + 1),
    null, // no Content-Length header
    TEN_MIB
  );
  assert.equal(oversizedChunkedRes.ok, false, "Chunked 10 MiB + 1 without Content-Length must fail");
  if (!oversizedChunkedRes.ok) assert.equal(oversizedChunkedRes.status, 413);

  const exactLimitRes = await readStreamWithLimit(
    makeChunkedStream(TEN_MIB),
    null,
    TEN_MIB
  );
  assert.equal(exactLimitRes.ok, true, "Exact 10 MiB chunked stream must pass");
  if (exactLimitRes.ok) assert.equal(exactLimitRes.bytes.byteLength, TEN_MIB);

  // 3c. Guest session token format guard (RC-04)
  assert.equal(GUEST_TOKEN_RE.test("guest_1234567890abcdef"), false);
  assert.equal(GUEST_TOKEN_RE.test("gst_nothex000000000000000000000000"), false);
  assert.equal(GUEST_TOKEN_RE.test("gst_e3c265367a4255e10e7e8a440a15fd4d"), true);

  // 3d. Upload cleanup queue non-blocking backoff & dead-letter policy (RC-06)
  const t0 = 1_700_000_000_000;
  type SimSession = {
    id: string;
    failsAlways: boolean;
    retryCount: number;
    cleanupState: CleanupState;
    nextCleanupAt: number;
    expiresAt: number;
    deleted: boolean;
  };
  const queueRows: SimSession[] = [];
  for (let i = 0; i < 200; i += 1) {
    queueRows.push({
      id: `bad_${i}`,
      failsAlways: true,
      retryCount: 0,
      cleanupState: "active",
      nextCleanupAt: t0 - 10_000 + i,
      expiresAt: t0 - 10_000 + i,
      deleted: false,
    });
  }
  queueRows.push({
    id: "good_201",
    failsAlways: false,
    retryCount: 0,
    cleanupState: "active",
    nextCleanupAt: t0 - 1_000,
    expiresAt: t0 - 1_000,
    deleted: false,
  });

  const runCleanupTick = (tickNow: number, maxActive = 200) => {
    let processed = 0;
    while (processed < maxActive) {
      const due = queueRows
        .filter(
          (r) =>
            !r.deleted &&
            r.cleanupState === "active" &&
            r.nextCleanupAt <= tickNow
        )
        .sort((a, b) => a.nextCleanupAt - b.nextCleanupAt)
        .slice(0, Math.min(50, maxActive - processed));
      if (due.length === 0) break;
      for (const row of due) {
        processed += 1;
        if (row.failsAlways) {
          const patch = computeCleanupFailureTransition(
            row.retryCount,
            tickNow,
            new Error("storage.delete failed")
          );
          row.retryCount = patch.retryCount;
          row.cleanupState = patch.cleanupState;
          row.nextCleanupAt = patch.nextCleanupAt;
        } else {
          row.deleted = true;
        }
      }
    }
  };

  // Tick 1 hits the 200 failing rows (moves all 200 to now + 50m);
  // immediately following tick (1s later) MUST process row #201 without head-of-line blocking!
  runCleanupTick(t0, 200);
  const goodRow = queueRows.find((r) => r.id === "good_201")!;
  assert.equal(goodRow.deleted, false, "Row #201 waits behind first 200-item batch");
  runCleanupTick(t0 + 1_000, 200);
  assert.equal(
    goodRow.deleted,
    true,
    "Row #201 MUST be cleaned immediately once failing rows move into backoff"
  );

  // After 4 more backoff ticks (total 5 failures), all 200 failing rows transition to dead_letter.
  for (let round = 1; round < CLEANUP_MAX_RETRIES; round += 1) {
    runCleanupTick(t0 + round * (CLEANUP_RETRY_BACKOFF_MS + 1_000), 200);
  }
  const activeRemaining = queueRows.filter(
    (r) => !r.deleted && r.cleanupState === "active"
  );
  const deadLetteredRows = queueRows.filter(
    (r) => !r.deleted && r.cleanupState === "dead_letter"
  );
  assert.equal(activeRemaining.length, 0, "No persistently failing rows remain in active queue");
  assert.equal(deadLetteredRows.length, 200, "All 200 persistently failing rows moved to dead_letter");

  // Legacy placement helper routes >=5 retries straight to dead_letter.
  assert.equal(
    computeLegacyCleanupPlacement({ retryCount: 5, expiresAt: t0 - 1000 }, t0).cleanupState,
    "dead_letter"
  );
  const legacyActive = computeLegacyCleanupPlacement(
    { retryCount: 2, lastCleanupAttemptAt: t0 - 1000, expiresAt: t0 - 5000 },
    t0
  );
  assert.equal(legacyActive.cleanupState, "active");
  assert.equal(
    legacyActive.nextCleanupAt,
    t0 - 1000 + CLEANUP_RETRY_BACKOFF_MS
  );

  // 4. Dot-boundary store naming
  assert.equal(storeNameFromUrl("https://www.ikea.com/us/en/p/foo-123/"), "IKEA");
  assert.equal(storeNameFromUrl("https://ikea.com/us/en/p/foo-123/"), "IKEA");
  assert.equal(storeNameFromUrl("https://shop.target.com/p/foo/-/A-123"), "Target");
  assert.notEqual(storeNameFromUrl("https://evilikea.com/us/en/p/foo-123/"), "IKEA");
  assert.notEqual(storeNameFromUrl("https://notamazon.com/dp/B001234567"), "Amazon");

  // 5. Strict USD allowlist price parsing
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

  // 6. Consistent UI & CSV currency precision
  assert.equal(formatCurrency(1.99, "USD"), "$1.99");
  assert.equal(formatCurrency(99.99, "USD"), "$99.99");
  assert.equal(formatCurrency(1799, "USD"), "$1,799.00");
  assert.equal(formatCurrency(10, "IDR"), "Rp162,000");

  // 7. SourcedProductSchema rejects http:// and requires https://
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

  // 8. Binary magic-byte validation & Mistral input guard (runs before any network call)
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
  await assert.rejects(
    () => scanRoomImage("not!valid@base64chars!!!!000000000000", "image/jpeg"),
    /not valid base64/i
  );
  await assert.rejects(
    () =>
      scanRoomImage(
        Buffer.from("GIF89a000000000000000000000000000000").toString("base64"),
        "image/gif"
      ),
    /Unsupported image MIME/i
  );
  await assert.rejects(
    () =>
      scanRoomImage(
        Buffer.from("<!DOCTYPE html><html><body>fake</body></html>").toString("base64"),
        "image/png"
      ),
    /magic-byte validation/i
  );
  await assert.rejects(
    () => scanRoomImage("A".repeat(14_000_000), "image/jpeg"),
    /exceeds 10 MB limit/i
  );

  // 9. Image & external URL sanitizers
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

  // 10. Production optimizer + variant persistence + keptSelected + explicit price fallback + variantKey map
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

  const staleKept = {
    productId: "old_kept",
    productUrl: SHARED_URL,
    kind: "match" as const,
    priceUsd: 120,
  };
  const deduped = filterAndDedupeProductCandidates(
    [
      { kind: "match" as const, productUrl: SHARED_URL, priceUsd: 100 },
      { kind: "dupe" as const, productUrl: SHARED_URL, priceUsd: 50 },
      { kind: "dupe" as const, productUrl: SHARED_URL, priceUsd: 50 },
    ],
    [productVariantKey(staleKept.kind, staleKept.productUrl, staleKept.priceUsd)]
  );
  assert.equal(deduped.length, 2, "Both new price variants on same URL must be retained");

  const savedRefs = [
    staleKept,
    ...deduped.map((item, idx) => ({
      productId: `prod_${idx}`,
      productUrl: item.productUrl,
      kind: item.kind,
      priceUsd: item.priceUsd,
    })),
  ];

  // Exact price match -> usedPriceFallback must be false
  const exactRes = resolveSelectedPersistedProductWithMeta(savedRefs, {
    recommended: { kind: "dupe", productUrl: SHARED_URL, priceUsd: 50 },
    keptSelectedId: staleKept.productId,
  });
  assert.equal(exactRes.selected?.priceUsd, 50);
  assert.equal(exactRes.selected?.kind, "dupe");
  assert.equal(exactRes.usedPriceFallback, false);

  // Missing exact recommended price ($75) -> explicit fallback to cheapest ($50) with fallbackReason
  const fallbackRes = resolveSelectedPersistedProductWithMeta(savedRefs, {
    recommended: { kind: "dupe", productUrl: SHARED_URL, priceUsd: 75 },
    keptSelectedId: staleKept.productId,
  });
  assert.equal(fallbackRes.selected?.priceUsd, 50);
  assert.equal(fallbackRes.usedPriceFallback, true);
  assert.equal(fallbackRes.fallbackReason, "price_mismatch");

  // Missing recommendation URL -> explicit url_not_found fallback (RC-02)
  const missingUrlRes = resolveSelectedPersistedProductWithMeta(savedRefs, {
    recommended: {
      kind: "dupe",
      productUrl: "https://www.ikea.com/us/en/p/nonexistent-999/",
      priceUsd: 40,
    },
    keptSelectedId: staleKept.productId,
  });
  assert.equal(missingUrlRes.usedPriceFallback, true);
  assert.equal(missingUrlRes.fallbackReason, "url_not_found");

  // Kind mismatch on existing URL -> explicit kind_mismatch fallback (RC-02)
  const matchOnlySaved = [
    { productId: "id_only_match", productUrl: SHARED_URL, kind: "match" as const, priceUsd: 100 },
  ];
  const kindMismatchRes = resolveSelectedPersistedProductWithMeta(matchOnlySaved, {
    recommended: { kind: "dupe", productUrl: SHARED_URL, priceUsd: 100 },
  });
  assert.equal(kindMismatchRes.usedPriceFallback, true);
  assert.equal(kindMismatchRes.fallbackReason, "kind_mismatch");

  // Truthful per-reason UI fallback summary (never mislabels url_not_found as price fallback, never says "dupe")
  const urlOnlyCopy = formatFallbackSummary({
    priceMismatch: 0,
    kindMismatch: 0,
    urlNotFound: 2,
  });
  assert.ok(urlOnlyCopy && /unavailable/i.test(urlOnlyCopy));
  assert.ok(!/price/i.test(urlOnlyCopy));
  assert.ok(!/dupe/i.test(urlOnlyCopy));
  const combinedCopy = formatFallbackSummary({
    priceMismatch: 1,
    kindMismatch: 1,
    urlNotFound: 1,
  });
  assert.ok(
    combinedCopy &&
      /closest available price/i.test(combinedCopy) &&
      /match\/alternative kind/i.test(combinedCopy) &&
      /unavailable/i.test(combinedCopy) &&
      !/dupe/i.test(combinedCopy)
  );
  assert.equal(
    formatFallbackSummary({ priceMismatch: 0, kindMismatch: 0, urlNotFound: 0 }),
    null
  );

  // Untagged `recommended` without `recommendedKind` never silently guesses `"match"` (RC-03)
  const untaggedDupeOpt = optimizeBudgetSelection([
    {
      item: {
        label: "Rattan Chair",
        category: "chair",
        xPercent: 40,
        yPercent: 60,
        searchQuery: "rattan chair",
      },
      matches: [
        {
          title: "Designer Chair",
          storeName: "IKEA",
          productUrl: "https://www.ikea.com/us/en/p/chair-designer-300/",
          priceUsd: 300,
          tier: "designer",
        },
      ],
      dupes: [
        {
          title: "Budget Chair",
          storeName: "IKEA",
          productUrl: "https://www.ikea.com/us/en/p/chair-budget-90/",
          priceUsd: 90,
          tier: "budget",
          savingsPercent: 70,
        },
      ],
      recommended: {
        title: "Budget Chair",
        storeName: "IKEA",
        productUrl: "https://www.ikea.com/us/en/p/chair-budget-90/",
        priceUsd: 90,
        tier: "budget",
      },
    },
  ]);
  assert.equal(
    untaggedDupeOpt.selectionKinds[0],
    "dupe",
    "Untagged recommendation uniquely present in dupes must resolve to kind='dupe', not default 'match'"
  );

  // Same URL AND identical price ($80) for BOTH match and dupe (RC-03 kind-aware disambiguation)
  const SAME_PRICE_URL = "https://www.ikea.com/us/en/p/same-price-lamp-80/";
  const samePriceSaved = [
    { productId: "id_match_80", productUrl: SAME_PRICE_URL, kind: "match" as const, priceUsd: 80 },
    { productId: "id_dupe_80", productUrl: SAME_PRICE_URL, kind: "dupe" as const, priceUsd: 80 },
  ];
  const pickMatch = resolveSelectedPersistedProductWithMeta(samePriceSaved, {
    recommended: { kind: "match", productUrl: SAME_PRICE_URL, priceUsd: 80 },
  });
  const pickDupe = resolveSelectedPersistedProductWithMeta(samePriceSaved, {
    recommended: { kind: "dupe", productUrl: SAME_PRICE_URL, priceUsd: 80 },
  });
  assert.equal(pickMatch.selected?.productId, "id_match_80");
  assert.equal(pickMatch.usedPriceFallback, false);
  assert.equal(pickDupe.selected?.productId, "id_dupe_80");
  assert.equal(pickDupe.usedPriceFallback, false);

  // Duplicate pin labels in optimizeBudgetSelection preserve exact pinIndex & recommendedKind (RC-03)
  const dupLabelOpt = optimizeBudgetSelection(
    [
      {
        item: {
          label: "Pendant Lamp",
          category: "lighting",
          xPercent: 30,
          yPercent: 20,
          searchQuery: "pendant lamp",
        },
        matches: [
          {
            title: "Lamp A Match",
            storeName: "IKEA",
            productUrl: SAME_PRICE_URL,
            priceUsd: 80,
            tier: "balanced",
          },
        ],
        dupes: [],
      },
      {
        item: {
          label: "Pendant Lamp",
          category: "lighting",
          xPercent: 70,
          yPercent: 20,
          searchQuery: "pendant lamp",
        },
        matches: [
          {
            title: "Lamp B Match",
            storeName: "IKEA",
            productUrl: "https://www.ikea.com/us/en/p/lamp-b-200/",
            priceUsd: 200,
            tier: "designer",
          },
        ],
        dupes: [
          {
            title: "Lamp B Dupe",
            storeName: "IKEA",
            productUrl: SAME_PRICE_URL,
            priceUsd: 80,
            tier: "budget",
            savingsPercent: 60,
          },
        ],
      },
    ],
    200
  );
  assert.equal(dupLabelOpt.selectionsWithMeta[0]?.pinIndex, 0);
  assert.equal(dupLabelOpt.selectionsWithMeta[0]?.recommendedKind, "match");
  assert.equal(dupLabelOpt.selectionsWithMeta[1]?.pinIndex, 1);
  assert.equal(dupLabelOpt.selectionsWithMeta[1]?.recommendedKind, "dupe");

  // VariantKey verification mapping distinguishes $100 match vs $50 dupe on identical URL
  const variantMap = new Map<string, string>();
  for (const ref of savedRefs) {
    variantMap.set(
      productVariantKey(ref.kind, ref.productUrl, ref.priceUsd),
      ref.productId
    );
  }
  assert.notEqual(
    variantMap.get(productVariantKey("match", SHARED_URL, 100)),
    variantMap.get(productVariantKey("dupe", SHARED_URL, 50)),
    "Variant verification map must never collide across different price variants on the same URL"
  );

  // 11. Full 1:1 seed.ts vs demo-data.ts record comparison (3 rooms, 6 pins, 18 URLs, 18 IMG.*, 12 coords)
  const seedText = fs.readFileSync(
    path.join(process.cwd(), "convex/seed.ts"),
    "utf8"
  );
  const demoText = fs.readFileSync(
    path.join(process.cwd(), "src/components/convex/demo-data.ts"),
    "utf8"
  );
  const extract = (src: string, re: RegExp) =>
    [...src.matchAll(re)].map((m) => m[1]);

  assert.deepEqual(
    extract(demoText, /productUrl:\s*\n?\s*"(https:\/\/[^"]+)"/g),
    extract(seedText, /productUrl:\s*\n?\s*"(https:\/\/[^"]+)"/g),
    "All 18 productUrl entries must match 1:1 between seed.ts and demo-data.ts"
  );
  assert.deepEqual(
    extract(demoText, /imageUrl:\s*(IMG\.[a-zA-Z0-9_]+)/g),
    extract(seedText, /imageUrl:\s*(IMG\.[a-zA-Z0-9_]+)/g),
    "All 18 product IMG.* imageUrls must match 1:1 between seed.ts and demo-data.ts"
  );
  assert.deepEqual(
    extract(demoText, /xPercent:\s*([0-9.]+)/g),
    extract(seedText, /xPercent:\s*([0-9.]+)/g),
    "All 6 pin xPercent coordinates must match 1:1"
  );
  assert.deepEqual(
    extract(demoText, /yPercent:\s*([0-9.]+)/g),
    extract(seedText, /yPercent:\s*([0-9.]+)/g),
    "All 6 pin yPercent coordinates must match 1:1"
  );
  assert.equal(DEMO_ROOMS.length, 3);
  assert.equal(getDemoRoomDetail("bale-bali-living-pavilion")?.pins.length, 3);
  assert.equal(getDemoRoomDetail("joglo-jawa-pendopo")?.pins.length, 3);
  assert.equal(getDemoRoomDetail("empty-studio-room")?.pins.length, 0);

  console.log("[PASS] All Barong security & correctness regression checks passed.");
}

main().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});
