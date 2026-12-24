import * as Sentry from "@sentry/nextjs";

/**
 * Sentry tracing helpers for Barong pipeline triggers.
 * Wraps `Sentry.startSpan` around scan / sourcing / verification actions so
 * every Mistral Vision scan, Firecrawl sourcing run and Anchor Browser
 * verification shows up as a span in Sentry.
 */

export type BarongSpanOp =
  | "barong.scan"
  | "barong.sourcing"
  | "barong.verification"
  | "barong.upload";

export function traceBarong<T>(op: BarongSpanOp, name: string, fn: () => T): T {
  return Sentry.startSpan({ name, op }, () => fn());
}

/** Mistral Vision room scan / point-to-scan triggers. */
export function traceScan<T>(name: string, fn: () => T): T {
  return traceBarong("barong.scan", name, fn);
}

/** Firecrawl + Mastra sourcing / dupe-finding triggers. */
export function traceSourcing<T>(name: string, fn: () => T): T {
  return traceBarong("barong.sourcing", name, fn);
}

/** Anchor Browser live price & stock verification triggers. */
export function traceVerification<T>(name: string, fn: () => T): T {
  return traceBarong("barong.verification", name, fn);
}

/** Report an error with optional structured context. */
export function captureBarongError(
  error: unknown,
  context?: Record<string, unknown>
): void {
  Sentry.withScope((scope) => {
    if (context) scope.setExtras(context);
    Sentry.captureException(error);
  });
}
