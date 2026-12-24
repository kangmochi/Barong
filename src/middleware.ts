import { authkitMiddleware } from "@workos-inc/authkit-nextjs";
import {
  NextResponse,
  type NextFetchEvent,
  type NextRequest,
} from "next/server";

/**
 * WorkOS AuthKit middleware — keeps sessions fresh and powers soft auth.
 * When WorkOS env vars are absent the middleware is a pass-through so the app
 * keeps running in guest/preview mode.
 */

const workosConfigured = Boolean(
  process.env.WORKOS_CLIENT_ID &&
    process.env.WORKOS_API_KEY &&
    process.env.WORKOS_COOKIE_PASSWORD
);

const authkit = workosConfigured ? authkitMiddleware() : null;

export default function middleware(request: NextRequest, event: NextFetchEvent) {
  if (!authkit) return NextResponse.next();
  return authkit(request, event);
}

export const config = {
  matcher: [
    // Run on everything except static assets and public images.
    "/((?!_next/static|_next/image|favicon.ico|images/|.*\\.(?:jpg|jpeg|png|gif|svg|webp|ico|css|js)$).*)",
  ],
};
