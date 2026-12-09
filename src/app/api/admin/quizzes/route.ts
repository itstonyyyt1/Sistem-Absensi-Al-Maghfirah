import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { createQuizSchema } from '@/validations/quiz.validation';
import { getAllQuizzes, createQuiz } from '@/services/quiz.service';

export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const searchParams = {
      page: request.nextUrl.searchParams.get('page')
        ? parseInt(request.nextUrl.searchParams.get('page')!)
        : 1,
      pageSize: request.nextUrl.searchParams.get('pageSize')
        ? parseInt(request.nextUrl.searchParams.get('pageSize')!)
        : 10,
      search: request.nextUrl.searchParams.get('search') || undefined,
      status: request.nextUrl.searchParams.get('status') || undefined,
    };

    const result = await getAllQuizzes(
      searchParams.page,
      searchParams.pageSize,
      searchParams.search,
      searchParams.status
    );

    return NextResponse.json({
      data: result.data,
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
      totalPages: result.totalPages,
    });
  } catch (error) {
    console.error('Error fetching quizzes:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil data kuis' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const body = await request.json();
    const validated = createQuizSchema.parse(body);

    const quiz = await createQuiz(validated);

    return NextResponse.json(
      {
        message: 'Kuis berhasil dibuat',
        data: quiz,
      },
      { status: 201 }
    );
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return NextResponse.json(
        { error: error.issues.map((e: any) => e.message).join(', ') },
        { status: 400 }
      );
    }
    console.error('Error creating quiz:', error);
    return NextResponse.json(
      { error: 'Gagal membuat kuis' },
      { status: 500 }
    );
  }
}