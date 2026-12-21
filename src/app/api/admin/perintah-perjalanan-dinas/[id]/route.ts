import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import {
  cancelPerintahPerjalananDinas,
  cancelPerintahPerjalananDinasSchema,
  getPerintahPerjalananDinasById,
} from '@/services/perintah-perjalanan-dinas.service';

/**
 * GET /api/admin/perintah-perjalanan-dinas/[id]
 * Detail Perintah Perjalanan Dinas (admin only)
 */
export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const authResult = await authenticate(_req, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    // Next.js 16: ctx.params adalah Promise — wajib di-await
    const { id } = await ctx.params;

    const perintah = await getPerintahPerjalananDinasById(id);

    if (!perintah) {
      return NextResponse.json(
        { error: 'Perintah perjalanan dinas tidak ditemukan' },
        { status: 404 }
      );
    }

    return NextResponse.json({ data: perintah });
  } catch (error) {
    console.error('Error fetching perintah perjalanan dinas:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil perintah perjalanan dinas' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/admin/perintah-perjalanan-dinas/[id]
 * Batalkan Perintah Perjalanan Dinas berstatus 'aktif' (admin only)
 */
export async function PATCH(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const authResult = await authenticate(_req, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    // Next.js 16: ctx.params adalah Promise — wajib di-await
    const { id } = await ctx.params;

    const body = await _req.json();
    const input = cancelPerintahPerjalananDinasSchema.parse(body);

    const result = await cancelPerintahPerjalananDinas(
      id,
      authResult.user!.id,
      input
    );

    return NextResponse.json({
      message: 'Perintah perjalanan dinas berhasil dibatalkan',
      data: result,
    });
  } catch (error: any) {
    // Zod v4: error.issues (bukan error.errors)
    if (error.name === 'ZodError') {
      return NextResponse.json(
        { error: (error.issues ?? []).map((e: any) => e.message).join(', ') },
        { status: 400 }
      );
    }
    console.error('Error cancelling perintah perjalanan dinas:', error);
    return NextResponse.json(
      { error: error?.message || 'Gagal membatalkan perintah perjalanan dinas' },
      { status: 400 }
    );
  }
}
