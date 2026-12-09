import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';

/**
 * GET /api/me
 * Get current authenticated user's profile
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['admin', 'karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  return NextResponse.json({
    data: {
      id: authResult.user!.id,
      name: authResult.user!.name,
      email: authResult.user!.email,
      role: authResult.user!.role,
      nip: authResult.user!.nip,
      jabatan: authResult.user!.jabatan,
    },
  });
}
