import * as Sentry from "@sentry/nextjs";

/**
 * Shared Sentry initializer for all three runtimes. Each root config file
 * (`sentry.client.config.ts`, `sentry.server.config.ts`,
 * `sentry.edge.config.ts`) calls this with its runtime name. Without a DSN the
 * SDK stays disabled instead of throwing, so local preview mode keeps working.
 */
export function initSentry(runtime: "client" | "server" | "edge"): void {
  const dsn =
    runtime === "client"
      ? process.env.NEXT_PUBLIC_SENTRY_DSN
      : (process.env.SENTRY_DSN ?? process.env.NEXT_PUBLIC_SENTRY_DSN);

  if (!dsn) return;

  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV,
    tracesSampleRate: runtime === "client" ? 1 : 0.5,
    sendDefaultPii: false,
  });
}
