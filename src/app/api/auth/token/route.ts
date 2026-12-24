import { NextResponse } from "next/server";
import { getSession } from "@/lib/workos";

/**
 * Returns the signed-in WorkOS AuthKit access token for ConvexProviderWithAuth,
 * or `{ token: null }` for unauthenticated guests. Never exposes server secrets.
 */
export async function GET() {
  const session = await getSession();
  const token =
    "accessToken" in session && typeof session.accessToken === "string"
      ? session.accessToken
      : null;

  return NextResponse.json(
    { token },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
