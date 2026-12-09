import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { getAllQuizSubmissionsHistory } from '@/services/quiz.service';

export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const page = request.nextUrl.searchParams.get('page')
      ? parseInt(request.nextUrl.searchParams.get('page')!)
      : 1;
    const pageSize = request.nextUrl.searchParams.get('pageSize')
      ? parseInt(request.nextUrl.searchParams.get('pageSize')!)
      : 10;
    const search = request.nextUrl.searchParams.get('search') || '';

    const data = await getAllQuizSubmissionsHistory(page, pageSize, search);

    return NextResponse.json({
      data: data.data,
      total: data.total,
      page,
      pageSize,
      totalPages: data.totalPages,
    });
  } catch (error) {
    console.error('Error fetching quiz submissions history:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil riwayat pengajuan kuis' },
      { status: 500 }
    );
  }
}