import { NextResponse, type NextRequest } from "next/server";

/**
 * UX-level route protection: send signed-out visitors to /login.
 * This is NOT the security boundary — every page and API handler re-checks
 * the session, role and ownership on the server (see lib/session.ts).
 */
const PUBLIC = ["/", "/login", "/register", "/track", "/forbidden"];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (
    PUBLIC.some((p) => pathname === p || pathname.startsWith(`${p}/`)) ||
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/api/track")
  ) {
    return NextResponse.next();
  }
  const hasSession =
    req.cookies.has("better-auth.session_token") ||
    req.cookies.has("__Secure-better-auth.session_token");
  if (!hasSession && !pathname.startsWith("/api/")) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
