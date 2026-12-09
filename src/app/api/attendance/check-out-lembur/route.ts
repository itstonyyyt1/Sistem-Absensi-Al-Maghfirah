import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { checkOutSchema } from '@/validations/attendance.validation';
import { processCheckOutLembur, getTodayAttendance } from '@/services/attendance.service';
import { getDb } from '@/lib/db';
import { getTodayStartInJakarta, getTomorrowEndInJakarta } from '@/lib/utils';

/**
 * GET /api/attendance/check-out-lembur
 * Get today's attendance for the authenticated employee (for check-out page)
 */
export async function GET(request: NextRequest) {
  const db = getDb();
  const authResult = await authenticate(request, ['karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const attendance = await getTodayAttendance(authResult.user!.id);

    if (!attendance?.jamMasukLembur) {
      return NextResponse.json(
        { error: 'Anda belum melakukan check-in lembur hari ini' },
        { status: 400 }
      );
    }

    // Get active quiz for lembur check-out (without kunci)
    const quiz = await db.quizzes.findFirst({
      where: {
        status: 'aktif',
        deletedAt: null,
      },
      orderBy: {
        createdAt: 'asc',
      },
      select: {
        id: true,
        pertanyaan: true,
        opsiA: true,
        opsiB: true,
        opsiC: true,
        opsiD: true,
        status: true,
      },
    });

    return NextResponse.json({
      data: {
        attendance,
        quiz: quiz ? {
          id: quiz.id,
          pertanyaan: quiz.pertanyaan,
          opsiA: quiz.opsiA,
          opsiB: quiz.opsiB,
          opsiC: quiz.opsiC,
          opsiD: quiz.opsiD,
        } : null,
      },
    });
  } catch (error) {
    console.error('Error fetching today lembur attendance:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil data absensi hari ini' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/attendance/check-out-lembur
 * Check out for overtime after lembur check-in
 * - Time validation: must be after 19:00 WIB
 * - Check-out time is clamped to 21:00 WIB maximum
 * - Uses Asia/Jakarta timezone
 */
export async function POST(request: NextRequest) {
  const authResult = await authenticate(request, ['karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const body = await request.json();
    const validatedData = checkOutSchema.parse(body);

    const result = await processCheckOutLembur(authResult.user!.id, validatedData);

    return NextResponse.json({
      success: true,
      message: result.message,
      data: result.attendance,
      quizSubmission: result.quizSubmission,
      quiz: result.quiz ? {
        id: result.quiz.id,
        pertanyaan: result.quiz.pertanyaan,
        opsiA: result.quiz.opsiA,
        opsiB: result.quiz.opsiB,
        opsiC: result.quiz.opsiC,
        opsiD: result.quiz.opsiD,
        pembahasan: result.quiz.pembahasan,
      } : undefined,
      clampedTime: result.clampedTime,
    });
  } catch (error: any) {
    console.error('Check-out lembur error:', error);
    return NextResponse.json(
      { error: error.message || 'Gagal melakukan check-out lembur' },
      { status: 400 }
    );
  }
}
