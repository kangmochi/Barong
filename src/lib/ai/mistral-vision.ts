/**
 * BARONG — Mistral Vision Room Scanner
 *
 * Calls Mistral's chat completions endpoint with a room photo and returns
 * schema-validated furniture pins. Server-side only: reads MISTRAL_API_KEY.
 */
import {
  VisionPinItemSchema,
  VisionScanResponseSchema,
  type VisionPinItem,
  type VisionScanResponse,
} from "../../types/barong";
import {
  decodeBase64HeaderBytes,
  detectImageMagicMime,
} from "./image-magic";

const MISTRAL_CHAT_URL = "https://api.mistral.ai/v1/chat/completions";
const DEFAULT_VISION_MODEL = "mistral-5-flash";
const MISTRAL_TIMEOUT_MS = 45_000;
// Exact base64 character limit for 10 MiB decoded binary payload
const MAX_BASE64_CHARS = Math.ceil((10 * 1024 * 1024) / 3) * 4;

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const ALLOWED_CATEGORIES = new Set(VisionPinItemSchema.shape.category.options);

const CATEGORY_SYNONYMS: Record<string, VisionPinItem["category"]> = {
  couch: "sofa",
  settee: "sofa",
  loveseat: "sofa",
  bench: "chair",
  stool: "chair",
  armchair: "chair",
  seating: "chair",
  lamp: "lighting",
  light: "lighting",
  chandelier: "lighting",
  sconce: "lighting",
  pendant: "lighting",
  lampu: "lighting",
  meja: "table",
  desk: "table",
  sideboard: "storage",
  cabinet: "storage",
  shelf: "storage",
  shelving: "storage",
  wardrobe: "storage",
  cushion: "decor",
  vase: "decor",
  art: "decor",
  mirror: "decor",
  carpet: "rug",
  mat: "rug",
  daybed: "sofa",
};

export class MistralVisionError extends Error {
  readonly status?: number;
  readonly issues?: unknown;

  constructor(message: string, options?: { status?: number; issues?: unknown }) {
    super(message);
    this.name = "MistralVisionError";
    this.status = options?.status;
    this.issues = options?.issues;
  }
}

export function resolveVisionModel(): string {
  return process.env.MISTRAL_VISION_MODEL?.trim() || DEFAULT_VISION_MODEL;
}

interface NormalizedImage {
  base64: string;
  mimeType: string;
  dataUrl: string;
}

function normalizeImageInput(imageBase64: string, mimeType: string): NormalizedImage {
  let base64 = (imageBase64 ?? "").trim();
  let mime = (mimeType ?? "").trim().toLowerCase();

  if (base64.startsWith("data:")) {
    const match = /^data:([^;,]+);base64,(.*)$/s.exec(base64);
    if (!match) {
      throw new MistralVisionError("Invalid base64 data URL for room image.");
    }
    mime = match[1].trim().toLowerCase();
    base64 = match[2];
  }

  if (mime.includes(";")) mime = mime.split(";")[0].trim();
  if (!mime) mime = "image/jpeg";
  if (!ALLOWED_MIME_TYPES.has(mime)) {
    throw new MistralVisionError(
      `Unsupported image MIME type "${mime}". Allowed: ${[...ALLOWED_MIME_TYPES].join(", ")}.`
    );
  }

  base64 = base64.replace(/\s+/g, "");
  if (base64.length < 32) {
    throw new MistralVisionError("Room image payload is empty or too small.");
  }
  if (base64.length > MAX_BASE64_CHARS) {
    throw new MistralVisionError("Room image payload exceeds 10 MB limit.");
  }
  if (base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw new MistralVisionError("Room image payload is not valid base64.");
  }
  const headerBytes = decodeBase64HeaderBytes(base64);
  const detectedMime = headerBytes ? detectImageMagicMime(headerBytes) : null;
  if (!detectedMime) {
    throw new MistralVisionError(
      "Room image failed raster magic-byte validation (JPG, PNG, or WebP required)."
    );
  }

  return {
    base64,
    mimeType: detectedMime,
    dataUrl: `data:${detectedMime};base64,${base64}`,
  };
}

