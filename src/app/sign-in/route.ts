import { getSignInUrl } from "@workos-inc/authkit-nextjs";
import { NextResponse, type NextRequest } from "next/server";

/**
 * 1-click sign-in entry point. Redirects to the WorkOS AuthKit hosted page and
 * sends the user back to `returnTo` (defaults to "/") after authentication.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const requested = request.nextUrl.searchParams.get("returnTo") ?? "/";
  // Only allow same-site relative return paths (open-redirect guard).
  const returnTo = requested.startsWith("/") && !requested.startsWith("//") ? requested : "/";

  try {
    const url = await getSignInUrl({ returnTo });
    return NextResponse.redirect(url);
  } catch {
    const fallback = new URL("/", request.url);
    fallback.searchParams.set("auth", "unavailable");
    return NextResponse.redirect(fallback);
  }
}
