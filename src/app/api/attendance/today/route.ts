import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { getTodayAttendance } from '@/services/attendance.service';

/**
 * GET /api/attendance/today
 * Get today's attendance for the authenticated employee
 * This endpoint is accessible to both admin and karyawan
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['admin', 'karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const attendance = await getTodayAttendance(authResult.user!.id);
    
    return NextResponse.json({
      data: attendance,
    });
  } catch (error) {
    console.error('Error fetching today attendance:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil data absensi hari ini' },
      { status: 500 }
    );
  }
}