function stripJsonFences(text: string): string {
  let cleaned = text.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned);
  if (fenced) cleaned = fenced[1].trim();
  if (!cleaned.startsWith("{") && !cleaned.startsWith("[")) {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) cleaned = cleaned.slice(start, end + 1);
  }
  return cleaned;
}

function extractTextContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const textParts: string[] = [];
    for (const part of content) {
      if (typeof part === "string") {
        textParts.push(part);
      } else if (
        part &&
        typeof part === "object" &&
        "type" in part &&
        (part as { type?: unknown }).type === "text" &&
        "text" in part &&
        typeof (part as { text?: unknown }).text === "string"
      ) {
        textParts.push((part as { text: string }).text);
      }
    }
    return textParts.join("\n").trim();
  }
  return "";
}

function parseJsonContent(content: unknown): unknown {
  const raw = extractTextContent(content);
  if (raw.trim().length === 0) {
    throw new MistralVisionError("Mistral Vision returned an empty response.");
  }
  const cleaned = stripJsonFences(raw);
  try {
    return JSON.parse(cleaned);
  } catch {
    throw new MistralVisionError(
      `Mistral Vision returned invalid JSON: ${cleaned.slice(0, 180)}`
    );
  }
}

function clampPercent(value: unknown): number {
  const num =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number.parseFloat(value)
        : Number.NaN;
  if (!Number.isFinite(num)) return 50;
  return Math.round(Math.min(98, Math.max(2, num)) * 10) / 10;
}

function normalizeCategory(value: unknown): VisionPinItem["category"] {
  const raw = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (ALLOWED_CATEGORIES.has(raw as VisionPinItem["category"])) {
    return raw as VisionPinItem["category"];
  }
  return CATEGORY_SYNONYMS[raw] ?? "other";
}

function normalizeItem(
  raw: unknown,
  coords?: { xPercent: number; yPercent: number }
): VisionPinItem | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;

  const rawLabel = typeof record.label === "string" ? record.label.trim() : "";
  const label = rawLabel.slice(0, 80);
  if (label.length < 2) return null;

  const category = normalizeCategory(record.category);
  const rawQuery =
    typeof record.searchQuery === "string"
      ? record.searchQuery.trim()
      : typeof record.search_query === "string"
        ? record.search_query.trim()
        : "";
  const searchQuery = (rawQuery || `${label} ${category}`).slice(0, 140);
  if (searchQuery.length < 3) return null;

  const rawNotes =
    typeof record.styleNotes === "string"
      ? record.styleNotes.trim()
      : typeof record.style_notes === "string"
        ? record.style_notes.trim()
        : undefined;
  const styleNotes = rawNotes ? rawNotes.slice(0, 160) : undefined;

  const xPercent = coords?.xPercent ?? clampPercent(record.xPercent ?? record.x_percent);
  const yPercent = coords?.yPercent ?? clampPercent(record.yPercent ?? record.y_percent);

  const parsed = VisionPinItemSchema.safeParse({
    label,
    category,
    styleNotes,
    searchQuery,
    xPercent,
    yPercent,
  });
  return parsed.success ? parsed.data : null;
}

