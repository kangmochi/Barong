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
Last updated: 2026-12-25T08:30:00Z

## Partner evidence
- `convex`: `convex/schema.ts`, `convex/http.ts` (`POST /upload-room` + `POST /guest-session`), `convex/crons.ts` (`cleanup-expired-room-uploads`, `reconcile-product-vote-counts`), `convex/rooms.ts` (`listMyRooms`, `createRoom`, `cleanupExpiredUploads`, `listDeadLetterUploads`, `requeueDeadLetterUploads`), `convex/pins.ts`, `convex/votes.ts` (`voteCount`, `backfillProductVoteCounts`, `runVoteBackfillAndReconcile`), `convex/actions.ts`, `convex/seed.ts`, `convex/cache.ts`, `convex/rateLimits.ts`, `convex/verifications.ts`, `src/components/convex/ConvexClientProvider.tsx`, `src/components/convex/ConvexErrorBoundary.tsx`
- `workos`: `convex/auth.config.ts`, `src/app/api/auth/token/route.ts` (strict HTTP 401 on failed `?refresh=1`), `src/lib/workos/index.ts`, `src/app/callback/route.ts`, `src/app/sign-in/route.ts`, `src/middleware.ts`, `src/components/auth/AuthControls.tsx`, `src/app/studio/mine/page.tsx`, `src/components/studio/MyRoomsView.tsx`, `src/components/convex/ConvexClientProvider.tsx`
- `firecrawl`: `src/lib/ai/firecrawl.ts` (Firecrawl v2 `/v2/search` & `/v2/scrape` with expanded SSRF guard, dot-boundary store matcher, strict USD allowlist price parser, single-product URL filter, social/catalog blocklist, and cache-first 24h Convex cache), `convex/actions.ts`, `scripts/smoke-test.ts`
- `mastra`: `src/lib/ai/mastra-agent.ts` (`@mastra/core` sourcing workflow & kind-aware budget optimizer), `convex/actions.ts` (`runMastraSourcing` with composite `(kind, url, priceUsd)` persistence & `fallbackBreakdown`), `src/components/upload/NewRoomFlow.tsx`, `src/components/studio/StudioWorkspace.tsx` ("Optimize budget")
- `sentry`: `sentry.client.config.ts`, `sentry.server.config.ts`, `sentry.edge.config.ts`, `src/lib/sentry/init.ts`, `src/lib/sentry/trace.ts`, `src/app/global-error.tsx`, `src/components/sentry/SentryBootstrap.tsx` (verified live production alert delivery to Sentry dashboard)
- `anchorbrowser`: `src/lib/ai/anchor-browser.ts` (`api.anchorbrowser.io/v1/tools/screenshot` 1280×900 viewport cloud screenshot, MIME/size validation, live price & stock extraction), `convex/verifications.ts`, `convex/actions.ts` (`verifyProductLive` with explicit `completed`/`no_signal`/`failed` states & live `priceUsd` persistence), `src/components/studio/LiveProofModal.tsx`, `scripts/smoke-test.ts`

## v1 Scope, Operator Runbook & Known Limitations
- **My Rooms (`/studio/mine`) & Collaboration Scope:**
  - `My Rooms` lists rooms owned by the currently signed-in WorkOS user (`ownerId === identity.subject`), cursor-paginated via Convex `.paginate()` with synchronous per-user cache isolation (`key={user.id}`).
  - Guest-created rooms stay bound to their server-minted `guestSessions` token (24h TTL); guest-to-WorkOS room claim/migration is explicitly out of scope for v1.
  - Collaboration in v1 consists of public shareable room links and realtime Convex voting; owner collaborator invite/add/remove mutations and a separate "Shared with me" tab are explicitly out of scope for v1.
- **Room Entity Caps:**
  - `listPinsForRoom` returns up to 100 pins, `listProductsForPin` up to 50 products, `listProductsForRoom` up to 200 products, and `listRoomVotes` scans up to 200 products and 200 caller votes per room with an explicit `truncated` warning banner shown in `StudioWorkspace`.
- **Operator Runbook (Vote Reconciliation & Dead-Letter Upload Cleanup):**
  - Automated crons (`convex/crons.ts`): `cleanup-expired-room-uploads` (hourly, `by_cleanup_queue` index preventing head-of-line blocking) and `reconcile-product-vote-counts` (every 24 hours).
  - Manual dry-run vote drift audit: `npx convex run votes:runVoteBackfillAndReconcile '{"dryRun":true}'`
  - Manual vote backfill/reconciliation: `npx convex run votes:runVoteBackfillAndReconcile '{}'`
  - Inspect / requeue dead-lettered upload cleanup rows: `npx convex run rooms:listDeadLetterUploads '{}'` and `npx convex run rooms:requeueDeadLetterUploads '{}'`
