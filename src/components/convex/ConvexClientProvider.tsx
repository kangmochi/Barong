"use client";

import {
  AuthKitProvider,
  useAccessToken,
  useAuth,
} from "@workos-inc/authkit-nextjs/components";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { useCallback, useMemo, useState, type ReactNode } from "react";

/**
 * Root client providers:
 * - WorkOS AuthKit soft-auth provider (guests browse demo rooms freely).
 * - ConvexProviderWithAuth forwarding the WorkOS JWT to Convex when signed in,
 *   honoring Convex's `forceRefreshToken` contract via AuthKit's `useAccessToken`
 *   and `/api/auth/token?refresh=1`, while degrading cleanly for guests.
 */

const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
const PREVIEW_PLACEHOLDER_URL = "https://preview-mode.convex.cloud";

function useWorkosConvexAuth() {
  const { user, loading } = useAuth();
  const { refresh, getAccessToken } = useAccessToken();

  const fetchAccessToken = useCallback(
    async ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
      if (!user) return null;
      try {
        const sdkToken = forceRefreshToken
          ? await refresh()
          : await getAccessToken();
        if (sdkToken) return sdkToken;
      } catch {
        // Fall through to the server-side AuthKit token route.
      }
      try {
        const endpoint = forceRefreshToken
          ? "/api/auth/token?refresh=1"
          : "/api/auth/token";
        const res = await fetch(endpoint, { cache: "no-store" });
        if (!res.ok) return null;
        const data = (await res.json()) as { token?: string | null };
        return data.token ?? null;
      } catch {
        return null;
      }
    },
    [user, refresh, getAccessToken]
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
