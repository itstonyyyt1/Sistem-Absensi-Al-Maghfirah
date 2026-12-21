import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import {
  createPerintahPerjalananDinas,
  createPerintahPerjalananDinasSchema,
  getAllPerintahPerjalananDinas,
} from '@/services/perintah-perjalanan-dinas.service';

/**
 * GET /api/admin/perintah-perjalanan-dinas
 * Daftar Perintah Perjalanan Dinas (admin only)
 * Query params: ?status= (aktif|dibatalkan) & ?page= & ?limit=
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const status = request.nextUrl.searchParams.get('status') || undefined;
    const page = request.nextUrl.searchParams.get('page')
      ? parseInt(request.nextUrl.searchParams.get('page')!)
      : 1;
    const limit = request.nextUrl.searchParams.get('limit')
      ? parseInt(request.nextUrl.searchParams.get('limit')!)
      : 10;

    const result = await getAllPerintahPerjalananDinas({ status, page, limit });

    return NextResponse.json({
      data: result.data,
      total: result.total,
      page: result.page,
      limit: result.limit,
      totalPages: result.totalPages,
    });
  } catch (error) {
    console.error('Error listing perintah perjalanan dinas:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil daftar perintah perjalanan dinas' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/admin/perintah-perjalanan-dinas
 * Buat Perintah Perjalanan Dinas baru (admin only)
 */
export async function POST(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const body = await request.json();
    const input = createPerintahPerjalananDinasSchema.parse(body);

    const result = await createPerintahPerjalananDinas(authResult.user!.id, input);

    return NextResponse.json(
      {
        message: 'Perintah perjalanan dinas berhasil dibuat',
        data: result,
      },
      { status: 201 }
    );
  } catch (error: any) {
    // Zod v4: error.issues (bukan error.errors)
    if (error.name === 'ZodError') {
      return NextResponse.json(
        { error: (error.issues ?? []).map((e: any) => e.message).join(', ') },
        { status: 400 }
      );
    }
    console.error('Error creating perintah perjalanan dinas:', error);
    return NextResponse.json(
      { error: error?.message || 'Gagal membuat perintah perjalanan dinas' },
      { status: 400 }
    );
  }
}
