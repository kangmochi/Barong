"use client";

import { useAuth } from "@workos-inc/authkit-nextjs/components";
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  FolderOpen,
  LayoutGrid,
  Loader2,
  Lock,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AuthControls } from "@/components/auth/AuthControls";
import type { RoomDoc } from "@/components/convex/functions";
import { useMyRooms } from "@/components/convex/hooks";
import { sanitizeImageUrl } from "@/components/product/url";
import { BatikBackdrop } from "@/components/ui/BatikPattern";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import {
  formatCurrency,
  SUPPORTED_CURRENCIES,
  type CurrencyCode,
} from "@/types/barong";

const PAGE_SIZE = 24;

type AuthUserSummary = {
  id: string;
  email?: string | null;
  firstName?: string | null;
};

/**
 * Isolated per-user paginated rooms list (RC-08).
 * Mounted with `key={user.id}` from `MyRoomsView` AND additionally keyed by
 * `user.id` internally so direct Account A -> Account B identity transitions
 * NEVER render stale cached pages from Account A for even a single frame.
 */
function OwnedRoomsList({ user }: { user: AuthUserSummary }) {
  const ownerId = user.id;
  const [activeCursor, setActiveCursor] = useState<string | null>(null);
  const [pagesByOwner, setPagesByOwner] = useState<
    Record<string, Record<string, RoomDoc[]>>
  >({});
  const [cursorOrderByOwner, setCursorOrderByOwner] = useState<
    Record<string, string[]>
  >({});

  const {
    rooms: currentPageRooms,
    nextCursor,
    isDone,
    isLoading,
    backendStatus,
  } = useMyRooms(activeCursor, PAGE_SIZE);

  // Store loaded cursor pages strictly under `ownerId` and filter to rooms
  // owned by `ownerId` (defense-in-depth against transient auth transitions).
  useEffect(() => {
    if (
      isLoading ||
      (backendStatus !== "live" && backendStatus !== "empty")
    ) {
      return;
    }
    const key = activeCursor ?? "__first__";
    const ownerScoped = currentPageRooms.filter(
      (room) => !room.ownerId || room.ownerId === ownerId
    );
    setPagesByOwner((prev) => ({
      ...prev,
      [ownerId]: {
        ...(prev[ownerId] ?? {}),
        [key]: ownerScoped,
      },
    }));
    setCursorOrderByOwner((prev) => {
      const existing = prev[ownerId] ?? ["__first__"];
      return existing.includes(key)
        ? prev
        : { ...prev, [ownerId]: [...existing, key] };
    });
  }, [ownerId, activeCursor, currentPageRooms, isLoading, backendStatus]);

  const activeKey = activeCursor ?? "__first__";

  const rooms = useMemo(() => {
    const pages = pagesByOwner[ownerId] ?? {};
    const order = cursorOrderByOwner[ownerId] ?? ["__first__"];
    const effectiveOrder = order.includes(activeKey)
      ? order
      : [...order, activeKey];
    const byId = new Map<string, RoomDoc>();
    for (const key of effectiveOrder) {
      const page =
        key === activeKey &&
        !isLoading &&
        (backendStatus === "live" || backendStatus === "empty")
          ? currentPageRooms
          : (pages[key] ?? []);
      for (const room of page) {
        if (room.ownerId && room.ownerId !== ownerId) continue;
        byId.set(room._id, room);
      }
    }
    // Stable newest-first ordering even if new rooms shift cursor boundaries.
    return [...byId.values()].sort(
      (a, b) =>
        b.createdAt - a.createdAt || b._creationTime - a._creationTime
    );
  }, [
    ownerId,
    activeKey,
    currentPageRooms,
    isLoading,
    backendStatus,
    cursorOrderByOwner,
    pagesByOwner,
  ]);

  const initialLoading =
    isLoading && activeCursor === null && rooms.length === 0;
  const loadingMore = isLoading && activeCursor !== null;

  if (backendStatus === "preview") {
    return (
      <div data-backend-status="preview" className="mx-auto mt-14 max-w-lg">
        <EmptyState
          icon={<Eye className="h-6 w-6 text-[#c9a25e]" aria-hidden="true" />}
          title="Preview mode"
          description="Saved rooms require the live Convex backend (NEXT_PUBLIC_CONVEX_URL). Explore the demo rooms or connect Convex to load your personal library."
          action={
            <Link
              href="/studio/bale-bali-living-pavilion"
              className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#18120d] shadow transition hover:bg-white/90"
            >
              Open demo room
            </Link>
          }
        />
      </div>
    );
  }

  if (backendStatus === "timeout") {
    return (
      <div data-backend-status="timeout" className="mx-auto mt-14 max-w-lg">
        <EmptyState
          tone="error"
          title="Backend timeout"
          description="Could not reach the Convex backend in time to load your saved rooms. Refresh to try again."
          action={
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#18120d] shadow transition hover:bg-white/90"
            >
              Retry
            </button>
          }
        />
      </div>
    );
  }

  if (initialLoading) {
    return (
      <div
        data-backend-status="loading"
        className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3"
      >
        <Skeleton className="h-72 rounded-3xl" />
        <Skeleton className="h-72 rounded-3xl" />
        <Skeleton className="h-72 rounded-3xl" />
      </div>
    );
  }

  if (rooms.length === 0) {
    return (
      <div data-backend-status="empty" className="mx-auto mt-16 max-w-lg">
        <EmptyState
          icon={
            <FolderOpen className="h-6 w-6 text-[#c9a25e]" aria-hidden="true" />
          }
          title="No saved rooms yet"
          description="My Rooms shows rooms uploaded while signed in with WorkOS. Upload your first room photo to scan, source, and save it here automatically."
          action={
            <Link
              href="/studio/new"
              className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#18120d] shadow transition hover:bg-white/90"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              Upload your first room
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div data-backend-status="live">
      <p className="mt-6 text-xs text-white/55">
        Showing {rooms.length} saved room{rooms.length === 1 ? "" : "s"} owned
        by{" "}
        <span className="font-medium text-white/85">
          {user.firstName ? `${user.firstName} (${user.email})` : user.email}
        </span>
        {" · "}WorkOS account rooms only (guest rooms stay bound to your browser
        session).
      </p>

      <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {rooms.map((room) => {
          const imgSrc = sanitizeImageUrl(room.imageUrl);
          const code: CurrencyCode = SUPPORTED_CURRENCIES.includes(
            room.currency as CurrencyCode
          )
            ? (room.currency as CurrencyCode)
            : "USD";
          return (
            <Link
              key={room._id}
              href={`/studio/${room.slug}`}
              className="group overflow-hidden rounded-3xl border border-white/10 bg-[#18120d]/80 transition hover:border-[#c9a25e]/50 hover:bg-[#18120d]"
            >
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#0f0c09]">
                {imgSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={imgSrc}
                    alt={room.title}
                    className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]"
                  />
                ) : null}
                <span className="absolute left-3 top-3 rounded-full border border-white/15 bg-[#0f0c09]/80 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white/85 backdrop-blur-md">
                  {room.mode}
                </span>
                <span className="absolute right-3 top-3 rounded-full border border-white/15 bg-[#0f0c09]/80 px-2.5 py-0.5 text-[10px] font-medium capitalize text-[#e8c98a] backdrop-blur-md">
                  {room.scanStatus}
                </span>
              </div>
              <div className="p-4">
                <h2 className="truncate text-base font-semibold text-white">
                  {room.title}
                </h2>
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-white/55">
                  {room.roomStyleSummary ??
                    "Saved Barong studio room ready for pinning and sourcing."}
                </p>
                <div className="mt-4 flex items-center justify-between text-xs">
                  <span className="text-white/50">
                    {room.budgetLimitUsd
                      ? `Budget ${formatCurrency(room.budgetLimitUsd, code)}`
                      : `Currency ${code}`}
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-[#e8c98a] transition group-hover:translate-x-0.5">
                    Open studio
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      {!isDone && nextCursor ? (
        <div className="mt-8 flex justify-center">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => setActiveCursor(nextCursor)}
            className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-5 py-2 text-xs font-semibold text-white/85 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loadingMore ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : null}
            {loadingMore ? "Loading…" : "Load more rooms"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Saved personal rooms dashboard for WorkOS-authenticated users (`/studio/mine`).
 * Uses true Convex cursor pagination (`nextCursor`) with no hard 100-room cap,
 * synchronous per-user cache isolation (`key={user.id}`), and explicit
 * `preview`, `timeout`, `error` (via `ConvexErrorBoundary`), `loading`, and
 * `empty` states.
 */
export function MyRoomsView() {
  const { user, loading: authLoading } = useAuth();

  return (
    <div className="relative min-h-screen overflow-hidden">
      <BatikBackdrop className="opacity-20" />
      <div className="relative mx-auto max-w-6xl px-5 py-8 md:px-8">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              aria-label="Back home"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 text-white/70 transition hover:bg-white/10 hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Link>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#c9a25e]">
                WorkOS Personal Library
              </p>
              <h1 className="mt-0.5 flex items-center gap-2 text-2xl font-semibold tracking-tight text-white">
                <LayoutGrid
                  className="h-5 w-5 text-[#c9a25e]"
                  aria-hidden="true"
                />
                My Rooms
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <AuthControls />
            <Link
              href="/studio/new"
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#18120d] shadow transition hover:bg-white/90"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Upload room
            </Link>
          </div>
        </div>

        {/* Auth & Backend State Gates */}
        {authLoading ? (
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-72 rounded-3xl" />
            <Skeleton className="h-72 rounded-3xl" />
            <Skeleton className="h-72 rounded-3xl" />
          </div>
        ) : !user ? (
          <div className="mx-auto mt-16 max-w-lg">
            <EmptyState
              icon={
                <Lock className="h-6 w-6 text-[#c9a25e]" aria-hidden="true" />
              }
              title="Sign in to view your saved rooms"
              description="Signing in with WorkOS AuthKit locks every room you upload to your account so you can revisit, edit pins, adjust settings, and optimize budgets anytime."
              action={
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <a
                    href="/sign-in?returnTo=/studio/mine"
                    className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#18120d] shadow transition hover:bg-white/90"
                  >
                    Sign in with WorkOS
                  </a>
                  <Link
                    href="/studio/bale-bali-living-pavilion"
                    className="rounded-full border border-white/15 px-5 py-2.5 text-sm font-medium text-white/80 transition hover:bg-white/10"
                  >
                    Explore Demo Room
                  </Link>
                </div>
              }
            />
          </div>
        ) : (
          <OwnedRoomsList key={user.id} user={user} />
        )}
      </div>
    </div>
  );
}
