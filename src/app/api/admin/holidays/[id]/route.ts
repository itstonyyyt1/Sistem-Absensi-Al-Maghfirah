import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { updateHolidaySchema } from '@/validations/holiday.validation';
import {
  getHolidayById as getHolidayByIdService,
  updateHoliday as updateHolidayService,
  deleteHoliday as deleteHolidayService,
} from '@/services/holiday.service';
import { getRoutineHolidayById } from '@/services/routine-holiday.service';

/**
 * GET /api/admin/holidays/[id]
 * Get holiday by ID
 * Note: Routine holidays are not exposed via this endpoint - use the special routine-holidays endpoint
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const { id } = await params;

    // Check if this is a routine holiday - block access to prevent misuse
    const routineHoliday = await getRoutineHolidayById(id);
    if (routineHoliday) {
      return NextResponse.json(
        {
          error: 'Hari libur rutin tidak dapat diakses lewat endpoint ini. Gunakan pengaturan hari libur rutin.',
          redirect_url: '/admin/pengaturan-hari-libur-rutin',
        },
        { status: 400 }
      );
    }

    const holiday = await getHolidayByIdService(id);

    if (!holiday) {
      return NextResponse.json(
        { error: 'Hari libur tidak ditemukan' },
        { status: 404 }
      );
    }

    return NextResponse.json(holiday);
  } catch (error) {
    console.error('Error fetching holiday:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil hari libur' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/admin/holidays/[id]
 * Update holiday
 * Note: Routine holidays must use the dedicated routine-holidays endpoint
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const { id } = await params;

    // Check if this is a routine holiday - block modification to prevent namaHari corruption
    const routineHoliday = await getRoutineHolidayById(id);
    if (routineHoliday) {
      return NextResponse.json(
        {
          error: 'Hari libur rutin tidak dapat diedit melalui endpoint ini. Gunakan pengaturan hari libur rutin.',
          redirect_url: '/admin/pengaturan-hari-libur-rutin',
        },
        { status: 400 }
      );
    }

    const body = await request.json();
    const validated = updateHolidaySchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json(
        { error: validated.error.issues[0]?.message || 'Gagal memperbarui hari libur' },
        { status: 400 }
      );
    }

    const holiday = await updateHolidayService(id, validated.data, authResult.user!.id);

    return NextResponse.json(holiday);
  } catch (error) {
    console.error('Error updating holiday:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memperbarui hari libur' },
      { status: 400 }
    );
  }
}

/**
 * DELETE /api/admin/holidays/[id]
 * Delete (soft delete) holiday
 * Note: Routine holidays must be edited via the special endpoint
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const { id } = await params;

    // Check if this is a routine holiday - block deletion, direct to routine holiday endpoint
    const routineHoliday = await getRoutineHolidayById(id);
    if (routineHoliday) {
      return NextResponse.json(
        {
          error: 'Hari libur rutin tidak dapat dihapus. Silakan gunakan tombol Edit untuk mengubah konfigurasi hari libur rutin.',
          redirect_url: '/admin/pengaturan-hari-libur-rutin',
        },
        { status: 400 }
      );
    }

    const holiday = await getHolidayByIdService(id);
    if (!holiday) {
      return NextResponse.json(
        { error: 'Hari libur tidak ditemukan' },
        { status: 404 }
      );
    }

    await deleteHolidayService(id, authResult.user!.id);

    return NextResponse.json({ message: 'Hari libur berhasil dihapus' });
  } catch (error) {
    console.error('Error deleting holiday:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal menghapus hari libur' },
      { status: 400 }
    );
  }
}