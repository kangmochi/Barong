import { handleAuth } from "@workos-inc/authkit-nextjs";
import { NextResponse, type NextRequest } from "next/server";

/**
 * WorkOS AuthKit callback route. AuthKit redirects here after sign-in with a
 * `code` param; `handleAuth` exchanges it and sets the session cookie, then
 * redirects back to the page the user came from.
 */

// Initialized lazily so a missing WorkOS configuration never breaks module load.
let handler: ReturnType<typeof handleAuth> | null = null;

export async function GET(request: NextRequest): Promise<Response> {
  try {
    handler ??= handleAuth();
    return await handler(request);
  } catch {
    const fallback = new URL("/", request.url);
    fallback.searchParams.set("auth", "callback-error");
    return NextResponse.redirect(fallback);
  }
}
