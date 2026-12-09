import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import {
  createRoutineHoliday,
  getRoutineHolidays,
  getRoutineHolidayById,
  updateRoutineHoliday,
  deleteRoutineHoliday,
  upsertSingleRoutineHoliday,
} from '@/services/routine-holiday.service';
import { createHolidaySchema, updateHolidaySchema } from '@/validations/holiday.validation';

/**
 * GET /api/admin/routine-holidays
 * Dapatkan konfigurasi hari libur rutin (namaHari array)
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const holidays = await getRoutineHolidays();
    console.log('[GET /routine-holidays] Found holidays:', holidays.length);

    // Aggregate all hari from active routine holidays
    const hariSet = new Set<string>();
    for (const h of holidays) {
      if (h.deletedAt) continue;
      try {
        const hariArray = JSON.parse(h.namaHari || '[]');
        hariArray.forEach((day: string) => hariSet.add(day));
      } catch {
        // ignore parse errors
      }
    }

    console.log('[GET /routine-holidays] Returning hari:', Array.from(hariSet));

    return NextResponse.json({
      success: true,
      data: {
        namaHari: Array.from(hariSet),
      },
    });
  } catch (error) {
    console.error('Error fetching routine holidays:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil hari libur rutin' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/admin/routine-holidays
 * Buat hari libur rutin baru
 */
export async function POST(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const body = await request.json();

    // Validasi input - khusus rutin, namaHari harus ada
    const schema = createHolidaySchema.refine(
      (data) => {
        if (data.jenis !== 'rutin') return true;
        return data.namaHari && data.namaHari.length > 0;
      },
      { message: 'namaHari wajib diisi untuk hari libur rutin' }
    );

    const validated = schema.safeParse(body);

    if (!validated.success) {
      const zodError = validated.error as any;
      return NextResponse.json(
        {
          success: false,
          error: 'Validasi gagal',
          issues: zodError.errors || zodError.message,
        },
        { status: 400 }
      );
    }

    const result = await createRoutineHoliday({
      hari: validated.data.namaHari || [],
      tanggalMulai: validated.data.tanggalMulai?.toISOString(),
      tanggalSelesai: validated.data.tanggalSelesai?.toISOString(),
      keterangan: validated.data.keterangan,
    }, authResult.user?.id);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      data: result.data,
    }, { status: 201 });
  } catch (error) {
    console.error('Error creating routine holiday:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal membuat hari libur rutin' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/admin/routine-holidays
 * Update hari libur rutin konfigurasi (bulk update atau update konfigurasi)
 *
 * Jika ada parameter 'id', update individual holiday record
 * Jika tidak ada 'id', update konfigurasi hari libur rutin (untuk PengaturanHariLiburRutin)
 */
export async function PUT(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const id = request.nextUrl.searchParams.get('id');
    const body = await request.json();

    // Jika ada ID, update individual holiday record
    if (id) {
      // Validasi input
      const schema = updateHolidaySchema.refine(
        (data) => {
          if (data.jenis !== 'rutin') return true;
          return !data.namaHari || data.namaHari.length > 0;
        },
        { message: 'namaHari harus diisi untuk hari libur rutin' }
      );

      const validated = schema.safeParse(body);

      if (!validated.success) {
        const zodError = validated.error as any;
        return NextResponse.json(
          {
            success: false,
            error: 'Validasi gagal',
            issues: zodError.errors || zodError.message,
          },
          { status: 400 }
        );
      }

      const result = await updateRoutineHoliday(id, {
        hari: validated.data.namaHari,
        tanggalMulai: validated.data.tanggalMulai?.toISOString(),
        tanggalSelesai: validated.data.tanggalSelesai?.toISOString(),
        keterangan: validated.data.keterangan,
        aktif: validated.data.deletedAt ? false : true,
      }, authResult.user?.id);

      if (!result.success) {
        return NextResponse.json(
          { error: result.error },
          { status: 400 }
        );
      }

      return NextResponse.json({
        success: true,
        data: result.data,
      });
    }

    // Jika tidak ada ID, update konfigurasi hari libur rutin (single record)
    // Body: { days: string[] } - array of day names like ['Minggu', 'Sabtu']
    const { days } = body as { days?: string[] };

    if (!days || !Array.isArray(days) || days.length === 0) {
      return NextResponse.json(
        { error: 'Harus ada array "days" minimum 1 hari' },
        { status: 400 }
      );
    }

    console.log('[PUT /routine-holidays] Upserting single routine holiday. days=', JSON.stringify(days));

    const result = await upsertSingleRoutineHoliday(days, authResult.user?.id);

    if (!result.success) {
      throw new Error(result.error);
    }

    console.log('[PUT /routine-holidays] Success. Created/updated record ID:', result.data.id);

    return NextResponse.json({
      success: true,
      message: 'Konfigurasi hari libur rutin berhasil diperbarui',
    });
  } catch (error) {
    console.error('Error updating routine holiday configuration:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal mengupdate konfigurasi hari libur rutin' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/admin/routine-holidays/[id]
 * Delete holiday (bulk endpoint). Routine holiday cannot be deleted via API - use PUT /admin/routine-holidays to update config.
 */
export async function DELETE(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const id = request.nextUrl.searchParams.get('id');

    if (!id) {
      return NextResponse.json(
        { error: 'ID hari libur rutin diperlukan' },
        { status: 400 }
      );
    }

    // First check if it's a routine holiday
    const existing = await getRoutineHolidayById(id);

    if (!existing) {
      return NextResponse.json(
        { error: 'Hari libur rutin tidak ditemukan' },
        { status: 404 }
      );
    }

    // HARAM untuk delete routine holiday - hanya bisa diedit lewat pengaturan
    if (existing.jenis === 'rutin') {
      return NextResponse.json(
        { error: 'Hari libur rutin tidak dapat dihapus. Silakan gunakan tombol Edit untuk mengubah konfigurasi hari.' },
        { status: 400 }
      );
    }

    const result = await deleteRoutineHoliday(id);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      message: 'Hari libur rutin berhasil dihapus',
    });
  } catch (error) {
    console.error('Error deleting routine holiday:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal menghapus hari libur rutin' },
      { status: 500 }
    );
  }
}