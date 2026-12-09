import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { checkInSchema } from '@/validations/attendance.validation';
import { processCheckInLembur } from '@/services/attendance.service';

/**
 * POST /api/attendance/check-in-lembur
 * Check in for overtime after regular check-in
 * - Time validation: 19:00-21:00 WIB (inclusive)
 * - Uses Asia/Jakarta timezone
 */
export async function POST(request: NextRequest) {
  const authResult = await authenticate(request, ['karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const body = await request.json();
    const validatedData = checkInSchema.parse(body);

    const result = await processCheckInLembur(authResult.user!.id, validatedData);
    
    return NextResponse.json({
      success: true,
      message: result.message,
      data: result.attendance,
      status: result.status,
    });
  } catch (error: any) {
    console.error('Check-in lembur error:', error);
    return NextResponse.json(
      { error: error.message || 'Gagal melakukan check-in lembur' },
      { status: 400 }
    );
  }
}
