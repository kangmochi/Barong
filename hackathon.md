Project: Barong
Event: Build Break
What it does: Drop any room photo (furnished or empty) to pin every furniture piece with Mistral 5 Flash, source real store listings and affordable alternatives with Firecrawl v2 + Mastra, verify live stock and prices with Anchor Browser, and collaborate in real time with Convex, WorkOS, and Sentry.
Live app: https://barong-nu.vercel.app
Repo: https://github.com/kangmochi/Barong
Frontend: Vercel
Convex deployment: dev:quaint-flamingo-349
Components: none
Partner stack: convex, workos, firecrawl, mastra, sentry, anchorbrowser
Convex features: defineSchema, defineTable, index, query, mutation, action, ctx.scheduler, storage, useQuery
Auth: WorkOS AuthKit (Soft Auth)
AI models: Mistral 5 Flash (`mistral-5-flash`, `reasoning_effort: "low"`) with `mistral-small-latest` fallback
Started: 2026-12-24T13:50:00Z
Last updated: 2026-12-24T19:15:00Z

## Partner evidence
- `convex`: `convex/schema.ts`, `convex/rooms.ts`, `convex/pins.ts`, `convex/votes.ts`, `convex/actions.ts`, `convex/seed.ts`, `convex/cache.ts`, `convex/rateLimits.ts`, `convex/verifications.ts`, `src/components/convex/ConvexClientProvider.tsx`
- `workos`: `convex/auth.config.ts`, `src/app/api/auth/token/route.ts`, `src/lib/workos/index.ts`, `src/app/callback/route.ts`, `src/app/sign-in/route.ts`, `src/middleware.ts`, `src/components/auth/AuthControls.tsx`, `src/components/convex/ConvexClientProvider.tsx`
- `firecrawl`: `src/lib/ai/firecrawl.ts` (Firecrawl v2 `/v2/search` & `/v2/scrape` with SSRF guard, single-product URL filter, and 24h Convex cache), `convex/actions.ts`, `scripts/smoke-test.ts`
- `mastra`: `src/lib/ai/mastra-agent.ts` (`@mastra/core` sourcing workflow & budget optimizer), `convex/actions.ts` (`runMastraSourcing`)
- `sentry`: `sentry.client.config.ts`, `sentry.server.config.ts`, `sentry.edge.config.ts`, `src/lib/sentry/init.ts`, `src/lib/sentry/trace.ts`, `src/app/global-error.tsx`, `src/components/sentry/SentryBootstrap.tsx`
- `anchorbrowser`: `src/lib/ai/anchor-browser.ts` (`api.anchorbrowser.io/v1/tools/screenshot` live cloud browser screenshot + live price & stock verification), `convex/verifications.ts`, `convex/actions.ts` (`verifyProductLive`), `src/components/studio/LiveProofModal.tsx`, `scripts/smoke-test.ts`

## Log

### 2026-12-24 - working tree
- Scaffolded fresh Next.js 15 + React 19 + TypeScript + Tailwind v4 project for Barong with authentic Balinese Bale Daja (`hero-bale-bali.jpg`), Javanese Joglo (`demo-joglo.jpg`), and unfurnished staging room (`demo-empty-room.jpg`) photography plus custom Barong SVG emblem & favicon.
- Implemented full Convex backend (`convex/*.ts`), AI pipelines (`src/lib/ai/*`), clean Bale Bali hero with frosted-glass hover navbar, Batik Kawung lower sections, interactive two-pane room workspace, WorkOS Soft Auth, and Sentry observability.
- Completed dual security & E2E QA audits: fixed Mistral 5 Flash reasoning budget (`reasoning_effort: "low"`, `max_tokens: 4096`), switched Anchor Browser verification to `/v1/tools/screenshot` + live screenshot inspection, enabled auto-scan on room upload, added pin-scoped `sourceAlternativesForPin`, hydrated realtime collaborative voting with per-browser guest keys, aligned RoomCanvas 1:1 pin geometry, allowed demo Swap In, and fixed WorkOS production redirect URI rewriting.
