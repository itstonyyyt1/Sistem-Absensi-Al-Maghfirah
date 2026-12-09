import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { getAllQuizStats } from '@/services/quiz.service';

export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const stats = await getAllQuizStats();

    return NextResponse.json({
      data: stats,
    });
  } catch (error) {
    console.error('Error fetching quiz stats:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil statistik kuis' },
      { status: 500 }
    );
  }
}