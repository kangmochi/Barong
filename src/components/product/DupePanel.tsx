"use client";

import { ArrowLeftRight, Tag } from "lucide-react";
import type { PinWithProducts, ProductDoc } from "@/components/convex/functions";
import { EmptyState } from "@/components/ui/EmptyState";
import { cn } from "@/components/ui/cn";
import { formatCurrency, type CurrencyCode } from "@/types/barong";
import { externalLinkProps, sanitizeExternalUrl } from "./url";

/**
 * "Find Cheaper Dupe" swap panel: lists dupe products for the selected pin
 * with savings badges and a one-click swap that selects the dupe for the pin.
 */
export function DupePanel({
  pin,
  currency,
  currentProductId,
  actionsDisabled = false,
  onSwap,
  onFindDupes,
  className,
}: {
  pin: PinWithProducts;
  currency: CurrencyCode;
  currentProductId?: string;
  actionsDisabled?: boolean;
  onSwap?: (product: ProductDoc) => void;
  onFindDupes?: (pin: PinWithProducts) => void;
  className?: string;
}) {
  const dupes = pin.products.filter((p) => p.kind === "dupe");

  return (
    <section
      className={cn(
        "rounded-2xl border border-emerald-300/20 bg-emerald-300/5 p-4",
        className
      )}
      aria-label="Affordable alternatives panel"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-emerald-200">
          <Tag className="h-4 w-4" aria-hidden="true" />
          Affordable alternatives
        </h3>
        {onFindDupes ? (
          <button
            type="button"
            disabled={actionsDisabled}
            onClick={() => onFindDupes(pin)}
            title={
              actionsDisabled
                ? "Connect the Convex backend to search alternatives"
                : "Re-run sourcing for this pin"
            }
            className="rounded-full border border-emerald-300/30 px-3 py-1 text-[11px] font-medium text-emerald-200 transition hover:bg-emerald-300/10 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Find alternatives
          </button>
        ) : null}
      </div>

      {dupes.length === 0 ? (
        <EmptyState
          icon={<Tag className="h-5 w-5" aria-hidden="true" />}
          title="No alternatives sourced yet"
          description="Affordable alternatives appear here after Firecrawl and Mastra finish sourcing this pin."
          className="border-emerald-300/20 bg-transparent py-6"
        />
      ) : (
        <ul className="space-y-2">
          {dupes.map((dupe) => {
            const safeUrl = sanitizeExternalUrl(dupe.productUrl);
            const isCurrent = currentProductId === dupe._id;
            return (
              <li
                key={dupe._id}
                className={cn(
                  "flex items-center gap-3 rounded-xl border p-3",
                  isCurrent
                    ? "border-emerald-300/50 bg-emerald-300/10"
                    : "border-white/10 bg-[#0f0c09]/60"
                )}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-white">
                    {dupe.title}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-white/50">
                    {dupe.storeName} ·{" "}
                    <span className="font-semibold text-emerald-300">
                      {formatCurrency(dupe.priceUsd, currency)}
                    </span>
                    {dupe.savingsPercent ? (
                      <span className="ml-1.5 rounded-full bg-emerald-300/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                        −{Math.round(dupe.savingsPercent)}%
                      </span>
                    ) : null}
                  </p>
                </div>
                {safeUrl ? (
                  <a
                    href={safeUrl}
                    {...externalLinkProps}
                    aria-label={`Open ${dupe.title} at ${dupe.storeName}`}
                    className="text-[11px] text-white/50 underline-offset-2 transition hover:text-white hover:underline"
                  >
                    Store
                  </a>
                ) : null}
                <button
                  type="button"
                  disabled={actionsDisabled || isCurrent}
                  onClick={() => onSwap?.(dupe)}
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-300/15 px-3 py-1.5 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-300/25 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
                  {isCurrent ? "Swapped" : "Swap in"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
