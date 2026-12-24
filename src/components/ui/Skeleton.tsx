import { cn } from "@/components/ui/cn";

/** Pulsing placeholder used for every loading state in Barong. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("animate-pulse rounded-md bg-white/10", className)}
    />
  );
}

export function ProductCardSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-white/10 bg-[#18120d]/70 p-4",
        className
      )}
    >
      <div className="flex gap-3">
        <Skeleton className="h-20 w-20 shrink-0 rounded-xl" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-3 w-1/2" />
          <Skeleton className="h-5 w-20" />
        </div>
      </div>
    </div>
  );
}

export function CanvasSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "relative aspect-[4/3] w-full overflow-hidden rounded-3xl border border-white/10 bg-[#18120d]",
        className
      )}
    >
      <Skeleton className="absolute inset-0 rounded-none" />
      <Skeleton className="absolute left-[30%] top-[40%] h-10 w-10 rounded-full" />
      <Skeleton className="absolute left-[60%] top-[25%] h-10 w-10 rounded-full" />
      <Skeleton className="absolute left-[50%] top-[70%] h-10 w-10 rounded-full" />
    </div>
  );
}