- **Known Dependency Advisories (`npm audit --omit=dev`):**
  - 0 critical, 3 high (Next 15 bundled PostCSS, Zod `<4.6.6`), 27 moderate (Sentry 9 / OpenTelemetry); remediation requires breaking major upgrades (`next@16`, `zod@4`, `@sentry/nextjs@11`), deferred for v1 stability.
- **Verification Scope Distinction (Static/Local vs. Runtime `NOT RUN`):**
  - Local toolchain & unit/module verification (`npx tsc --noEmit --incremental false`, `npm run lint -- --no-cache`, `npm run build`, `npx tsx scripts/security-check.ts`) is run on every release commit.
  - Multi-account WorkOS runtime E2E (direct Account A -> Account B switching, expired/rejected token refresh, 101/250 room pagination), >1,000-vote concurrent load testing, >200-row orphan upload failure drills, disposable-deployment IP header spoofing checks, and paid API smoke tests remain `NOT RUN` on production and require a disposable test deployment, two WorkOS test accounts, and an explicit API budget cap.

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
- Remediated re-audit findings: added server-minted `uploadSessions` ownership tickets + 1-to-1 `by_image_storage` locking + stripped `imageStorageId` from public queries (preventing unowned storage deletion/reuse), made shared demos write-free (ephemeral Anchor verification proof + client-local demo votes), enforced explicit HTTP 401 on failed WorkOS forced token refresh, added binary JPEG/PNG/WebP magic-byte & streaming size validation, strict USD currency rejection, SHA-256 cache keys + actual Firecrawl call metering, and full batch drain cleanups.
- Added server-bound `convex/http.ts` (`POST /upload-room` and IP-throttled `POST /guest-session`), hourly orphan cleanup cron (`convex/crons.ts`), input validation before rate-limit consumption, atomic `products.voteCount` + `by_room_voter` index, composite `(kind, url, priceUsd)` variant persistence (`src/lib/ai/product-persistence.ts`), unified `scrapeCache` + unconditional `recordRateLimitUsage` + global Firecrawl ceiling, strict USD allowlist parser, IPv6 `fec0::1` + DNS resolution SSRF checks, consistent 2-decimal UI/CSV precision, 1:1 Joglo fixture image parity, and **My Rooms** (`/studio/mine`) with verified HTTP 200 IKEA US demo URLs (12/12 active).
- Hardened static code paths from RC-01 through RC-11 review:
  - **RC-06:** Indexed `uploadSessions` by `by_cleanup_queue` (`cleanupState`, `nextCleanupAt`) with `src/lib/ai/cleanup-policy.ts`, separating backoff (`now + 50m`) and `dead_letter` (`retryCount >= 5`, with error logs and operator `listDeadLetterUploads` / `requeueDeadLetterUploads`) so failing rows never head-of-line block row #201+.
  - **RC-01 & RC-09:** Added `"error"` to `BackendStatus` and wrapped `/studio/[slug]` and `/studio/mine` with `ConvexErrorBoundary` so Convex query rejections render an explicit `Backend error` UI instead of `Room not found` or `No saved rooms yet`.
  - **RC-02 & RC-03:** Added `"kind_mismatch"` to `FallbackReason`, returned per-reason `fallbackBreakdown` (`priceMismatch`, `kindMismatch`, `urlNotFound`) from `runMastraSourcing` with accurate UI copy (`formatFallbackSummary`), required `kind` on `recommendedProductKey`, and removed the legacy `?? "match"` guess in `optimizeBudgetSelection`.
  - **RC-07:** Bounded vote pages per transaction (`maxVotePagesPerRun`) with lossless continuation checkpoints in `backfillProductVoteCounts`, added executable `runVoteBackfillAndReconcile` (`internalAction`) with drift logging, and scheduled it every 24 hours in `convex/crons.ts`.
  - **RC-08:** Isolated `MyRoomsView` pagination state synchronously per WorkOS user (`<OwnedRoomsList key={user.id} />` + user-keyed cache + owner filter + deterministic newest-first sorting) to eliminate stale cross-account render flashes.
  - **RC-10 & RC-11:** Documented explicit v1 scope, fixed caps, operator runbooks, and `NOT RUN` runtime acceptance boundaries above; expanded `scripts/security-check.ts` with direct production tests for cleanup backoff/dead-letter non-blocking, `kind_mismatch`, truthful fallback summary copy, and untagged recommendation resolution.
