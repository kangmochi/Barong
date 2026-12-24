"use client";

import { MousePointerClick, ScanLine } from "lucide-react";
import { useRef } from "react";
import type { Id } from "@convex/_generated/dataModel";
import type { PinWithProducts, RoomDoc } from "@/components/convex/functions";
import { sanitizeImageUrl } from "@/components/product/url";
import { PinMarker } from "@/components/studio/PinMarker";
import { cn } from "@/components/ui/cn";

/**
 * Left pane of the studio: the interactive room photo with numbered pins.
 * Clicking a pin selects it; clicking empty canvas reports the click position
 * (percent coordinates, clamped to the 2–98 range used by VisionPinItemSchema)
 * so the workspace can open the Point-to-Scan / staging pin form.
 */

function clampPercent(value: number): number {
  return Math.min(98, Math.max(2, Math.round(value * 10) / 10));
}

export function RoomCanvas({
  room,
  pins,
  selectedPinId,
  onSelectPin,
  onCanvasClick,
  className,
}: {
  room: RoomDoc;
  pins: PinWithProducts[];
  selectedPinId: Id<"pins"> | null;
  onSelectPin: (pinId: Id<"pins">) => void;
  onCanvasClick: (xPercent: number, yPercent: number) => void;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const isStaging = room.mode === "staging";
  const imageSrc = sanitizeImageUrl(room.imageUrl);

  const handleCanvasClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const xPercent = clampPercent(((event.clientX - rect.left) / rect.width) * 100);
    const yPercent = clampPercent(((event.clientY - rect.top) / rect.height) * 100);
    onCanvasClick(xPercent, yPercent);
  };

  return (
    <div className={cn("w-full", className)}>
      <div
        ref={containerRef}
        role="button"
        tabIndex={0}
        aria-label={
          isStaging
            ? "Room canvas — click to place a staging pin"
            : "Room canvas — click to scan a spot"
        }
        onClick={handleCanvasClick}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onCanvasClick(50, 50);
          }
        }}
        className={cn(
          "relative aspect-[4/3] w-full cursor-crosshair select-none overflow-hidden rounded-3xl border border-white/10 bg-[#0f0c09]",
          "focus:outline-none focus:ring-2 focus:ring-[#c9a25e]/60"
        )}
      >
        {imageSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imageSrc}
            alt={room.title}
            draggable={false}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-[#18120d] via-[#0f0c09] to-[#18120d]">
            <ScanLine className="h-10 w-10 text-white/20" aria-hidden="true" />
            <p className="max-w-[260px] text-center text-xs leading-relaxed text-white/40">
              Empty staging canvas — click anywhere to place your first pin, or
              upload a room photo.
            </p>
          </div>
        )}

        {/* Numbered pins */}
        {pins.map((pin) => (
          <PinMarker
            key={pin._id}
            pinNumber={pin.pinNumber}
            label={pin.label}
            category={pin.category}
            xPercent={pin.xPercent}
            yPercent={pin.yPercent}
            selected={selectedPinId === pin._id}
            sourcing={pin.sourcingStatus === "searching"}
            onClick={() => onSelectPin(pin._id)}
          />
        ))}

        {/* Mode hint chip */}
        <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-1.5 rounded-full border border-white/15 bg-[#18120d]/70 px-3 py-1.5 text-[11px] text-white/75 backdrop-blur-md">
          <MousePointerClick className="h-3.5 w-3.5 text-[#c9a25e]" aria-hidden="true" />
          {isStaging
            ? "Click anywhere to stage a piece"
            : "Point-to-scan: click any piece to pin it"}
        </div>

        {/* Scan status chip */}
        <div className="pointer-events-none absolute right-3 top-3">
          <span
            className={cn(
              "rounded-full border px-3 py-1 text-[11px] font-semibold uppercase tracking-wider backdrop-blur-md",
              room.scanStatus === "ready"
                ? "border-emerald-300/40 bg-emerald-300/10 text-emerald-200"
                : room.scanStatus === "scanning"
                  ? "border-[#c9a25e]/40 bg-[#c9a25e]/10 text-[#e8c98a]"
                  : room.scanStatus === "error"
                    ? "border-[#b85d3b]/50 bg-[#b85d3b]/15 text-[#e08a6a]"
                    : "border-white/15 bg-white/5 text-white/60"
            )}
          >
            {room.scanStatus === "scanning" ? "Scanning…" : room.scanStatus}
          </span>
        </div>
      </div>
    </div>
  );
}
