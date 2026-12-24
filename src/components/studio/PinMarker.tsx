"use client";

import { Loader2 } from "lucide-react";
import { CategoryIcon } from "@/components/ui/CategoryIcon";
import { cn } from "@/components/ui/cn";

/**
 * Numbered frosted pin marker positioned over the room photo by percentage
 * coordinates (matches pins.xPercent / pins.yPercent in convex/schema.ts).
 */
export function PinMarker({
  pinNumber,
  label,
  category,
  xPercent,
  yPercent,
  selected = false,
  sourcing = false,
  onClick,
}: {
  pinNumber: number;
  label: string;
  category: string;
  xPercent: number;
  yPercent: number;
  selected?: boolean;
  sourcing?: boolean;
  onClick?: () => void;
}) {
  const number = String(pinNumber).padStart(2, "0");

  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onClick?.();
      }}
      style={{ left: `${xPercent}%`, top: `${yPercent}%` }}
      aria-label={`Pin ${number}: ${label}`}
      aria-pressed={selected}
      className="group absolute z-20 -translate-x-1/2 -translate-y-1/2"
    >
      <span className="relative flex h-10 w-10 items-center justify-center">
        {sourcing ? (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#c9a25e]/40 [animation-duration:1.8s]" />
        ) : null}
        <span
          className={cn(
            "relative flex h-10 w-10 items-center justify-center rounded-full border text-xs font-bold shadow-lg backdrop-blur-md transition duration-200 group-hover:scale-110",
            selected
              ? "border-[#c9a25e] bg-[#c9a25e]/90 text-[#18120d]"
              : "border-white/40 bg-[#18120d]/55 text-white group-hover:bg-[#18120d]/75"
          )}
        >
          {sourcing ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            number
          )}
        </span>
      </span>
      <span
        className={cn(
          "pointer-events-none absolute left-1/2 top-full z-30 mt-1.5 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border border-white/15 bg-[#18120d]/85 px-3 py-1 text-[11px] font-medium text-white shadow-lg backdrop-blur-md transition duration-200",
          selected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
        )}
      >
        <CategoryIcon category={category} className="h-3 w-3 text-[#c9a25e]" />
        {label}
      </span>
    </button>
  );
}
