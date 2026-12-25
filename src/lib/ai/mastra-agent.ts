/**
 * BARONG — Mastra Sourcing & Budget-Optimization Workflow
 *
 * Orchestrates the full pipeline with @mastra/core workflows:
 *   Mistral Vision scan -> Firecrawl store sourcing -> Cheaper Dupe ranking
 *   -> optional Anchor Browser live verification.
 *
 * Server-side only: uses the AI client modules (which read server env vars).
 */
import { createStep, createWorkflow } from "@mastra/core/workflows";
import { z } from "zod";
import {
  SourcedProductSchema,
  VisionPinItemSchema,
  type SourcedProduct,
  type VisionPinItem,
} from "../../types/barong";
import { scanRoomImage } from "./mistral-vision";
import {
  findCheaperDupes,
  sourceProductsForPin,
  type DupeProduct,
} from "./firecrawl";
import { verifyProductListing } from "./anchor-browser";
import { productVariantKey } from "./product-persistence";

const DupeProductSchema = SourcedProductSchema.extend({
  savingsPercent: z.number(),
});

const WorkflowInputSchema = z.object({
  imageBase64: z.string().min(32),
  mimeType: z.string().min(3),
  maxPins: z.number().int().min(1).max(12).optional(),
  budgetLimitUsd: z.number().positive().optional(),
  verifyLive: z.boolean().optional(),
});

const VisionStepOutputSchema = z.object({
  imageBase64: z.string(),
  mimeType: z.string(),
  roomStyleSummary: z.string(),
  isEmptyRoom: z.boolean(),
  items: z.array(VisionPinItemSchema),
  maxPins: z.number().optional(),
  budgetLimitUsd: z.number().optional(),
  verifyLive: z.boolean().optional(),
});

const PinSourcingSchema = z.object({
  item: VisionPinItemSchema,
  matches: z.array(SourcedProductSchema),
  dupes: z.array(DupeProductSchema),
  recommended: SourcedProductSchema.optional(),
  recommendedKind: z.enum(["match", "dupe"]).optional(),
});

const SourceStepOutputSchema = z.object({
  imageBase64: z.string(),
  mimeType: z.string(),
  roomStyleSummary: z.string(),
  isEmptyRoom: z.boolean(),
  maxPins: z.number().optional(),
  budgetLimitUsd: z.number().optional(),
  verifyLive: z.boolean().optional(),
  pins: z.array(PinSourcingSchema),
  totalUsd: z.number(),
});

const VerifiedProductSchema = z.object({
  productUrl: z.string(),
  variantKey: z.string(),
  kind: z.enum(["match", "dupe"]),
  recommendedPriceUsd: z.number(),
  livePriceUsd: z.number().optional(),
  inStock: z.boolean().optional(),
  screenshotBase64: z.string(),
  screenshotMimeType: z.string(),
  checkedAt: z.number(),
});

const WorkflowOutputSchema = z.object({
  roomStyleSummary: z.string(),
  isEmptyRoom: z.boolean(),
  pins: z.array(PinSourcingSchema),
  totalUsd: z.number(),
  budgetLimitUsd: z.number().optional(),
  withinBudget: z.boolean().optional(),
  verified: z.array(VerifiedProductSchema).optional(),
});

export type SourcingWorkflowInput = z.input<typeof WorkflowInputSchema>;
export type SourcingWorkflowOutput = z.infer<typeof WorkflowOutputSchema>;
export type PinSourcing = z.infer<typeof PinSourcingSchema>;
export interface SourcingWorkflowHooks {
  onFirecrawlCall?: () => void;
  cacheLookup?: (
    item: VisionPinItem
  ) => Promise<{ matches: SourcedProduct[]; dupes: DupeProduct[] } | null>;
  cacheStore?: (
    item: VisionPinItem,
    payload: { matches: SourcedProduct[]; dupes: DupeProduct[] }
  ) => Promise<void>;
}

