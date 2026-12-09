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
 * - Session validation is CHECK-ONLY (getSessionInfo): it never extends the
 *   idle timeout. Only genuine user interaction (POST /api/auth/activity)
 *   may do that.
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

// The proxy runs on page routes only: all /api/* endpoints are excluded so
// they can answer with 401 JSON at the route level. Static assets are
// excluded to avoid needless work.
export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
