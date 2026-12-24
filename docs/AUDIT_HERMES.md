# BARONG — Phase 3 Security & Architecture Audit Pass #1 (Hermes)

Date: 2026-12-24
Scope: whole repo read-only review, with fixes limited to Hermes-owned files (`convex/*.ts` except `schema.ts`, `src/lib/ai/*`).
Method: code inspection of `convex/*`, `src/lib/ai/*`, `src/lib/workos/*`, `src/middleware.ts`, `src/components/**`, `src/app/**`; `npx convex env list --names-only`; secret grep across client/server files; `tsx` probes of the SSRF guard; `npx convex codegen`; `npm run typecheck` (exit 0).

## Priority summary

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | **High** | Convex `ctx.auth.getUserIdentity()` is always `null`: no `convex/auth.config.ts`, and the client uses plain `ConvexProvider` (no WorkOS token passed to Convex). Saved-room ownership (`ownerId`, `listMyRooms`, `updateRoomSettings`) is therefore not enforced in practice. | **Open** (needs Mistral client wiring + Convex auth config) |
| 2 | **High** | Rate-limit keys were derived from a client-supplied `clientKey` arg, so rotating it bypassed all Firecrawl/Mistral/Anchor quotas. | **Fixed** in `convex/actions.ts`, `convex/pins.ts` |
| 3 | **High** | One `runMastraSourcing` call consumed 1 Firecrawl token while making up to ~4 API calls × 8 pins; `sourcePin` also charged 1 for up to 4 calls. Credit-drain amplification. | **Fixed** in `convex/rateLimits.ts` (`cost`) + `convex/actions.ts` |
| 4 | **Medium** | SSRF guard missed trailing-dot hosts (`localhost.`), single-label intranet hosts and IPv4-mapped/link-local IPv6. | **Fixed** in `src/lib/ai/firecrawl.ts` |
| 5 | **Medium** | Guest-created rooms have `ownerId: undefined` and are editable by anyone with the roomId (add/delete pins, select product). `createRoom` also defaults `isPublic: true`. | **Open** (design tradeoff; fix after #1) |
| 6 | **Medium** | `rooms.generateUploadUrl` is unauthenticated and unthrottled → anyone can write files into Convex File Storage. | **Open** |
| 7 | **Low** | `seed.seedDemoRooms` is a public mutation (idempotent, demo-data only). | **Open** (acceptable) |
| 8 | **Low** | `createRoom` accepts any `imageUrl` string without scheme validation (UI sanitizes for rendering). | **Open** |
| 9 | **Low** | Upstream Firecrawl/Anchor error excerpts are returned to clients; no keys are included. | **Open** (acceptable) |

## Checklist (docs/HANDOFF_HERMES.md §3)

### 1. Auth boundary (`ctx.auth.getUserIdentity()`) on saved rooms & Anchor Browser verifications

- [x] Server code derives identity only from `ctx.auth.getUserIdentity()` (never trusts client `userId`): `convex/rooms.ts` (`createRoom`, `updateRoomSettings`, `listMyRooms`, `getRoomBySlug`), `convex/pins.ts` (`addManualPin`, `selectProductForPin`, `deletePin`), `convex/votes.ts` (`toggleVote`), `convex/actions.ts` (all actions).
- [x] `updateRoomSettings` requires identity + `room.ownerId === identity.subject`; demo rooms are read-only. `getRoomBySlug` / list queries fail closed (throw/empty) for private rooms when not owner/collaborator.
- [x] Anchor verification (`verifyProductLive`) checks room visibility before use, runs rate limit before creating a verification row or opening an Anchor session, and records `requestedByUserId` when an identity exists.
- [!] **HIGH — identity never resolves today.** `src/components/convex/ConvexClientProvider.tsx` wraps children in `ConvexProvider` (not `ConvexProviderWithAuth` / `client.setAuth`), and there is no `convex/auth.config.ts`. WorkOS AuthKit authenticates server-side in Next (`withAuth()`), but no token reaches Convex. Consequences: `ownerId` is always undefined on `createRoom`, `listMyRooms` is always `[]`, `updateRoomSettings` always rejects, `requestedByUserId` is always undefined, and signed-in users share the guest rate-limit bucket. Guest flows still work (soft auth).
- [!] **MEDIUM — ownerless guest rooms.** Because #1 is unresolved (and by design for guests), guest-created rooms rely on an unguessable `roomId` for write protection. `isPublic` defaults to `true` in `createRoom`, so guest/user rooms are world-readable and writable by any client that has the roomId.
- [!] **MEDIUM — `generateUploadUrl`** has no identity check or rate limit; storage abuse on the free tier is possible.
- Fix direction (not applied — touches Mistral-owned files): configure Convex auth (`convex/auth.config.ts` with WorkOS/OIDC issuer + applicationID) and pass the AuthKit access token to the Convex client via `ConvexProviderWithAuth` or `client.setAuth`, or gate writes on a server-issued guest session cookie. Then flip `createRoom` default to `isPublic: false`.

### 2. Rate limits (`rateLimits` table) vs Firecrawl/Mistral/Anchor credit drain

- [x] `convex/rateLimits.ts` — atomic fixed-window mutation keyed by `(userKey, action)` with a new `cost` parameter; window resets and partial checks are handled in one transaction.
- [x] Keys are now **server-derived only**: `identity.subject` when present, otherwise the shared `"guest:global"` bucket. Client-supplied `clientKey` args were removed from `scanRoom`, `scanPoint`, `verifyProductLive`, `runMastraSourcing` and `addManualPin`, closing the rotation bypass.
- [x] Enforced **before** paid calls:
  - `vision_scan` — limit 12 / hour; cost 1 (`scanRoom`, `scanPoint`, `runMastraSourcing`), consumed before Mistral fetch.
  - `firecrawl_search` — limit 60 API calls / hour; cost 4 per pin (`sourcePin`: 1 search + up to 2 deep scrapes + 1 dupe search) and cost `maxPins × 4` up front in `runMastraSourcing` (maxPins clamped to 6 → 24).
  - `anchor_verify` — limit 8 / 15 min; consumed before the verification row / Anchor session is created; `runMastraSourcing` pre-charges 1 when `verifyLive` is set.
- [x] 24h `scrapeCache` lookup precedes Firecrawl calls in `sourcePin`.
- [x] Rate-limit action set matches the schema union (`vision_scan` | `firecrawl_search` | `anchor_verify`).
- [!] Tradeoff: all anonymous visitors share one guest bucket (12 scans/h, 60 Firecrawl calls/h, 8 Anchor checks/15 min). This protects credits; if concurrent demo traffic trips it, raise limits or complete finding #1 so signed-in users get per-user quotas.
- [!] `generateUploadUrl` (storage) and `createRoom` are not covered by the rate-limit table (see #6).

### 3. Zero secrets in `"use client"` files

- [x] All 17 `"use client"` files in `src/components/**` were scanned: only `NEXT_PUBLIC_CONVEX_URL` appears (`ConvexClientProvider.tsx`, `hooks.ts`). No `MISTRAL_API_KEY`, `FIRECRAWL_API_KEY`, `ANCHORBROWSER_API_KEY`, `WORKOS_API_KEY`, `WORKOS_COOKIE_PASSWORD`, `SENTRY_AUTH_TOKEN`, or other `process.env.*` references.
- [x] No client component imports `@/lib/ai/*` (all server-only; secrets read via `process.env` inside functions in `mistral-vision.ts`, `firecrawl.ts`, `anchor-browser.ts`).
- [x] No hardcoded key/token patterns (`sk-`, `fc-…`, `wos_`, `Bearer <literal>`) found in `src/`, `convex/`, `scripts/` (smoke test reads env only).
- [x] `.env.local` (and `.env`, `.env.*.local`) is gitignored; `.env.example` contains placeholders only.
- [x] Convex deployment env contains only server-side names: `ANCHORBROWSER_API_KEY`, `FIRECRAWL_API_KEY`, `MISTRAL_API_KEY`, `MISTRAL_VISION_MODEL`.
- [x] Client-side external links are gated by `sanitizeExternalUrl` (`https://` only) + `rel="noopener noreferrer"` (Mistral-owned, verified in `LiveProofModal.tsx`, `src/components/product/url.ts`).
- [x] Security headers present in `next.config.ts` (`nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`). No CSP yet (recommended follow-up, Mistral scope).

### 4. Firecrawl & Anchor Browser URL validation (SSRF / non-HTTP schemes)

- [x] `assertSafePublicUrl` in `src/lib/ai/firecrawl.ts` enforces `http:`/`https:`, rejects embedded credentials, `/^0\./`, loopback, RFC1918, link-local/metadata, `.internal`, and (new) trailing-dot hostnames, single-label hosts, IPv4-mapped IPv6, IPv6 ULA/link-local. Verified with `tsx` probes: 3 public URLs allowed; 20 hostile inputs blocked (`javascript:`, `data:`, `file:`, `ftp:`, `http://[::ffff:127.0.0.1]`, `http://0x7f000001`, `http://2130706433`, `http://intranet`, etc.).
- [x] Applied to every Firecrawl search result, image URL, and `scrapeProductPage` target; `verifyProductListing` additionally requires `https://`.
- [x] `convex/pins.ts` `storeSourcedProducts` re-validates `productUrl` as `http(s)` before insert.
- [!] Residual: DNS resolution/redirects happen inside Firecrawl/Anchor cloud infrastructure, not our network; the guard is hostname-based. If either provider later offers an egress allowlist, restrict to trusted store domains.

## Code changes made in this pass (Hermes-owned files only)

1. `convex/rateLimits.ts` — added `cost` support to `consumeRateLimit`.
2. `convex/actions.ts` — removed client-supplied `clientKey` args; server-derived rate-limit keys (`guest:global` fallback); per-call `cost` accounting (`sourcePin` = 4 Firecrawl calls, `runMastraSourcing` = `maxPins × 4`, maxPins clamped to 6); limits 12 vision/h, 60 Firecrawl calls/h, 8 Anchor/15 min.
3. `convex/pins.ts` — `addManualPin` no longer accepts `clientKey`; schedules `sourcePin` with server-derived userKey.
4. `src/lib/ai/firecrawl.ts` — hardened `assertSafePublicUrl` (trailing dot, single-label hosts, IPv4-mapped / ULA / link-local IPv6).

Validation: `npx convex codegen` OK (functions uploaded), `npm run typecheck` exit 0, `tsx` probes passed.

## Still open / owners

- **Auth integration (Mistral + Mandor, High):** Convex auth config + WorkOS token passed to Convex client (finding #1). Until then, treat saved-room ownership as non-functional and guest rooms as public-by-default.
- **Privacy defaults (Hermes `convex/rooms.ts`, Medium):** set `isPublic: false` by default after auth wiring lands; add `imageUrl` scheme validation in `createRoom`.
- **Upload gating (Hermes `convex/rooms.ts`, Medium):** require identity or rate-limit `generateUploadUrl`.
- **Demo UX note:** guests share one global quota; tune limits after auth wiring if needed.
