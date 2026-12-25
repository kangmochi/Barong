# Barong

**Pin every piece, stage your dream room.**

Barong is a visual interior sourcing and budget-optimization studio inspired by Balinese **Bale Daja** and Javanese **Joglo** architecture. Drop any room photo, furnished or empty, to detect furniture coordinates with **Mistral 5 Flash**, source real store listings and affordable alternatives through **Firecrawl v2** and **Mastra**, verify live prices and stock with **Anchor Browser**, and collaborate in real time on **Convex**, **WorkOS AuthKit**, and **Sentry**.

- **Live App:** https://barong-nu.vercel.app
- **Repository:** https://github.com/kangmochi/Barong
- **Build Log & Partner Evidence:** [`hackathon.md`](./hackathon.md)

---

## Architecture & Partner Stack

| Layer | Technology | Role in Barong |
|---|---|---|
| **Frontend & Edge** | Next.js 15 (App Router), React 19, Tailwind CSS v4 | Editorial two-pane studio (`/studio/[slug]`), personal library (`/studio/mine`), room upload flow (`/studio/new`), strict CSP without `unsafe-eval`, and multi-currency formatting (9 currencies) + CSV export. |
| **Realtime Backend & Storage** | **Convex** | Reactive database, File Storage, server-bound HTTP endpoints (`POST /upload-room`, `POST /guest-session`), scheduled background sourcing, 24h SHA-256 `scrapeCache`, atomic `voteCount`, non-blocking upload cleanup cron, and durable leased vote reconciliation cron. |
| **Authentication** | **WorkOS AuthKit** | Soft Auth with 1-click sign-in, Convex JWT token exchange with strict HTTP `401` forced refresh (`/api/auth/token?refresh=1`), owner-locked room mutations, and cursor-paginated **My Rooms** (`/studio/mine`). |
| **Vision AI** | **Mistral 5 Flash** (`mistral-5-flash`, `mistral-small-latest` fallback) | Structured JSON room scanning and interactive Point-to-Scan coordinate detection with binary JPEG/PNG/WebP magic-byte validation. |
| **Live Web Sourcing** | **Firecrawl v2** (`/v2/search`, `/v2/scrape`) | Real-store furniture discovery and structured price extraction with SSRF/DNS guards, dot-boundary store matching, strict USD allowlist parsing, and cache-first actual call metering. |
| **Workflow & Budget Optimizer** | **Mastra** (`@mastra/core`) | Multi-step room sourcing and greedy budget-optimization workflow persisting kind-aware `(kind, url, priceUsd)` selections with per-reason fallback reporting. |
| **Live Proof Verification** | **Anchor Browser** | Cloud viewport screenshot (`1280×900`), live price/stock extraction with explicit `completed` / `no_signal` / `failed` states, and ephemeral write-free proof on shared demo rooms. |
| **Observability** | **Sentry** (`@sentry/nextjs`) | Client, server, and edge error capture, `ConvexErrorBoundary` reporting, and custom spans (`barong.scan`, `barong.sourcing`, `barong.verification`, `barong.upload`). |

---

## Engineering & Security Highlights

- **Server-Bound Uploads & Non-Blocking Cleanup:** Room uploads flow through Convex HTTP `POST /upload-room` with strict `Origin` validation before quota consumption, streaming `10 MiB` body cap (`readStreamWithLimit`), binary JPEG/PNG/WebP magic-byte verification, and cryptographic `uploadSessions` ownership binding. Expired uploads are drained via `by_cleanup_queue` (`active` vs `dead_letter` with 50-minute exponential backoff and operator requeue) to prevent head-of-line blocking.
- **Durable Resumable Vote Reconciliation:** Collaborative votes update denormalized `products.voteCount` atomically while a daily cron (`runVoteBackfillAndReconcile`) verifies counts against actual `votes` rows using bounded pages, exclusive leases (`reconciliationCheckpoints`), in-transaction checkpoint commits, and zero-write `dryRun` isolation.
- **SSRF, URL & Price Hardening:** Outbound store URLs pass `assertSafePublicUrlWithDns` (blocking loopback, RFC 1918, CGNAT, link-local, `fec0::1`, IPv4-mapped/compatible IPv6, multicast, NAT64, and private DNS targets), `https://`-only link sanitization, SVG/protocol-relative image blocking, and strict USD currency parsing.
- **Strict Tenant Isolation & Error Clarity:** Shared demo rooms are strictly read-only on the server. `My Rooms` filters strictly on `ownerId === identity.subject` with cursor pagination and synchronous per-user cache isolation (`<OwnedRoomsList key={user.id} />`). Explicit `ConvexErrorBoundary` and `BackendStatus` states keep `Backend error`, `Backend timeout`, `Preview mode`, `Empty`, and `Room not found` strictly distinct.

---

## Local Development

### 1. Environment Setup
Copy `.env.example` to `.env.local` and configure your keys (never commit `.env.local`):

```bash
cp .env.example .env.local
```

In your **WorkOS Dashboard → Applications → Redirects**, configure:
- **Redirect URIs:** `http://localhost:3000/callback` (and `https://<your-domain>/callback` for deployments)
- **Sign-out URIs:** `http://localhost:3000` (and `https://<your-domain>` for deployments)

### 2. Install & Run

```bash
npm ci
npx convex dev
npx convex run seed:seedDemoRooms
npm run dev
```

Open `http://localhost:3000`.

---

## Verification & Quality Gates

All local static checks, security regressions, and local Convex handler integration suites run with zero production mutations and zero paid API calls:

```bash
# Strict TypeScript check (no tsbuildinfo artifacts)
npx tsc --noEmit --incremental false

# Clean ESLint pass
npm run lint -- --no-cache

# Production Next.js build
npm run build

# Security, SSRF, parser, magic-byte, stream-limit, and parity checks
npm run test:security

# Local transactional in-memory Convex handler & component integration checks
npm run test:integration
```

See [`hackathon.md`](./hackathon.md) for the full operator runbook, documented v1 scope boundaries, and explicit `NOT RUN` runtime boundaries.
