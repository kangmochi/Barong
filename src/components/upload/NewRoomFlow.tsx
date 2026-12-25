"use client";

import { useAccessToken, useAuth } from "@workos-inc/authkit-nextjs/components";
import { Loader2, ScanLine, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Id } from "@convex/_generated/dataModel";
import { useBarongMutations } from "@/components/convex/hooks";
import { EmptyState } from "@/components/ui/EmptyState";
import { cn } from "@/components/ui/cn";
import { UploadDropzone } from "@/components/upload/UploadDropzone";
import { getOrCreateGuestKey } from "@/lib/guest-key";
import { traceBarong, captureBarongError } from "@/lib/sentry/trace";
import {
  SUPPORTED_CURRENCIES,
  type CurrencyCode,
  type RoomMode,
} from "@/types/barong";

/**
 * Slugify a room title the same way the backend does, plus a short unique
 * suffix so the slug we navigate to is guaranteed to be the one created.
 */
function generateRoomSlug(title: string): string {
  const base =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "room";
  const suffix = Date.now().toString(36).slice(-6);
  return `${base}-${suffix}`;
}

/**
 * New-room flow: upload a photo (Convex file storage), name the room, pick
 * sourcing vs staging mode, then create the room and land in the studio.
 * Wrapped in a Sentry span; degrades to a clear notice in preview mode.
 */
function resolveConvexSiteUrl(): string | null {
  const explicit = process.env.NEXT_PUBLIC_CONVEX_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const cloud = process.env.NEXT_PUBLIC_CONVEX_URL?.trim();
  if (cloud && cloud.includes(".convex.cloud")) {
    return cloud.replace(".convex.cloud", ".convex.site").replace(/\/+$/, "");
  }
  return null;
}

