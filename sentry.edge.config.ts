import { initSentry } from "@/lib/sentry/init";

// Sentry edge SDK init (loaded by src/instrumentation.ts on the edge runtime).
initSentry("edge");
