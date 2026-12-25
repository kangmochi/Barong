Project: Barong
Event: Build Break
What it does: Drop any room photo (furnished or empty) to pin every furniture piece with Mistral 5 Flash, source real store listings and affordable alternatives with Firecrawl v2 + Mastra, verify live stock and prices with Anchor Browser, and collaborate in real time with Convex, WorkOS, and Sentry.
Live app: https://barong-nu.vercel.app
Repo: https://github.com/kangmochi/Barong
Frontend: Vercel
Convex deployment: dev:quaint-flamingo-349
Components: none
Partner stack: convex, workos, firecrawl, mastra, sentry, anchorbrowser
Convex features: defineSchema, defineTable, index, query, mutation, internalMutation, action, ctx.scheduler, storage, useQuery
Auth: WorkOS AuthKit (Soft Auth + Convex JWT identity)
AI models: Mistral 5 Flash (`mistral-5-flash`, `reasoning_effort: "low"`) with `mistral-small-latest` fallback
Started: 2026-12-24T13:50:00Z
Last updated: 2026-12-25T05:00:00Z

## Partner evidence
- `convex`: `convex/schema.ts`, `convex/http.ts` (`POST /upload-room` + `POST /guest-session`), `convex/crons.ts`, `convex/rooms.ts` (`listMyRooms`, `createRoom`, `cleanupExpiredUploads`), `convex/pins.ts`, `convex/votes.ts` (`voteCount`, `backfillProductVoteCounts`), `convex/actions.ts`, `convex/seed.ts`, `convex/cache.ts`, `convex/rateLimits.ts`, `convex/verifications.ts`, `src/components/convex/ConvexClientProvider.tsx`
- `workos`: `convex/auth.config.ts`, `src/app/api/auth/token/route.ts` (strict HTTP 401 on failed `?refresh=1`), `src/lib/workos/index.ts`, `src/app/callback/route.ts`, `src/app/sign-in/route.ts`, `src/middleware.ts`, `src/components/auth/AuthControls.tsx`, `src/app/studio/mine/page.tsx`, `src/components/studio/MyRoomsView.tsx`, `src/components/convex/ConvexClientProvider.tsx`
- `firecrawl`: `src/lib/ai/firecrawl.ts` (Firecrawl v2 `/v2/search` & `/v2/scrape` with expanded SSRF guard, dot-boundary store matcher, locale-safe price parser, single-product URL filter, social/catalog blocklist, and cache-first 24h Convex cache), `convex/actions.ts`, `scripts/smoke-test.ts`
- `mastra`: `src/lib/ai/mastra-agent.ts` (`@mastra/core` sourcing workflow & budget optimizer), `convex/actions.ts` (`runMastraSourcing` with persisted `recommendedProductUrl`), `src/components/upload/NewRoomFlow.tsx`, `src/components/studio/StudioWorkspace.tsx` ("Optimize budget")
- `sentry`: `sentry.client.config.ts`, `sentry.server.config.ts`, `sentry.edge.config.ts`, `src/lib/sentry/init.ts`, `src/lib/sentry/trace.ts`, `src/app/global-error.tsx`, `src/components/sentry/SentryBootstrap.tsx` (verified live production alert delivery to Sentry dashboard)
- `anchorbrowser`: `src/lib/ai/anchor-browser.ts` (`api.anchorbrowser.io/v1/tools/screenshot` 1280×900 viewport cloud screenshot, MIME/size validation, live price & stock extraction), `convex/verifications.ts`, `convex/actions.ts` (`verifyProductLive` with explicit `completed`/`no_signal`/`failed` states & live `priceUsd` persistence), `src/components/studio/LiveProofModal.tsx`, `scripts/smoke-test.ts`

## Log

### 2026-12-24 - initial build & E2E QA
- Scaffolded fresh Next.js 15 + React 19 + TypeScript + Tailwind v4 project for Barong with authentic Balinese Bale Daja (`hero-bale-bali.jpg`), Javanese Joglo (`demo-joglo.jpg`), and unfurnished staging room (`demo-empty-room.jpg`) photography, custom Barong SVG mark & favicon, Batik Kawung accents, and sponsor logo marquee.
- Verified WorkOS AuthKit production sign-in redirect (`https://barong-nu.vercel.app/callback`), Mistral 5 Flash (`reasoning_effort: "low"`) auto-scan, Firecrawl v2 live sourcing, Mastra workflow (`runMastraSourcing`), Anchor Browser live verification, realtime cross-tab Convex voting, and live Sentry production error capture.

