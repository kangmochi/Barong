/**
 * BARONG — Anchor Browser Live Store & Stock Verifier
 *
 * Uses Anchor Browser's `/v1/tools/screenshot` cloud browser endpoint to render
 * JS-heavy store pages and capture a live PNG screenshot, then extracts live
 * price and stock availability directly from the rendered page screenshot via
 * Mistral Vision (with optional fallback to HTTP metadata).
 * Server-side only: reads ANCHORBROWSER_API_KEY (+ MISTRAL_API_KEY).
 */
import { assertSafePublicUrl, FirecrawlError } from "./firecrawl";

const ANCHOR_BASE_URL = "https://api.anchorbrowser.io";
const MISTRAL_CHAT_URL = "https://api.mistral.ai/v1/chat/completions";
const REQUEST_TIMEOUT_MS = 65_000;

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

function getAnchorApiKey(): string {
  const key = process.env.ANCHORBROWSER_API_KEY?.trim();
  if (!key) {
    throw new AnchorBrowserError("ANCHORBROWSER_API_KEY is not set.");
  }
  return key;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

async function captureAnchorScreenshot(
  safeUrl: string
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const apiKey = getAnchorApiKey();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(`${ANCHOR_BASE_URL}/v1/tools/screenshot`, {
      method: "POST",
      headers: {
        "anchor-api-key": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        url: safeUrl,
        width: 1280,
        height: 900,
        capture_full_height: false,
        scroll_all_content: false,
        wait: 3000,
      }),
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timer);
    throw new AnchorBrowserError(
      `Anchor Browser screenshot request failed: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  clearTimeout(timer);

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new AnchorBrowserError(
      `Anchor Browser /v1/tools/screenshot HTTP ${response.status}: ${body.slice(0, 220)}`,
      response.status
    );
  }

const MAX_SCREENSHOT_BYTES = 8 * 1024 * 1024;
const ALLOWED_SCREENSHOT_MIME = new Set(["image/png", "image/jpeg", "image/webp"]);

  const contentType =
    response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ||
    "image/png";
  if (!ALLOWED_SCREENSHOT_MIME.has(contentType)) {
    throw new AnchorBrowserError(
      `Anchor Browser returned unexpected screenshot MIME type: ${contentType}`
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength < 100 || bytes.byteLength > MAX_SCREENSHOT_BYTES) {
    throw new AnchorBrowserError(
      `Anchor Browser returned an invalid screenshot size (${bytes.byteLength} bytes).`
    );
  }
  return { bytes, mimeType: contentType };
}

interface ScreenshotSignals {
  pageTitle?: string;
  livePriceUsd?: number;
  originalPriceText?: string;
  inStock?: boolean;
}

function extractMistralText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter(
        (p): p is { type: string; text: string } =>
          Boolean(p) &&
          typeof p === "object" &&
          (p as { type?: unknown }).type === "text" &&
          typeof (p as { text?: unknown }).text === "string"
      )
      .map((p) => p.text)
      .join("\n")
      .trim();
  }
  return "";
}

async function readSignalsFromScreenshot(
  screenshotBase64: string,
  mimeType: string
): Promise<ScreenshotSignals> {
  const apiKey = process.env.MISTRAL_API_KEY?.trim();
  if (!apiKey) return {};

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const res = await fetch(MISTRAL_CHAT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "mistral-small-latest",
        temperature: 0.1,
        max_tokens: 400,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: 'Inspect this product webpage screenshot and return ONLY JSON: {"pageTitle": string|null, "livePriceUsd": number|null, "originalPriceText": string|null, "inStock": boolean|null}. Set inStock=true if "Add to cart" / "Add to bag" / "In stock" is visible, false if "Out of stock" / "Sold out" / "404" / "Page not found" is visible, null if unclear.',
              },
              {
                type: "image_url",
                image_url: `data:${mimeType};base64,${screenshotBase64}`,
              },
            ],
          },
        ],
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return {};
    const payload = (await res.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    let raw = extractMistralText(payload.choices?.[0]?.message?.content);
    if (!raw) return {};
    const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
    if (fenced) raw = fenced[1].trim();
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: ScreenshotSignals = {};
    if (typeof parsed.pageTitle === "string" && parsed.pageTitle.trim()) {
      out.pageTitle = parsed.pageTitle.trim().slice(0, 180);
    }
    if (
      typeof parsed.livePriceUsd === "number" &&
      Number.isFinite(parsed.livePriceUsd) &&
      parsed.livePriceUsd > 0 &&
      parsed.livePriceUsd < 50_000
    ) {
      out.livePriceUsd = Math.round(parsed.livePriceUsd * 100) / 100;
    }
    if (
      typeof parsed.originalPriceText === "string" &&
      parsed.originalPriceText.trim()
    ) {
      out.originalPriceText = parsed.originalPriceText.trim().slice(0, 40);
    }
    if (typeof parsed.inStock === "boolean") {
      out.inStock = parsed.inStock;
    }
    return out;
  } catch {
    clearTimeout(timer);
    return {};
  }
}

/**
 * Open a product listing URL in Anchor Browser, capture a live cloud browser
 * screenshot, and verify live price + stock directly from the rendered page.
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

  const { bytes, mimeType } = await captureAnchorScreenshot(safeUrl);
  const screenshotBase64 = bytesToBase64(bytes);
  const signals = await readSignalsFromScreenshot(screenshotBase64, mimeType);

  const result: VerifyProductListingResult = {
    verifiedUrl: safeUrl,
    finalUrl: safeUrl,
    screenshotBase64,
    screenshotMimeType: mimeType,
    checkedAt: Date.now(),
  };
  if (signals.pageTitle) result.pageTitle = signals.pageTitle;
  if (signals.livePriceUsd !== undefined) {
    result.livePriceUsd = signals.livePriceUsd;
  }
  if (signals.originalPriceText) {
    result.originalPriceText = signals.originalPriceText;
  }
  if (signals.inStock !== undefined) result.inStock = signals.inStock;
  return result;
}