export function NewRoomFlow() {
  const router = useRouter();
  const mutations = useBarongMutations();
  const { user } = useAuth();
  const { getAccessToken } = useAccessToken();

  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<RoomMode>("sourcing");
  const [currency, setCurrency] = useState<CurrencyCode>("USD");
  const [budget, setBudget] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const budgetLimitUsd = budget.trim() === "" ? undefined : Number(budget);
  const budgetValid =
    budgetLimitUsd === undefined ||
    (Number.isFinite(budgetLimitUsd) && budgetLimitUsd > 0);

  const handleSubmit = async () => {
    setError(null);
    if (!file) {
      setError("Add a room photo first.");
      return;
    }
    if (title.trim().length < 2) {
      setError("Give your room a name (at least 2 characters).");
      return;
    }
    if (!budgetValid) {
      setError("Budget must be a positive number, or leave it empty.");
      return;
    }
    if (!mutations.isLive) {
      setError(
        "Preview mode: start the Convex backend (`npx convex dev`) to create rooms."
      );
      return;
    }

    setSubmitting(true);
    try {
      await traceBarong("barong.upload", "create-room", async () => {
        // 1. Upload through Convex's server-bound HTTP action (`/upload-room`),
        // which verifies JPEG/PNG/WebP magic bytes & size BEFORE storing and
        // cryptographically binds `storageId` to `uploadSessionId` on the server.
        const guestKey = getOrCreateGuestKey();
        const siteUrl = resolveConvexSiteUrl();
        if (!siteUrl) {
          throw new Error(
            "Convex site URL is not configured for room photo uploads."
          );
        }
        const uploadHeaders: Record<string, string> = {
          "Content-Type": file.type,
          "X-Guest-Key": guestKey,
        };
        if (user) {
          try {
            const token = await getAccessToken();
            if (token) uploadHeaders.Authorization = `Bearer ${token}`;
          } catch {
            /* fall back to guestKey header if token unavailable */
          }
        }
        const uploadResponse = await fetch(`${siteUrl}/upload-room`, {
          method: "POST",
          headers: uploadHeaders,
          body: file,
        });
        if (!uploadResponse.ok) {
          const errPayload = (await uploadResponse.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(
            errPayload.error ?? `Upload failed (HTTP ${uploadResponse.status}).`
          );
        }
        const { storageId, uploadSessionId } = (await uploadResponse.json()) as {
          storageId: Id<"_storage">;
          uploadSessionId: Id<"uploadSessions">;
        };
        // 2. Create the room document bound to our server-verified uploadSessionId.
        const requestedSlug = generateRoomSlug(title.trim());
        const { roomId, slug: createdSlug } = await mutations.createRoom({
          title: title.trim(),
          slug: requestedSlug,
          mode,
          imageStorageId: storageId,
          uploadSessionId,
          guestOwnerKey: guestKey,
          currency,
          budgetLimitUsd,
        });

        // 3. For sourcing rooms, kick off the Mastra budget-optimization
        // workflow when a budget is set, or progressive Mistral + Firecrawl
        // scanning when no budget constraint is specified.
        if (mode === "sourcing" && roomId) {
          const trigger =
            budgetLimitUsd !== undefined
              ? mutations.runMastraSourcing({
                  roomId,
                  budgetLimitUsd,
                  maxPins: 4,
                  guestKey,
                })
              : mutations.scanRoom({ roomId, guestKey });
          void trigger.catch((scanErr: unknown) =>
            captureBarongError(scanErr, { flow: "auto-scan", roomId })
          );
        }

        router.push(`/studio/${createdSlug}`);
      });
    } catch (err) {
      captureBarongError(err, { flow: "create-room" });
      setError(
        err instanceof Error ? err.message : "Could not create the room."
      );
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-5 py-10">
      <Link
        href="/"
        className="text-xs text-white/50 transition hover:text-white"
      >
        ← Back home
      </Link>
      <h1 className="mt-4 text-3xl font-semibold tracking-tight text-white">
        Upload your room
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-white/60">
        Drop a photo of any space. Mistral Vision pins the furniture, Firecrawl
        sources real stores, and Anchor Browser verifies live prices.
      </p>

      <div className="mt-8 space-y-6">
        <UploadDropzone
          onFileAccepted={(accepted) => setFile(accepted)}
          onFileCleared={() => setFile(null)}
          disabled={submitting}
        />

        <div>
          <label
            htmlFor="room-title"
            className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-white/60"
          >
            Room name
          </label>
          <input
            id="room-title"
            type="text"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="e.g. Ubud Garden Pavilion"
            maxLength={80}
            className="w-full rounded-xl border border-white/15 bg-[#18120d] px-4 py-2.5 text-sm text-white placeholder:text-white/30 focus:border-[#c9a25e] focus:outline-none"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-white/60">
              Mode
            </span>
            <div className="flex gap-2">
              {(["sourcing", "staging"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  aria-pressed={mode === m}
                  className={cn(
                    "flex-1 rounded-xl border px-3 py-2.5 text-sm font-medium capitalize transition",
                    mode === m
                      ? "border-[#c9a25e]/60 bg-[#c9a25e]/15 text-[#e8c98a]"
                      : "border-white/15 text-white/60 hover:bg-white/5"
                  )}
                >
                  {m === "sourcing" ? (
                    <span className="inline-flex items-center gap-1.5">
                      <ScanLine className="h-4 w-4" aria-hidden="true" />
                      Sourcing
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5">
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      Staging
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="room-currency"
                className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-white/60"
              >
                Currency
              </label>
              <select
                id="room-currency"
                value={currency}
                onChange={(event) =>
                  setCurrency(event.target.value as CurrencyCode)
                }
                className="w-full rounded-xl border border-white/15 bg-[#18120d] px-3 py-2.5 text-sm text-white focus:border-[#c9a25e] focus:outline-none"
              >
                {SUPPORTED_CURRENCIES.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="room-budget"
                className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-white/60"
              >
                Budget (USD)
              </label>
              <input
                id="room-budget"
                type="number"
                min={0}
                value={budget}
                onChange={(event) => setBudget(event.target.value)}
                placeholder="Optional"
                className="w-full rounded-xl border border-white/15 bg-[#18120d] px-3 py-2.5 text-sm text-white placeholder:text-white/30 focus:border-[#c9a25e] focus:outline-none"
              />
            </div>
          </div>
        </div>
        {mode === "sourcing" ? (
          <p className="text-xs text-white/45">
            Set an optional budget to run the Mastra workflow and automatically
            pick affordable alternatives that fit your total.
          </p>
        ) : null}

        {error ? (
          <EmptyState tone="error" title="Could not create room" description={error} />
        ) : null}

        <button
          type="button"
          onClick={() => void handleSubmit()}
          disabled={submitting || !file}
          className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-[#18120d] shadow-xl transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : null}
          {submitting ? "Uploading & scanning…" : "Create room & scan"}
        </button>

        {!mutations.isLive ? (
          <p className="text-center text-xs text-white/40">
            Preview mode. Room creation requires the live Convex backend.
          </p>
        ) : null}
      </div>
    </div>
  );
}
