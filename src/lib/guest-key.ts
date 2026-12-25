"use client";

/**
 * Server-minted guest session helper (`POST ${CONVEX_SITE_URL}/guest-session`).
 * Replaces client-fabricated localStorage keys with IP-throttled, server-issued
 * `gst_<32hex>` tokens verified against Convex's `guestSessions` table.
 */

const STORAGE_KEY = "barong_guest_session_v2";
const GUEST_TOKEN_RE = /^gst_[a-f0-9]{32}$/;

interface StoredGuestSession {
  token: string;
  expiresAt: number;
}

let memorySession: StoredGuestSession | null = null;
let inflightMint: Promise<string> | null = null;

export function resolveConvexSiteUrl(): string | null {
  const explicit = process.env.NEXT_PUBLIC_CONVEX_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const cloud = process.env.NEXT_PUBLIC_CONVEX_URL?.trim();
  if (cloud && cloud.includes(".convex.cloud")) {
    return cloud.replace(".convex.cloud", ".convex.site").replace(/\/+$/, "");
  }
  return null;
}

function readCachedSession(): StoredGuestSession | null {
  const now = Date.now();
  if (
    memorySession &&
    GUEST_TOKEN_RE.test(memorySession.token) &&
    memorySession.expiresAt > now + 60_000
  ) {
    return memorySession;
  }
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredGuestSession>;
    if (
      typeof parsed.token === "string" &&
      GUEST_TOKEN_RE.test(parsed.token) &&
      typeof parsed.expiresAt === "number" &&
      parsed.expiresAt > now + 60_000
    ) {
      memorySession = { token: parsed.token, expiresAt: parsed.expiresAt };
      return memorySession;
    }
  } catch {
    /* ignore malformed storage */
  }
  return null;
}

function writeCachedSession(session: StoredGuestSession): void {
  memorySession = session;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    /* private browsing fallback */
  }
}

export function getCachedGuestKey(): string {
  return readCachedSession()?.token ?? "";
}

export async function ensureServerGuestKey(): Promise<string> {
  const cached = readCachedSession();
  if (cached) return cached.token;

  const siteUrl = resolveConvexSiteUrl();
  if (!siteUrl) return "";

  if (!inflightMint) {
    inflightMint = fetch(`${siteUrl}/guest-session`, {
      method: "POST",
      cache: "no-store",
    })
      .then(async (res) => {
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(
            body.error ?? `Could not create guest session (HTTP ${res.status}).`
          );
        }
        const data = (await res.json()) as {
          guestToken?: string;
          expiresAt?: number;
        };
        if (
          !data.guestToken ||
          !GUEST_TOKEN_RE.test(data.guestToken) ||
          typeof data.expiresAt !== "number"
        ) {
          throw new Error("Server returned an invalid guest session token.");
        }
        writeCachedSession({
          token: data.guestToken,
          expiresAt: data.expiresAt,
        });
        return data.guestToken;
      })
      .finally(() => {
        inflightMint = null;
      });
  }

  return inflightMint;
}
