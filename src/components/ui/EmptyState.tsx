import type { ReactNode } from "react";
import { AlertTriangle, PackageSearch } from "lucide-react";
import { cn } from "@/components/ui/cn";

/**
 * Empty & error states (Mistral 5 Nano polish task). Use `tone="error"` for
 * failures, default tone for genuinely empty collections.
 */
export function EmptyState({
  icon,
  title,
  description,
  action,
  tone = "default",
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  tone?: "default" | "error";
  className?: string;
}) {
  const Icon = tone === "error" ? AlertTriangle : PackageSearch;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-10 text-center",
        tone === "error"
          ? "border-[#b85d3b]/50 bg-[#b85d3b]/10"
          : "border-white/15 bg-white/5",
        className
      )}
    >
      <div
        className={cn(
          "mb-3 flex h-11 w-11 items-center justify-center rounded-full",
          tone === "error"
            ? "bg-[#b85d3b]/20 text-[#e08a6a]"
            : "bg-white/10 text-white/70"
        )}
      >
        {icon ?? <Icon className="h-5 w-5" />}
      </div>
      <p className="text-sm font-semibold text-white">{title}</p>
      {description ? (
        <p className="mt-1 max-w-sm text-xs leading-relaxed text-white/60">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