async function requestMistralVision(
  apiKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  image: NormalizedImage,
  maxTokens: number
): Promise<{ finishReason?: string; content: unknown }> {
  const isReasoningModel = /^(mistral-5|magistral)/i.test(model);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MISTRAL_TIMEOUT_MS);
  try {
    const response = await fetch(MISTRAL_CHAT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        ...(isReasoningModel
          ? { reasoning_effort: "low", max_tokens: Math.max(maxTokens, 4096) }
          : { temperature: 0.1, max_tokens: maxTokens }),
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: [
              { type: "text", text: userPrompt },
              { type: "image_url", image_url: image.dataUrl },
            ],
          },
        ],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new MistralVisionError(
        `Mistral Vision HTTP ${response.status}: ${body.slice(0, 240)}`,
        { status: response.status }
      );
    }

    const payload = (await response.json()) as {
      choices?: Array<{
        finish_reason?: string;
        message?: { content?: unknown };
      }>;
    };
    return {
      finishReason: payload.choices?.[0]?.finish_reason,
      content: payload.choices?.[0]?.message?.content,
    };
  } catch (error) {
    if (error instanceof MistralVisionError) throw error;
    throw new MistralVisionError(
      `Mistral Vision request failed: ${error instanceof Error ? error.message : String(error)}`
    );
  } finally {
    clearTimeout(timer);
  }
}

async function callMistralVisionJson(
  systemPrompt: string,
  userPrompt: string,
  image: NormalizedImage,
  options?: { maxTokens?: number }
): Promise<unknown> {
  const apiKey = process.env.MISTRAL_API_KEY?.trim();
  if (!apiKey) {
    throw new MistralVisionError("MISTRAL_API_KEY is not set.");
  }

  const primaryModel = resolveVisionModel();
  const maxTokens = options?.maxTokens ?? 2400;
  const first = await requestMistralVision(
    apiKey,
    primaryModel,
    systemPrompt,
    userPrompt,
    image,
    maxTokens
  );

  const firstText = extractTextContent(first.content);
  if (firstText.trim().length > 0 && first.finishReason !== "length") {
    return parseJsonContent(first.content);
  }

  // Fallback to non-reasoning vision model if reasoning tokens exhausted the budget
  const fallbackModel = "mistral-small-latest";
  if (primaryModel !== fallbackModel) {
    const retry = await requestMistralVision(
      apiKey,
      fallbackModel,
      systemPrompt,
      userPrompt,
      image,
      2400
    );
    return parseJsonContent(retry.content);
  }

  return parseJsonContent(first.content);
}

const SCAN_SYSTEM_PROMPT = [
  "You are Barong, a precision interior design vision analyst and furniture sourcing specialist.",
  "Identify ONLY clearly visible, shoppable furniture, lighting, rugs, and decor actually present in the photo.",
  "Measure xPercent (0=left edge, 50=horizontal center, 100=right edge) and yPercent (0=top edge, 50=vertical center, 100=bottom edge) at the EXACT visual center of each object, never on empty walls, floors, or windows.",
  "Write each searchQuery with specific color + material + style + furniture type (e.g. 'cream linen 3 seater sofa wooden legs' or 'woven rattan dome pendant light') so online store searches return accurate single-product matches.",
  "Return ONLY a valid JSON object, no prose, no markdown fences.",
].join(" ");

const SCAN_USER_PROMPT = [
  "Scan this room photo and identify every distinct visible furniture, lighting, rug and decor piece (up to 12 items).",
  '{ "roomStyleSummary": string, "isEmptyRoom": boolean, "items": [ { "label": string, "category": "sofa"|"table"|"lighting"|"chair"|"rug"|"decor"|"storage"|"bed"|"other", "styleNotes": string, "searchQuery": string, "xPercent": number, "yPercent": number } ] }',
  "Rules:",
  "- xPercent and yPercent are the pin center as a percentage of image width/height (0-100, origin top-left).",
  "- label is a short human name, e.g. 'Woven Rattan Pendant Lamp'.",
  "- searchQuery is a shoppable store search phrase including material, colour and style.",
  "- styleNotes is a short design note (<= 20 words).",
  "- If the room has no furniture at all, set isEmptyRoom to true and items to [].",
].join("\n");

/**
 * Scan a full room photo and return validated pins.
 */
