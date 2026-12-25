"use client";

import {
  BadgeCheck,
  ExternalLink,
  Loader2,
  ShieldCheck,
  X,
} from "lucide-react";
import { useEffect } from "react";
import type { ProductDoc } from "@/components/convex/functions";
import { cn } from "@/components/ui/cn";
import { formatCurrency, type CurrencyCode } from "@/types/barong";
import { externalLinkProps, sanitizeExternalUrl, sanitizeImageUrl } from "@/components/product/url";

/**
 * Live Store Proof modal — shows the Anchor Browser live verification for a
 * product: screenshot, stock badge, live price and verification timestamp.
 */

export type VerificationView = {
  status: "idle" | "running" | "completed" | "no_signal" | "failed";
  livePriceUsd?: number;
  inStock?: boolean;
  screenshotUrl?: string;
  checkedAt?: number;
  errorMessage?: string;
};

export function LiveProofModal({
  open,
  onClose,
  product,
  currency,
  verification,
}: {
  open: boolean;
  onClose: () => void;
  product: ProductDoc | null;
  currency: CurrencyCode;
  verification: VerificationView;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || !product) return null;

  const safeUrl = sanitizeExternalUrl(product.productUrl);
  const screenshotUrl = sanitizeImageUrl(
    verification.screenshotUrl ??
      (verification.status === "idle" ? product.verifiedScreenshotUrl : null) ??
      null
  );
  const hasLiveStock =
    verification.status === "completed"
      ? typeof verification.inStock === "boolean"
      : verification.status === "idle" &&
        Boolean(product.verifiedAt) &&
        typeof product.inStock === "boolean";
  const inStock = hasLiveStock
    ? (verification.inStock ?? product.inStock)
    : undefined;
  const livePriceUsd =
    verification.status === "completed" ? verification.livePriceUsd : undefined;
  // Never fall back to a stale product.verifiedAt when a fresh run returns
  // `no_signal` or `failed`.
  const verifiedAt =
    verification.status === "completed"
      ? verification.checkedAt
      : verification.status === "idle"
        ? product.verifiedAt
        : undefined;

  const headerSubtitle =
    verification.status === "completed"
      ? "Verified in a real cloud browser by Anchor Browser"
      : verification.status === "no_signal"
        ? "Screenshot captured by Anchor Browser (price and stock not detected)"
        : verification.status === "failed"
          ? "Anchor Browser check could not complete"
          : verification.status === "running"
            ? "Checking live store page in Anchor Browser…"
            : "Cloud browser verification by Anchor Browser";

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Live store proof"
    >
      <button
        type="button"
        aria-label="Close live proof"
        onClick={onClose}
        className="animate-fade-in absolute inset-0 bg-black/70 backdrop-blur-sm"
      />
      <div className="animate-rise-in relative w-full max-w-lg overflow-hidden rounded-3xl border border-white/15 bg-[#18120d] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <ShieldCheck className="h-4 w-4 text-sky-300" aria-hidden="true" />
              Live Store Proof
            </h2>
            <p className="mt-0.5 text-[11px] text-white/50">
              {headerSubtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 text-white/70 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4">
          <p className="truncate text-sm font-semibold text-white">
            {product.title}
          </p>
          <p className="mt-0.5 text-xs text-white/55">{product.storeName}</p>

          {/* Screenshot / status area */}
          <div className="mt-4 overflow-hidden rounded-2xl border border-white/10 bg-[#0f0c09]">
            {verification.status === "running" ? (
              <div className="flex aspect-video flex-col items-center justify-center gap-3">
                <Loader2
                  className="h-8 w-8 animate-spin text-sky-300"
                  aria-hidden="true"
                />
                <p className="text-xs text-white/60">
                  Anchor Browser is opening the store page…
                </p>
              </div>
            ) : verification.status === "failed" ? (
              <div className="flex aspect-video flex-col items-center justify-center gap-2 px-6 text-center">
                <p className="text-sm font-semibold text-[#e08a6a]">
                  Verification failed
                </p>
                <p className="text-xs text-white/55">
                  {verification.errorMessage ??
                    "The live check could not be completed."}
                </p>
              </div>
            ) : screenshotUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={screenshotUrl}
                alt={`Live screenshot of ${product.title} at ${product.storeName}`}
                className="aspect-video w-full object-cover"
              />
            ) : (
              <div className="flex aspect-video flex-col items-center justify-center gap-2 border border-dashed border-white/15 text-center">
                <ShieldCheck className="h-7 w-7 text-white/25" aria-hidden="true" />
                <p className="max-w-[260px] text-xs text-white/45">
                  Live screenshot appears here after an Anchor Browser
                  verification run.
                </p>
              </div>
            )}
          </div>

          {/* Stock badge + prices */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {verification.status === "running" ? (
              <span className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-white/60">
                Checking stock…
              </span>
            ) : verification.status === "no_signal" ? (
              <span className="rounded-full border border-[#c9a25e]/40 bg-[#c9a25e]/10 px-3 py-1 text-xs font-medium text-[#e8c98a]">
                Screenshot captured · live price &amp; stock not detected
              </span>
            ) : typeof inStock === "boolean" ? (
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold",
                  inStock
                    ? "border-emerald-300/40 bg-emerald-300/10 text-emerald-200"
                    : "border-[#b85d3b]/50 bg-[#b85d3b]/15 text-[#e08a6a]"
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    inStock ? "bg-emerald-300" : "bg-[#e08a6a]"
                  )}
                />
                {inStock ? "In stock (live)" : "Out of stock (live)"}
              </span>
            ) : (
              <span className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-white/50">
                Stock unknown (run verification)
              </span>
            )}

            {typeof livePriceUsd === "number" ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-300/40 bg-sky-300/10 px-3 py-1 text-xs font-semibold text-sky-200">
                <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Live price {formatCurrency(livePriceUsd, currency)}
              </span>
            ) : null}
          </div>

          <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-2">
              <dt className="text-white/45">Listed price</dt>
              <dd className="mt-0.5 font-semibold text-white">
                {formatCurrency(product.priceUsd, currency)}
              </dd>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-2">
              <dt className="text-white/45">Verified at</dt>
              <dd className="mt-0.5 font-semibold text-white">
                {verifiedAt
                  ? new Date(verifiedAt).toLocaleString("en-US", {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : verification.status === "no_signal"
                    ? "Not verified (no live signal)"
                    : "Not yet verified"}
              </dd>
            </div>
          </dl>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-white/10 px-5 py-4">
          {safeUrl ? (
            <a
              href={safeUrl}
              {...externalLinkProps}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-4 py-2 text-xs font-medium text-white/80 transition hover:bg-white/10 hover:text-white"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              Open store page
            </a>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#18120d] transition hover:bg-white/90"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
