import { cn } from "@/components/ui/cn";

/**
 * Custom Barong SVG emblem (user-authored vector mark in public/images/)
 * paired with the lowercase `barong` wordmark.
 */
export function BarongMark({
  className,
  iconClassName,
  withWordmark = true,
  variant = "white",
}: {
  className?: string;
  iconClassName?: string;
  withWordmark?: boolean;
  variant?: "white" | "black";
}) {
  const src =
    variant === "black"
      ? "/images/barong-logo-black.svg"
      : "/images/barong-logo-white.svg";

  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt="Barong mark"
        width={36}
        height={36}
        className={cn("h-9 w-9 shrink-0 object-contain", iconClassName)}
      />
      {withWordmark ? (
        <span className="text-lg font-semibold lowercase tracking-tight">
          barong
        </span>
      ) : null}
    </span>
  );
}
