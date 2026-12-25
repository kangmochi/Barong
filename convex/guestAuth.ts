import type { MutationCtx, QueryCtx } from "./_generated/server";

/**
 * Centralized server-minted guest session verification.
 * Policy: guest ownership and guest mutations require an unexpired `gst_<32hex>`
 * token stored in `guestSessions` (24h TTL). Legacy client-fabricated keys and
 * expired sessions are uniformly rejected across rooms, pins, votes, uploads,
 * and AI actions.
 */

export const GUEST_TOKEN_RE = /^gst_[a-f0-9]{32}$/;

export async function isValidGuestSession(
  ctx: Pick<QueryCtx | MutationCtx, "db">,
  token?: string
): Promise<boolean> {
  const trimmed = token?.trim();
  if (!trimmed || !GUEST_TOKEN_RE.test(trimmed)) return false;
  const session = await ctx.db
    .query("guestSessions")
    .withIndex("by_token", (q) => q.eq("token", trimmed))
    .first();
  return Boolean(session && session.expiresAt >= Date.now());
}
