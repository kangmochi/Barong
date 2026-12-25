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
Last updated: 2026-12-25T01:45:00Z

## Partner evidence
- `convex`: `convex/schema.ts`, `convex/rooms.ts`, `convex/pins.ts`, `convex/votes.ts`, `convex/actions.ts`, `convex/seed.ts`, `convex/cache.ts`, `convex/rateLimits.ts`, `convex/verifications.ts`, `src/components/convex/ConvexClientProvider.tsx`
- `workos`: `convex/auth.config.ts`, `src/app/api/auth/token/route.ts`, `src/lib/workos/index.ts`, `src/app/callback/route.ts`, `src/app/sign-in/route.ts`, `src/middleware.ts`, `src/components/auth/AuthControls.tsx`, `src/components/convex/ConvexClientProvider.tsx`
- `firecrawl`: `src/lib/ai/firecrawl.ts` (Firecrawl v2 `/v2/search` & `/v2/scrape` with SSRF guard, single-product URL filter, social/catalog blocklist, and 24h Convex cache), `convex/actions.ts`, `scripts/smoke-test.ts`
- `mastra`: `src/lib/ai/mastra-agent.ts` (`@mastra/core` sourcing workflow & budget optimizer), `convex/actions.ts` (`runMastraSourcing`)
- `sentry`: `sentry.client.config.ts`, `sentry.server.config.ts`, `sentry.edge.config.ts`, `src/lib/sentry/init.ts`, `src/lib/sentry/trace.ts`, `src/app/global-error.tsx`, `src/components/sentry/SentryBootstrap.tsx` (verified live production alert delivery to Sentry dashboard)
- `anchorbrowser`: `src/lib/ai/anchor-browser.ts` (`api.anchorbrowser.io/v1/tools/screenshot` 1280×900 viewport cloud screenshot + live price & stock extraction), `convex/verifications.ts`, `convex/actions.ts` (`verifyProductLive`), `src/components/studio/LiveProofModal.tsx`, `scripts/smoke-test.ts`

## Log

### 2026-12-24 - initial build & E2E QA
- Scaffolded fresh Next.js 15 + React 19 + TypeScript + Tailwind v4 project for Barong with authentic Balinese Bale Daja (`hero-bale-bali.jpg`), Javanese Joglo (`demo-joglo.jpg`), and unfurnished staging room (`demo-empty-room.jpg`) photography, custom Barong SVG mark & favicon, Batik Kawung accents, and sponsor logo marquee.
- Verified WorkOS AuthKit production sign-in redirect (`https://barong-nu.vercel.app/callback`), Mistral 5 Flash (`reasoning_effort: "low"`) auto-scan, Firecrawl v2 live sourcing, Mastra workflow (`runMastraSourcing`), Anchor Browser live verification, realtime cross-tab Convex voting, and live Sentry production error capture.

### 2026-12-25 - security hardening & final polish
- Locked `seedDemoRooms` and `resetDemoRooms` as `internalMutation` (removed public destructive mutation exposure), added server-side `upload_url` rate limiting on `generateUploadUrl`, restricted AI actions on owned rooms to owners/collaborators, made `applyScanResult` idempotent with orphan cleanup, and switched `listRoomVotes` to privacy-safe aggregated counts without exposing voter keys.
- Switched Anchor Browser screenshot requests to `capture_full_height: false` + `scroll_all_content: false` (verified crisp 1280×900 live product viewport), required real live signals before setting `verifiedAt`, removed `'unsafe-eval'` from production CSP, blocked social/catalog noise in Firecrawl, tightened CSV formula neutralization, and rejected protocol-relative/SVG image URLs.