export async function scanRoomImage(
  imageBase64: string,
  mimeType: string
): Promise<VisionScanResponse> {
  const image = normalizeImageInput(imageBase64, mimeType);
  const raw = await callMistralVisionJson(
    SCAN_SYSTEM_PROMPT,
    SCAN_USER_PROMPT,
    image
  );

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new MistralVisionError("Mistral Vision response was not a JSON object.");
  }
  const record = raw as Record<string, unknown>;
  const rawItems = Array.isArray(record.items) ? record.items : [];
  const items: VisionPinItem[] = [];
  for (const entry of rawItems) {
    const item = normalizeItem(entry);
    if (!item) continue;
    const duplicate = items.some(
      (existing) =>
        existing.label.toLowerCase() === item.label.toLowerCase() &&
        Math.abs(existing.xPercent - item.xPercent) < 6 &&
        Math.abs(existing.yPercent - item.yPercent) < 6
    );
    if (!duplicate) items.push(item);
    if (items.length >= 12) break;
  }

  const isEmptyRoom =
    typeof record.isEmptyRoom === "boolean"
      ? record.isEmptyRoom || items.length === 0
      : items.length === 0;

  const roomStyleSummary =
    typeof record.roomStyleSummary === "string" && record.roomStyleSummary.trim()
      ? record.roomStyleSummary.trim().slice(0, 400)
      : "Interior room photo";

  const parsed = VisionScanResponseSchema.safeParse({
    roomStyleSummary,
    isEmptyRoom,
    items,
  });
  if (!parsed.success) {
    throw new MistralVisionError("Mistral Vision output failed schema validation.", {
      issues: parsed.error.issues,
    });
  }
  return parsed.data;
}

const POINT_SYSTEM_PROMPT = [
  "You are Barong, an interior stylist. You identify one furniture piece at a clicked point in a room photo, or suggest the ideal piece to stage in an empty spot.",
  "Return ONLY a JSON object, no prose, no markdown fences.",
].join(" ");

/**
 * Targeted single-item detection for a point the user clicked
 * (a missed furniture piece or an empty spot to stage).
 */
export async function scanPointInRoom(
  imageBase64: string,
  mimeType: string,
  xPercent: number,
  yPercent: number
): Promise<VisionPinItem> {
  const image = normalizeImageInput(imageBase64, mimeType);
  const targetX = clampPercent(xPercent);
  const targetY = clampPercent(yPercent);

  const prompt = [
    `The user clicked at xPercent=${targetX}, yPercent=${targetY} on this room photo (percentages of width/height, origin top-left).`,
    "If a furniture/lighting/decor piece is visible near that point, identify it.",
    "If that spot is empty floor/wall, suggest ONE ideal piece to place there that matches the room's style and proportions.",
    'Return JSON: { "label": string, "category": "sofa"|"table"|"lighting"|"chair"|"rug"|"decor"|"storage"|"bed"|"other", "styleNotes": string, "searchQuery": string }',
    "- searchQuery must be a shoppable store search phrase with material, colour and style.",
    "- styleNotes is a short design note (<= 20 words).",
  ].join("\n");

  const raw = await callMistralVisionJson(POINT_SYSTEM_PROMPT, prompt, image, {
    maxTokens: 600,
  });
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new MistralVisionError("Mistral Vision point scan returned invalid JSON.");
  }
  const record = raw as Record<string, unknown>;
  const candidate =
    record.item && typeof record.item === "object"
      ? (record.item as Record<string, unknown>)
      : record;

  const item = normalizeItem(candidate, {
    xPercent: targetX,
    yPercent: targetY,
  });
  if (!item) {
    throw new MistralVisionError(
      "Mistral Vision could not identify a furniture item at that point."
    );
  }
  const parsed = VisionPinItemSchema.safeParse(item);
  if (!parsed.success) {
    throw new MistralVisionError("Point scan output failed schema validation.", {
      issues: parsed.error.issues,
    });
  }
  return parsed.data;
}
