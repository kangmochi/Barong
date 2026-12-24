"use client";

import * as Sentry from "@sentry/nextjs";
import Link from "next/link";
import { useEffect } from "react";

/**
 * Root-level error boundary. Next.js requires global-error to render its own
 * <html> and <body>, so styles are inline (root layout CSS does not apply).
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0f0c09",
          color: "#f4efe6",
          fontFamily: "ui-sans-serif, system-ui, sans-serif",
        }}
      >
        <main style={{ maxWidth: 420, padding: 24, textAlign: "center" }}>
          <p
            style={{
              fontSize: 12,
              letterSpacing: "0.25em",
              textTransform: "uppercase",
              color: "#c9a25e",
            }}
          >
            barong
          </p>
          <h1 style={{ fontSize: 24, margin: "12px 0 8px" }}>
            Something went wrong
          </h1>
          <p style={{ fontSize: 14, color: "rgba(244,239,230,0.7)" }}>
            The error has been reported to Sentry. You can try again or head
            back to the homepage.
          </p>
          {error.digest ? (
            <p style={{ fontSize: 12, color: "rgba(244,239,230,0.4)" }}>
              Reference: {error.digest}
            </p>
          ) : null}
          <div
            style={{ display: "flex", gap: 12, justifyContent: "center", marginTop: 20 }}
          >
            <button
              type="button"
              onClick={() => reset()}
              style={{
                borderRadius: 999,
                border: "none",
                background: "#f4efe6",
                color: "#18120d",
                padding: "10px 20px",
                fontSize: 14,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Try again
            </button>
            <Link
              href="/"
              style={{
                borderRadius: 999,
                border: "1px solid rgba(255,255,255,0.25)",
                color: "#f4efe6",
                padding: "10px 20px",
                fontSize: 14,
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              Back home
            </Link>
          </div>
        </main>
      </body>
    </html>
  );
}
