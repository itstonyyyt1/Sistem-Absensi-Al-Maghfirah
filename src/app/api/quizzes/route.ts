import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { getDb } from '@/lib/db';

/**
 * GET /api/quizzes
 * Get all active quizzes
 * Admin only
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const db = getDb();
    const quizzes = await db.quizzes.findMany({
      where: {
        deletedAt: null,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    return NextResponse.json({
      data: quizzes,
      total: quizzes.length,
    });
  } catch (error) {
    console.error('Error fetching quizzes:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil data kuis' },
      { status: 500 }
    );
  }
}
