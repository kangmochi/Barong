"use client";

import {
  BadgeCheck,
  ExternalLink,
  Heart,
  Loader2,
  RefreshCw,
  Ruler,
  ShieldCheck,
  Store,
  Tag,
} from "lucide-react";
import { useState } from "react";
import type { ProductDoc } from "@/components/convex/functions";
import { cn } from "@/components/ui/cn";
import { formatCurrency, type CurrencyCode } from "@/types/barong";
import { externalLinkProps, sanitizeExternalUrl, sanitizeImageUrl } from "./url";

/**
 * Product card for sourced store matches and cheaper dupes.
 * All external links are https-sanitized and open with noopener noreferrer.
 */

const TIER_STYLES: Record<ProductDoc["tier"], string> = {
  budget: "border-emerald-300/30 bg-emerald-300/10 text-emerald-200",
  balanced: "border-sky-300/30 bg-sky-300/10 text-sky-200",
  designer: "border-[#c9a25e]/40 bg-[#c9a25e]/10 text-[#e8c98a]",
};

export function ProductCard({
  product,
  currency,
  isSelected = false,
  isVerifying = false,
  voted = false,
  voteCount = 0,
  actionsDisabled = false,
  onSelect,
  onVerify,
  onVote,
  onFindDupe,
  className,
}: {
  product: ProductDoc;
  currency: CurrencyCode;
  isSelected?: boolean;
  isVerifying?: boolean;
  voted?: boolean;
  voteCount?: number;
  actionsDisabled?: boolean;
  onSelect?: (product: ProductDoc) => void;
  onVerify?: (product: ProductDoc) => void;
  onVote?: (product: ProductDoc) => void;
  onFindDupe?: (product: ProductDoc) => void;
  className?: string;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const safeUrl = sanitizeExternalUrl(product.productUrl);
  const imageSrc = sanitizeImageUrl(product.imageUrl);
  const showImage = imageSrc !== null && !imageFailed;

  return (
    <article
      className={cn(
        "rounded-2xl border bg-[#18120d]/70 p-4 backdrop-blur-md transition",
        isSelected
          ? "border-[#c9a25e]/60 shadow-[0_0_0_1px_rgba(201,162,94,0.35)]"
          : "border-white/10 hover:border-white/25",
        className
      )}
    >
      <div className="flex gap-3">
        {/* Product image with graceful fallback */}
        <button
          type="button"
          onClick={() => onSelect?.(product)}
          className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#0f0c09]"
          aria-label={`Select ${product.title}`}
        >
          {showImage && imageSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={imageSrc}
              alt={product.title}
              onError={() => setImageFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-white/30">
              <Store className="h-6 w-6" aria-hidden="true" />
            </span>
          )}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                "rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider",
                TIER_STYLES[product.tier]
              )}
            >
              {product.tier}
            </span>
            {product.kind === "dupe" && product.savingsPercent ? (
              <span className="rounded-full border border-emerald-300/30 bg-emerald-300/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                Save {Math.round(product.savingsPercent)}%
              </span>
            ) : null}
            {product.verifiedAt ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-sky-300/30 bg-sky-300/10 px-2 py-0.5 text-[10px] font-semibold text-sky-200">
                <BadgeCheck className="h-3 w-3" aria-hidden="true" />
                Verified live
              </span>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => onSelect?.(product)}
            className="mt-1.5 block w-full text-left"
          >
            <h4 className="truncate text-sm font-semibold text-white">
              {product.title}
            </h4>
            <p className="mt-0.5 truncate text-xs text-white/55">
              {product.storeName}
            </p>
          </button>

          <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
            <span className="text-base font-bold text-white">
              {formatCurrency(product.priceUsd, currency)}
            </span>
            {product.originalPriceText ? (
              <span className="text-xs text-white/40 line-through">
                {product.originalPriceText}
              </span>
            ) : null}
          </div>

          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-white/55">
            {typeof product.inStock === "boolean" ? (
              <span
                className={cn(
                  "inline-flex items-center gap-1",
                  product.inStock ? "text-emerald-300" : "text-[#e08a6a]"
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    product.inStock ? "bg-emerald-300" : "bg-[#e08a6a]"
                  )}
                />
                {product.inStock ? "In stock" : "Out of stock"}
              </span>
            ) : null}
            {product.rentFriendly ? (
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                Renter-friendly
              </span>
            ) : null}
            {product.dimensions ? (
              <span className="inline-flex items-center gap-1">
                <Ruler className="h-3 w-3" aria-hidden="true" />
                {product.dimensions}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {/* Actions */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {safeUrl ? (
          <a
            href={safeUrl}
            {...externalLinkProps}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-xs font-medium text-white/80 transition hover:bg-white/10 hover:text-white"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            View store
          </a>
        ) : (
          <span
            className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-xs text-white/35"
            title="Store link unavailable or not https"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            Link unavailable
          </span>
        )}

        <button
          type="button"
          disabled={actionsDisabled || isVerifying}
          onClick={() => onVerify?.(product)}
          title={
            actionsDisabled
              ? "Connect the Convex backend to verify live prices"
              : "Verify live price & stock with Anchor Browser"
          }
          className="inline-flex items-center gap-1.5 rounded-full border border-sky-300/30 bg-sky-300/10 px-3 py-1.5 text-xs font-medium text-sky-200 transition hover:bg-sky-300/20 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isVerifying ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {isVerifying ? "Verifying…" : "Verify live price"}
        </button>

        {product.kind === "match" && onFindDupe ? (
          <button
            type="button"
            disabled={actionsDisabled}
            onClick={() => onFindDupe(product)}
            title={
              actionsDisabled
                ? "Connect the Convex backend to find alternatives"
                : "Find affordable alternatives for this piece"
            }
            className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/30 bg-emerald-300/10 px-3 py-1.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-300/20 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Tag className="h-3.5 w-3.5" aria-hidden="true" />
            Find alternatives
          </button>
        ) : null}

        <button
          type="button"
          onClick={() => onVote?.(product)}
          aria-pressed={voted}
          aria-label={voted ? "Remove vote" : "Vote for this product"}
          className={cn(
            "ml-auto inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-full border px-2 text-xs font-medium transition",
            voted
              ? "border-[#b85d3b]/60 bg-[#b85d3b]/20 text-[#e08a6a]"
              : "border-white/15 text-white/50 hover:bg-white/10 hover:text-white"
          )}
        >
          <Heart
            className={cn("h-4 w-4", voted && "fill-current")}
            aria-hidden="true"
          />
          {voteCount > 0 ? <span>{voteCount}</span> : null}
        </button>
      </div>
    </article>
  );
}
