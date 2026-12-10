import { NextRequest, NextResponse } from 'next/server';
import { verifyToken, getSessionInfo, SESSION_INVALID_ERROR } from '@/lib/auth';
import { getUserById } from '@/services/auth.service';

export interface AuthResult {
  isAuthenticated: boolean;
  user?: {
    id: string;
    email: string;
    role: 'admin' | 'karyawan';
    name: string;
    nip?: string;
    jabatan?: string;
  };
  error?: string;
  errorCode?: string;
  requiresLogout?: boolean;
}

/**
 * Middleware to authenticate and authorize requests
 * @param request - Next.js request
 * @param allowedRoles - Array of allowed roles for this endpoint
 * @returns AuthResult with authentication status and user info
 *
 * Session policy: the JWT `sessionId` claim is MANDATORY and must resolve to
 * an active, unexpired session. getSessionInfo is check-only — it validates
 * against the absolute session timeout only. Every session failure returns the
 * standard 401 message (SESSION_INVALID_ERROR); business APIs must render that
 * as 401 JSON.
 */
export async function authenticate(
  request: NextRequest,
  allowedRoles?: ('admin' | 'karyawan')[]
): Promise<AuthResult> {
  // Get token from cookie
  const token = request.cookies.get('auth-token')?.value;

  if (!token) {
    return {
      isAuthenticated: false,
      error: SESSION_INVALID_ERROR,
      errorCode: 'SESSION_INVALID',
      requiresLogout: true,
    };
  }

  // Verify token
  const payload = verifyToken(token);
  if (!payload) {
    return {
      isAuthenticated: false,
      error: SESSION_INVALID_ERROR,
      errorCode: 'SESSION_INVALID',
      requiresLogout: true,
    };
  }

  // Reject tokens without a session ID: they cannot be validated against the
  // session lifecycle (idle 30 min / absolute 8 hours / single-device).
  if (!payload.sessionId) {
    return {
      isAuthenticated: false,
      error: SESSION_INVALID_ERROR,
      errorCode: 'SESSION_INVALID',
      requiresLogout: true,
    };
  }

  // The session must exist, be active, and be within its absolute timeout.
  // Check-only: this call NEVER extends the timeout.
  const session = await getSessionInfo(payload.sessionId);
  if (!session || session.userId !== payload.id) {
    return {
      isAuthenticated: false,
      error: SESSION_INVALID_ERROR,
      errorCode: 'SESSION_EXPIRED',
      requiresLogout: true,
    };
  }

  // Get user from database (re-validates the session, still check-only)
  const user = await getUserById(payload.id, payload.sessionId);

  if (!user) {
    return {
      isAuthenticated: false,
      error: SESSION_INVALID_ERROR,
      errorCode: 'SESSION_EXPIRED',
      requiresLogout: true,
    };
  }

  if (!user.isActive) {
    return {
      isAuthenticated: false,
      error: 'Akun tidak aktif',
      errorCode: 'ACCOUNT_INACTIVE',
      requiresLogout: true,
    };
  }

  // Check role authorization
  if (allowedRoles && !allowedRoles.includes(payload.role)) {
    return {
      isAuthenticated: false,
      error: 'Anda tidak memiliki izin untuk mengakses sumber daya ini',
      errorCode: 'FORBIDDEN',
    };
  }

  return {
    isAuthenticated: true,
    user: {
      id: user.id,
      email: user.email,
      role: user.role as 'admin' | 'karyawan',
      name: user.name,
      nip: user.nip,
      jabatan: user.jabatan ?? undefined,
    },
  };
}

/**
 * Standardized auth-failure response (single source of truth for all API
 * routes):
 * - session failures / missing role -> 401 `{ error, code, requiresLogout }`
 * - authenticated user without the required role (FORBIDDEN) -> 403
 *
 * The `code` field is always present (SESSION_INVALID / SESSION_EXPIRED /
 * ACCOUNT_INACTIVE / FORBIDDEN) so clients can branch on it. `requiresLogout`
 * is omitted on 403 — the session is still valid, only the permission is
 * missing.
 */
export function renderAuthError(authResult: AuthResult): NextResponse {
  const isForbidden =
    authResult.errorCode === 'FORBIDDEN' && !authResult.requiresLogout;
  return NextResponse.json(
    {
      error: authResult.error || 'Tidak terautentikasi',
      code: authResult.errorCode,
      requiresLogout: isForbidden ? undefined : authResult.requiresLogout,
    },
    { status: isForbidden ? 403 : 401 }
  );
}

/**
 * Create authenticated API handler
 * @param handler - The actual handler function
 * @param allowedRoles - Array of allowed roles
 */
export function withAuth(
  handler: (req: NextRequest, user: NonNullable<AuthResult['user']>) => Promise<Response> | Response,
  allowedRoles?: ('admin' | 'karyawan')[]
) {
  return async (request: NextRequest): Promise<Response> => {
    const authResult = await authenticate(request, allowedRoles);

    if (!authResult.isAuthenticated) {
      return renderAuthError(authResult);
    }

    return handler(request, authResult.user!);
  };
}
