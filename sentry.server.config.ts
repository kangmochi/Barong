import { initSentry } from "@/lib/sentry/init";

// Sentry Node.js SDK init (loaded by src/instrumentation.ts on the nodejs runtime).
initSentry("server");
