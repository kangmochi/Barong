# Agent Handoff Brief — **MISTRAL** (`Mistral Large` + `5 Flash` + `5 Nano`)

> **Project:** Barong (`C:\Users\Ness\.gemini\antigravity\scratch\barong`)
> **Event:** Build Break Week 2 (100% Free Stack: Convex + Firecrawl + Anchor Browser + WorkOS + Sentry + Mastra + Mistral Vision)
> **Mandor / Integrator:** Antigravity (will merge, bundle, deploy, push, and record video)

---

## 1. Strict File Ownership (Zero Merge Conflicts with Hermes)

**YOU MAY ONLY CREATE / EDIT:**
* `src/app/**`
* `src/components/**`
* `src/lib/workos/**`
* `src/lib/sentry/**`
* `sentry.client.config.ts`, `sentry.server.config.ts`, `sentry.edge.config.ts`, `src/instrumentation.ts`

**DO NOT EDIT:** `package.json`, `convex/*`, `src/types/barong.ts`, `src/lib/ai/*`.

---

## 2. Phase 1 Build Tasks

### A. `Mistral Large` (Hero Craftsmanship, Core Workspace, WorkOS & Sentry)
1. **Bale Bali Scenic Hero (`src/components/hero/BaleBaliHero.tsx` + `src/app/page.tsx`)**
   * Full-viewport `100vh` edge-to-edge background using `/images/hero-bale-bali.jpg` with subtle top & bottom dark gradient scrims.
   * **Transparent Top Navbar:** Geometric Barong SVG icon + lowercase `barong` wordmark; center links `Studio ⌄`, `Demo Rooms ⌄`, `How it works` with **frosted-glass dropdown cards** (`backdrop-blur-md bg-[#18120d]/70 border border-white/15 rounded-2xl`); right `Sign in` (WorkOS) + solid white pill `Open Studio`.
   * **Drifting Frangipani Petals (`src/components/hero/FrangipaniPetals.tsx`):** Subtle CSS `.animate-petal-drift` petals.
   * **Interactive Hero Pins (`01`, `02`, `03`):** Numbered frosted circles over the rattan lamp, teak daybed, and coffee table.
   * **Bottom-Left Two-Tone Headline:** Pure white `Pin every piece.` + translucent white `Stage your / dream room.`
   * **Bottom-Right Copy & Dual Pill CTAs:** `Try Demo Room` (solid white pill) + `Upload Your Room` (frosted glass pill).

2. **Barong Room Workspace (`src/app/studio/[slug]/page.tsx` & `src/components/studio/*`)**
   * Editorial two-pane layout (zero chat bubbles!):
     * **Left Pane (`RoomCanvas.tsx`):** Interactive room photo with numbered pins (`01`, `02`, `03`...), Point-to-Scan / Staging click handler, and **Live Store Proof Modal** showing Anchor Browser live screenshot & stock badge.
     * **Right Pane:** Real-time Convex product cards sourced by Firecrawl + Mastra, **Find Cheaper Dupe** swap panel, and **"Verify Live Price (Anchor Browser)"** button.

3. **WorkOS Soft Auth (`src/lib/workos/*` + `src/app/callback/route.ts` + `src/middleware.ts`)**
   * Uses `@workos-inc/authkit-nextjs`. Guest visitors can browse Demo Rooms and click pins without logging in; 1-click sign-in saves rooms and unlocks collaboration.

4. **Sentry Observability (`sentry.client.config.ts`, `sentry.server.config.ts`, `src/app/global-error.tsx`)**
   * Uses `@sentry/nextjs` with `Sentry.startSpan` around scan/sourcing/verification triggers.

### B. `Mistral 5 Flash` (Fast Modular Components)
* `ProductCard.tsx`, `DupePanel.tsx`, `BudgetBar.tsx` (9-currency switcher + live budget + share link + CSV export), `UploadDropzone.tsx`.

### C. `Mistral 5 Nano` (Micro-Copy & Polish)
* Loading skeletons, empty/error states, responsive mobile drawer, SEO/OG metadata.

---

## 3. Phase 3 Security & Build Break Compliance Audit Pass #2 (Mistral `Large`)

Output `docs/AUDIT_MISTRAL.md` checking:
- [ ] All external product URLs from Firecrawl are sanitized (`https://` only, `target="_blank" rel="noopener noreferrer"`), zero XSS risks.
- [ ] Security headers checked in `next.config.ts`.
- [ ] **Build Break Compliance Check:** Confirm real active code evidence exists for all 6 partners: `convex`, `firecrawl`, `anchorbrowser`, `workos`, `sentry`, `mastra`.
- [ ] Confirm `.env.local` is gitignored and zero secrets appear in client components.
