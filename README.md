# Barong

> **Pin every piece, stage your dream room.**
> Drop any room photo, furnished or empty, to pin every furniture piece with Mistral 5 Flash, source real store listings and affordable alternatives with Firecrawl v2 + Mastra, verify live stock and prices with Anchor Browser, and collaborate in real time with Convex and WorkOS.

Inspired by authentic Indonesian traditional architecture (**Bale Bali** & **Joglo Jawa**) and built from scratch for **Build Break** (`https://buildbreak.sh`).

## Build Break Partner Stack (6 Partners)
- **Convex** — Realtime database, File Storage, scheduled sourcing actions, collaborative voting, 24h scrape cache, and server-side rate limits.
- **WorkOS AuthKit** — Soft Auth (guests explore Demo Rooms freely; 1-click sign-in unlocks personal **My Rooms** at `/studio/mine`, Convex JWT identity with strict forced refresh, and owner-locked room settings).
- **Firecrawl v2** — Live store search (`/v2/search`) and structured extraction (`/v2/scrape`) across IKEA, Wayfair, Target, West Elm, and more, with SSRF protection.
- **Mastra (`@mastra/core`)** — Multi-step sourcing & cheaper-dupe budget optimization workflow.
- **Anchor Browser** — Cloud browser live verification for JS-heavy store pages (real-time price, stock status, and live page screenshot proof).
- **Sentry (`@sentry/nextjs`)** — Client, server, and edge error monitoring plus custom performance spans (`barong.scan`, `barong.sourcing`, `barong.verification`, `barong.upload`).

## Vision AI
- **Mistral Vision** (`MISTRAL_VISION_MODEL`, default `mistral-5-flash` with `mistral-small-latest` fallback) — Structured JSON furniture detection and Point-to-Scan coordinates.

## Getting Started
1. Copy `.env.example` to `.env.local` and fill in your keys.
2. Install dependencies: `npm ci`
3. Run the Proof-First API smoke test: `npm run smoke-test`
4. Start Convex & seed demo rooms:
   ```bash
   npx convex dev
   npx convex run seed:seedDemoRooms
   ```
5. Start Next.js: `npm run dev`
