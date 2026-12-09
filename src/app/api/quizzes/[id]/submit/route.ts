import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { getDb } from '@/lib/db';
import { quizSubmitSchema } from '@/validations/attendance.validation';
import { getTodayStartInJakarta, getTomorrowEndInJakarta } from '@/lib/utils';

/**
 * POST /api/quizzes/[id]/submit
 * Submit quiz answer
 * Accessible to both admin and karyawan
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const authResult = await authenticate(request, ['admin', 'karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const db = getDb();
    const params = await context.params;
    const body = await request.json() as { answer?: string };
    const validatedData = quizSubmitSchema.parse({
      quizId: params.id,
      answer: body.answer,
    });

    // Check if quiz exists
    const quiz = await db.quizzes.findUnique({
      where: {
        id: params.id,
      },
    });

    if (!quiz) {
      return NextResponse.json(
        { error: 'Kuis tidak ditemukan' },
        { status: 404 }
      );
    }

    if (quiz.deletedAt) {
      return NextResponse.json(
        { error: 'Kuis sudah dinonaktifkan' },
        { status: 400 }
      );
    }

    // Check if employee has checked in today (using Jakarta timezone)
    const today = getTodayStartInJakarta();
    const tomorrow = getTomorrowEndInJakarta();

    const attendance = await db.attendances.findFirst({
      where: {
        employeeId: authResult.user!.id,
        tanggal: {
          gte: today,
          lt: tomorrow,
        },
      },
    });

    // Determine if answer is correct
    const isBenar = validatedData.answer === quiz.kunci;

    // Create quiz submission
    const submission = await db.quiz_submissions.create({
      data: {
        quizId: quiz.id,
        employeeId: authResult.user!.id,
        attendanceId: attendance?.id,
        jawaban: validatedData.answer,
        isBenar,
      },
    });

    return NextResponse.json({
      success: true,
      message: isBenar ? 'Jawaban benar!' : `Jawaban salah. Pembahasan: ${quiz.pembahasan}`,
      data: submission,
      isBenar,
    });
  } catch (error: any) {
    console.error('Quiz submission error:', error);
    return NextResponse.json(
      { error: error.message || 'Gagal mengirim jawaban kuis' },
      { status: 400 }
    );
  }
}