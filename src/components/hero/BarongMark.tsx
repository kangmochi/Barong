import { cn } from "@/components/ui/cn";

/**
 * Geometric Barong mask mark + lowercase wordmark.
 * Abstract triangular crown, eyes and fanged smile built from simple polygons.
 */
export function BarongMark({
  className,
  iconClassName,
  withWordmark = true,
}: {
  className?: string;
  iconClassName?: string;
  withWordmark?: boolean;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <svg
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className={cn("h-8 w-8", iconClassName)}
      >
        {/* Face / crown outline */}
        <path
          d="M16 3 L26 9 V17 L16 29 L6 17 V9 Z"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        {/* Crown spikes */}
        <path
          d="M16 3 V9 M6 9 L11 12 M26 9 L21 12"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        {/* Eyes */}
        <circle cx="11.5" cy="15.5" r="1.7" fill="currentColor" />
        <circle cx="20.5" cy="15.5" r="1.7" fill="currentColor" />
        {/* Fanged smile */}
        <path
          d="M11 20.5 Q16 24.5 21 20.5"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <path
          d="M13.5 21.5 V24 M18.5 21.5 V24"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
      {withWordmark ? (
        <span className="text-lg font-semibold lowercase tracking-tight">
          barong
        </span>
      ) : null}
    </span>
  );
}
