/**
 * BARONG — Shared Product Deduplication & Kind-Aware Selection Persistence Helper
 *
 * Used directly by `convex/pins.ts` (`storeSourcedProducts`),
 * `src/lib/ai/mastra-agent.ts`, `convex/actions.ts`, and verified by
 * `scripts/security-check.ts`.
 */

export type ProductKind = "match" | "dupe";

export interface PersistableProductCandidate {
  kind: ProductKind;
  productUrl: string;
  priceUsd: number;
}

export interface PersistedProductRef {
  productId: string;
  productUrl: string;
  kind: ProductKind;
  priceUsd: number;
}

export interface RecommendedProductKey {
  kind?: ProductKind;
  productUrl: string;
  priceUsd?: number;
}

export type FallbackReason =
  | "price_mismatch"
  | "kind_mismatch"
  | "url_not_found";

export interface FallbackBreakdown {
  priceMismatch: number;
  kindMismatch: number;
  urlNotFound: number;
}

export interface SelectionResolution<T extends PersistedProductRef> {
  selected: T | null;
  usedPriceFallback: boolean;
  fallbackReason?: FallbackReason;
}

export function formatFallbackSummary(
  breakdown?: FallbackBreakdown
): string | null {
  if (!breakdown) return null;
  const parts: string[] = [];
  if (breakdown.priceMismatch > 0) {
    parts.push(
      `${breakdown.priceMismatch} pin(s) used closest available price`
    );
  }
  if (breakdown.kindMismatch > 0) {
    parts.push(
      `${breakdown.kindMismatch} pin(s) fell back across match/alternative kind`
    );
  }
  if (breakdown.urlNotFound > 0) {
    parts.push(
      `${breakdown.urlNotFound} pin(s) fell back because the recommended listing was unavailable`
    );
  }
  return parts.length > 0 ? parts.join("; ") : null;
}

export function productVariantKey(
  kind: ProductKind,
  productUrl: string,
  priceUsd: number
): string {
  const rounded = Math.round(priceUsd * 100) / 100;
  return `${kind}|${productUrl.trim().toLowerCase()}|${rounded.toFixed(2)}`;
}

/**
 * Filter invalid entries and deduplicate by composite `(kind, url, priceUsd)`
 * so distinct kinds or price tiers on the same canonical URL are preserved.
 */
export function filterAndDedupeProductCandidates<
  T extends PersistableProductCandidate,
>(items: T[], initialVariantKeys: Iterable<string> = []): T[] {
  const seen = new Set<string>(initialVariantKeys);
  const kept: T[] = [];
  for (const item of items) {
    if (!Number.isFinite(item.priceUsd) || item.priceUsd <= 0) continue;
    const url = item.productUrl.trim();
    if (!url.startsWith("https://")) continue;
    const key = productVariantKey(item.kind, url, item.priceUsd);
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(item);
  }
  return kept;
}

/**
 * Kind-aware resolution of the persisted selected product with explicit
 * per-reason fallback metadata:
 * 1. Exact `(kind, productUrl, priceUsd)` match against recommendation -> `usedPriceFallback: false`.
 * 2. Matching URL but requested `kind` absent -> `usedPriceFallback: true, fallbackReason: "kind_mismatch"`.
 * 3. Matching URL & kind with missing exact price -> cheapest entry + `usedPriceFallback: true, fallbackReason: "price_mismatch"`.
 * 4. Recommendation URL not found in persisted set -> keptSelected / first match / first saved + `usedPriceFallback: true, fallbackReason: "url_not_found"`.
 * 5. No recommendation supplied -> keptSelected / first match / first saved + `usedPriceFallback: false`.
 */
export function resolveSelectedPersistedProductWithMeta<
  T extends PersistedProductRef,
>(
  saved: T[],
  options: {
    recommended?: RecommendedProductKey;
    keptSelectedId?: string;
  }
): SelectionResolution<T> {
  if (saved.length === 0) return { selected: null, usedPriceFallback: false };

  if (options.recommended?.productUrl) {
    const targetUrl = options.recommended.productUrl.trim().toLowerCase();
    const urlMatches = saved.filter(
      (entry) => entry.productUrl.trim().toLowerCase() === targetUrl
    );
    if (urlMatches.length > 0) {
      const kindScoped = options.recommended.kind
        ? urlMatches.filter((entry) => entry.kind === options.recommended!.kind)
        : urlMatches;
      const pool = kindScoped.length > 0 ? kindScoped : urlMatches;
      const kindMismatched = Boolean(
        options.recommended.kind && kindScoped.length === 0
      );

      if (
        options.recommended.priceUsd !== undefined &&
        Number.isFinite(options.recommended.priceUsd)
      ) {
        const targetPrice = Math.round(options.recommended.priceUsd * 100) / 100;
        const exact = pool.find(
          (entry) => Math.abs(entry.priceUsd - targetPrice) < 0.01
        );
        if (exact) {
          return {
            selected: exact,
            usedPriceFallback: kindMismatched,
            ...(kindMismatched ? { fallbackReason: "kind_mismatch" } : {}),
          };
        }
        const cheapest = pool.reduce((best, entry) =>
          entry.priceUsd < best.priceUsd ? entry : best
        );
        return {
          selected: cheapest,
          usedPriceFallback: true,
          fallbackReason: kindMismatched ? "kind_mismatch" : "price_mismatch",
        };
      }

      const cheapest = pool.reduce((best, entry) =>
        entry.priceUsd < best.priceUsd ? entry : best
      );
      return {
        selected: cheapest,
        usedPriceFallback: kindMismatched,
        ...(kindMismatched ? { fallbackReason: "kind_mismatch" } : {}),
      };
    }

    // Recommendation URL was not present in persisted products -> explicit fallback.
    const fallbackSelected =
      (options.keptSelectedId
        ? saved.find((entry) => entry.productId === options.keptSelectedId)
        : undefined) ??
      saved.find((entry) => entry.kind === "match") ??
      saved[0];
    return {
      selected: fallbackSelected,
      usedPriceFallback: true,
      fallbackReason: "url_not_found",
    };
  }

  if (options.keptSelectedId) {
    const kept = saved.find((entry) => entry.productId === options.keptSelectedId);
    if (kept) return { selected: kept, usedPriceFallback: false };
  }

  return {
    selected: saved.find((entry) => entry.kind === "match") ?? saved[0],
    usedPriceFallback: false,
  };
}

export function resolveSelectedPersistedProduct<T extends PersistedProductRef>(
  saved: T[],
  options: {
    recommended?: RecommendedProductKey;
    keptSelectedId?: string;
  }
): T | null {
  return resolveSelectedPersistedProductWithMeta(saved, options).selected;
}
