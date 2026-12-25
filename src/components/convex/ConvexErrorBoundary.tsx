"use client";

import Link from "next/link";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { EmptyState } from "@/components/ui/EmptyState";
import { captureBarongError } from "@/lib/sentry/trace";

type ConvexErrorBoundaryProps = {
  scope: "studio" | "my-rooms";
  resetKey?: string;
  children: ReactNode;
};

type ConvexErrorBoundaryState = {
  hasError: boolean;
  errorMessage: string | null;
};

/**
 * Explicit React Error Boundary for Convex query rejections (RC-01 & RC-09).
 *
 * Convex React's `useQuery` throws server query errors (e.g. authorization
 * denial, backend outage, malformed argument rejection) to the nearest error
 * boundary. Rendering an explicit `Backend error` UI guarantees query errors
 * NEVER masquerade as `Room not found`, `No saved rooms yet`, `Preview mode`,
 * or `Backend timeout`.
 */
export class ConvexErrorBoundary extends Component<
  ConvexErrorBoundaryProps,
  ConvexErrorBoundaryState
> {
  state: ConvexErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
  };

  static getDerivedStateFromError(error: unknown): ConvexErrorBoundaryState {
    const message =
      error instanceof Error
        ? error.message
        : typeof error === "string"
          ? error
          : "Unexpected backend query failure.";
    return {
      hasError: true,
      errorMessage: message.slice(0, 240),
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    captureBarongError(error, {
      scope: this.props.scope,
      backendStatus: "error",
      componentStack: (errorInfo.componentStack ?? "").slice(0, 400),
    });
  }

  componentDidUpdate(prevProps: ConvexErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: null });
    }
  }

  private handleRetry = () => {
    this.setState({ hasError: false, errorMessage: null });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isAuthError = /not authorized|sign in|unauthorized/i.test(
      this.state.errorMessage ?? ""
    );
    const description = isAuthError
      ? "The backend rejected this query because your current session is not authorized to view this resource. Sign in with the owning WorkOS account or return to demo rooms."
      : this.props.scope === "my-rooms"
        ? "The Convex backend returned an error while loading your saved rooms. Your rooms have not been deleted. Try again in a moment."
        : "The Convex backend returned an error while loading this room. Your room has not been deleted. Try again in a moment.";

    const signInHref =
      this.props.scope === "my-rooms"
        ? "/sign-in?returnTo=/studio/mine"
        : "/sign-in";

    return (
      <main
        data-backend-status="error"
        className="mx-auto flex min-h-screen max-w-2xl flex-col items-center justify-center px-5 py-16"
      >
        <EmptyState
          tone="error"
          title="Backend error"
          description={description}
          action={
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={this.handleRetry}
                className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#18120d] transition hover:bg-white/90"
              >
                Retry
              </button>
              {isAuthError ? (
                <a
                  href={signInHref}
                  className="rounded-full border border-[#c9a25e]/40 bg-[#c9a25e]/15 px-5 py-2.5 text-sm font-semibold text-[#e8c98a] transition hover:bg-[#c9a25e]/25"
                >
                  Sign in with WorkOS
                </a>
              ) : null}
              <Link
                href="/"
                className="rounded-full border border-white/15 px-5 py-2.5 text-sm font-medium text-white/80 transition hover:bg-white/10"
              >
                Back to demo rooms
              </Link>
            </div>
          }
        />
      </main>
    );
  }
}
