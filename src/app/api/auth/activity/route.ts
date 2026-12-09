import { NextRequest, NextResponse } from 'next/server';
import { verifyToken, extendIdleTimeout, SESSION_INVALID_ERROR } from '@/lib/auth';

/**
 * POST /api/auth/activity
 *
 * The ONLY mechanism that updates `lastActivity` and extends the idle
 * timeout. It is driven exclusively by genuine user interaction (the
 * front-end activity listener) — never by background polling, heartbeats,
 * or auto-fetches.
 *
 * - Updates `lastActivity` + `expiresAt` only; it NEVER extends
 *   `absoluteExpiresAt`, so the 8-hour absolute limit still applies from the
 *   original session start.
 * - Returns the refreshed session so the client can reschedule its
 *   5-minute pre-logout warning.
 * - A missing/invalid token, missing sessionId, or expired/inactive session
 *   yields the standard 401 JSON (never an HTML redirect).
 */
export async function POST(request: NextRequest) {
  try {
    const token = request.cookies.get('auth-token')?.value;

    if (!token) {
      return NextResponse.json(
        {
          error: SESSION_INVALID_ERROR,
          code: 'SESSION_INVALID',
          requiresLogout: true,
        },
        { status: 401 }
      );
    }

    const payload = verifyToken(token);
    if (!payload) {
      return NextResponse.json(
        {
          error: SESSION_INVALID_ERROR,
          code: 'SESSION_INVALID',
          requiresLogout: true,
        },
        { status: 401 }
      );
    }

    // The session ID is mandatory: without it we cannot validate the
    // session lifecycle.
    if (!payload.sessionId) {
      return NextResponse.json(
        {
          error: SESSION_INVALID_ERROR,
          code: 'SESSION_INVALID',
          requiresLogout: true,
        },
        { status: 401 }
      );
    }

    // Extend the idle timeout (check-only for the absolute limit).
    const session = await extendIdleTimeout(payload.sessionId);
    if (!session) {
      return NextResponse.json(
        {
          error: SESSION_INVALID_ERROR,
          code: 'SESSION_EXPIRED',
          requiresLogout: true,
        },
        { status: 401 }
      );
    }

    return NextResponse.json({
      ok: true,
      sessionInfo: {
        sessionId: session.id,
        expiresAt: session.expiresAt.toISOString(),
        absoluteExpiresAt: session.absoluteExpiresAt.toISOString(),
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: 'Terjadi kesalahan' },
      { status: 500 }
    );
  }
}
