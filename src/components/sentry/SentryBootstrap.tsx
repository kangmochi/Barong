"use client";

// Side-effect import: initializes the Sentry browser SDK once per session.
import "../../../sentry.client.config";

/**
 * Mounts Sentry's client init inside the root layout. Renders nothing.
 */
export function SentryBootstrap() {
  return null;
}