let activeWorkflowHooks: SourcingWorkflowHooks | undefined;

export type VerifiedProduct = z.infer<typeof VerifiedProductSchema>;

/** Rank dupes by highest savings first, then by lowest price. */
export function rankDupesBySavings(dupes: DupeProduct[]): DupeProduct[] {
  return [...dupes].sort(
    (a, b) => b.savingsPercent - a.savingsPercent || a.priceUsd - b.priceUsd
  );
}

function pickPrimaryMatch(matches: SourcedProduct[]): SourcedProduct | undefined {
  if (matches.length === 0) return undefined;
  return (
    matches.find((product) => product.tier === "balanced") ??
    matches.find((product) => product.tier === "designer") ??
    matches[0]
  );
}

interface TaggedCandidate {
  product: SourcedProduct;
  kind: "match" | "dupe";
}

function cheapestCandidate(
  matches: SourcedProduct[],
  dupes: DupeProduct[]
): TaggedCandidate | undefined {
  const candidates: TaggedCandidate[] = [
    ...matches.map((product) => ({ product, kind: "match" as const })),
    ...dupes.map((product) => ({ product, kind: "dupe" as const })),
  ];
  if (candidates.length === 0) return undefined;
  return candidates.reduce((lowest, candidate) =>
    candidate.product.priceUsd < lowest.product.priceUsd ? candidate : lowest
  );
}

function chooseRecommendedForPin(pin: {
  matches: SourcedProduct[];
  dupes: DupeProduct[];
}): TaggedCandidate | undefined {
  const primary = pickPrimaryMatch(pin.matches);
  if (primary && pin.matches.length > 0) {
    const bestDupe = rankDupesBySavings(pin.dupes)[0];
    if (bestDupe && bestDupe.savingsPercent >= 45) {
      return { product: bestDupe, kind: "dupe" };
    }
    return { product: primary, kind: "match" };
  }
  const bestDupe = rankDupesBySavings(pin.dupes)[0];
  if (bestDupe) return { product: bestDupe, kind: "dupe" };
  return cheapestCandidate(pin.matches, pin.dupes);
}

export interface BudgetSelection {
  pinIndex: number;
  item: VisionPinItem;
  recommended: SourcedProduct;
  recommendedKind: "match" | "dupe";
  wasDowngraded: boolean;
}

export interface BudgetOptimizationResult {
  selections: Array<SourcedProduct | undefined>;
  selectionKinds: Array<"match" | "dupe" | undefined>;
  selectionsWithMeta: BudgetSelection[];
  totalUsd: number;
  withinBudget?: boolean;
}

function resolveExplicitPreferred(pin: {
  matches: SourcedProduct[];
  dupes: DupeProduct[];
  recommended?: SourcedProduct;
  recommendedKind?: "match" | "dupe";
}): TaggedCandidate | undefined {
  if (pin.recommended && pin.recommendedKind) {
    return { product: pin.recommended, kind: pin.recommendedKind };
  }
  if (pin.recommended) {
    // Never guess `"match"` silently: only infer kind when the recommended
    // `(url, priceUsd)` exists unambiguously in exactly one list.
    const recUrl = pin.recommended.productUrl.trim().toLowerCase();
    const recPrice = Math.round(pin.recommended.priceUsd * 100) / 100;
    const inMatches = pin.matches.some(
      (m) =>
        m.productUrl.trim().toLowerCase() === recUrl &&
        Math.abs(m.priceUsd - recPrice) < 0.01
    );
    const inDupes = pin.dupes.some(
      (d) =>
        d.productUrl.trim().toLowerCase() === recUrl &&
        Math.abs(d.priceUsd - recPrice) < 0.01
    );
    if (inMatches && !inDupes) {
      return { product: pin.recommended, kind: "match" };
    }
    if (inDupes && !inMatches) {
      return { product: pin.recommended, kind: "dupe" };
    }
  }
  return chooseRecommendedForPin(pin);
}

