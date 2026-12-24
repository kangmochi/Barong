/**
 * BARONG — Anchor Browser Live Store & Stock Verifier
 *
 * Opens JS-heavy store pages in an Anchor Browser cloud session, verifies the
 * live price and stock availability, and captures a live product screenshot.
 * Server-side only: reads ANCHORBROWSER_API_KEY.
 */
import { assertSafePublicUrl, FirecrawlError } from "./firecrawl";

const ANCHOR_BASE_URL = "https://api.anchorbrowser.io";
const REQUEST_TIMEOUT_MS = 90_000;
const SESSION_READY_ATTEMPTS = 8;
const SESSION_READY_DELAY_MS = 1500;

export class AnchorBrowserError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "AnchorBrowserError";
    this.status = status;
  }
}

export interface VerifyProductListingResult {
  verifiedUrl: string;
  finalUrl?: string;
  pageTitle?: string;
  livePriceUsd?: number;
  originalPriceText?: string;
  inStock?: boolean;
  screenshotBase64: string;
  screenshotMimeType: string;
  checkedAt: number;
}

interface AnchorSessionCreateResponse {
  data?: { id?: string; session_id?: string };
  error?: { message?: string } | string;
}

interface AnchorExecuteCodeResponse {
  success?: boolean;
  message?: string;
  output?: string;
  error?: string;
}

interface PageSignals {
  ready?: boolean;
  url?: string;
  title?: string;
  ogTitle?: string;
  priceMeta?: string;
  availabilityMeta?: string;
  jsonLdTexts?: string[];
  bodyText?: string;
}

function getAnchorApiKey(): string {
  const key = process.env.ANCHORBROWSER_API_KEY?.trim();
  if (!key) {
    throw new AnchorBrowserError("ANCHORBROWSER_API_KEY is not set.");
  }
  return key;
}

