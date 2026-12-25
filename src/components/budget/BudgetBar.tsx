"use client";

import { Check, Download, Link2, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import type { ProductDoc, RoomDoc } from "@/components/convex/functions";
import { cn } from "@/components/ui/cn";
import {
  CURRENCY_RATES_FROM_USD,
  CURRENCY_RATES_SOURCE,
  CURRENCY_RATES_UPDATED_AT,
  CURRENCY_SYMBOLS,
  SUPPORTED_CURRENCIES,
  formatCurrency,
  type CurrencyCode,
} from "@/types/barong";

/**
 * Budget bar: 9-currency switcher, live budget tracking against the room's
 * budgetLimitUsd, share-link copy and CSV export of the selected products.
 */

/**
 * Escape a CSV cell against spreadsheet formula injection: a leading
 * "=", "+", "-", "@" (or tab/CR) is prefixed with a single quote so Excel /
 * Sheets treats the cell as text, not a formula. Quotes are doubled per RFC 4180.
 */
function csvCell(value: string | number): string {
  // Collapse CR/LF newlines and neutralize any leading whitespace before Excel
  // formula triggers (=, +, -, @) to close CSV formula injection completely.
  const text = String(value).replace(/[\r\n]+/g, " ");
  const dangerous = /^[\s\t]*[=+\-@]/.test(text);
  const escaped = text.replace(/"/g, '""');
  return `"${dangerous ? "'" : ""}${escaped}"`;
}

function buildCsv(products: ProductDoc[], currency: CurrencyCode): string {
  const rate = CURRENCY_RATES_FROM_USD[currency];
  const isUsd = currency === "USD";
  const header = isUsd
    ? ["title", "store", "kind", "tier", "price_usd", "in_stock", "url"]
    : [
        "title",
        "store",
        "kind",
        "tier",
        "price_usd",
        `price_${currency.toLowerCase()}`,
        "in_stock",
        "url",
      ];
  const rows = products.map((p) => {
    const kindLabel = p.kind === "dupe" ? "alternative" : p.kind;
    const base = isUsd
      ? [
          p.title,
          p.storeName,
          kindLabel,
          p.tier,
          p.priceUsd.toFixed(2),
          p.inStock === undefined ? "" : p.inStock ? "yes" : "no",
          p.productUrl,
        ]
      : [
          p.title,
          p.storeName,
          kindLabel,
          p.tier,
          p.priceUsd.toFixed(2),
          currency === "IDR" || currency === "JPY" || currency === "KRW"
            ? String(Math.round(p.priceUsd * rate))
            : (p.priceUsd * rate).toFixed(2),
          p.inStock === undefined ? "" : p.inStock ? "yes" : "no",
          p.productUrl,
        ];
    return base.map((cell) => csvCell(cell)).join(",");
  });
  return [header.join(","), ...rows].join("\n");
}

export function BudgetBar({
  room,
  products,
  currency,
  onCurrencyChange,
  className,
}: {
  room: RoomDoc;
  products: ProductDoc[];
  currency: CurrencyCode;
  onCurrencyChange: (currency: CurrencyCode) => void;
  className?: string;
}) {
  const [shareState, setShareState] = useState<"idle" | "copied" | "error">("idle");

  const totalUsd = useMemo(
    () => products.reduce((sum, p) => sum + p.priceUsd, 0),
    [products]
  );
  const budgetUsd = room.budgetLimitUsd;
  const ratio =
    budgetUsd && budgetUsd > 0 ? Math.min(totalUsd / budgetUsd, 1) : null;
  const overBudget = budgetUsd !== undefined && totalUsd > budgetUsd;

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setShareState("copied");
      window.setTimeout(() => setShareState("idle"), 2000);
    } catch {
      setShareState("error");
      window.setTimeout(() => setShareState("idle"), 2500);
    }
  };

  const handleExportCsv = () => {
    const csv = buildCsv(products, currency);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `barong-${room.slug}-products.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-white/10 bg-[#18120d]/70 px-4 py-3 backdrop-blur-md",
        className
      )}
    >
      {/* 9-currency switcher */}
      <div
        className="flex items-center gap-1 overflow-x-auto no-scrollbar"
        role="group"
        aria-label="Display currency"
      >
        {SUPPORTED_CURRENCIES.map((code) => (
          <button
            key={code}
            type="button"
            onClick={() => onCurrencyChange(code)}
            aria-pressed={currency === code}
            title={`${code} (${CURRENCY_SYMBOLS[code]}) · ${CURRENCY_RATES_SOURCE} (${CURRENCY_RATES_UPDATED_AT})`}
            className={cn(
              "rounded-full px-2.5 py-1 text-[11px] font-semibold transition",
              currency === code
                ? "bg-white text-[#18120d]"
                : "text-white/55 hover:bg-white/10 hover:text-white"
            )}
          >
            {code}
          </button>
        ))}
      </div>

      {/* Live budget */}
      <div className="flex min-w-[180px] flex-1 items-center gap-3">
        <Wallet className="h-4 w-4 shrink-0 text-[#c9a25e]" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="font-semibold text-white">
              {formatCurrency(totalUsd, currency)}
              <span className="ml-1 font-normal text-white/45">
                / {products.length} piece{products.length === 1 ? "" : "s"}
              </span>
            </span>
            {budgetUsd ? (
              <span
                className={cn(
                  "font-medium",
                  overBudget ? "text-[#e08a6a]" : "text-white/55"
                )}
              >
                of {formatCurrency(budgetUsd, currency)}
                {overBudget ? " (over budget)" : ""}
              </span>
            ) : null}
          </div>
          {ratio !== null ? (
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
              <div
                className={cn(
                  "h-full rounded-full transition-all duration-500",
                  overBudget ? "bg-[#b85d3b]" : "bg-[#c9a25e]"
                )}
                style={{ width: `${Math.max(ratio * 100, 2)}%` }}
              />
            </div>
          ) : null}
        </div>
      </div>

      {/* Share + CSV export */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void handleShare()}
          className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-xs font-medium text-white/80 transition hover:bg-white/10 hover:text-white"
        >
          {shareState === "copied" ? (
            <Check className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
          ) : (
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {shareState === "copied"
            ? "Link copied"
            : shareState === "error"
              ? "Copy URL manually"
              : "Share"}
        </button>
        <button
          type="button"
          onClick={handleExportCsv}
          disabled={products.length === 0}
          className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-xs font-medium text-white/80 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          CSV
        </button>
      </div>
    </div>
  );
}
