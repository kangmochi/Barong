import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { detectImageMagicMime } from "../src/lib/ai/image-magic";

const http = httpRouter();

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const GUEST_KEY_RE = /^[a-zA-Z0-9_-]{16,128}$/;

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

http.route({
  path: "/upload-room",
  method: "OPTIONS",
  handler: httpAction(async (_ctx, request) => {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }),
});

/**
 * Server-bound room photo upload endpoint:
 * 1. Validates identity/guestKey, MIME, size <= 10 MB, and binary JPEG/PNG/WebP
 *    magic bytes BEFORE storing anything in Convex `_storage`.
 * 2. Enforces per-actor + global ceiling `upload_url` rate limits.
 * 3. Stores the blob via `ctx.storage.store()` and immediately binds the exact
 *    `storageId` to a server-minted `uploadSessionId` in `uploadSessions`.
 *
 * Because `uploadSessions.storageId` is set strictly by the server on upload,
 * another user can NEVER claim or delete someone else's storage blob.
 */
http.route({
  path: "/upload-room",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const headers = corsHeaders(request);

    const identity = await ctx.auth.getUserIdentity();
    const guestKey = request.headers.get("x-guest-key")?.trim();
    if (!identity && (!guestKey || !GUEST_KEY_RE.test(guestKey))) {
      return Response.json(
        { error: "A valid guest session key or WorkOS sign-in is required." },
        { status: 401, headers }
      );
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

    const contentLength = Number.parseInt(
      request.headers.get("content-length") ?? "",
      10
    );
    if (Number.isFinite(contentLength) && contentLength > MAX_UPLOAD_BYTES) {
      return Response.json(
        { error: "Room photo must be 10 MB or smaller." },
        { status: 413, headers }
      );
    }

    const arrayBuffer = await request.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    if (bytes.byteLength < 32 || bytes.byteLength > MAX_UPLOAD_BYTES) {
      return Response.json(
        { error: "Room photo size must be between 32 bytes and 10 MB." },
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

    // Enforce rate limit AFTER input validation so invalid uploads cannot burn quota.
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
    const uploadSessionId = await ctx.runMutation(
      internal.rooms.recordServerUpload,
      {
        storageId,
        ...(identity?.subject ? { ownerSubject: identity.subject } : {}),
        ...(!identity && guestKey ? { guestOwnerKey: guestKey } : {}),
      }
    );

    return Response.json({ storageId, uploadSessionId }, { status: 200, headers });
  }),
});

export default http;
