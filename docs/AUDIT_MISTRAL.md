# AUDIT_MISTRAL — Phase 3 Security & Build Break Compliance Audit (Pass #2)

**Project:** Barong (`C:\Users\Ness\.gemini\antigravity\scratch\barong`)
**Auditor:** Mistral (Pass #2 — frontend/security/compliance scope per `docs/HANDOFF_MISTRAL.md` §3)
**Date:** 2026-12-24
**Scope:** file ownership respected — only `src/app/**`, `src/components/**`, `src/lib/workos/**`, `src/lib/sentry/**`, `sentry.*.config.ts`, `src/instrumentation.ts`, `src/middleware.ts`, and this audit file were read/written. `package.json`, `package-lock.json`, `next.config.ts`, `convex/*`, `src/types/barong.ts`, `src/lib/ai/*`, `hackathon.md`, `README.md` were **read-only** for this audit.

---

## 1. Checklist results

| # | Checklist item (HANDOFF_MISTRAL.md §3) | Result |
|---|----------------------------------------|--------|
| 1 | External product URLs from Firecrawl sanitized (`https://` only, `target="_blank" rel="noopener noreferrer"`), zero XSS | **PASS** (after in-scope hardening, see F2/F3) |
| 2 | Security headers checked in `next.config.ts` | **PARTIAL** — 4 headers present, CSP missing (F4) |
| 3 | Build Break compliance: real active code evidence for all 6 partners (convex, firecrawl, anchorbrowser, workos, sentry, mastra) | **PASS with one P1 blocker** — evidence verified 27/27 files; `package-lock.json` out of sync (F1) |
| 4 | `.env.local` gitignored + zero secrets in client components | **PASS** |

---

## 2. Prioritized findings

### F1 — P1 / HIGH — `package-lock.json` out of sync with `package.json` (OPEN — owner: Mandor)

`@mastra/core` was added to `package.json` (line 16, `^1.91.0`, mtime 22:16) but is **absent from `package-lock.json`**, together with its transitive deps.

Proof:

```text
$ npm ci --dry-run
npm error code EUSAGE
npm error `npm ci` can only install packages when your package.json and
npm error package-lock.json ... are in sync.
npm error Missing: @mastra/core@1.91.0 from lock file
npm error Missing: @a2a-js/sdk-v0_3@0.3.14 from lock file
npm error Missing: @a2a-js/sdk-v1@1.0.1 from lock file
npm error Missing: @ai-sdk/provider-utils-v6@4.0.69 from lock file
```

Impact: a fresh clone + `npm ci` (the standard Build Break repro path) **fails**, even though `node_modules` here happens to contain the package. This blocks reproducible builds and is a compliance risk for the partner-evidence claim "mastra".

Fix (Mandor): run `npm install` once so `package-lock.json` picks up `@mastra/core` and its transitive deps, then commit the lock. No code change needed.

### F2 — P2 / MEDIUM — CSV formula injection in product export (FIXED in this pass — Mistral scope)

`BudgetBar` CSV export previously wrote Firecrawl-sourced fields (title, store, URL) verbatim into cells. A product title starting with `=`, `+`, `-`, `@` (or containing tab/CR) would execute as a formula when the CSV is opened in Excel/Sheets (classic CSV injection, e.g. `=HYPERLINK(...)` / `=CMD(...)`).

Fix applied: `src/components/budget/BudgetBar.tsx` now escapes every cell via `csvCell()` — RFC 4180 quote-doubling **plus** a leading `'` for any cell starting with `= + - @ \t \r`.

### F3 — P2 / MEDIUM — image URLs rendered without scheme sanitization (FIXED in this pass — Mistral scope)

`<img src>` bindings for `product.imageUrl`, `room.imageUrl` and Anchor Browser `verifiedScreenshotUrl` were passed raw. `<img>` does not execute `javascript:` in modern browsers, but the surface is now closed anyway.

Fix applied: new `sanitizeImageUrl()` in `src/components/product/url.ts` — allows only local `/…` assets, raster `data:image/(png|jpeg|webp|gif|avif);base64,` previews, and `https://` URLs with a dotted hostname; everything else (incl. `data:image/svg+xml`, `http:`, protocol-relative) renders the existing placeholder instead. Applied in `ProductCard.tsx`, `RoomCanvas.tsx`, `DemoRoomGrid.tsx`, `LiveProofModal.tsx`.

### F4 — P3 / LOW — no Content-Security-Policy in `next.config.ts` (OPEN — owner: Mandor, file not in Mistral scope)

`next.config.ts` (updated 22:16) already sets, on source `/(.*)`:

- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: SAMEORIGIN`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`

Missing: a `Content-Security-Policy`. Recommended value that does not break the app (Next.js hydration needs inline script/style; Convex needs wss; stores/Sentry need https):

```text
default-src 'self';
script-src 'self' 'unsafe-inline' 'unsafe-eval';
style-src 'self' 'unsafe-inline';
img-src 'self' data: https: blob:;
font-src 'self' data:;
connect-src 'self' https: wss:;
frame-ancestors 'none';
object-src 'none';
base-uri 'self';
form-action 'self'
```

### F5 — P3 / LOW — wildcard image host in `next.config.ts` (OPEN — owner: Mandor)

`images.remotePatterns` allows `{ protocol: "https", hostname: "**" }`. The frontend currently uses plain `<img>` (never `next/image`) for remote product/room photos, so the optimizer SSRF surface is not exposed today — but any future switch to `next/image` would let the optimizer fetch arbitrary hosts. Recommend allowlisting store domains + `*.convex.cloud` / `*.convex.site`.

### F6 — P3 / LOW — no domain allowlist on outbound product links (OPEN — recommendation)

Render-time sanitization enforces `https://` only (`sanitizeExternalUrl`), and every external anchor uses `target="_blank" rel="noopener noreferrer"` via the shared `externalLinkProps` — verified: **zero** `target="_blank"` occurrences outside `url.ts`. Since Firecrawl search results can in theory be poisoned, a store allowlist (`ikea.com`, `wayfair.com`, `target.com`, `article.com`, `westelm.com`, …) would be stronger than scheme-only. Left as scheme-only + sanitizer because the schema contract (`SourcedProductSchema`) only mandates http(s).

### F7 — P3 / LOW — stale scaffold text in `README.md` (OPEN — owner: Mandor, cosmetic)

`README.md` still describes "Hedra + Google Gemini 2.5 Flash" and `@google/genai` remains in `package.json`; the actual stack per `hackathon.md` + code is **Mistral Vision + Mastra + Anchor Browser** (`@google/genai` is an unused leftover dependency). No security impact; recommend Mandor align README/package.json at merge.

---

## 3. Checklist evidence detail

### 3.1 External URL sanitization & XSS — PASS

- Sanitizer: `src/components/product/url.ts` → `sanitizeExternalUrl()` accepts only trimmed `https://` URLs whose parsed `protocol === "https:"` and hostname contains a dot; everything else renders a disabled "Link unavailable" state. `sanitizeImageUrl()` (added this pass) covers all `<img src>`.
- All external anchors spread `externalLinkProps = { target: "_blank", rel: "noopener noreferrer" }` (`ProductCard.tsx`, `DupePanel.tsx`, `LiveProofModal.tsx`).
- Grep across `src/`, `convex/`, `scripts/` for `dangerouslySetInnerHTML | innerHTML | outerHTML | document.write | eval(` → **0 hits**.
- All dynamic `href={…}` in components are either internal routes (`/studio/…`, `/sign-in`, `/#…`) or sanitized `safeUrl`.
- Convex payloads (Firecrawl-sourced `productUrl`, `imageUrl`, `verifiedScreenshotUrl`) pass through defensive normalizers (`src/components/convex/normalize.ts`) **and** the render-time sanitizers above before touching the DOM.

### 3.2 Security headers in `next.config.ts` — PARTIAL

See F4/F5. The four non-CSP headers are present and applied to `/(.*)` (includes static assets). CSP recommended above.

### 3.3 Build Break compliance — 6 partners, real active code — PASS (with F1 blocker on repro install)

All 27 evidence files listed in `hackathon.md` → **27/27 exist on disk**. Each partner has SDK-level code **and** an active call path (not dead definitions):

| Partner | Dependency | Evidence files (verified) | Active usage |
|---------|-----------|---------------------------|--------------|
| convex | `convex@^1.25.0` | `convex/schema.ts` + `rooms/pins/votes/actions/seed/cache/rateLimits/verifications.ts`; `src/components/convex/*` (provider, typed refs, hooks) | `useQuery/useMutation/useAction` live subscriptions in `hooks.ts`; `convex/actions.ts` runs queries/mutations/scheduler/storage |
| workos | `@workos-inc/authkit-nextjs@^2.0.0` | `src/lib/workos/index.ts`, `src/app/callback/route.ts` (`handleAuth`), `src/app/sign-in/route.ts`, `src/middleware.ts` (`authkitMiddleware`), `src/components/auth/AuthControls.tsx` (`useAuth`), `ConvexClientProvider.tsx` (`AuthKitProvider`) | sign-in redirect verified live: `GET /sign-in` → HTTP 307 to WorkOS |
| firecrawl | `@mendable/firecrawl-js@^1.29.3` | `src/lib/ai/firecrawl.ts` (`https://api.firecrawl.dev` + `/v2/search`, `/v2/scrape`), `convex/actions.ts`, `scripts/smoke-test.ts` | `convex/actions.ts:436` calls `sourceProductsForPin(...)` per pin; rate-limited (`firecrawl_search`) |
| mastra | `@mastra/core@^1.91.0` (in package.json; **missing from lock — F1**) | `src/lib/ai/mastra-agent.ts` (`createWorkflow/createStep` from `@mastra/core/workflows`), `convex/actions.ts` (`runMastraSourcing`) | `actions.ts:635` exports `runMastraSourcing`; frontend triggers it from `StudioWorkspace` ("Find dupes") |
| sentry | `@sentry/nextjs@^9.0.0` | `sentry.client.config.ts`, `sentry.server.config.ts`, `sentry.edge.config.ts`, `src/instrumentation.ts`, `src/lib/sentry/init.ts` (`Sentry.init`), `src/lib/sentry/trace.ts` (`startSpan`/`captureException`), `src/app/global-error.tsx`, `src/components/sentry/SentryBootstrap.tsx` | `Sentry.startSpan` wraps scan/sourcing/verification/upload triggers in `StudioWorkspace.tsx` + `NewRoomFlow.tsx` (`barong.scan`, `barong.sourcing`, `barong.verification`, `barong.upload`) |
| anchorbrowser | API key via env | `src/lib/ai/anchor-browser.ts` (`https://api.anchorbrowser.io`), `convex/verifications.ts`, `convex/actions.ts` (`verifyProductLive`), `src/components/studio/LiveProofModal.tsx`, `scripts/smoke-test.ts` | `actions.ts:567` calls `verifyProductListing(product.productUrl)`; frontend "Verify live price" → `actions.verifyProductLive` → Live Store Proof modal |

### 3.4 `.env.local` gitignore & secrets hygiene — PASS

- `git check-ignore -v .env.local` → matched by `.gitignore:15 (.env.local)` (also `.env`, `.env.*.local` at lines 14–16). Repo currently has **no commits**, so nothing is tracked yet; the ignore rule guarantees `.env.local` can never be committed.
- Client components (`"use client"` files under `src/components`, `src/app`) reference **only** `process.env.NEXT_PUBLIC_*` (`NEXT_PUBLIC_CONVEX_URL`, `NEXT_PUBLIC_SITE_URL`) — verified by grep.
- Server-only env (`WORKOS_API_KEY`, `WORKOS_COOKIE_PASSWORD`, `MISTRAL_API_KEY`, `FIRECRAWL_API_KEY`, `ANCHORBROWSER_API_KEY`, `SENTRY_*`) appears only in server files: `src/middleware.ts`, `src/lib/workos/index.ts`, Hermes's `src/lib/ai/*`, `convex/*`.
- Hardcoded-secret pattern scan (`sk-…`, `Bearer <token>`, `AKIA…`, `ghp_…`, `xoxb…`) across `src/`, `convex/`, `scripts/`, sentry configs → **0 hits**.

---

## 4. Verification commands run for this audit

```bash
npm run typecheck          # PASS, exit 0 (after F2/F3 fixes)
npm run build              # PASS (7 routes + middleware)
npm ci --dry-run           # FAILS (EUSAGE) -> proves F1
curl -s -o /dev/null -w "%{http_code}" localhost:3000/sign-in   # 307 -> WorkOS
git check-ignore -v .env.local                                 # ignored (.gitignore:15)
grep -rn "dangerouslySetInnerHTML|innerHTML|eval(" src convex scripts   # 0 hits
grep -rn "target=\"_blank\"" src/components | grep -v externalLinkProps  # 0 hits
# 27/27 hackathon.md evidence files exist (existence loop)
```

**Bottom line:** no XSS/secret leakage issues in Mistral-owned code; two in-scope issues fixed during this pass (CSV injection F2, image-URL sanitization F3). One P1 repro blocker (F1, lockfile) and three LOW items (F4 CSP, F5 image wildcard, F7 stale README) are owned by Mandor and listed above with fixes.
