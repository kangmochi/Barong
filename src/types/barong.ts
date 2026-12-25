import { z } from "zod";

/**
 * BARONG — Shared Contracts & Zod Schemas
 * Stack: Convex + Firecrawl + Anchor Browser + WorkOS + Sentry + Mastra + Mistral Vision
 */

export const SUPPORTED_CURRENCIES = [
  "USD",
  "IDR",
  "EUR",
  "GBP",
  "SGD",
  "AUD",
  "JPY",
  "KRW",
  "CNY",
] as const;

export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number];

export const CURRENCY_RATES_UPDATED_AT = "2026-12-25";
export const CURRENCY_RATES_SOURCE =
  "Static reference FX snapshot (USD base, approximate display conversion)";

export const CURRENCY_RATES_FROM_USD: Record<CurrencyCode, number> = {
  USD: 1,
  IDR: 16200,
  EUR: 0.92,
  GBP: 0.79,
  SGD: 1.34,
  AUD: 1.54,
  JPY: 155,
  KRW: 1380,
  CNY: 7.25,
};

export const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  USD: "$",
  IDR: "Rp",
  EUR: "€",
  GBP: "£",
  SGD: "S$",
  AUD: "A$",
  JPY: "¥",
  KRW: "₩",
  CNY: "¥",
};

export type RoomMode = "sourcing" | "staging";
export type ProductTier = "budget" | "balanced" | "designer";

/**
 * Mistral Vision Structured Output Schema
 */
export const VisionPinItemSchema = z.object({
  label: z.string().min(2).max(80),
  category: z.enum([
    "sofa",
    "table",
    "lighting",
    "chair",
    "rug",
    "decor",
    "storage",
    "bed",
    "other",
  ]),
  styleNotes: z.string().max(160).optional(),
  searchQuery: z.string().min(3).max(140),
  xPercent: z.number().min(2).max(98),
  yPercent: z.number().min(2).max(98),
});

export const VisionScanResponseSchema = z.object({
  roomStyleSummary: z.string(),
  isEmptyRoom: z.boolean(),
  items: z.array(VisionPinItemSchema).max(12),
});

export type VisionPinItem = z.infer<typeof VisionPinItemSchema>;
export type VisionScanResponse = z.infer<typeof VisionScanResponseSchema>;

/**
 * Firecrawl / Anchor Browser Structured Product Extraction Schema
 */
export const SourcedProductSchema = z.object({
  title: z.string().min(2).max(180),
  storeName: z.string().min(2).max(60),
  productUrl: z
    .string()
    .url()
    .refine(
      (url) => url.startsWith("https://"),
      "Only https:// store URLs are allowed"
    ),
  imageUrl: z.string().url().optional(),
  priceUsd: z.number().positive(),
  originalPriceText: z.string().optional(),
  inStock: z.boolean().optional(),
  rentFriendly: z.boolean().optional(),
  dimensions: z.string().optional(),
  tier: z.enum(["budget", "balanced", "designer"]).default("balanced"),
});

export type SourcedProduct = z.infer<typeof SourcedProductSchema>;

/**
 * Format USD amount into user-selected display currency.
 */
export function formatCurrency(
  amountUsd: number,
  currency: CurrencyCode
): string {
  const converted = amountUsd * CURRENCY_RATES_FROM_USD[currency];
  const symbol = CURRENCY_SYMBOLS[currency];
  if (currency === "IDR" || currency === "JPY" || currency === "KRW") {
    return `${symbol}${Math.round(converted).toLocaleString("en-US")}`;
  }
  const roundedCents = Math.round(converted * 100) / 100;
  const hasCents = Math.abs(roundedCents - Math.round(roundedCents)) > 1e-6;
  return `${symbol}${roundedCents.toLocaleString("en-US", {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}
