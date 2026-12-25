import { getSignInUrl } from "@workos-inc/authkit-nextjs";
import { NextResponse, type NextRequest } from "next/server";

/**
 * 1-click sign-in entry point. Redirects to the WorkOS AuthKit hosted page and
 * sends the user back to `returnTo` (defaults to "/") after authentication.
 * Automatically rewrites stale localhost `redirect_uri` to the live origin so
 * production logins never bounce back to localhost.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const requested = request.nextUrl.searchParams.get("returnTo") ?? "/";
  const returnTo =
    requested.startsWith("/") &&
    !requested.startsWith("//") &&
    !requested.startsWith("/\\")
      ? requested
      : "/";

  try {
    const rawUrl = await getSignInUrl({ returnTo });
    const authorizeUrl = new URL(rawUrl);

    const isProdHost =
      request.nextUrl.hostname !== "localhost" &&
      request.nextUrl.hostname !== "127.0.0.1";
    const currentRedirect = authorizeUrl.searchParams.get("redirect_uri") ?? "";
    if (isProdHost && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(currentRedirect)) {
      authorizeUrl.searchParams.set(
        "redirect_uri",
        `${request.nextUrl.origin}/callback`
      );
    }

    return NextResponse.redirect(authorizeUrl.toString());
  } catch {
    const fallback = new URL("/", request.url);
    fallback.searchParams.set("auth", "unavailable");
    return NextResponse.redirect(fallback);
  }
}
