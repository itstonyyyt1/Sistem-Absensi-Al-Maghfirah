import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { getRandomActiveQuizSafe } from '@/services/quiz.service';

/**
 * GET /api/quizzes/random
 * Get a random active quiz
 * Accessible to both admin and karyawan
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['admin', 'karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const quiz = await getRandomActiveQuizSafe();

    if (!quiz) {
      return NextResponse.json({
        data: null,
        message: 'Tidak ada kuis aktif yang tersedia',
      });
    }

    return NextResponse.json({
      data: quiz,
    });
  } catch (error) {
    console.error('Error fetching random quiz:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil kuis acak' },
      { status: 500 }
    );
  }
}
