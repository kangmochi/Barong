/**
 * BARONG — Anchor Browser Live Store & Stock Verifier
 *
 * Uses Anchor Browser's `/v1/tools/screenshot` cloud browser endpoint to render
 * JS-heavy store pages and capture a live PNG screenshot, then extracts live
 * price and stock availability directly from the rendered page screenshot via
 * Mistral Vision (with optional fallback to HTTP metadata).
 * Server-side only: reads ANCHORBROWSER_API_KEY (+ MISTRAL_API_KEY).
 */
import {
  assertSafePublicUrl,
  assertSafePublicUrlWithDns,
  FirecrawlError,
} from "./firecrawl";
import { detectImageMagicMime } from "./image-magic";

const ANCHOR_BASE_URL = "https://api.anchorbrowser.io";
const MISTRAL_CHAT_URL = "https://api.mistral.ai/v1/chat/completions";
const REQUEST_TIMEOUT_MS = 65_000;
const MAX_SCREENSHOT_BYTES = 8 * 1024 * 1024;
const ALLOWED_SCREENSHOT_MIME = new Set(["image/png", "image/jpeg", "image/webp"]);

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

async function readBytesWithLimit(
  response: Response,
  maxBytes: number
): Promise<Uint8Array> {
  const contentLengthHeader = response.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new AnchorBrowserError(
        `Anchor Browser screenshot exceeded ${maxBytes} byte limit (${declared} bytes).`
      );
    }
  }

  if (!response.body) {
    const buf = new Uint8Array(await response.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw new AnchorBrowserError(
        `Anchor Browser screenshot exceeded ${maxBytes} byte limit.`
      );
    }
    return buf;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new AnchorBrowserError(
          `Anchor Browser screenshot exceeded ${maxBytes} byte limit.`
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

async function captureAnchorScreenshot(
  safeUrl: string
): Promise<{ bytes: Uint8Array; mimeType: string; resolvedUrl?: string }> {
  const apiKey = getAnchorApiKey();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${ANCHOR_BASE_URL}/v1/tools/screenshot`, {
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

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new AnchorBrowserError(
        `Anchor Browser /v1/tools/screenshot HTTP ${response.status}: ${body.slice(0, 220)}`,
        response.status
      );
    }

    const contentType =
      response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ||
      "image/png";
    if (!ALLOWED_SCREENSHOT_MIME.has(contentType)) {
      throw new AnchorBrowserError(
        `Anchor Browser returned unexpected screenshot MIME type: ${contentType}`
      );
    }

    const bytes = await readBytesWithLimit(response, MAX_SCREENSHOT_BYTES);
    if (bytes.byteLength < 100) {
      throw new AnchorBrowserError(
        `Anchor Browser returned an invalid screenshot size (${bytes.byteLength} bytes).`
      );
    }

    const detectedMime = detectImageMagicMime(bytes);
    if (!detectedMime) {
      throw new AnchorBrowserError(
        "Anchor Browser screenshot failed raster magic-byte validation."
      );
    }

    const rawResolved =
      response.headers.get("x-final-url") ??
      response.headers.get("x-resolved-url") ??
      undefined;
    let resolvedHeader: string | undefined;
    if (rawResolved) {
      try {
        resolvedHeader = assertSafePublicUrl(rawResolved, {
          requireHttps: true,
        }).toString();
      } catch {
        throw new AnchorBrowserError(
          "Anchor Browser redirected to an unsafe or non-public URL."
        );
      }
    }

    return { bytes, mimeType: detectedMime, resolvedUrl: resolvedHeader };
  } catch (error) {
    if (error instanceof AnchorBrowserError) throw error;
    throw new AnchorBrowserError(
      `Anchor Browser screenshot request failed: ${error instanceof Error ? error.message : String(error)}`
    );
  } finally {
    clearTimeout(timer);
  }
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
    return {};
  } finally {
    clearTimeout(timer);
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
    safeUrl = (
      await assertSafePublicUrlWithDns(productUrl, { requireHttps: true })
    ).toString();
  } catch (error) {
    if (error instanceof FirecrawlError) {
      throw new AnchorBrowserError(error.message);
    }
    throw error;
  }

  const { bytes, mimeType, resolvedUrl } = await captureAnchorScreenshot(safeUrl);
  const screenshotBase64 = bytesToBase64(bytes);
  const signals = await readSignalsFromScreenshot(screenshotBase64, mimeType);

  const result: VerifyProductListingResult = {
    verifiedUrl: safeUrl,
    ...(resolvedUrl ? { finalUrl: resolvedUrl } : {}),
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
