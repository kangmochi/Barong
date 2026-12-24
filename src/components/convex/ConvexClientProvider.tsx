"use client";

import { AuthKitProvider, useAuth } from "@workos-inc/authkit-nextjs/components";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { useCallback, useMemo, useState, type ReactNode } from "react";

/**
 * Root client providers:
 * - WorkOS AuthKit soft-auth provider (guests browse demo rooms freely).
 * - ConvexProviderWithAuth forwarding the WorkOS JWT to Convex when signed in,
 *   while degrading cleanly to unauthenticated guest mode when signed out.
 */

const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
const PREVIEW_PLACEHOLDER_URL = "https://preview-mode.convex.cloud";

function useWorkosConvexAuth() {
  const { user, loading } = useAuth();

  const fetchAccessToken = useCallback(
    async ({ forceRefreshToken: _force }: { forceRefreshToken: boolean }) => {
      void _force;
      if (!user) return null;
      try {
        const res = await fetch("/api/auth/token", { cache: "no-store" });
        if (!res.ok) return null;
        const data = (await res.json()) as { token?: string | null };
        return data.token ?? null;
      } catch {
        return null;
      }
    },
    [user]
  );

  return useMemo(
    () => ({
      isLoading: loading,
      isAuthenticated: Boolean(user),
      fetchAccessToken,
    }),
    [loading, user, fetchAccessToken]
  );
}

function ConvexAuthBridge({
  client,
  children,
}: {
  client: ConvexReactClient;
  children: ReactNode;
}) {
  return (
    <ConvexProviderWithAuth client={client} useAuth={useWorkosConvexAuth}>
      {children}
    </ConvexProviderWithAuth>
  );
}

export function ConvexClientProvider({ children }: { children: ReactNode }) {
  const [client] = useState(
    () => new ConvexReactClient(convexUrl ?? PREVIEW_PLACEHOLDER_URL)
  );

  return (
    <AuthKitProvider>
      <ConvexAuthBridge client={client}>{children}</ConvexAuthBridge>
    </AuthKitProvider>
  );
}
