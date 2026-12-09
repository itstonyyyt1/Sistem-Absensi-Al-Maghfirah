import { NextRequest, NextResponse } from 'next/server';
import { verifyToken, getSessionInfo, SESSION_INVALID_ERROR } from '@/lib/auth';
import { getUserById } from '@/services/auth.service';

// Response type for session info
interface SessionInfo {
  userId: string;
  sessionId?: string;
  expiresAt?: string;
  absoluteExpiresAt?: string;
  message?: string;
}

export async function GET(request: NextRequest) {
  try {
    // Get token from cookie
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

    // Verify token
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

    // The session ID is MANDATORY: a heartbeat / me poll without it cannot be
    // validated against the session lifecycle (idle 30 min / absolute 8 hours).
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

    // Check-only session validation: this endpoint NEVER extends the idle
    // timeout (only POST /api/auth/activity driven by genuine user
    // interaction may do that).
    const session = await getSessionInfo(payload.sessionId);
    if (!session || session.userId !== payload.id) {
      return NextResponse.json(
        {
          error: SESSION_INVALID_ERROR,
          code: 'SESSION_EXPIRED',
          requiresLogout: true,
        },
        { status: 401 }
      );
    }

    // Get user from database
    const user = await getUserById(payload.id, payload.sessionId);

    if (!user || !user.isActive) {
      return NextResponse.json(
        {
          error: user ? 'Akun tidak aktif' : SESSION_INVALID_ERROR,
          code: user ? 'ACCOUNT_INACTIVE' : 'SESSION_EXPIRED',
          requiresLogout: true,
        },
        { status: 401 }
      );
    }

    // Build response with session info
    const responseData: {
      user: unknown;
      sessionInfo?: SessionInfo;
    } = { user };

    // Include session info in response for frontend timeout handling
    // (the 5-minute pre-logout warning timer uses expiresAt /
    // absoluteExpiresAt from here).
    responseData.sessionInfo = {
      userId: payload.id,
      sessionId: session.id,
      expiresAt: session.expiresAt.toISOString(),
      absoluteExpiresAt: session.absoluteExpiresAt.toISOString(),
    };

    return NextResponse.json(responseData);
  } catch (error) {
    return NextResponse.json(
      { error: 'Terjadi kesalahan' },
      { status: 500 }
    );
  }
}
