import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { checkInSchema } from '@/validations/attendance.validation';
import { processCheckIn, getTodayAttendance } from '@/services/attendance.service';

/**
 * GET /api/attendance/check-in
 * Get today's attendance status for the authenticated employee
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['karyawan']);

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

/**
 * POST /api/attendance/check-in
 * Check in the authenticated employee
 */
export async function POST(request: NextRequest) {
  const authResult = await authenticate(request, ['karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const body = await request.json();
    const validatedData = checkInSchema.parse(body);

    const result = await processCheckIn(authResult.user!.id, validatedData);
    
    return NextResponse.json({
      success: true,
      message: result.message,
      data: result.attendance,
      status: result.status,
    });
  } catch (error: any) {
    console.error('Check-in error:', error);
    return NextResponse.json(
      { error: error.message || 'Gagal melakukan check-in' },
      { status: 400 }
    );
  }
}
