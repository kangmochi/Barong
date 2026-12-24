import { initSentry } from "@/lib/sentry/init";

// Sentry browser SDK init (loaded for side effects by SentryBootstrap).
initSentry("client");
