Project: Barong
Event: Build Break
What it does: Drop any room photo (furnished or empty) to pin every furniture piece with Mistral Vision, source real store listings & cheaper dupes with Firecrawl v2 + Mastra, verify live stock & prices with Anchor Browser, and collaborate in real time with Convex, WorkOS, and Sentry.
Live app: pending Vercel deployment (Phase 4)
Repo: https://github.com/kangmochi/Barong
Frontend: Vercel
Convex deployment: dev:quaint-flamingo-349 (prod pending Phase 4)
Components: none
Partner stack: convex, workos, firecrawl, mastra, sentry, anchorbrowser
Convex features: defineSchema, defineTable, index, query, mutation, action, ctx.scheduler, storage, useQuery
Auth: WorkOS AuthKit (Soft Auth)
AI models: Mistral Vision (`mistral-small-latest` / configurable `MISTRAL_VISION_MODEL`)
Started: 2026-12-24T13:50:00Z
Last updated: 2026-12-24T15:18:00Z

## Partner evidence
- `convex`: `convex/schema.ts`, `convex/rooms.ts`, `convex/pins.ts`, `convex/votes.ts`, `convex/actions.ts`, `convex/seed.ts`, `convex/cache.ts`, `convex/rateLimits.ts`, `convex/verifications.ts`, `src/components/convex/ConvexClientProvider.tsx`
- `workos`: `convex/auth.config.ts`, `src/app/api/auth/token/route.ts`, `src/lib/workos/index.ts`, `src/app/callback/route.ts`, `src/app/sign-in/route.ts`, `src/middleware.ts`, `src/components/auth/AuthControls.tsx`, `src/components/convex/ConvexClientProvider.tsx`
- `firecrawl`: `src/lib/ai/firecrawl.ts` (Firecrawl v2 `/v2/search` & `/v2/scrape` with SSRF guard and 24h Convex cache), `convex/actions.ts`, `scripts/smoke-test.ts`
- `mastra`: `src/lib/ai/mastra-agent.ts` (`@mastra/core` sourcing workflow & budget optimizer), `convex/actions.ts` (`runMastraSourcing`)
- `sentry`: `sentry.client.config.ts`, `sentry.server.config.ts`, `sentry.edge.config.ts`, `src/lib/sentry/init.ts`, `src/lib/sentry/trace.ts`, `src/app/global-error.tsx`, `src/components/sentry/SentryBootstrap.tsx`
- `anchorbrowser`: `src/lib/ai/anchor-browser.ts` (`api.anchorbrowser.io` live price, stock & screenshot verification), `convex/verifications.ts`, `convex/actions.ts` (`verifyProductLive`), `src/components/studio/LiveProofModal.tsx`, `scripts/smoke-test.ts`

## Log

### 2026-12-24 - working tree
- Scaffolded fresh Next.js 15 + React 19 + TypeScript + Tailwind v4 project for Barong with authentic Balinese Bale Daja (`hero-bale-bali.jpg`) and Javanese Joglo (`demo-joglo.jpg`) photography.
- Locked 100% free-tier 6-partner stack (`convex`, `workos`, `firecrawl`, `mastra`, `sentry`, `anchorbrowser`) + Mistral Vision and verified live connectivity via `scripts/smoke-test.ts`.
- Implemented full Convex backend (`convex/*.ts`), AI pipelines (`src/lib/ai/*`), authentic Bale Bali scenic hero with frosted-glass navbar & drifting frangipani petals, interactive two-pane room workspace, WorkOS Soft Auth, and Sentry observability.
- Verified `npm run typecheck`, `npm run lint`, and `npm run build` all pass cleanly; seeded 3 idempotent demo rooms into Convex (`bale-bali-living-pavilion`, `joglo-jawa-pendopo`, `empty-studio-room`).
