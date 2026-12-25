import { NextResponse } from "next/server";
import { getRefreshedSession, getSession } from "@/lib/workos";

/**
 * Returns the signed-in WorkOS AuthKit access token for ConvexProviderWithAuth,
 * or `{ token: null }` for unauthenticated guests. Honors `?refresh=1` to force
 * a fresh WorkOS token when Convex requests `forceRefreshToken: true`.
 * Never exposes server secrets.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const forceRefresh = url.searchParams.get("refresh") === "1";
  const session = forceRefresh ? await getRefreshedSession() : await getSession();
  const token =
    "accessToken" in session && typeof session.accessToken === "string"
      ? session.accessToken
      : null;

  return NextResponse.json(
    { token },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
