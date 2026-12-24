/**
 * BARONG — AI pipeline public surface (server-side only).
 *
 * Do not import this barrel from "use client" files: it reads server secrets
 * (MISTRAL_API_KEY, FIRECRAWL_API_KEY, ANCHORBROWSER_API_KEY).
 */
export {
  MistralVisionError,
  resolveVisionModel,
  scanPointInRoom,
  scanRoomImage,
} from "./mistral-vision";

export {
  FirecrawlError,
  TRUSTED_STORE_DOMAINS,
  assertSafePublicUrl,
  findCheaperDupes,
  firecrawlSearch,
  scrapeProductPage,
  sourceProductsForPin,
  type CheaperDupeOptions,
  type DupeProduct,
  type SourcedProductOptions,
} from "./firecrawl";

export {
  AnchorBrowserError,
  verifyProductListing,
  type VerifyProductListingResult,
} from "./anchor-browser";

export {
  barongSourcingWorkflow,
  optimizeBudgetSelection,
  rankDupesBySavings,
  runBarongSourcingWorkflow,
  type BudgetOptimizationResult,
  type BudgetSelection,
  type PinSourcing,
  type SourcingWorkflowInput,
  type SourcingWorkflowOutput,
  type VerifiedProduct,
} from "./mastra-agent";