### 2026-12-25 - security hardening & final polish
- Locked `seedDemoRooms` and `resetDemoRooms` as `internalMutation` (removed public destructive mutation exposure), added server-side `upload_url` rate limiting on `generateUploadUrl`, restricted AI actions on owned rooms to owners/collaborators, made `applyScanResult` idempotent with orphan cleanup, and switched `listRoomVotes` to privacy-safe aggregated counts without exposing voter keys.
- Switched Anchor Browser screenshot requests to `capture_full_height: false` + `scroll_all_content: false` (verified crisp 1280×900 live product viewport), required real live signals before setting `verifiedAt`, removed `'unsafe-eval'` from production CSP, blocked social/catalog noise in Firecrawl, tightened CSV formula neutralization, and rejected protocol-relative/SVG image URLs.

### 2026-12-25 - deep audit P0/P1 remediation
- Isolated shared demo rooms as strictly read-only on the server (interactive demo swaps & staging stay client-local; destructive rescans blocked on demo rooms) and locked guest-created rooms to a high-entropy `guestOwnerKey` stripped from public room queries.
- Wired Mastra's `@mastra/core` sourcing & budget-optimization workflow (`runMastraSourcing`) directly into `NewRoomFlow` (when budget is set) and `StudioWorkspace` ("Optimize budget" button), persisting `recommendedProductUrl` into `selectedProductId` so BudgetBar matches the optimizer's `totalUsd`.
- Honored Convex `forceRefreshToken` in `ConvexClientProvider` via WorkOS AuthKit `useAccessToken()` + `/api/auth/token?refresh=1` (`refreshSession`).
- Added explicit `completed` / `no_signal` / `failed` Anchor Browser verification states (eliminating stale `verifiedAt` fallbacks and updating live `priceUsd`), moved Firecrawl quota charging after 24h cache lookup with expanded cache keys, fixed dot-boundary store naming, locale-safe price parsing, expanded SSRF blocks, per-actor + per-room vote rate limits, collision-safe `createRoom` slug navigation, and 1:1 synced canonical IKEA seed & preview fixtures.
- Closed re-audit findings: added server-minted `uploadSessions` ownership tickets + 1-to-1 `by_image_storage` locking + stripped `imageStorageId` from public queries (preventing unowned storage deletion/reuse), made shared demos 100% write-free (ephemeral Anchor verification proof + client-local demo votes), enforced explicit HTTP 401 on failed WorkOS forced token refresh, added binary JPEG/PNG/WebP magic-byte & streaming size validation, strict USD currency rejection, SHA-256 cache keys + actual Firecrawl call metering, and full batch drain cleanups.
- Closed second re-check findings: added server-bound `convex/http.ts` (`POST /upload-room`) validating magic bytes before storage & cryptographically binding `uploadSessions.storageId` on the server, hourly orphan cleanup cron (`convex/crons.ts`), input validation before rate-limit consumption, atomic `products.voteCount` + `by_room_voter` index (eliminating 1,000-vote truncation & wiring vote counts to UI), composite `(kind, url, priceUsd)` variant persistence (`src/lib/ai/product-persistence.ts`) preserving cheaper same-URL variants, unified `scrapeCache` + unconditional `recordRateLimitUsage` + global Firecrawl ceiling across progressive & Mastra paths, strict USD allowlist parser, IPv6 `fec0::1` + DNS resolution SSRF checks, consistent 2-decimal UI/CSV precision, and 1:1 Joglo fixture image parity.
- Completed P0/P1 polish & **My Rooms** (`/studio/mine`): removed legacy `generateUploadUrl`, added streaming 10 MB upload cap + orphan rollback on session write failure + retry-safe cleanup cron, added IP-throttled server-minted `POST /guest-session` (`guestSessions`), added honest `listRoomVotes` truncation reporting + `backfillProductVoteCounts`, mapped Mastra Anchor verification by composite `variantKey` (`savedByVariantKey`), separated `backendStatus` (`live`/`timeout`/`empty`/`preview`) in `hooks.ts`, replaced all 4 redirected IKEA US demo URLs with verified HTTP 200 exact product pages (12/12 active), and consolidated controlled local tests into `scripts/security-check.ts`.
