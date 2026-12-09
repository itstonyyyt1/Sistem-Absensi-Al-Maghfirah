import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/auth';
import { destroySession } from '@/lib/auth';

/**
 * Logout: idempotent by design.
 *
 * - `destroySession` is an updateMany, so a session that is already missing,
 *   expired, or replaced by a single-device takeover never throws.
 * - The `auth-token` cookie is ALWAYS cleared and a 200 response is ALWAYS
 *   returned, even when no session was found or an unexpected error occurs.
 *   (The only failure mode is the response cookie-set itself, which cannot
 *   realistically fail at this layer.)
 */
export async function POST(request: NextRequest) {
  let sessionId: string | undefined;
  try {
    const token = request.cookies.get('auth-token')?.value;
    if (token) {
      const payload = verifyToken(token);
      sessionId = payload?.sessionId;
    }
    if (sessionId) {
      await destroySession(sessionId);
    }
  } catch (error) {
    // Session teardown may fail (e.g. DB down); the client cookie must still
    // be cleared so the user can re-login. Report, but never block logout.
    console.error('Logout session teardown error:', error);
  }

  const response = NextResponse.json({ message: 'Logout berhasil' });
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
