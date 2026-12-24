import { cn } from "@/components/ui/cn";

/**
 * Subtle Indonesian Batik Kawung geometric background overlay + ornamental
 * section divider in warm antique gold (#c9a25e) to give lower sections
 * authentic cultural warmth without distracting from content.
 */
export function BatikBackdrop({
  className,
  opacityClassName = "opacity-[0.06]",
}: {
  className?: string;
  opacityClassName?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 overflow-hidden",
        className
      )}
    >
      <svg
        className={cn("h-full w-full text-[#c9a25e]", opacityClassName)}
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern
            id="barong-batik-kawung"
            width="72"
            height="72"
            patternUnits="userSpaceOnUse"
          >
            {/* Classic Javanese Kawung four-petal geometry */}
            <ellipse
              cx="36"
              cy="18"
              rx="8.5"
              ry="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
            />
            <ellipse
              cx="36"
              cy="54"
              rx="8.5"
              ry="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
            />
            <ellipse
              cx="18"
              cy="36"
              rx="16"
              ry="8.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
            />
            <ellipse
              cx="54"
              cy="36"
              rx="16"
              ry="8.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
            />
            {/* Corner diagonal motifs */}
            <circle cx="36" cy="36" r="3" fill="currentColor" opacity="0.65" />
            <circle cx="0" cy="0" r="2.2" fill="currentColor" opacity="0.5" />
            <circle cx="72" cy="0" r="2.2" fill="currentColor" opacity="0.5" />
            <circle cx="0" cy="72" r="2.2" fill="currentColor" opacity="0.5" />
            <circle cx="72" cy="72" r="2.2" fill="currentColor" opacity="0.5" />
            {/* Subtle dotted cecek accents */}
            <circle cx="36" cy="18" r="1.2" fill="currentColor" />
            <circle cx="36" cy="54" r="1.2" fill="currentColor" />
            <circle cx="18" cy="36" r="1.2" fill="currentColor" />
            <circle cx="54" cy="36" r="1.2" fill="currentColor" />
            <path
              d="M36 0 L72 36 L36 72 L0 36 Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.6"
              strokeDasharray="2 4"
              opacity="0.55"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#barong-batik-kawung)" />
      </svg>
      {/* Warm soft radial vignette to keep cards popping cleanly */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(201,162,94,0.09),transparent_62%)]" />
    </div>
  );
}

export function BatikDivider({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("mx-auto flex max-w-7xl items-center gap-4 px-5 md:px-8", className)}
    >
      <div className="h-px flex-1 bg-gradient-to-r from-transparent via-[#c9a25e]/35 to-[#c9a25e]/20" />
      <svg
        width="64"
        height="18"
        viewBox="0 0 64 18"
        fill="none"
        className="shrink-0 text-[#c9a25e]/70"
      >
        <path
          d="M2 9 L14 3 L26 9 L14 15 Z M38 9 L50 3 L62 9 L50 15 Z"
          stroke="currentColor"
          strokeWidth="1"
        />
        <path
          d="M26 9 L32 2 L38 9 L32 16 Z"
          fill="currentColor"
          fillOpacity="0.2"
          stroke="currentColor"
          strokeWidth="1.2"
        />
        <circle cx="32" cy="9" r="2" fill="currentColor" />
      </svg>
      <div className="h-px flex-1 bg-gradient-to-l from-transparent via-[#c9a25e]/35 to-[#c9a25e]/20" />
    </div>
  );
}
