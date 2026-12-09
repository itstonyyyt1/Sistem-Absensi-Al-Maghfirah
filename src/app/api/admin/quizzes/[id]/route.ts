import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { updateQuizSchema } from '@/validations/quiz.validation';
import { getQuizById, updateQuiz, softDeleteQuiz } from '@/services/quiz.service';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const { id } = await params;
    const quiz = await getQuizById(id, true);

    if (!quiz) {
      return NextResponse.json(
        { error: 'Kuis tidak ditemukan' },
        { status: 404 }
      );
    }

    return NextResponse.json({ data: quiz });
  } catch (error) {
    console.error('Error fetching quiz:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil data kuis' },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const { id } = await params;

    const existingQuiz = await getQuizById(id, false);
    if (!existingQuiz) {
      return NextResponse.json(
        { error: 'Kuis tidak ditemukan' },
        { status: 404 }
      );
    }

    const body = await request.json();
    const validated = updateQuizSchema.parse(body);

    const quiz = await updateQuiz(id, validated);

    return NextResponse.json({
      message: 'Data kuis berhasil diperbarui',
      data: quiz,
    });
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return NextResponse.json(
        { error: error.issues.map((e: any) => e.message).join(', ') },
        { status: 400 }
      );
    }
    console.error('Error updating quiz:', error);
    return NextResponse.json(
      { error: 'Gagal memperbarui data kuis' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const { id } = await params;

    const existingQuiz = await getQuizById(id, false);
    if (!existingQuiz) {
      return NextResponse.json(
        { error: 'Kuis tidak ditemukan' },
        { status: 404 }
      );
    }

    if (existingQuiz.deletedAt !== null) {
      return NextResponse.json(
        { error: 'Kuis sudah dinonaktifkan' },
        { status: 400 }
      );
    }

    const quiz = await softDeleteQuiz(id);

    return NextResponse.json({
      message: 'Kuis berhasil dinonaktifkan',
      data: quiz,
    });
  } catch (error) {
    console.error('Error deleting quiz:', error);
    return NextResponse.json(
      { error: 'Gagal menghapus kuis' },
      { status: 500 }
    );
  }
}