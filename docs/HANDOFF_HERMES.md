# Agent Handoff Brief — **HERMES** (`Step 5` + `DeepSeek Flash V4.1`)

> **Project:** Barong (`C:\Users\Ness\.gemini\antigravity\scratch\barong`)
> **Event:** Build Break Week 2 (100% Free Stack: Convex + Firecrawl + Anchor Browser + WorkOS + Sentry + Mastra + Mistral Vision)
> **Mandor / Integrator:** Antigravity (will merge, bundle, deploy, push, and record video)

---

## 1. Strict File Ownership (Zero Merge Conflicts with Mistral)

**YOU MAY ONLY CREATE / EDIT:**
* `convex/*.ts` — **EXCEPT `convex/schema.ts`** (read-only contract owned by Mandor)
* `src/lib/ai/mistral-vision.ts`
* `src/lib/ai/firecrawl.ts`
* `src/lib/ai/anchor-browser.ts`
* `src/lib/ai/mastra-agent.ts`
* `src/lib/ai/index.ts`

**DO NOT EDIT:** `package.json`, `convex/schema.ts`, `src/types/barong.ts`, `src/app/*`, `src/components/*`.

Always import shared types/helpers from `src/types/barong.ts` and adhere strictly to `convex/schema.ts`.

---

## 2. Phase 1 Build Tasks

### A. `Step 5` (Heavy Reasoning & AI Pipelines)
1. **`src/lib/ai/mistral-vision.ts` — Mistral Vision Room Scanner**
   * Uses `MISTRAL_API_KEY` and `MISTRAL_VISION_MODEL` (default `mistral-small-latest`, configurable to `mistral-5-nano` / `mistral-5-flash`) via `https://api.mistral.ai/v1/chat/completions`.
   * `scanRoomImage(imageBase64, mimeType)`: JSON structured output validated with `VisionScanResponseSchema` (`xPercent`, `yPercent`, `label`, `category`, `searchQuery`, `styleNotes`).
   * `scanPointInRoom(imageBase64, mimeType, xPercent, yPercent)`: Targeted single-item detection when user clicks a missed furniture piece or empty spot.

2. **`src/lib/ai/firecrawl.ts` — Live Store Sourcing & Cheaper Dupe Engine**
   * **IMPORTANT:** Firecrawl `/v1/search` is deprecated (410). Use **Firecrawl v2 REST API** (`POST https://api.firecrawl.dev/v2/search` and `POST https://api.firecrawl.dev/v2/scrape` with `Authorization: Bearer ${process.env.FIRECRAWL_API_KEY}`).
   * `sourceProductsForPin(searchQuery, options)`: Runs Firecrawl v2 search targeting trusted furniture stores (`site:ikea.com`, `site:wayfair.com`, `site:target.com`, plus open web search for dupes) and extracts structured fields matching `SourcedProductSchema`.
   * `findCheaperDupes(label, currentPriceUsd, styleNotes)`: Searches lower-cost alternatives and computes `savingsPercent`.

3. **`src/lib/ai/anchor-browser.ts` — Live Store & Stock Verifier (`api.anchorbrowser.io`)**
   * Uses `ANCHORBROWSER_API_KEY` (\$100 Build Break perk).
   * `verifyProductListing(productUrl)`: Opens JS-heavy store pages in Anchor Browser cloud session to verify live price, stock availability, and capture a live product screenshot stored in Convex File Storage.

4. **`src/lib/ai/mastra-agent.ts` — Mastra Agent Orchestration (`@mastra/core`)**
   * Defines a Mastra sourcing & budget-optimization agent/workflow coordinating Mistral Vision → Firecrawl search → Cheaper Dupe ranking → Anchor Browser verification.

5. **`convex/actions.ts` — Convex Orchestration Actions (`"use node"`)**
   * `scanRoom`: Runs `scanRoomImage`, writes pins via internal mutation, schedules parallel Firecrawl sourcing per pin (`ctx.scheduler.runAfter(0, internal.actions.sourcePin, { pinId })`).
   * `sourcePin`: Checks `scrapeCache` (24h TTL) first; on miss calls `sourceProductsForPin`, stores products, marks pin `ready`.
   * `verifyProductLive`: Enforces `rateLimits` + optional WorkOS auth, runs `verifyProductListing` via Anchor Browser, stores screenshot in Convex File Storage, updates `browserVerifications` and `products.verifiedAt`.

### B. `DeepSeek Flash V4.1` (Fast Convex CRUD & Seeding)
1. **`convex/rooms.ts`**: `listDemoRooms`, `listMyRooms`, `getRoomBySlug`, `createRoom`, `generateUploadUrl`, `updateRoomSettings`.
2. **`convex/pins.ts`**: `addManualPin`, `selectProductForPin`, `deletePin`.
3. **`convex/votes.ts`**: `toggleVote` (realtime collaborative voting).
4. **`convex/seed.ts`**: Idempotent `seedDemoRooms` creating 3 rich demo rooms:
   * **Bale Bali Living Pavilion** (`/images/hero-bale-bali.jpg`) — 3 pins (`01` Woven Rattan Pendant Lamp, `02` Carved Teak Daybed, `03` Solid Teak Coffee Table) + store matches & cheaper dupes.
   * **Joglo Jawa Pendopo** (`/images/demo-joglo.jpg`) — 3 pins (`01` Hammered Brass Pendant, `02` Linen Batik Sofa, `03` Antique Carved Teak Table).
   * **Empty Studio Room** (mode: `"staging"`) ready for Virtual Staging demo.

---

## 3. Phase 3 Security & Architecture Audit Pass #1 (Hermes `Step 5`)

Output `docs/AUDIT_HERMES.md` checking:
- [ ] Auth boundary (`ctx.auth.getUserIdentity()`) on saved rooms & live Anchor Browser verifications.
- [ ] Rate limits (`rateLimits` table) actively prevent Firecrawl/Mistral/Anchor credit drain.
- [ ] Zero secret keys referenced in any `"use client"` file.
- [ ] Firecrawl & Anchor Browser URLs validated against SSRF / non-HTTP schemes.
