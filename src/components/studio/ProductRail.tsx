"use client";

import { MousePointerClick, ShieldCheck } from "lucide-react";
import type { Id } from "@convex/_generated/dataModel";
import type { PinWithProducts, ProductDoc } from "@/components/convex/functions";
import { DupePanel } from "@/components/product/DupePanel";
import { ProductCard } from "@/components/product/ProductCard";
import { CategoryIcon } from "@/components/ui/CategoryIcon";
import { EmptyState } from "@/components/ui/EmptyState";
import { cn } from "@/components/ui/cn";
import type { CurrencyCode } from "@/types/barong";

/**
 * Right pane of the studio: real-time product cards for the selected pin
 * (sourced by Firecrawl + Mastra via Convex), the Find Cheaper Dupe swap
 * panel, and per-product "Verify Live Price (Anchor Browser)" actions.
 */
export function ProductRail({
  pin,
  currency,
  isLive,
  isDemo = false,
  selectedProductId,
  verifyingProductId,
  votedProductIds,
  voteCounts,
  onSelectProduct,
  onVerify,
  onVote,
  onFindDupe,
  onSwapDupe,
  className,
}: {
  pin: PinWithProducts | null;
  currency: CurrencyCode;
  isLive: boolean;
  isDemo?: boolean;
  selectedProductId: Id<"products"> | null;
  verifyingProductId: Id<"products"> | null;
  votedProductIds: ReadonlySet<string>;
  voteCounts?: Record<string, number>;
  onSelectProduct: (product: ProductDoc) => void;
  onVerify: (product: ProductDoc) => void;
  onVote: (product: ProductDoc) => void;
  onFindDupe: (pin: PinWithProducts) => void;
  onSwapDupe: (product: ProductDoc) => void;
  className?: string;
}) {
  if (!pin) {
    return (
      <EmptyState
        icon={<MousePointerClick className="h-5 w-5" aria-hidden="true" />}
        title="Select a pin to see products"
        description="Click a numbered pin on the room photo, or click any spot to pin a new piece."
        className={className}
      />
    );
  }

  const matches = pin.products.filter((p) => p.kind === "match");
  const actionsDisabled = !isLive;

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      {/* Pin header */}
      <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#18120d]/70 px-4 py-3 backdrop-blur-md">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#c9a25e]/50 bg-[#c9a25e]/15 text-xs font-bold text-[#e8c98a]">
          {String(pin.pinNumber).padStart(2, "0")}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold text-white">
            {pin.label}
          </h3>
          <p className="mt-0.5 flex items-center gap-1.5 text-[11px] capitalize text-white/50">
            <CategoryIcon category={pin.category} className="h-3 w-3" />
            {pin.category}
            <span aria-hidden="true">·</span>
            <span
              className={cn(
                "normal-case",
                pin.sourcingStatus === "ready"
                  ? "text-emerald-300"
                  : pin.sourcingStatus === "error"
                    ? "text-[#e08a6a]"
                    : "text-[#e8c98a]"
              )}
            >
              {pin.sourcingStatus === "searching"
                ? "Sourcing live…"
                : pin.sourcingStatus}
            </span>
          </p>
        </div>
        <span className="hidden items-center gap-1 rounded-full border border-sky-300/30 bg-sky-300/10 px-2.5 py-1 text-[10px] font-semibold text-sky-200 sm:inline-flex">
          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
          Anchor-verifiable
        </span>
      </div>

      {/* Match products */}
      {matches.length === 0 ? (
        <EmptyState
          title="No store matches yet"
          description={
            isLive
              ? "Sourcing runs automatically after a scan. Use “Find alternatives” below to re-run it for this pin."
              : "Preview mode: connect the Convex backend to source live store products."
          }
        />
      ) : (
        <div className="flex flex-col gap-3">
          {matches.map((product) => (
            <ProductCard
              key={product._id}
              product={product}
              currency={currency}
              isSelected={selectedProductId === product._id}
              isVerifying={verifyingProductId === product._id}
              voted={votedProductIds.has(product._id)}
              voteCount={voteCounts?.[product._id] ?? 0}
              actionsDisabled={actionsDisabled}
              onSelect={onSelectProduct}
              onVerify={onVerify}
              onVote={onVote}
              onFindDupe={isDemo ? undefined : () => onFindDupe(pin)}
            />
          ))}
        </div>
      )}

      {/* Find Cheaper Dupe swap panel */}
      <DupePanel
        pin={pin}
        currency={currency}
        currentProductId={selectedProductId ?? pin.selectedProductId}
        verifyingProductId={verifyingProductId}
        actionsDisabled={actionsDisabled}
        sourcingDisabled={isDemo}
        onSwap={onSwapDupe}
        onVerify={onVerify}
        onFindDupes={onFindDupe}
      />
    </div>
  );
}
