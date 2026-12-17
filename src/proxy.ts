import { NextRequest, NextResponse } from 'next/server';
import { verifyToken, getSessionInfo } from '@/lib/auth';
import { getUserById } from '@/services/auth.service';

// Page-level public paths: no auth required.
// NOTE: every /api/* route is EXCLUDED from this proxy via the matcher below,
// so business APIs are enforced at the route level and return 401 JSON (never
// an HTML redirect) when the session is invalid or expired.
const publicPathPrefixes = ['/login'];

// Whether a page pathname is public. The root path '/' is an EXACT match only:
// using startsWith('/') for it would short-circuit the proxy for EVERY
// pathname and silently disable session validation on all protected pages.
function isPublicPath(pathname: string): boolean {
  if (pathname === '/') {
    return true;
  }
  return publicPathPrefixes.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`)
  );
}

/**
 * Next.js 16 Proxy (formerly Middleware).
 *
 * - Runs on page routes only (the matcher excludes all /api/* and static
 *   assets). API routes self-enforce their session at the route level and
 *   answer with 401 JSON.
 * - Session validation is CHECK-ONLY (getSessionInfo): it validates against
 *   the absolute session timeout only.
 * - On any session failure the stale cookie is cleared and the user is
 *   redirected to the login page.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Allow access to public page paths
  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const redirectToLogin = (response?: NextResponse) => {
    const loginUrl = new URL('/login', request.url);
    const redirect = response ?? NextResponse.redirect(loginUrl);
    if (!response) {
      redirect.cookies.set({
        name: 'auth-token',
        value: '',
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 0,
      });
    }
    return redirect;
  };

  // Check for auth token
  const token = request.cookies.get('auth-token')?.value;
  if (!token) {
    return redirectToLogin();
  }

  // Verify token
  const payload = verifyToken(token);
  if (!payload) {
    return redirectToLogin();
  }

  // The session ID is MANDATORY: a token without it cannot be validated
  // against the session lifecycle.
  if (!payload.sessionId) {
    return redirectToLogin();
  }

  // Check-only session validation (idle 30 min / absolute 8 hours).
  const session = await getSessionInfo(payload.sessionId);
  if (!session || session.userId !== payload.id) {
    // Session expired, inactive, or taken over - clear the cookie and
    // redirect to login.
    const response = NextResponse.redirect(new URL('/login', request.url));
    response.cookies.set({
      name: 'auth-token',
      value: '',
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    });
    return response;
  }

  // Get user from database
  const user = await getUserById(payload.id, payload.sessionId);

  if (!user || !user.isActive) {
    return redirectToLogin();
  }

  return NextResponse.next();
}

// The proxy must run on page routes only. In Next.js 16 the proxy is
// otherwise invoked for EVERY request, including files served straight from
// public/ (images, fonts, robots.txt, ...). The session check above
// redirects any unauthenticated request to /login, so without these
// exclusions the public static files would be blocked from loading.
//
// Every exclusion is either a start-anchored prefix (api, _next/...,
// favicon.ico) or requires a file extension (".<ext>$"). An extensionless
// page/API route such as /dashboard, /admin, /karyawan or /api/auth/me can
// therefore NEVER be excluded and always still passes through the session
// check. Only real static assets are skipped; no page- or API-level
// protection is weakened.
export const config = {
  matcher: [
    '/((?!api|_next/static|_next/image|favicon\\.ico|icon\\.png|apple-icon\\.png|.*\\.(?:png|jpe?g|gif|webp|avif|svg|ico|css|js|mjs|map|txt|xml|json|woff2?|ttf|otf|eot)$).*)',
  ],
};