/**
 * Greedy budget optimization: start from each pin's preferred product, then
 * downgrade the pins with the largest savings to the cheapest option until the
 * total fits inside the room budget. Preserves exact `recommendedKind` without
 * guessing from URLs or pin labels.
 */
export function optimizeBudgetSelection(
  pins: Array<{
    item: VisionPinItem;
    matches: SourcedProduct[];
    dupes: DupeProduct[];
    recommended?: SourcedProduct;
    recommendedKind?: "match" | "dupe";
  }>,
  budgetLimitUsd?: number
): BudgetOptimizationResult {
  const plans = pins.map((pin) => {
    const preferred = resolveExplicitPreferred(pin);
    const cheapest = cheapestCandidate(pin.matches, pin.dupes);
    return { pin, preferred, cheapest, useCheapest: false };
  });

  let totalUsd = plans.reduce(
    (sum, plan) => sum + (plan.preferred?.product.priceUsd ?? 0),
    0
  );

  let withinBudget: boolean | undefined;
  if (typeof budgetLimitUsd === "number" && Number.isFinite(budgetLimitUsd)) {
    withinBudget = totalUsd <= budgetLimitUsd;
    const downgradeOrder = plans
      .map((plan, index) => ({
        index,
        savings:
          plan.preferred && plan.cheapest
            ? plan.preferred.product.priceUsd - plan.cheapest.product.priceUsd
            : 0,
      }))
      .filter((entry) => entry.savings > 0)
      .sort((a, b) => b.savings - a.savings);

    for (const entry of downgradeOrder) {
      if (totalUsd <= budgetLimitUsd) break;
      const plan = plans[entry.index];
      if (!plan.cheapest || !plan.preferred || plan.useCheapest) continue;
      const saving =
        plan.preferred.product.priceUsd - plan.cheapest.product.priceUsd;
      plan.useCheapest = true;
      totalUsd -= saving;
      withinBudget = totalUsd <= budgetLimitUsd;
    }
    withinBudget = totalUsd <= budgetLimitUsd;
  }

  const chosenTagged = plans.map((plan) =>
    plan.useCheapest ? plan.cheapest : plan.preferred ?? plan.cheapest
  );
  const selections = chosenTagged.map((entry) => entry?.product);
  const selectionKinds = chosenTagged.map((entry) => entry?.kind);
  const selectionsWithMeta: BudgetSelection[] = [];
  plans.forEach((plan, index) => {
    const chosen = chosenTagged[index];
    if (!chosen) return;
    const selection: BudgetSelection = {
      pinIndex: index,
      item: plan.pin.item,
      recommended: chosen.product,
      recommendedKind: chosen.kind,
      wasDowngraded: Boolean(
        plan.useCheapest &&
          plan.preferred &&
          (chosen.product.productUrl !== plan.preferred.product.productUrl ||
            chosen.kind !== plan.preferred.kind ||
            chosen.product.priceUsd !== plan.preferred.product.priceUsd)
      ),
    };
    selectionsWithMeta.push(selection);
  });

  const roundTotal = Math.round(totalUsd * 100) / 100;
  const result: BudgetOptimizationResult = {
    selections,
    selectionKinds,
    selectionsWithMeta,
    totalUsd: roundTotal,
  };
  if (withinBudget !== undefined) result.withinBudget = withinBudget;
  return result;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let nextIndex = 0;
  const runWorker = async (): Promise<void> => {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await worker(items[current], current);
    }
  };
  const workers = Array.from(
    { length: Math.max(1, Math.min(limit, items.length)) },
    () => runWorker()
  );
  await Promise.all(workers);
  return results;
}

