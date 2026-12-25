import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { detectImageMagicMime } from "../src/lib/ai/image-magic";

const http = httpRouter();

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const GUEST_TOKEN_RE = /^gst_[a-f0-9]{32}$/;

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin") ?? "";
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/+$/, "");
  const allowedOrigin =
    /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin) ||
    (siteUrl.length > 0 && origin === siteUrl)
      ? origin
      : "https://barong-nu.vercel.app";

  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Guest-Key",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

async function hashClientIp(request: Request): Promise<string> {
  const rawIp =
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    request.headers.get("x-real-ip") ??
    "unknown";
  const data = new TextEncoder().encode(`barong_ip_v1:${rawIp}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("");
}

function mintRandomGuestToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `gst_${hex}`;
}

/**
 * Stream-read request body with a hard byte limit so chunked/oversized payloads
 * without Content-Length are aborted before consuming excessive memory.
 */
async function readRequestBytesWithLimit(
  request: Request,
  maxBytes: number
): Promise<
  | { ok: true; bytes: Uint8Array<ArrayBuffer> }
  | { ok: false; status: number; error: string }
> {
  const declared = Number.parseInt(request.headers.get("content-length") ?? "", 10);
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, status: 413, error: "Room photo must be 10 MB or smaller." };
  }

  if (!request.body) {
    const raw = await request.arrayBuffer();
    if (raw.byteLength > maxBytes) {
      return { ok: false, status: 413, error: "Room photo must be 10 MB or smaller." };
    }
    return { ok: true, bytes: new Uint8Array(raw) };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return {
          ok: false,
          status: 413,
          error: "Room photo must be 10 MB or smaller.",
        };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: combined };
}

http.route({
  path: "/guest-session",
  method: "OPTIONS",
  handler: httpAction(async (_ctx, request) => {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }),
});

/**
 * Mints a server-issued, IP-rate-limited guest session token stored in
 * `guestSessions` (24h TTL). Prevents arbitrary client-fabricated keys in
 * `createRoom`, `POST /upload-room`, and `toggleVote`.
 */
http.route({
  path: "/guest-session",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const headers = corsHeaders(request);
    const ipHash = await hashClientIp(request);
    const windowMs = 60 * 60 * 1000;

    const ipLimit = await ctx.runMutation(
      internal.rateLimits.consumeRateLimit,
      {
        userKey: `ip:${ipHash.slice(0, 48)}`,
        action: "guest_session",
        limit: 12,
        windowMs,
        cost: 1,
      }
    );
    if (!ipLimit.allowed) {
      return Response.json(
        { error: "Too many guest sessions requested from this network. Try again later." },
        { status: 429, headers }
      );
    }

    const globalLimit = await ctx.runMutation(
      internal.rateLimits.consumeRateLimit,
      {
        userKey: "guest:global_ceiling",
        action: "guest_session",
        limit: 500,
        windowMs,
        cost: 1,
      }
    );
    if (!globalLimit.allowed) {
      return Response.json(
        { error: "Guest session service limit reached. Try again later." },
        { status: 429, headers }
      );
    }

    const token = mintRandomGuestToken();
    const { expiresAt } = await ctx.runMutation(
      internal.rooms.createGuestSession,
      { token, ipHash }
    );
    return Response.json(
      { guestToken: token, expiresAt },
      { status: 200, headers: { ...headers, "Cache-Control": "no-store" } }
    );
  }),
});

http.route({
  path: "/upload-room",
  method: "OPTIONS",
  handler: httpAction(async (_ctx, request) => {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }),
});

/**
 * Server-bound room photo upload endpoint:
 * 1. Validates WorkOS identity OR server-minted `guestSessions` token.
 * 2. Stream-reads body with a hard 10 MB cap (handles chunked bodies safely)
 *    and verifies JPEG/PNG/WebP magic bytes BEFORE storing anything.
 * 3. Enforces per-actor + global ceiling `upload_url` rate limits.
 * 4. Stores the blob via `ctx.storage.store()` and binds `storageId` to
 *    `uploadSessions`; automatically deletes the blob if session insert fails.
 */
http.route({
  path: "/upload-room",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const headers = corsHeaders(request);

    const identity = await ctx.auth.getUserIdentity();
    const guestKey = request.headers.get("x-guest-key")?.trim();
    if (!identity) {
      if (!guestKey || !GUEST_TOKEN_RE.test(guestKey)) {
        return Response.json(
          { error: "A valid server-issued guest session or WorkOS sign-in is required." },
          { status: 401, headers }
        );
      }
      const validGuest = await ctx.runQuery(internal.rooms.verifyGuestSession, {
        token: guestKey,
      });
      if (!validGuest) {
        return Response.json(
          { error: "Guest session is invalid or expired. Refresh and try again." },
          { status: 401, headers }
        );
      }
    }

    const declaredMime = (request.headers.get("content-type") ?? "")
      .toLowerCase()
      .split(";")[0]
      .trim();
    if (!ALLOWED_MIME.has(declaredMime)) {
      return Response.json(
        { error: "Room photo must be JPG, PNG, or WebP." },
        { status: 415, headers }
      );
    }

    const bodyRead = await readRequestBytesWithLimit(request, MAX_UPLOAD_BYTES);
    if (!bodyRead.ok) {
      return Response.json(
        { error: bodyRead.error },
        { status: bodyRead.status, headers }
      );
    }
    const { bytes } = bodyRead;
    if (bytes.byteLength < 32) {
      return Response.json(
        { error: "Room photo payload is empty or too small." },
        { status: 400, headers }
      );
    }

    const detectedMime = detectImageMagicMime(bytes);
    if (!detectedMime) {
      return Response.json(
        { error: "File failed JPEG/PNG/WebP magic-byte verification." },
        { status: 400, headers }
      );
    }

    // Enforce rate limit AFTER validation so invalid uploads cannot burn quota.
    const windowMs = 60 * 60 * 1000;
    const rlKey = identity
      ? identity.subject.slice(0, 200)
      : `guest_actor:${guestKey}`.slice(0, 200);
    const actorRes = await ctx.runMutation(
      internal.rateLimits.consumeRateLimit,
      {
        userKey: rlKey,
        action: "upload_url",
        limit: identity ? 40 : 15,
        windowMs,
        cost: 1,
      }
    );
    if (!actorRes.allowed) {
      return Response.json(
        { error: "Upload rate limit reached. Try again later." },
        { status: 429, headers }
      );
    }
    if (!identity) {
      const ceilingRes = await ctx.runMutation(
        internal.rateLimits.consumeRateLimit,
        {
          userKey: "guest:global_ceiling",
          action: "upload_url",
          limit: 500,
          windowMs,
          cost: 1,
        }
      );
      if (!ceilingRes.allowed) {
        return Response.json(
          { error: "Upload service rate limit reached. Try again later." },
          { status: 429, headers }
        );
      }
    }

    const storageId = await ctx.storage.store(
      new Blob([bytes], { type: detectedMime })
    );
    try {
      const uploadSessionId = await ctx.runMutation(
        internal.rooms.recordServerUpload,
        {
          storageId,
          ...(identity?.subject ? { ownerSubject: identity.subject } : {}),
          ...(!identity && guestKey ? { guestOwnerKey: guestKey } : {}),
        }
      );
      return Response.json(
        { storageId, uploadSessionId },
        { status: 200, headers }
      );
    } catch (err) {
      // Close orphan window: delete the freshly stored blob if session recording fails.
      await ctx.storage.delete(storageId).catch(() => {});
      return Response.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "Could not register upload session.",
        },
        { status: 500, headers }
      );
    }
  }),
});

export default http;
