import {
  getSignInUrl,
  getSignUpUrl,
  refreshSession,
  signOut,
  withAuth,
} from "@workos-inc/authkit-nextjs";
import type { NoUserInfo, UserInfo } from "@workos-inc/authkit-nextjs";

/**
 * WorkOS AuthKit soft-auth helpers (server-side only).
 *
 * Barong uses "soft auth": guests can browse demo rooms and click pins without
 * logging in; signing in (1 click via AuthKit) unlocks saved rooms and
 * collaboration. Every helper degrades to a guest session when WorkOS env vars
 * are missing so the app never hard-fails on auth.
 */

export function isWorkosConfigured(): boolean {
  return Boolean(
    process.env.WORKOS_CLIENT_ID &&
      process.env.WORKOS_API_KEY &&
      process.env.WORKOS_COOKIE_PASSWORD
  );
}

const GUEST_SESSION: NoUserInfo = { user: null };

/** Current AuthKit session, or a guest session when WorkOS is not configured. */
export async function getSession(): Promise<UserInfo | NoUserInfo> {
  if (!isWorkosConfigured()) return GUEST_SESSION;
  try {
    return await withAuth();
  } catch {
    return GUEST_SESSION;
  }
}

/**
 * Forces a fresh WorkOS AuthKit session/token refresh when Convex requests
 * `forceRefreshToken: true`. Returns `null` on failure — NEVER falls back to
 * a potentially expired/rejected session token.
 */
export async function getRefreshedSession(): Promise<UserInfo | null> {
  if (!isWorkosConfigured()) return null;
  try {
    const refreshed = await refreshSession({ ensureSignedIn: false });
    if (
      refreshed &&
      "accessToken" in refreshed &&
      typeof refreshed.accessToken === "string" &&
      refreshed.accessToken.length > 0
    ) {
      return refreshed;
    }
    return null;
  } catch {
    return null;
  }
}

/** Current WorkOS user, or null for guests. */
export async function getSessionUser(): Promise<(UserInfo | NoUserInfo)["user"]> {
  const session = await getSession();
  return session.user;
}

export { getSignInUrl, getSignUpUrl, signOut };