const visionScanStep = createStep({
  id: "vision-scan",
  description: "Detect furniture pins in the room photo with Mistral Vision",
  inputSchema: WorkflowInputSchema,
  outputSchema: VisionStepOutputSchema,
  execute: async ({ inputData }) => {
    const scan = await scanRoomImage(inputData.imageBase64, inputData.mimeType);
    const maxPins = inputData.maxPins ?? 4;
    const items = scan.items.slice(0, maxPins);
    const output: z.infer<typeof VisionStepOutputSchema> = {
      imageBase64: inputData.imageBase64,
      mimeType: inputData.mimeType,
      roomStyleSummary: scan.roomStyleSummary,
      isEmptyRoom: scan.isEmptyRoom || items.length === 0,
      items,
    };
    if (inputData.maxPins !== undefined) output.maxPins = inputData.maxPins;
    if (inputData.budgetLimitUsd !== undefined) {
      output.budgetLimitUsd = inputData.budgetLimitUsd;
    }
    if (inputData.verifyLive !== undefined) output.verifyLive = inputData.verifyLive;
    return output;
  },
});

const sourceAndRankStep = createStep({
  id: "source-and-rank",
  description:
    "Source live store matches with Firecrawl and rank cheaper dupes per pin",
  inputSchema: VisionStepOutputSchema,
  outputSchema: SourceStepOutputSchema,
  execute: async ({ inputData }) => {
    const pins: PinSourcing[] = await mapWithConcurrency(
      inputData.items,
      3,
      async (item) => {
        const hooks = activeWorkflowHooks;
        let matches: SourcedProduct[] = [];
        let dupes: DupeProduct[] = [];
        const cached = hooks?.cacheLookup
          ? await hooks.cacheLookup(item).catch(() => null)
          : null;

        if (cached) {
          matches = cached.matches;
          dupes = cached.dupes;
        } else {
          try {
            matches = await sourceProductsForPin(item.searchQuery, {
              limit: 4,
              scrapeTop: 2,
              maxResults: 6,
              onApiCall: hooks?.onFirecrawlCall,
            });
          } catch {
            matches = [];
          }

          const primary = pickPrimaryMatch(matches);
          if (primary) {
            try {
              const rawDupes = await findCheaperDupes(
                item.label,
                primary.priceUsd,
                item.styleNotes,
                { limit: 4, maxResults: 4, onApiCall: hooks?.onFirecrawlCall }
              );
              dupes = rankDupesBySavings(rawDupes);
            } catch {
              dupes = [];
            }
          }
          if (hooks?.cacheStore && (matches.length > 0 || dupes.length > 0)) {
            await hooks.cacheStore(item, { matches, dupes }).catch(() => {});
          }
        }

        const pinSourcing: PinSourcing = { item, matches, dupes };
        const recommended = chooseRecommendedForPin({ matches, dupes });
        if (recommended) {
          pinSourcing.recommended = recommended.product;
          pinSourcing.recommendedKind = recommended.kind;
        }
        return pinSourcing;
      }
    );

    const totalUsd =
      Math.round(
        optimizeBudgetSelection(pins, inputData.budgetLimitUsd).totalUsd * 100
      ) / 100;

    const output: z.infer<typeof SourceStepOutputSchema> = {
      imageBase64: inputData.imageBase64,
      mimeType: inputData.mimeType,
      roomStyleSummary: inputData.roomStyleSummary,
      isEmptyRoom: inputData.isEmptyRoom,
      pins,
      totalUsd,
    };
    if (inputData.maxPins !== undefined) output.maxPins = inputData.maxPins;
    if (inputData.budgetLimitUsd !== undefined) {
      output.budgetLimitUsd = inputData.budgetLimitUsd;
    }
    if (inputData.verifyLive !== undefined) output.verifyLive = inputData.verifyLive;
    return output;
  },
});

