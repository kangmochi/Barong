"use client";

import { useAuth } from "@workos-inc/authkit-nextjs/components";
import {
  ArrowLeft,
  Eye,
  Loader2,
  Plus,
  ScanLine,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { Id } from "@convex/_generated/dataModel";
import { AuthControls } from "@/components/auth/AuthControls";
import { BudgetBar } from "@/components/budget/BudgetBar";
import type {
  PinWithProducts,
  ProductDoc,
} from "@/components/convex/functions";
import {
  useBarongMutations,
  useRoomDetail,
  useRoomVotes,
} from "@/components/convex/hooks";
import { LiveProofModal, type VerificationView } from "@/components/studio/LiveProofModal";
import { ProductRail } from "@/components/studio/ProductRail";
import { RoomCanvas } from "@/components/studio/RoomCanvas";
import { CategoryIcon, PIN_CATEGORIES } from "@/components/ui/CategoryIcon";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/EmptyState";
import { CanvasSkeleton, ProductCardSkeleton, Skeleton } from "@/components/ui/Skeleton";
import { ensureServerGuestKey, getCachedGuestKey } from "@/lib/guest-key";
import { formatFallbackSummary } from "@/lib/ai/product-persistence";
import { captureBarongError, traceScan, traceSourcing, traceVerification } from "@/lib/sentry/trace";
import {
  formatCurrency,
  SUPPORTED_CURRENCIES,
  type CurrencyCode,
} from "@/types/barong";

/**
 * Barong Room Workspace — editorial two-pane layout (zero chat bubbles):
 * left = interactive RoomCanvas with pins + point-to-scan, right = live
 * product rail with dupe swapping and Anchor Browser verification.
 *
 * Runs against the live Convex backend when configured; otherwise falls back
 * to clearly-badged local preview fixtures with local-only interactions.
 */

type PendingPin = { xPercent: number; yPercent: number };

const IDLE_VERIFICATION: VerificationView = { status: "idle" };

export function StudioWorkspace({
  slug,
  initialPin,
}: {
  slug: string;
  initialPin?: number;
}) {
  const { detail, isLoading, notFound, isLive, backendStatus } =
    useRoomDetail(slug);
  const mutations = useBarongMutations();
  const { user } = useAuth();

  const [selectedPinId, setSelectedPinId] = useState<Id<"pins"> | null>(null);
  const [currency, setCurrency] = useState<CurrencyCode>("USD");
  const [localSelections, setLocalSelections] = useState<Record<string, string>>({});
  const [localPins, setLocalPins] = useState<PinWithProducts[]>([]);
  const [pendingPin, setPendingPin] = useState<PendingPin | null>(null);
  const [pinLabel, setPinLabel] = useState("");
  const [pinCategory, setPinCategory] = useState<string>("other");
  const [scanning, setScanning] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [searchingPinIds, setSearchingPinIds] = useState<ReadonlySet<string>>(new Set());
  const [verifying, setVerifying] = useState<{
    product: ProductDoc;
    view: VerificationView;
  } | null>(null);
  const [votedProductIds, setVotedProductIds] = useState<ReadonlySet<string>>(new Set());
  const [guestKey, setGuestKey] = useState<string>("");
  const [notice, setNotice] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<"canvas" | "products">("canvas");

  // Hydrate cached server-minted guest session token if present (never fabricates keys client-side).
  useEffect(() => {
    const cached = getCachedGuestKey();
    if (cached) setGuestKey(cached);
  }, []);

  const resolveActiveGuestKey = async (): Promise<string | undefined> => {
    if (user?.id) return undefined;
    if (guestKey) return guestKey;
    const minted = await ensureServerGuestKey();
    if (minted) setGuestKey(minted);
    return minted || undefined;
  };

  const room = detail?.room ?? null;
  const voterKey = user?.id ?? guestKey;
  const liveVoteSummary = useRoomVotes(isLive ? room?._id : null, voterKey);

  // Hydrate realtime vote state from Convex across reloads & tabs (privacy-safe).
  useEffect(() => {
    if (!isLive) return;
    setVotedProductIds(new Set(liveVoteSummary.myVotedProductIds));
  }, [isLive, liveVoteSummary]);
  const pins = useMemo(() => {
    const base = detail?.pins ?? [];
    return [...base, ...localPins].sort((a, b) => a.pinNumber - b.pinNumber);
  }, [detail, localPins]);

  const selectedPin = pins.find((p) => p._id === selectedPinId) ?? null;

  // Select the initial pin (?pin=N) or the first pin once the room loads.
  useEffect(() => {
    if (pins.length === 0) return;
    setSelectedPinId((current) => {
      if (current && pins.some((p) => p._id === current)) return current;
      const fromParam =
        initialPin !== undefined
          ? pins.find((p) => p.pinNumber === initialPin)
          : undefined;
      return (fromParam ?? pins[0])._id;
    });
  }, [pins, initialPin]);

  // Keep the selected pin synced to `?pin=N` so Share copies the active pin URL.
  useEffect(() => {
    if (!selectedPin) return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get("pin") !== String(selectedPin.pinNumber)) {
        url.searchParams.set("pin", String(selectedPin.pinNumber));
        window.history.replaceState(null, "", url.toString());
      }
    } catch {
      /* ignore */
    }
  }, [selectedPin]);

  // Adopt the room's currency once loaded.
  useEffect(() => {
    if (!room) return;
    if (SUPPORTED_CURRENCIES.includes(room.currency as CurrencyCode)) {
      setCurrency(room.currency as CurrencyCode);
    }
  }, [room]);

  const effectiveSelectedProductId = (pin: PinWithProducts): Id<"products"> | null => {
    const local = localSelections[pin._id];
    return (local as Id<"products"> | undefined) ?? pin.selectedProductId ?? null;
  };

  const selectedProducts = useMemo(
    () =>
      pins
        .map((pin) => {
          const id = effectiveSelectedProductId(pin);
          return pin.products.find((p) => p._id === id) ?? null;
        })
        .filter((p): p is ProductDoc => p !== null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pins, localSelections]
  );

  // voterKey is computed above using WorkOS user?.id or persistent guestKey.

  if (isLoading) {
    return (
      <main className="mx-auto max-w-7xl px-5 py-8">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="mt-4 h-16 w-full rounded-2xl" />
        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_420px]">
          <CanvasSkeleton />
          <div className="flex flex-col gap-3">
            <ProductCardSkeleton />
            <ProductCardSkeleton />
            <ProductCardSkeleton />
          </div>
        </div>
      </main>
    );
  }

  if (!room && backendStatus === "timeout") {
    return (
      <main
        data-backend-status="timeout"
        className="mx-auto flex min-h-screen max-w-2xl flex-col items-center justify-center px-5 py-16"
      >
        <EmptyState
          tone="error"
          title="Backend timeout"
          description="Could not reach the Convex backend in time to load this room. Your room has not been deleted. Refresh to try again."
          action={
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#18120d] transition hover:bg-white/90"
            >
              Retry
            </button>
          }
        />
      </main>
    );
  }

  if (!room && backendStatus === "preview") {
    return (
      <main
        data-backend-status="preview"
        className="mx-auto flex min-h-screen max-w-2xl flex-col items-center justify-center px-5 py-16"
      >
        <EmptyState
          title="Preview mode"
          description="Connect the live Convex backend to open custom uploaded rooms, or explore the pre-styled demo rooms."
          action={
            <Link
              href="/studio/bale-bali-living-pavilion"
              className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#18120d] transition hover:bg-white/90"
            >
              Open demo room
            </Link>
          }
        />
      </main>
    );
  }

  if (notFound || !room) {
    return (
      <main
        data-backend-status="not_found"
        className="mx-auto flex min-h-screen max-w-2xl flex-col items-center justify-center px-5 py-16"
      >
        <EmptyState
          tone="error"
          title="Room not found"
          description={`No room answers to “${slug}”. It may have been removed or the URL is incorrect.`}
          action={
            <Link
              href="/"
              className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#18120d] transition hover:bg-white/90"
            >
              Back to demo rooms
            </Link>
          }
        />
      </main>
    );
  }

  const handleCurrencyChange = (next: CurrencyCode) => {
    setCurrency(next);
    if (!isLive || room.isDemo || !room.ownerId) return;
    mutations
      .updateRoomSettings({ roomId: room._id, currency: next })
      .catch(() => {
        // Guest viewers keep local currency preference without noisy errors.
      });
  };

  const handleScanRoom = () => {
    if (!isLive) {
      setNotice("Preview mode. Start `npx convex dev` to run a live Mistral 5 Flash scan.");
      return;
    }
    if (room.isDemo) {
      setNotice("Demo rooms are read-only. Upload your own room to scan with Mistral Vision.");
      return;
    }
    setScanning(true);
    setNotice(null);
    void resolveActiveGuestKey()
      .then((activeGuestKey) =>
        traceScan("scan-room", () =>
          mutations.scanRoom({
            roomId: room._id,
            ...(activeGuestKey ? { guestKey: activeGuestKey } : {}),
          })
        )
      )
      .catch((err: unknown) => {
        captureBarongError(err, { action: "scan-room", roomId: room._id });
        setNotice(err instanceof Error ? err.message : "Scan failed to start.");
      })
      .finally(() => setScanning(false));
  };

  const handleOptimizeBudget = () => {
    if (!isLive || room.isDemo) {
      setNotice("Upload your own room to run the Mastra budget optimizer workflow.");
      return;
    }
    setOptimizing(true);
    setNotice(null);
    void resolveActiveGuestKey()
      .then((activeGuestKey) =>
        traceSourcing("mastra-optimize-budget", () =>
          mutations.runMastraSourcing({
            roomId: room._id,
            budgetLimitUsd: room.budgetLimitUsd,
            maxPins: 4,
            ...(activeGuestKey ? { guestKey: activeGuestKey } : {}),
          })
        )
      )
      .then((res) => {
        setLocalSelections({});
        const totalLabel = formatCurrency(res.totalUsd, currency);
        const budgetNote =
          res.withinBudget === true
            ? "within your budget"
            : res.withinBudget === false
              ? "closest affordable set found"
              : "best value picks applied";
        const fallbackDetail = formatFallbackSummary(res.fallbackBreakdown);
        const fallbackNote = fallbackDetail ? ` · ${fallbackDetail}` : "";
        setNotice(
          `Mastra workflow completed: ${totalLabel} (${budgetNote}${fallbackNote}).`
        );
      })
      .catch((err: unknown) => {
        captureBarongError(err, { action: "mastra-optimize", roomId: room._id });
        setNotice(
          err instanceof Error ? err.message : "Mastra budget optimization failed."
        );
      })
      .finally(() => setOptimizing(false));
  };

  const handleCanvasClick = (xPercent: number, yPercent: number) => {
    setPendingPin({ xPercent, yPercent });
    setPinLabel("");
    setPinCategory("other");
  };

  const handleAddPin = () => {
    if (!pendingPin) return;
    const label = pinLabel.trim();
    if (label.length < 2) {
      setNotice("Give the pinned piece a label (at least 2 characters).");
      return;
    }
    if (!isLive || room.isDemo) {
      // Preview & shared demo rooms: stage pins locally without mutating shared demo state.
      const newPin: PinWithProducts = {
        _id: `local-pin-${Date.now()}` as Id<"pins">,
        _creationTime: Date.now(),
        roomId: room._id,
        pinNumber: pins.length + 1,
        label,
        category: pinCategory,
        xPercent: pendingPin.xPercent,
        yPercent: pendingPin.yPercent,
        searchQuery: label,
        sourcingStatus: "pending",
        createdAt: Date.now(),
        products: [],
      };
      setLocalPins((current) => [...current, newPin]);
      setSelectedPinId(newPin._id);
      setPendingPin(null);
      setNotice(
        room.isDemo
          ? "Pin staged locally in this demo preview. Upload your own room to save and source live."
          : "Pin added locally (preview mode). Connect Convex to persist and source it."
      );
      return;
    }
    const coords = pendingPin;
    void resolveActiveGuestKey()
      .then((activeGuestKey) =>
        traceScan("point-to-scan", () =>
          mutations.addManualPin({
            roomId: room._id,
            label,
            category: pinCategory,
            xPercent: coords.xPercent,
            yPercent: coords.yPercent,
            searchQuery: label,
            ...(activeGuestKey ? { guestKey: activeGuestKey } : {}),
          })
        )
      )
      .then((pinId) => {
        setSelectedPinId(pinId);
        setPendingPin(null);
      })
      .catch((err: unknown) => {
        captureBarongError(err, { action: "add-manual-pin" });
        setNotice(err instanceof Error ? err.message : "Could not add the pin.");
      });
  };

  const handleDeletePin = (pinId: Id<"pins">) => {
    if (!isLive || room.isDemo) {
      setLocalPins((current) => current.filter((p) => p._id !== pinId));
      return;
    }
    void resolveActiveGuestKey()
      .then((activeGuestKey) =>
        mutations.deletePin({
          pinId,
          ...(activeGuestKey ? { guestKey: activeGuestKey } : {}),
        })
      )
      .then(() => {
        setSelectedPinId((current) => (current === pinId ? null : current));
      })
      .catch((err: unknown) => {
        captureBarongError(err, { action: "delete-pin", pinId });
        setNotice(err instanceof Error ? err.message : "Could not delete pin.");
      });
  };

  const handleSelectProduct = (product: ProductDoc) => {
    const pin = pins.find((p) => p.products.some((prod) => prod._id === product._id));
    if (!pin) return;
    const previousSelection = localSelections[pin._id];
    setLocalSelections((current) => ({ ...current, [pin._id]: product._id }));
    // Demo rooms stay client-local so visitors can swap alternatives & preview
    // budget changes freely without mutating shared demo state.
    if (!isLive || room.isDemo) return;
    void resolveActiveGuestKey()
      .then((activeGuestKey) =>
        traceSourcing("select-product", () =>
          mutations.selectProductForPin({
            pinId: pin._id,
            productId: product._id,
            ...(activeGuestKey ? { guestKey: activeGuestKey } : {}),
          })
        )
      )
      .then(() => {
        // Clear local override once Convex persists so realtime multi-tab
        // selections from collaborators are never masked.
        setLocalSelections((current) => {
          const next = { ...current };
          delete next[pin._id];
          return next;
        });
      })
      .catch((err: unknown) => {
        // Rollback optimistic selection if mutation rejects
        setLocalSelections((current) => {
          const next = { ...current };
          if (previousSelection !== undefined) next[pin._id] = previousSelection;
          else delete next[pin._id];
          return next;
        });
        captureBarongError(err, { action: "select-product" });
        setNotice(err instanceof Error ? err.message : "Could not select that product.");
      });
  };

  const handleFindDupe = (pin: PinWithProducts) => {
    if (!isLive) {
      setNotice("Preview mode. Alternative sourcing requires the live Firecrawl and Mastra pipeline.");
      return;
    }
    if (room.isDemo) {
      setNotice("Demo rooms are read-only. Upload your own room to re-run Firecrawl sourcing.");
      return;
    }
    setSearchingPinIds((current) => new Set(current).add(pin._id));
    setNotice(null);
    void resolveActiveGuestKey()
      .then((activeGuestKey) =>
        traceSourcing("find-alternatives-for-pin", () =>
          mutations.sourceAlternativesForPin({
            pinId: pin._id,
            ...(activeGuestKey ? { guestKey: activeGuestKey } : {}),
          })
        )
      )
      .then((res) => {
        if (res.status === "error" || res.productCount === 0) {
          setNotice("No new store alternatives matched this pin right now. Try adjusting the label or try again.");
        }
      })
      .catch((err: unknown) => {
        captureBarongError(err, { action: "find-alternatives", pinId: pin._id });
        setNotice(err instanceof Error ? err.message : "Alternative search failed to start.");
      })
      .finally(() => {
        setSearchingPinIds((current) => {
          const next = new Set(current);
          next.delete(pin._id);
          return next;
        });
      });
  };

  const handleScanPoint = () => {
    if (!pendingPin) return;
    if (!isLive) {
      setNotice("Preview mode. Point-to-scan requires the live Mistral 5 Flash pipeline.");
      return;
    }
    if (room.isDemo) {
      setNotice("Demo rooms are read-only. Upload your own room to use Point-to-Scan.");
      return;
    }
    const coords = pendingPin;
    setScanning(true);
    void resolveActiveGuestKey()
      .then((activeGuestKey) =>
        traceScan("point-to-scan", () =>
          mutations.scanPoint({
            roomId: room._id,
            xPercent: coords.xPercent,
            yPercent: coords.yPercent,
            ...(activeGuestKey ? { guestKey: activeGuestKey } : {}),
          })
        )
      )
      .then((result) => {
        setSelectedPinId(result.pinId);
        setPendingPin(null);
        setMobileTab("products");
      })
      .catch((err: unknown) => {
        captureBarongError(err, { action: "scan-point" });
        setNotice(err instanceof Error ? err.message : "Point-to-scan failed.");
      })
      .finally(() => setScanning(false));
  };

  const handleVerify = (product: ProductDoc) => {
    if (!isLive) {
      if (product.verifiedAt) {
        setVerifying({ product, view: { status: "idle" } });
      } else {
        setNotice("Preview mode. Live Anchor Browser verification requires the Convex backend.");
      }
      return;
    }
    setVerifying({ product, view: { status: "running" } });
    void resolveActiveGuestKey()
      .then((activeGuestKey) =>
        traceVerification("verify-live-price", () =>
          mutations.verifyProductLive({
            productId: product._id,
            ...(activeGuestKey ? { guestKey: activeGuestKey } : {}),
          })
        )
      )
      .then((result) => {
        setVerifying({
          product,
          view: {
            status: result.status,
            livePriceUsd: result.livePriceUsd,
            inStock: result.inStock,
            screenshotUrl: result.screenshotUrl,
            checkedAt:
              result.status === "completed" ? result.verifiedAt : undefined,
            errorMessage: result.error,
          },
        });
      })
      .catch((err: unknown) => {
        captureBarongError(err, { action: "verify-live", productId: product._id });
        setVerifying({
          product,
          view: {
            status: "failed",
            errorMessage: err instanceof Error ? err.message : "Verification failed.",
          },
        });
      });
  };

  const handleVote = (product: ProductDoc) => {
    const wasVoted = votedProductIds.has(product._id);
    setVotedProductIds((current) => {
      const next = new Set(current);
      if (wasVoted) next.delete(product._id);
      else next.add(product._id);
      return next;
    });
    // Demo rooms stay strictly read-only on the server; keep demo votes local.
    if (!isLive || room.isDemo) return;
    void resolveActiveGuestKey()
      .then((activeGuestKey) =>
        mutations.toggleVote({
          roomId: room._id,
          productId: product._id,
          ...(user?.id
            ? { voterKey: user.id }
            : activeGuestKey
              ? { voterKey: activeGuestKey }
              : {}),
        })
      )
      .catch((err: unknown) => {
        // Rollback optimistic vote if server rejects
        setVotedProductIds((current) => {
          const next = new Set(current);
          if (wasVoted) next.add(product._id);
          else next.delete(product._id);
          return next;
        });
        captureBarongError(err, { action: "toggle-vote" });
        setNotice(err instanceof Error ? err.message : "Could not record vote.");
      });
  };

  const railPin = selectedPin
    ? searchingPinIds.has(selectedPin._id)
      ? { ...selectedPin, sourcingStatus: "searching" as const }
      : selectedPin
    : null;

  return (
    <main
      data-backend-status={backendStatus}
      className="mx-auto max-w-7xl px-4 py-6 md:px-8"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/"
            aria-label="Back to homepage"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/15 text-white/70 transition hover:bg-white/10 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-lg font-semibold text-white md:text-xl">
              {room.title}
            </h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-white/50">
              <span className="rounded-full border border-white/15 px-2 py-0.5 uppercase tracking-wider">
                {room.mode}
              </span>
              {backendStatus === "live" ? (
                <span className="inline-flex items-center gap-1 text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
                  Live via Convex
                </span>
              ) : backendStatus === "timeout" ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#b85d3b]/50 bg-[#b85d3b]/15 px-2 py-0.5 text-[#e08a6a]">
                  Backend timeout · local fallback
                </span>
              ) : backendStatus === "empty" ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#c9a25e]/40 bg-[#c9a25e]/10 px-2 py-0.5 text-[#e8c98a]">
                  Demo unseeded · local fallback
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#c9a25e]/40 bg-[#c9a25e]/10 px-2 py-0.5 text-[#e8c98a]">
                  <Eye className="h-3 w-3" aria-hidden="true" />
                  Preview mode
                </span>
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AuthControls />
          <Link
            href="/studio/new"
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#18120d] shadow transition hover:bg-white/90"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            Upload room
          </Link>
          {!room.isDemo ? (
            <>
              <button
                type="button"
                onClick={handleOptimizeBudget}
                disabled={optimizing || scanning}
                title="Run the Mastra sourcing & budget optimization workflow for this room"
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/40 bg-emerald-300/10 px-4 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-300/20 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {optimizing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {optimizing ? "Optimizing…" : "Optimize budget"}
              </button>
              <button
                type="button"
                onClick={handleScanRoom}
                disabled={scanning || optimizing}
                title={
                  isLive
                    ? "Re-run the Mistral 5 Flash scan for this room"
                    : "Connect the Convex backend to scan"
                }
                className="inline-flex items-center gap-1.5 rounded-full border border-[#c9a25e]/40 bg-[#c9a25e]/10 px-4 py-2 text-xs font-semibold text-[#e8c98a] transition hover:bg-[#c9a25e]/20 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {scanning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <ScanLine className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {scanning ? "Scanning…" : "Scan room"}
              </button>
            </>
          ) : null}
        </div>
      </div>

      {room.isDemo ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#c9a25e]/25 bg-[#18120d]/70 px-4 py-2.5 text-xs text-white/75">
          <span>
            You are viewing a pre-styled demo room. Want to scan or stage your own photo?
          </span>
          <Link
            href="/studio/new"
            className="inline-flex items-center gap-1.5 font-semibold text-[#e4c283] underline-offset-4 hover:underline"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            Upload your own room
          </Link>
        </div>
      ) : null}

      {/* Budget bar */}
      <BudgetBar
        room={room}
        products={selectedProducts}
        currency={currency}
        onCurrencyChange={handleCurrencyChange}
        className="mt-4"
      />

      {liveVoteSummary.truncated ? (
        <div
          role="status"
          data-truncated="true"
          className="mt-4 rounded-2xl border border-[#c9a25e]/35 bg-[#c9a25e]/10 px-4 py-2 text-xs text-[#e8c98a]"
        >
          {(() => {
            const parts: string[] = [];
            if (liveVoteSummary.pinsTruncated) parts.push("first 100 pins");
            if (liveVoteSummary.productsTruncated) parts.push("first 200 products");
            if (liveVoteSummary.callerVotesTruncated) {
              parts.push("first 200 personal vote selections");
            }
            return parts.length > 0
              ? `Room display cap reached: showing the ${parts.join(", ")} in this room.`
              : "Showing the first 200 products and votes in this room.";
          })()}
        </div>
      ) : null}

      {/* Notice banner */}
      {notice ? (
        <div
          role="status"
          className="mt-4 flex items-start justify-between gap-3 rounded-2xl border border-[#c9a25e]/40 bg-[#c9a25e]/10 px-4 py-3 text-xs text-[#e8c98a]"
        >
          <p className="leading-relaxed">{notice}</p>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
            className="shrink-0 text-[#e8c98a]/70 transition hover:text-[#e8c98a]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Mobile tab switcher */}
      <div className="mt-4 flex gap-2 lg:hidden" role="tablist" aria-label="Workspace panes">
        {(["canvas", "products"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={mobileTab === tab}
            onClick={() => setMobileTab(tab)}
            className={cn(
              "flex-1 rounded-full border px-4 py-2 text-xs font-semibold capitalize transition",
              mobileTab === tab
                ? "border-white bg-white text-[#18120d]"
                : "border-white/15 text-white/60"
            )}
          >
            {tab === "canvas" ? "Room canvas" : `Products${selectedPin ? ` (${selectedPin.products.length})` : ""}`}
          </button>
        ))}
      </div>

      {/* Two-pane editorial layout */}
      <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_420px]">
        {/* Left pane: RoomCanvas + point-to-scan form */}
        <section className={cn(mobileTab === "canvas" ? "block" : "hidden", "lg:block")}>
          <RoomCanvas
            room={room}
            pins={pins}
            selectedPinId={selectedPinId}
            onSelectPin={(pinId) => {
              setSelectedPinId(pinId);
              setMobileTab("products");
            }}
            onCanvasClick={handleCanvasClick}
          />

          {/* Point-to-Scan / staging pin form */}
          {pendingPin ? (
            <div className="animate-rise-in mt-4 rounded-2xl border border-[#c9a25e]/40 bg-[#18120d]/80 p-4 backdrop-blur-md">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Plus className="h-4 w-4 text-[#c9a25e]" aria-hidden="true" />
                  {room.mode === "staging" ? "Stage this piece" : "Pin this piece"}
                  <span className="text-[11px] font-normal text-white/45">
                    at {pendingPin.xPercent}% / {pendingPin.yPercent}%
                  </span>
                </h2>
                <button
                  type="button"
                  onClick={() => setPendingPin(null)}
                  aria-label="Cancel pin"
                  className="text-white/50 transition hover:text-white"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_160px]">
                <input
                  type="text"
                  value={pinLabel}
                  onChange={(event) => setPinLabel(event.target.value)}
                  placeholder="e.g. Woven rattan pendant lamp"
                  maxLength={80}
                  className="w-full rounded-xl border border-white/15 bg-[#0f0c09] px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-[#c9a25e] focus:outline-none"
                />
                <select
                  value={pinCategory}
                  onChange={(event) => setPinCategory(event.target.value)}
                  aria-label="Piece category"
                  className="w-full rounded-xl border border-white/15 bg-[#0f0c09] px-3 py-2 text-sm capitalize text-white focus:border-[#c9a25e] focus:outline-none"
                >
                  {PIN_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {isLive && !room.isDemo && room.mode === "sourcing" ? (
                  <button
                    type="button"
                    onClick={handleScanPoint}
                    disabled={scanning}
                    title="Let Mistral Vision identify the piece at this exact spot and source it"
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#c9a25e]/50 bg-[#c9a25e]/15 px-4 py-2 text-xs font-semibold text-[#e8c98a] transition hover:bg-[#c9a25e]/25 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {scanning ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <ScanLine className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Scan this spot with Vision
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={handleAddPin}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#18120d] transition hover:bg-white/90"
                >
                  <CategoryIcon category={pinCategory} className="h-3.5 w-3.5" />
                  {isLive && !room.isDemo ? "Add pin manually" : "Add pin (preview)"}
                </button>
                <button
                  type="button"
                  onClick={() => setPendingPin(null)}
                  className="rounded-full border border-white/15 px-4 py-2 text-xs text-white/60 transition hover:bg-white/10"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}

          {/* Pin chips for quick switching */}
          {pins.length > 0 ? (
            <div className="mt-4 flex flex-wrap gap-2">
              {pins.map((pin) => {
                const isLocalOnlyPin = String(pin._id).startsWith("local-pin-");
                const canDelete = (!room.isDemo && isLive) || isLocalOnlyPin;
                return (
                  <div
                    key={pin._id}
                    className={cn(
                      "inline-flex items-center rounded-full border transition",
                      selectedPinId === pin._id
                        ? "border-[#c9a25e]/60 bg-[#c9a25e]/15 text-[#e8c98a]"
                        : "border-white/15 text-white/60 hover:bg-white/5 hover:text-white"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedPinId(pin._id)}
                      aria-pressed={selectedPinId === pin._id}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium"
                    >
                      <span className="font-bold">
                        {String(pin.pinNumber).padStart(2, "0")}
                      </span>
                      {pin.label}
                    </button>
                    {canDelete ? (
                      <button
                        type="button"
                        onClick={() => handleDeletePin(pin._id)}
                        aria-label={`Remove pin ${pin.label}`}
                        title="Remove pin"
                        className="pr-2.5 text-white/40 transition hover:text-[#e08a6a]"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
        </section>

        {/* Right pane: product rail */}
        <section
          className={cn(mobileTab === "products" ? "block" : "hidden", "lg:block")}
          aria-label="Sourced products"
        >
          <ProductRail
            pin={railPin}
            currency={currency}
            isLive={isLive}
            isDemo={room.isDemo}
            selectedProductId={
              selectedPin ? effectiveSelectedProductId(selectedPin) : null
            }
            verifyingProductId={verifying?.product._id ?? null}
            votedProductIds={votedProductIds}
            voteCounts={liveVoteSummary.counts}
            onSelectProduct={handleSelectProduct}
            onVerify={handleVerify}
            onVote={handleVote}
            onFindDupe={handleFindDupe}
            onSwapDupe={handleSelectProduct}
          />
        </section>
      </div>

      {/* Live Store Proof modal */}
      <LiveProofModal
        open={verifying !== null}
        onClose={() => setVerifying(null)}
        product={verifying?.product ?? null}
        currency={currency}
        verification={verifying?.view ?? IDLE_VERIFICATION}
      />
    </main>
  );
}
