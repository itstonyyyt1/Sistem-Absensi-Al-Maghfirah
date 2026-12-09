import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { getActiveGpsLocations, getGpsCoordinates } from '@/services/gps.service';

/**
 * GET /api/gps/active
 * Get active GPS locations for karyawan
 * This endpoint is accessible to both admin and karyawan
 */
export async function GET(request: NextRequest) {
  // This endpoint can be accessed by both karyawan and admin
  const authResult = await authenticate(request, ['admin', 'karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const locations = await getActiveGpsLocations();
    return NextResponse.json({ data: locations });
  } catch (error) {
    console.error('Error fetching active GPS locations:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil lokasi GPS aktif' },
      { status: 500 }
    );
  }
}