async function anchorFetch(
  path: string,
  init?: RequestInit,
  expectJson = true
): Promise<Response> {
  const apiKey = getAnchorApiKey();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${ANCHOR_BASE_URL}${path}`, {
      ...init,
      headers: {
        "anchor-api-key": apiKey,
        ...(expectJson ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timer);
    const reason = error instanceof Error ? error.message : String(error);
    throw new AnchorBrowserError(`Anchor Browser request failed: ${reason}`);
  }
  clearTimeout(timer);

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    let message = body.slice(0, 240);
    try {
      const parsed = JSON.parse(body) as {
        error?: { message?: string } | string;
        message?: string;
      };
      const errValue = parsed.error;
      if (typeof errValue === "string") message = errValue;
      else if (errValue?.message) message = errValue.message;
      else if (parsed.message) message = parsed.message;
    } catch {
      /* keep raw body */
    }
    throw new AnchorBrowserError(
      `Anchor Browser ${path} HTTP ${response.status}: ${message}`,
      response.status
    );
  }
  return response;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parsePriceNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.round(value * 100) / 100;
  }
  if (typeof value === "string") {
    const cleaned = value.replace(/,/g, "");
    const match = /(\d+(?:\.\d{1,2})?)/.exec(cleaned.replace(/[^\d.]/g, " "));
    if (match) {
      const num = Number.parseFloat(match[1]);
      if (Number.isFinite(num) && num > 0) return Math.round(num * 100) / 100;
    }
  }
  return undefined;
}

/**
 * Runs inside the Anchor Browser session (Playwright `page` is injected).
 * Collects metadata, JSON-LD offers and visible text so the caller can derive
 * price and stock signals.
 */
const EXTRACT_PAGE_SCRIPT = `
await page.waitForLoadState("domcontentloaded").catch(() => {});
const signals = await page.evaluate(() => {
  const meta = (selector) => {
    const el = document.querySelector(selector);
    return el ? el.getAttribute("content") || undefined : undefined;
  };
  const jsonLdTexts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'))
    .map((node) => (node.textContent || "").slice(0, 4000))
    .slice(0, 6);
  const bodyText = (document.body && document.body.innerText ? document.body.innerText : "").slice(0, 6000);
  return {
    url: location.href,
    title: document.title,
    ogTitle: meta('meta[property="og:title"]') || meta('meta[name="twitter:title"]'),
    priceMeta:
      meta('meta[property="product:price:amount"]') ||
      meta('meta[property="og:price:amount"]') ||
      meta('meta[itemprop="price"]'),
    availabilityMeta:
      meta('meta[property="product:availability"]') ||
      meta('meta[itemprop="availability"]'),
    jsonLdTexts,
    bodyText,
  };
});
return { ready: Boolean(signals.title || signals.bodyText.length > 40), ...signals };
`;

function extractJsonLdSignals(texts: string[]): {
  price?: number;
  availability?: string;
  name?: string;
} {
  let price: number | undefined;
  let availability: string | undefined;
  let name: string | undefined;

  const visit = (node: unknown): void => {
    if (!node) return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    if (typeof node !== "object") return;
    const record = node as Record<string, unknown>;
    if (typeof record.availability === "string" && !availability) {
      availability = record.availability;
    }
    if (price === undefined) {
      const directPrice =
        parsePriceNumber(record.price) ??
        parsePriceNumber(record.lowPrice) ??
        parsePriceNumber(
          (record.priceSpecification as Record<string, unknown> | undefined)?.price
        );
      if (directPrice !== undefined) price = directPrice;
    }
    if (typeof record.name === "string" && !name && record.name.length > 1) {
      name = record.name;
    }
    if (record.offers) visit(record.offers);
    if (record.itemListElement) visit(record.itemListElement);
    if (record.mainEntity) visit(record.mainEntity);
  };

  for (const text of texts) {
    try {
      visit(JSON.parse(text));
    } catch {
      /* malformed JSON-LD is common, ignore */
    }
  }
  return { price, availability, name };
}

function derivePrice(signals: PageSignals): number | undefined {
  const jsonLd = extractJsonLdSignals(signals.jsonLdTexts ?? []);
  const bodyText = signals.bodyText ?? "";
  const patterns = [
    /(?:US\s*\$|\$|USD\s*)\s?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,5}(?:\.\d{1,2})?)/i,
  ];
  let textPrice: number | undefined;
  for (const pattern of patterns) {
    const match = pattern.exec(bodyText);
    if (match) {
      textPrice = parsePriceNumber(match[1]);
      if (textPrice !== undefined) break;
    }
  }
  return parsePriceNumber(signals.priceMeta) ?? jsonLd.price ?? textPrice;
}

function deriveInStock(signals: PageSignals): boolean | undefined {
  const jsonLd = extractJsonLdSignals(signals.jsonLdTexts ?? []);
  const availability = `${signals.availabilityMeta ?? ""} ${jsonLd.availability ?? ""}`;
  if (/outofstock|soldout|discontinued|preorder/i.test(availability)) return false;
  if (/instock|limitedavailability|onlineonly/i.test(availability)) return true;

  const lower = `${signals.title ?? ""}\n${signals.bodyText ?? ""}`.toLowerCase();
  if (
    /\b(out of stock|sold out|currently unavailable|no longer available|notify me when (it'?s )?back)\b/.test(
      lower
    )
  ) {
    return false;
  }
  if (
    /\b(add to cart|in stock|ready to ship|available now|ships? in \d|free shipping)\b/.test(
      lower
    )
  ) {
    return true;
  }
  return undefined;
}

async function startAnchorSession(initialUrl: string): Promise<string> {
  const response = await anchorFetch("/v1/sessions", {
    method: "POST",
    body: JSON.stringify({
      session: {
        initial_url: initialUrl,
        tags: ["barong", "product-verification"],
        recording: { active: false },
        timeout: { max_duration: 3, idle_timeout: 1 },
      },
    }),
  });
  const payload = (await response.json()) as AnchorSessionCreateResponse;
  const sessionId = payload.data?.id ?? payload.data?.session_id;
  if (!sessionId) {
    throw new AnchorBrowserError("Anchor Browser did not return a session id.");
  }
  return sessionId;
}

async function stopAnchorSession(sessionId: string): Promise<void> {
  try {
    await anchorFetch(
      `/v1/sessions/${encodeURIComponent(sessionId)}`,
      { method: "DELETE" },
      false
    );
  } catch {
    // Session cleanup is best-effort; idle_timeout ends orphaned sessions.
  }
}

async function collectPageSignalsOnce(sessionId: string): Promise<PageSignals> {
  const response = await anchorFetch(
    `/v1/tools/execute-code?sessionId=${encodeURIComponent(sessionId)}`,
    {
      method: "POST",
      body: JSON.stringify({ code: EXTRACT_PAGE_SCRIPT }),
    }
  );
  const payload = (await response.json()) as AnchorExecuteCodeResponse;
  if (payload.success === false) {
    throw new AnchorBrowserError(
      `Anchor Browser page extraction failed: ${payload.error ?? payload.message ?? "unknown error"}`
    );
  }
  if (!payload.output) return {};
  try {
    const parsed = JSON.parse(payload.output) as PageSignals;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Open a product listing URL in Anchor Browser, verify live price + stock and
 * capture a live screenshot. Caller stores the screenshot in Convex storage.
 */
export async function verifyProductListing(
  productUrl: string
): Promise<VerifyProductListingResult> {
  let safeUrl: string;
  try {
    safeUrl = assertSafePublicUrl(productUrl, { requireHttps: true }).toString();
  } catch (error) {
    if (error instanceof FirecrawlError) {
      throw new AnchorBrowserError(error.message);
    }
    throw error;
  }

  const sessionId = await startAnchorSession(safeUrl);
  try {
    let signals: PageSignals = {};
    let lastError: string | undefined;
    for (let attempt = 1; attempt <= SESSION_READY_ATTEMPTS; attempt += 1) {
      try {
        signals = await collectPageSignalsOnce(sessionId);
        const hasSignal = Boolean(
          signals.title || (signals.bodyText ?? "").length > 40
        );
        if (signals.ready && hasSignal) break;
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
      }
      if (attempt < SESSION_READY_ATTEMPTS) {
        await delay(SESSION_READY_DELAY_MS);
      }
    }

    if (!signals.title && !(signals.bodyText ?? "").length && lastError) {
      throw new AnchorBrowserError(
        `Anchor Browser could not read the product page: ${lastError}`
      );
    }

    const screenshotResponse = await anchorFetch(
      `/v1/sessions/${encodeURIComponent(sessionId)}/screenshot`,
      { method: "GET" },
      false
    );
    const screenshotBytes = new Uint8Array(
      await screenshotResponse.arrayBuffer()
    );
    if (screenshotBytes.byteLength === 0) {
      throw new AnchorBrowserError("Anchor Browser returned an empty screenshot.");
    }

    const livePriceUsd = derivePrice(signals);
    const inStock = deriveInStock(signals);
    const jsonLd = extractJsonLdSignals(signals.jsonLdTexts ?? []);
    const pageTitle =
      (jsonLd.name ?? signals.ogTitle ?? signals.title ?? undefined)?.slice(0, 180);

    const result: VerifyProductListingResult = {
      verifiedUrl: safeUrl,
      screenshotBase64: bytesToBase64(screenshotBytes),
      screenshotMimeType:
        screenshotResponse.headers.get("content-type")?.split(";")[0] ||
        "image/png",
      checkedAt: Date.now(),
    };
    if (signals.url) result.finalUrl = signals.url.slice(0, 500);
    if (pageTitle) result.pageTitle = pageTitle;
    if (livePriceUsd !== undefined) result.livePriceUsd = livePriceUsd;
    if (inStock !== undefined) result.inStock = inStock;
    return result;
  } finally {
    await stopAnchorSession(sessionId);
  }
}
