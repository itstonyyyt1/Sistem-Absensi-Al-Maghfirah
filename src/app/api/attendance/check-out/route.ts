import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { checkOutSchema } from '@/validations/attendance.validation';
import { processCheckOut, getTodayAttendance } from '@/services/attendance.service';
import { getDb } from '@/lib/db';
import { getTodayStartInJakarta, getTomorrowEndInJakarta } from '@/lib/utils';

/**
 * GET /api/attendance/check-out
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
    
    if (!attendance?.jamMasuk) {
      return NextResponse.json(
        { error: 'Anda belum melakukan check-in hari ini' },
        { status: 400 }
      );
    }

    // Get active quiz for check-out
    const quiz = await db.quizzes.findFirst({
      where: {
        status: 'aktif',
        deletedAt: null,
      },
      orderBy: {
        createdAt: 'asc',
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
    console.error('Error fetching today attendance:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil data absensi hari ini' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/attendance/check-out
 * Check out the authenticated employee
 * - If no quizAnswer provided: returns check-in record + quiz question
 * - If quizAnswer provided: performs check-out and returns result
 * - Check-out time validation uses Asia/Jakarta timezone (must be after 17:00 WIB)
 */
export async function POST(request: NextRequest) {
  const db = getDb();
  const authResult = await authenticate(request, ['karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const body = await request.json();
    const validatedData = checkOutSchema.parse(body);

    // Get today's check-in record using Jakarta timezone
    const today = getTodayStartInJakarta();
    const tomorrow = getTomorrowEndInJakarta();

    const checkInRecord = await db.attendances.findFirst({
      where: {
        employeeId: authResult.user!.id,
        tanggal: {
          gte: today,
          lt: tomorrow,
        },
        jamMasuk: { not: null },
      },
    });

    if (!checkInRecord) {
      return NextResponse.json(
        { error: 'Anda belum melakukan check-in hari ini' },
        { status: 400 }
      );
    }

    // If no quizAnswer provided, return the quiz to be answered
    if (!validatedData.quizAnswer) {
      const quiz = await db.quizzes.findFirst({
        where: {
          status: 'aktif',
          deletedAt: null,
        },
        orderBy: {
          createdAt: 'asc',
        },
      });

      if (quiz) {
        return NextResponse.json({
          data: {
            checkInRecord: {
              id: checkInRecord.id,
              jamMasuk: checkInRecord.jamMasuk,
            },
            quiz: {
              id: quiz.id,
              pertanyaan: quiz.pertanyaan,
              opsiA: quiz.opsiA,
              opsiB: quiz.opsiB,
              opsiC: quiz.opsiC,
              opsiD: quiz.opsiD,
            },
          },
        });
      }

      // No active quiz, proceed with check-out without quiz
      const result = await processCheckOut(authResult.user!.id, validatedData);
      
      return NextResponse.json({
        success: true,
        message: result.message,
        data: result.attendance,
      });
    }

    // Quiz answer provided - perform check-out
    const result = await processCheckOut(authResult.user!.id, validatedData);
    
    return NextResponse.json({
      success: true,
      message: result.message,
      data: result.attendance,
      quiz: result.quiz ? {
        id: result.quiz.id,
        pertanyaan: result.quiz.pertanyaan,
        opsiA: result.quiz.opsiA,
        opsiB: result.quiz.opsiB,
        opsiC: result.quiz.opsiC,
        opsiD: result.quiz.opsiD,
        pembahasan: result.quiz.pembahasan,
      } : undefined,
      quizSubmission: result.quizSubmission,
    });
  } catch (error: any) {
    console.error('Check-out error:', error);
    return NextResponse.json(
      { error: error.message || 'Gagal melakukan check-out' },
      { status: 400 }
    );
  }
}
