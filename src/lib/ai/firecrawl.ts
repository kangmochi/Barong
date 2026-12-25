/**
 * BARONG — Firecrawl v2 Live Store Sourcing & Cheaper Dupe Engine
 *
 * Uses the Firecrawl v2 REST API (`/v2/search` and `/v2/scrape`).
 * The legacy `/v1/search` endpoint is deprecated (HTTP 410) and must not be used.
 * Server-side only: reads FIRECRAWL_API_KEY.
 */
import { lookup } from "node:dns/promises";
import {
  SourcedProductSchema,
  type ProductTier,
  type SourcedProduct,
} from "../../types/barong";

const FIRECRAWL_BASE_URL = "https://api.firecrawl.dev";
const REQUEST_TIMEOUT_MS = 75_000;

export const TRUSTED_STORE_DOMAINS = [
  "ikea.com",
  "wayfair.com",
  "target.com",
  "amazon.com",
] as const;

const STORE_NAMES: Record<string, string> = {
  "ikea.com": "IKEA",
  "wayfair.com": "Wayfair",
  "target.com": "Target",
  "amazon.com": "Amazon",
  "walmart.com": "Walmart",
  "westelm.com": "West Elm",
  "cb2.com": "CB2",
  "potterybarn.com": "Pottery Barn",
  "article.com": "Article",
  "etsy.com": "Etsy",
  "overstock.com": "Overstock",
  "homedepot.com": "Home Depot",
};

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /\.localhost$/i,
  /^127\./,
  /^10\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, // CGNAT 100.64.0.0/10
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^198\.1[89]\./, // Benchmark 198.18.0.0/15
  /^(22[4-9]|23\d|24\d|25[0-5])\./, // Multicast & reserved
  /^0\./,
  /^\[?::\]?$/, // IPv6 unspecified ::
  /^\[?::1\]?$/,
  /^\[?::ffff:/i, // IPv4-mapped IPv6 (e.g. [::ffff:127.0.0.1])
  /^\[?0*:0*:0*:0*:0*:ffff:/i,
  /^\[?::[0-9a-f]{1,4}:[0-9a-f]{1,4}\]?$/i, // IPv4-compatible IPv6 (e.g. [::7f00:1])
  /^\[?::\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\]?$/i, // Dotted IPv4-compatible IPv6
  /^\[?0*:0*:0*:0*:0*:0*:[0-9a-f]{1,4}:[0-9a-f]{1,4}\]?$/i,
  /^\[?64:ff9b:/i, // IPv6 NAT64
  /^\[?100::/i, // IPv6 discard prefix
  /^\[?2001:db8:/i, // IPv6 documentation prefix
  /^\[?fc[0-9a-f]{2}:/i, // IPv6 unique local
  /^\[?fd[0-9a-f]{2}:/i,
  /^\[?fe[89a-f][0-9a-f]:/i, // IPv6 link-local (fe80::/10) + site-local (fec0::/10)
  /^\[?ff[0-9a-f]{2}:/i, // IPv6 multicast (e.g. [ff02::1])
  /^metadata\.google\.internal$/i,
];

export function isPrivateIpAddress(ip: string): boolean {
  const normalized = ip.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!normalized) return true;
  return PRIVATE_HOST_PATTERNS.some((pattern) => pattern.test(normalized));
}

export class FirecrawlError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "FirecrawlError";
    this.status = status;
  }
}

export interface SourcedProductOptions {
  /** Max search results per query (default 4). */
  limit?: number;
  /** How many trusted-store pages to deep-scrape with the JSON extractor (default 2). */
  scrapeTop?: number;
  /** Max products returned (default 6). */
  maxResults?: number;
  tierHint?: ProductTier;
  minPriceUsd?: number;
  maxPriceUsd?: number;
  /** Also run an open-web search (no store domain restriction) (default false). */
  includeOpenWeb?: boolean;
  /** Optional hook invoked once per actual Firecrawl HTTP API call made. */
  onApiCall?: () => void;
}

export interface CheaperDupeOptions {
  limit?: number;
  maxResults?: number;
  /** Optional hook invoked once per actual Firecrawl HTTP API call made. */
  onApiCall?: () => void;
}

export interface DupeProduct extends SourcedProduct {
  savingsPercent: number;
}

interface FirecrawlWebResult {
  title?: string;
  description?: string;
  url?: string;
  markdown?: string;
  metadata?: {
    title?: string;
    description?: string;
    sourceURL?: string;
    url?: string;
    statusCode?: number;
  };
}

interface FirecrawlSearchApiResponse {
  success?: boolean;
  warning?: string;
  error?: string;
  data?:
    | { web?: FirecrawlWebResult[] }
    | FirecrawlWebResult[];
}

interface FirecrawlScrapeApiResponse {
  success?: boolean;
  error?: string;
  data?: {
    markdown?: string;
    json?: Record<string, unknown> | null;
    metadata?: {
      title?: string;
      sourceURL?: string;
      url?: string;
      statusCode?: number;
    };
  };
}

interface ExtractedProductFields {
  title?: string;
  priceUsd?: number;
  originalPriceText?: string;
  inStock?: boolean;
  dimensions?: string;
  imageUrl?: string;
  storeName?: string;
}

/**
 * Validate a user/web supplied URL: http(s) only, no credentials, no
 * private/loopback/metadata hosts (SSRF guard).
 */
export function assertSafePublicUrl(
  rawUrl: string,
  options?: { requireHttps?: boolean }
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new FirecrawlError(`Invalid URL: ${String(rawUrl).slice(0, 120)}`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new FirecrawlError(
      `Only http(s) URLs are allowed, received "${parsed.protocol}"`
    );
  }
  if (options?.requireHttps && parsed.protocol !== "https:") {
    throw new FirecrawlError("Only https:// store URLs are allowed.");
  }
  if (parsed.username || parsed.password) {
    throw new FirecrawlError("URLs with embedded credentials are not allowed.");
  }
  const rawHostname = parsed.hostname.toLowerCase();
  // WHATWG URL keeps a trailing dot ("localhost."); normalize before checks.
  const hostname = rawHostname.replace(/\.+$/, "");
  const isIpv6 = hostname.startsWith("[");
  const isIpv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname);
  if (!hostname) {
    throw new FirecrawlError("URL hostname is empty.");
  }
  if (!isIpv6 && !isIpv4 && !hostname.includes(".")) {
    // Single-label hosts (intranet names) are never public storefronts.
    throw new FirecrawlError(`Blocked non-public host: ${rawHostname}`);
  }
  if (
    PRIVATE_HOST_PATTERNS.some((pattern) => pattern.test(hostname)) ||
    hostname.endsWith(".internal")
  ) {
    throw new FirecrawlError(`Blocked non-public host: ${hostname}`);
  }
  return parsed;
}

/**
 * Full server-side SSRF guard: validates URL syntax AND resolves DNS records
 * to confirm every A/AAAA target address is a public IP.
 */
export async function assertSafePublicUrlWithDns(
  rawUrl: string,
  options?: { requireHttps?: boolean }
): Promise<URL> {
  const parsed = assertSafePublicUrl(rawUrl, options);
  const hostname = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  const isLiteralIp =
    hostname.startsWith("[") || /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname);
  if (isLiteralIp) {
    return parsed;
  }
  let records: Array<{ address: string }>;
  try {
    records = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new FirecrawlError(`Could not resolve public host: ${hostname}`);
  }
  if (!records || records.length === 0) {
    throw new FirecrawlError(`Host has no DNS records: ${hostname}`);
  }
  for (const record of records) {
    if (isPrivateIpAddress(record.address)) {
      throw new FirecrawlError(
        `Blocked host resolving to private address: ${hostname}`
      );
    }
  }
  return parsed;
}

function getFirecrawlApiKey(): string {
  const key = process.env.FIRECRAWL_API_KEY?.trim();
  if (!key) {
    throw new FirecrawlError("FIRECRAWL_API_KEY is not set.");
  }
  return key;
}

async function firecrawlPost<T>(
  path: string,
  body: unknown,
  onApiCall?: () => void
): Promise<T> {
  const apiKey = getFirecrawlApiKey();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    onApiCall?.();
    const response = await fetch(`${FIRECRAWL_BASE_URL}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const text = await response.text();
    if (!response.ok) {
      throw new FirecrawlError(
        `Firecrawl ${path} HTTP ${response.status}: ${text.slice(0, 240)}`,
        response.status
      );
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new FirecrawlError(
        `Firecrawl ${path} returned non-JSON response: ${text.slice(0, 160)}`
      );
    }
  } catch (error) {
    if (error instanceof FirecrawlError) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    throw new FirecrawlError(`Firecrawl request failed (${path}): ${reason}`);
  } finally {
    clearTimeout(timer);
  }
}

function normalizeSearchResults(
  response: FirecrawlSearchApiResponse
): FirecrawlWebResult[] {
  const data = response.data;
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.web)) return data.web;
  return [];
}

export function storeNameFromUrl(rawUrl: string): string {
  try {
    const host = new URL(rawUrl).hostname
      .toLowerCase()
      .replace(/\.+$/, "")
      .replace(/^www\./, "");
    if (STORE_NAMES[host]) return STORE_NAMES[host];
    const matchedKey = Object.keys(STORE_NAMES).find(
      (domain) => host === domain || host.endsWith(`.${domain}`)
    );
    if (matchedKey) return STORE_NAMES[matchedKey];
    const parts = host.split(".");
    const root = parts.length >= 2 ? parts[parts.length - 2] : host;
    return root.charAt(0).toUpperCase() + root.slice(1);
  } catch {
    return "Online Store";
  }
}

function cleanTitle(rawTitle: string | undefined, url: string): string {
  let title = (rawTitle ?? "").replace(/\s+/g, " ").trim();
  if (title) {
    title = title
      .split(/\s[|\-–—]\s/)[0]
      .replace(/\s*[-|–—]\s*(IKEA|Wayfair|Target|Amazon\.com)\s*$/i, "")
      .trim();
  }
  if (title.length < 2) {
    try {
      const path = new URL(url).pathname;
      const slug = path.split("/").filter(Boolean).pop() ?? "";
      const words = slug
        .replace(/\.(html?|php|aspx?)$/i, "")
        .replace(/[-_]+/g, " ")
        .replace(/\b\d{5,}\b/g, "")
        .trim();
      title = words;
    } catch {
      title = "";
    }
  }
  if (title.length < 2) title = "Store Listing";
  return title.slice(0, 180);
}

export function parsePriceValue(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.round(value * 100) / 100;
  }
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;

  // Strict USD allowlist: only plain numeric strings or explicit USD / US$ / $
  // prefixes/suffixes are accepted. Any other currency symbol (S$, A$, C$, €,
  // £, ¥, ₩, etc.) or alphabetic currency code (SEK, AED, IDR, JPY, EUR, GBP,
  // CAD, etc.) is rejected so foreign amounts are never stored as USD.
  const withoutUsd = trimmed
    .replace(/^(?:USD\s*\$?|US\s*\$|\$)\s*/i, "")
    .replace(/\s*(?:USD)$/i, "")
    .trim();

  // Reject if any letters or currency symbols remain (e.g. "S$1,299", "A$500",
  // "SEK 1.299,00", "AED 500", "IDR2.500", "€1.299,00", "£1,299.00").
  if (!/^\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?$|^\d+(?:[.,]\d{1,2})?$/.test(withoutUsd)) {
    return undefined;
  }

  let normalized = withoutUsd;
  const hasComma = normalized.includes(",");
  const hasDot = normalized.includes(".");

  if (hasComma && hasDot) {
    // European "1.299,00" vs US "1,299.00" — last separator is the decimal point
    if (normalized.lastIndexOf(",") > normalized.lastIndexOf(".")) {
      normalized = normalized.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = normalized.replace(/,/g, "");
    }
  } else if (hasComma) {
    // "1299,00" (2 decimal digits) vs "1,299" (3 thousands digits)
    if (/,\d{1,2}$/.test(normalized) && !/,\d{3}$/.test(normalized)) {
      normalized = normalized.replace(",", ".");
    } else {
      normalized = normalized.replace(/,/g, "");
    }
  } else if (/^\d{1,3}(?:\.\d{3})+$/.test(normalized)) {
    // Pure dot-thousands like "1.299.000"
    normalized = normalized.replace(/\./g, "");
  }

  const num = Number.parseFloat(normalized);
  if (Number.isFinite(num) && num > 0 && num <= 200_000) {
    return Math.round(num * 100) / 100;
  }
  return undefined;
}

function extractPriceUsd(text: string): number | undefined {
  if (!text) return undefined;
  const patterns = [
    /(?:US\s*\$|\$|USD\s*)\s?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,5}(?:\.\d{1,2})?)/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (!match) continue;
    const value = Number.parseFloat(match[1].replace(/,/g, ""));
    if (Number.isFinite(value) && value >= 1 && value <= 200_000) {
      return Math.round(value * 100) / 100;
    }
  }
  return undefined;
}

function extractOriginalPriceText(text: string): string | undefined {
  const match =
    /(?:was|list price|regular price|reg\.?|original price)\s*:?\s*((?:US\s*\$|\$)\s?\d[\d,]*(?:\.\d{1,2})?)/i.exec(
      text.slice(0, 4000)
    );
  return match ? match[1].slice(0, 40) : undefined;
}

function extractImageUrl(result: FirecrawlWebResult): string | undefined {
  const markdown = result.markdown ?? "";
  const mdImage = /!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/i.exec(markdown);
  if (mdImage) {
    try {
      return new URL(mdImage[1]).toString();
    } catch {
      /* ignore */
    }
  }
  const htmlImage = /<img[^>]+src=["'](https?:\/\/[^"']+)["']/i.exec(markdown);
  if (htmlImage) {
    try {
      return new URL(htmlImage[1]).toString();
    } catch {
      /* ignore */
    }
  }
  return undefined;
}

function inferInStock(text: string | undefined): boolean | undefined {
  if (!text) return undefined;
  const lower = text.toLowerCase();
  if (/\b(out of stock|sold out|currently unavailable|not available)\b/.test(lower)) {
    return false;
  }
  if (/\b(in stock|add to cart|ready to ship|available now|ships? in)\b/.test(lower)) {
    return true;
  }
  return undefined;
}

function inferTier(priceUsd: number, storeName: string, hint?: ProductTier): ProductTier {
  if (hint) return hint;
  const designerStores = ["CB2", "West Elm", "Pottery Barn", "Article"];
  if (designerStores.includes(storeName) || priceUsd >= 900) return "designer";
  if (priceUsd < 150 || storeName === "Target") return "budget";
  return "balanced";
}

const PRODUCT_JSON_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "Product name" },
    priceUsd: { type: "number", description: "Current price in USD as a number" },
    originalPriceText: { type: "string", description: "Original/list price text if discounted" },
    inStock: { type: "boolean", description: "Whether the product is in stock" },
    dimensions: { type: "string", description: "Product dimensions if listed" },
    imageUrl: { type: "string", description: "Main product image https URL" },
    storeName: { type: "string", description: "Store display name" },
  },
  required: ["title", "priceUsd"],
} as const;

const PRODUCT_JSON_PROMPT =
  "Extract the furniture product listing fields. priceUsd must be the current sale price in USD as a number. Use null/omit unknown fields.";

const BLOCKED_SOCIAL_HOSTS = [
  "tiktok.com",
  "youtube.com",
  "youtu.be",
  "instagram.com",
  "facebook.com",
  "pinterest.com",
  "reddit.com",
  "x.com",
  "twitter.com",
  "vimeo.com",
  "linkedin.com",
];

export function isBlockedSocialHost(url: string): boolean {
  try {
    const host = new URL(url.toLowerCase()).hostname
      .replace(/\.+$/, "")
      .replace(/^www\./, "");
    return BLOCKED_SOCIAL_HOSTS.some(
      (blocked) => host === blocked || host.endsWith(`.${blocked}`)
    );
  } catch {
    return true;
  }
}

function isBlockedCategoryPage(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    /\/(s|cat|category|categories|rooms|ideas|inspiration|blog|guides|search|b|browse|c|collections|departments|stores|market|clp|sb2|gp\/bestsellers)\b(\/|$|\?)/.test(lower) ||
    /[?&](q|k|query|search|searchTerm)=/i.test(lower)
  );
}

function isLikelyProductPage(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    /\/p\/[^/]+/.test(lower) ||
    /\/pdp\//.test(lower) ||
    /\/dp\/[a-z0-9]{10}\b/i.test(lower) ||
    /\/products\/[^/?#]+/.test(lower) ||
    /\/listing\/\d+/.test(lower) ||
    /\/ip\/[^/]+/.test(lower)
  );
}

function isUsableProductImage(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const lower = url.toLowerCase();
  if (
    lower.endsWith(".svg") ||
    /(logo|favicon|icon|sprite|basket|cart|badge|placeholder|blank\.)/.test(lower)
  ) {
    return undefined;
  }
  return url;
}

function buildProduct(
  result: FirecrawlWebResult,
  options?: {
    urlOverride?: string;
    json?: ExtractedProductFields;
    tierHint?: ProductTier;
  }
): SourcedProduct | null {
  const rawUrl = options?.urlOverride ?? result.metadata?.sourceURL ?? result.metadata?.url ?? result.url;
  if (!rawUrl) return null;

  let safeUrl: string;
  try {
    safeUrl = assertSafePublicUrl(rawUrl, { requireHttps: true }).toString();
  } catch {
    return null;
  }
  if (isBlockedSocialHost(safeUrl)) {
    return null;
  }
  if (isBlockedCategoryPage(safeUrl) && !isLikelyProductPage(safeUrl)) {
    return null;
  }

  const json = options?.json ?? {};
  const markdown = result.markdown ?? "";
  const textForPrice = [json.title, result.title, result.description, markdown]
    .filter(Boolean)
    .join("\n");
  const priceUsd =
    parsePriceValue(json.priceUsd) ??
    extractPriceUsd(textForPrice) ??
    undefined;
  if (!priceUsd || !Number.isFinite(priceUsd) || priceUsd <= 0) return null;

  const storeName = (
    (typeof json.storeName === "string" && json.storeName.trim()) ||
    storeNameFromUrl(safeUrl)
  ).slice(0, 60);

  const title = cleanTitle(
    (typeof json.title === "string" && json.title.trim()) ||
      result.metadata?.title ||
      result.title,
    safeUrl
  );

  let imageUrl: string | undefined;
  const rawImage = isUsableProductImage(
    (typeof json.imageUrl === "string" && json.imageUrl.trim()) ||
      extractImageUrl(result)
  );
  if (rawImage) {
    try {
      const parsedImage = assertSafePublicUrl(rawImage, { requireHttps: true });
      imageUrl = parsedImage.toString();
    } catch {
      imageUrl = undefined;
    }
  }

  const originalPriceText =
    (typeof json.originalPriceText === "string" && json.originalPriceText.trim()) ||
    extractOriginalPriceText(markdown) ||
    undefined;

  const dimensions =
    typeof json.dimensions === "string" && json.dimensions.trim()
      ? json.dimensions.trim().slice(0, 90)
      : undefined;

  const inStock =
    typeof json.inStock === "boolean"
      ? json.inStock
      : inferInStock(`${result.description ?? ""}\n${markdown}`);

  const candidate: Record<string, unknown> = {
    title,
    storeName,
    productUrl: safeUrl,
    priceUsd,
    tier: inferTier(priceUsd, storeName, options?.tierHint),
  };
  if (imageUrl) candidate.imageUrl = imageUrl;
  if (originalPriceText) candidate.originalPriceText = originalPriceText.slice(0, 60);
  if (typeof inStock === "boolean") candidate.inStock = inStock;
  if (dimensions) candidate.dimensions = dimensions;

  const parsed = SourcedProductSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

/** Raw Firecrawl v2 search. Exported for diagnostics/tests. */
export async function firecrawlSearch(params: {
  query: string;
  limit?: number;
  includeDomains?: string[];
  scrapeMarkdown?: boolean;
  onApiCall?: () => void;
}): Promise<FirecrawlWebResult[]> {
  const query = params.query.replace(/\s+/g, " ").trim();
  if (query.length < 2) {
    throw new FirecrawlError("Search query is empty.");
  }
  const body: Record<string, unknown> = {
    query,
    limit: Math.min(Math.max(params.limit ?? 4, 1), 10),
    sources: [{ type: "web" }],
  };
  if (params.includeDomains?.length) {
    body.includeDomains = params.includeDomains.map((domain) =>
      domain.replace(/^www\./, "")
    );
  }
  if (params.scrapeMarkdown !== false) {
    body.scrapeOptions = {
      formats: [{ type: "markdown" }],
      onlyMainContent: true,
      maxAge: 86_400_000,
    };
  }

  const response = await firecrawlPost<FirecrawlSearchApiResponse>(
    "/v2/search",
    body,
    params.onApiCall
  );
  if (response.success === false) {
    throw new FirecrawlError(
      `Firecrawl search failed: ${response.error ?? response.warning ?? "unknown error"}`
    );
  }
  return normalizeSearchResults(response);
}

/**
 * Scrape a single product page with Firecrawl v2 and ask for structured JSON
 * plus markdown.
 */
export async function scrapeProductPage(
  productUrl: string,
  tierHint?: ProductTier,
  onApiCall?: () => void
): Promise<SourcedProduct | null> {
  const safeUrl = (
    await assertSafePublicUrlWithDns(productUrl, { requireHttps: true })
  ).toString();
  const response = await firecrawlPost<FirecrawlScrapeApiResponse>(
    "/v2/scrape",
    {
      url: safeUrl,
      formats: [
        "markdown",
        { type: "json", schema: PRODUCT_JSON_SCHEMA, prompt: PRODUCT_JSON_PROMPT },
      ],
      onlyMainContent: true,
      waitFor: 1000,
      timeout: 45_000,
      maxAge: 86_400_000,
    },
    onApiCall
  );
  if (response.success === false || !response.data) {
    return null;
  }
  const json =
    (response.data.json as ExtractedProductFields | null | undefined) ?? undefined;
  const markdown = response.data.markdown ?? "";
  const base: FirecrawlWebResult = {
    title: response.data.metadata?.title,
    markdown,
    url: safeUrl,
    metadata: {
      title: response.data.metadata?.title,
      sourceURL: response.data.metadata?.sourceURL ?? safeUrl,
      url: response.data.metadata?.url ?? safeUrl,
    },
  };
  return buildProduct(base, { urlOverride: safeUrl, json, tierHint });
}

function dedupeAndLimit(
  products: SourcedProduct[],
  maxResults: number
): SourcedProduct[] {
  const seen = new Set<string>();
  const unique: SourcedProduct[] = [];
  for (const product of products) {
    const key = product.productUrl.replace(/[?#].*$/, "").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(product);
  }
  return unique.slice(0, Math.max(1, maxResults));
}

/**
 * Source real store listings for a pin search query.
 * Runs Firecrawl v2 search against trusted furniture stores and deep-extracts
 * the top listings with the structured JSON schema.
 */
export async function sourceProductsForPin(
  searchQuery: string,
  options: SourcedProductOptions = {}
): Promise<SourcedProduct[]> {
  const query = searchQuery.trim().slice(0, 140);
  if (query.length < 3) return [];

  const limit = options.limit ?? 4;
  const scrapeTop = options.scrapeTop ?? 2;
  const maxResults = options.maxResults ?? 6;

  const results = await firecrawlSearch({
    query: `${query} buy online`,
    limit,
    includeDomains: [...TRUSTED_STORE_DOMAINS],
    onApiCall: options.onApiCall,
  });

  const products: SourcedProduct[] = [];
  const needsScrape: FirecrawlWebResult[] = [];

  for (const result of results) {
    const product = buildProduct(result, { tierHint: options.tierHint });
    if (product) {
      products.push(product);
    } else {
      const url = result.url ?? result.metadata?.sourceURL ?? result.metadata?.url;
      if (url) needsScrape.push({ ...result, url });
    }
  }

  for (const pending of needsScrape.slice(0, scrapeTop)) {
    const url = pending.url ?? pending.metadata?.sourceURL ?? pending.metadata?.url;
    if (!url) continue;
    try {
      const scraped = await scrapeProductPage(
        url,
        options.tierHint,
        options.onApiCall
      );
      if (scraped) products.push(scraped);
    } catch {
      // A single failed deep scrape must not fail the whole pin.
    }
  }

  if (options.includeOpenWeb) {
    try {
      const openResults = await firecrawlSearch({
        query: `${query} furniture`,
        limit,
        onApiCall: options.onApiCall,
      });
      for (const result of openResults) {
        const product = buildProduct(result, { tierHint: options.tierHint });
        if (product) products.push(product);
      }
    } catch {
      // Open-web extension is best-effort.
    }
  }

  const filtered = products.filter((product) => {
    if (options.minPriceUsd !== undefined && product.priceUsd < options.minPriceUsd) {
      return false;
    }
    if (options.maxPriceUsd !== undefined && product.priceUsd > options.maxPriceUsd) {
      return false;
    }
    return true;
  });

  filtered.sort((a, b) => a.priceUsd - b.priceUsd);
  return dedupeAndLimit(filtered, maxResults);
}

/**
 * Find cheaper alternatives for a detected piece and compute savingsPercent.
 */
export async function findCheaperDupes(
  label: string,
  currentPriceUsd: number,
  styleNotes?: string,
  options: CheaperDupeOptions = {}
): Promise<DupeProduct[]> {
  const cleanLabel = label.trim().slice(0, 80);
  if (cleanLabel.length < 2) return [];
  if (!Number.isFinite(currentPriceUsd) || currentPriceUsd <= 0) return [];

  const limit = options.limit ?? 5;
  const maxResults = options.maxResults ?? 4;
  const stylePart = styleNotes?.trim() ? ` ${styleNotes.trim().slice(0, 80)}` : "";
  const query = `${cleanLabel}${stylePart} cheaper alternative affordable`;

  const results = await firecrawlSearch({
    query,
    limit,
    onApiCall: options.onApiCall,
  });
  const dupes: DupeProduct[] = [];

  for (const result of results) {
    const product = buildProduct(result);
    if (!product) continue;
    if (product.priceUsd >= currentPriceUsd * 0.95) continue;
    const savingsPercent = Math.round(
      (1 - product.priceUsd / currentPriceUsd) * 100
    );
    if (savingsPercent <= 0) continue;
    dupes.push({ ...product, savingsPercent });
  }

  const seen = new Set<string>();
  const unique: DupeProduct[] = [];
  for (const dupe of dupes) {
    const key = dupe.productUrl.replace(/[?#].*$/, "").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(dupe);
  }

  unique.sort(
    (a, b) => b.savingsPercent - a.savingsPercent || a.priceUsd - b.priceUsd
  );
  return unique.slice(0, Math.max(1, maxResults));
}
