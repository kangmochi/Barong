/**
 * BARONG — Shared Product Deduplication & Selection Persistence Helper
 *
 * Used directly by `convex/pins.ts` (`storeSourcedProducts`) and verified by
 * `scripts/security-check.ts` so variant pricing on identical canonical URLs
 * (e.g. a $100 match and a $50 dupe on the same URL) is never dropped and the
 * Mastra optimizer's recommended selection is preserved 1:1.
 */

export interface PersistableProductCandidate {
  kind: "match" | "dupe";
  productUrl: string;
  priceUsd: number;
}

export interface PersistedProductRef {
  productId: string;
  productUrl: string;
  kind: "match" | "dupe";
  priceUsd: number;
}

export interface RecommendedProductKey {
  productUrl: string;
  priceUsd?: number;
}

export function productVariantKey(
  kind: "match" | "dupe",
  productUrl: string,
  priceUsd: number
): string {
  const rounded = Math.round(priceUsd * 100) / 100;
  return `${kind}|${productUrl.trim().toLowerCase()}|${rounded.toFixed(2)}`;
}

/**
 * Filter invalid entries and deduplicate by composite `(kind, url, priceUsd)`
 * so cheaper alternatives or distinct price tiers on the same canonical URL
 * are retained instead of being dropped by a URL-only set.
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

export interface SelectionResolution<T extends PersistedProductRef> {
  selected: T | null;
  usedPriceFallback: boolean;
}

/**
 * Resolve which persisted product should be selected for a pin, explicitly
 * reporting whether a cheapest-variant price fallback occurred:
 * 1. Exact `(productUrl, priceUsd)` match against Mastra's recommendation.
 * 2. Cheapest entry matching `recommended.productUrl` (`usedPriceFallback: true`).
 * 3. Previously kept selection (when not replacing all).
 * 4. First `match`, or first saved entry.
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
      if (
        options.recommended.priceUsd !== undefined &&
        Number.isFinite(options.recommended.priceUsd)
      ) {
        const targetPrice = Math.round(options.recommended.priceUsd * 100) / 100;
        const exact = urlMatches.find(
          (entry) => Math.abs(entry.priceUsd - targetPrice) < 0.01
        );
        if (exact) return { selected: exact, usedPriceFallback: false };
      }
      // Explicit fallback to the cheapest variant on that URL when exact price wasn't found.
      const cheapest = urlMatches.reduce((best, entry) =>
        entry.priceUsd < best.priceUsd ? entry : best
      );
      return {
        selected: cheapest,
        usedPriceFallback: options.recommended.priceUsd !== undefined,
      };
    }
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