const budgetAndVerifyStep = createStep({
  id: "budget-and-verify",
  description:
    "Optimize picks against the room budget and optionally verify live with Anchor Browser",
  inputSchema: SourceStepOutputSchema,
  outputSchema: WorkflowOutputSchema,
  execute: async ({ inputData }) => {
    const optimization = optimizeBudgetSelection(
      inputData.pins,
      inputData.budgetLimitUsd
    );

    const pins: PinSourcing[] = inputData.pins.map((pin, index) => {
      const chosen = optimization.selections[index];
      const chosenKind = optimization.selectionKinds[index];
      const next: PinSourcing = {
        item: pin.item,
        matches: pin.matches,
        dupes: pin.dupes,
      };
      if (chosen && chosenKind) {
        next.recommended = chosen;
        next.recommendedKind = chosenKind;
      } else if (pin.recommended && pin.recommendedKind) {
        next.recommended = pin.recommended;
        next.recommendedKind = pin.recommendedKind;
      }
      return next;
    });

    const verified: VerifiedProduct[] = [];
    if (inputData.verifyLive) {
      const topSelection = optimization.selectionsWithMeta[0];
      if (topSelection) {
        const kind = topSelection.recommendedKind;
        const variantKey = productVariantKey(
          kind,
          topSelection.recommended.productUrl,
          topSelection.recommended.priceUsd
        );
        try {
          const live = await verifyProductListing(
            topSelection.recommended.productUrl
          );
          const entry: VerifiedProduct = {
            productUrl: topSelection.recommended.productUrl,
            variantKey,
            kind,
            recommendedPriceUsd: topSelection.recommended.priceUsd,
            screenshotBase64: live.screenshotBase64,
            screenshotMimeType: live.screenshotMimeType,
            checkedAt: live.checkedAt,
          };
          if (live.livePriceUsd !== undefined) entry.livePriceUsd = live.livePriceUsd;
          if (live.inStock !== undefined) entry.inStock = live.inStock;
          verified.push(entry);
        } catch {
          // Live verification is best-effort; keep the sourcing result.
        }
      }
    }

    const output: z.infer<typeof WorkflowOutputSchema> = {
      roomStyleSummary: inputData.roomStyleSummary,
      isEmptyRoom: inputData.isEmptyRoom,
      pins,
      totalUsd: optimization.totalUsd,
    };
    if (inputData.budgetLimitUsd !== undefined) {
      output.budgetLimitUsd = inputData.budgetLimitUsd;
    }
    if (optimization.withinBudget !== undefined) {
      output.withinBudget = optimization.withinBudget;
    }
    if (verified.length > 0) output.verified = verified;
    return output;
  },
});

export const barongSourcingWorkflow = createWorkflow({
  id: "barong-room-sourcing",
  inputSchema: WorkflowInputSchema,
  outputSchema: WorkflowOutputSchema,
})
  .then(visionScanStep)
  .then(sourceAndRankStep)
  .then(budgetAndVerifyStep)
  .commit();

/**
 * Run the full Mastra workflow end-to-end.
 */
export async function runBarongSourcingWorkflow(
  input: SourcingWorkflowInput,
  hooks?: SourcingWorkflowHooks
): Promise<SourcingWorkflowOutput> {
  const parsed = WorkflowInputSchema.parse(input);
  const previousHooks = activeWorkflowHooks;
  activeWorkflowHooks = hooks;
  try {
    const run = await barongSourcingWorkflow.createRun();
    const result = await run.start({ inputData: parsed });
    if (result.status !== "success") {
      let detail = `status=${result.status}`;
      if ("error" in result && result.error) {
        if (result.error instanceof Error) {
          detail = result.error.message;
        } else if (typeof result.error === "string") {
          detail = result.error;
        } else {
          try {
            detail = JSON.stringify(result.error);
          } catch {
            detail = String(result.error);
          }
        }
      }
      throw new Error(`Mastra sourcing workflow failed: ${detail}`);
    }
    return result.result;
  } finally {
    activeWorkflowHooks = previousHooks;
  }
}
