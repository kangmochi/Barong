"use client";

import { ArrowRight, Eye, ScanLine } from "lucide-react";
import Link from "next/link";
import { useDemoRooms } from "@/components/convex/hooks";
import { sanitizeImageUrl } from "@/components/product/url";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { cn } from "@/components/ui/cn";

/**
 * Demo room grid for the homepage. Lists live Convex demo rooms when the
 * backend is connected; otherwise shows clearly-badged preview fixtures.
 */
export function DemoRoomGrid() {
  const { rooms, isLoading, isLive } = useDemoRooms();

  if (isLoading) {
    return (
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="overflow-hidden rounded-3xl border border-white/10 bg-[#18120d]"
          >
            <Skeleton className="aspect-[16/10] w-full rounded-none" />
            <div className="space-y-2 p-5">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (rooms.length === 0) {
    return (
      <EmptyState
        title="No demo rooms yet"
        description="The Convex backend is connected but no demo rooms have been seeded. Run the seed mutation from the studio or `npx convex run seed:seedDemoRooms`."
      />
    );
  }

  return (
    <div>
      {!isLive ? (
        <p className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-[#c9a25e]/40 bg-[#c9a25e]/10 px-3 py-1 text-xs text-[#c9a25e]">
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          Preview data — connect Convex (`npx convex dev`) for live rooms
        </p>
      ) : null}
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {rooms.map((room) => {
          const imageSrc = sanitizeImageUrl(room.imageUrl);
          return (
          <Link
            key={room._id}
            href={`/studio/${room.slug}`}
            className="group overflow-hidden rounded-3xl border border-white/10 bg-[#18120d] transition duration-300 hover:-translate-y-1 hover:border-white/25 hover:shadow-2xl"
          >
            <div className="relative aspect-[16/10] overflow-hidden bg-[#0f0c09]">
              {imageSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={imageSrc}
                  alt={room.title}
                  className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                />
              ) : (
                <div className="flex h-full items-center justify-center bg-gradient-to-br from-[#18120d] to-[#0f0c09]">
                  <ScanLine className="h-10 w-10 text-white/25" aria-hidden="true" />
                </div>
              )}
              <span
                className={cn(
                  "absolute left-3 top-3 rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-wider backdrop-blur-md",
                  room.mode === "staging"
                    ? "bg-[#c9a25e]/20 text-[#e8c98a] border border-[#c9a25e]/40"
                    : "bg-white/15 text-white border border-white/25"
                )}
              >
                {room.mode === "staging" ? "Virtual Staging" : "Sourcing"}
              </span>
              {room.isDemo ? (
                <span className="absolute right-3 top-3 rounded-full border border-white/25 bg-black/40 px-3 py-1 text-[11px] font-medium text-white/80 backdrop-blur-md">
                  Demo
                </span>
              ) : null}
            </div>
            <div className="p-5">
              <h3 className="text-base font-semibold text-white transition group-hover:text-[#e8c98a]">
                {room.title}
              </h3>
              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-white/55">
                {room.roomStyleSummary ?? "A Barong demo space."}
              </p>
              <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-white/80 transition group-hover:text-white">
                Open room
                <ArrowRight
                  className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1"
                  aria-hidden="true"
                />
              </span>
            </div>
          </Link>
          );
        })}
      </div>
    </div>
  );
}
