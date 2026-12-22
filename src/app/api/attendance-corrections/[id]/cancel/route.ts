import { NextRequest, NextResponse } from 'next/server';
import { ZodError } from 'zod';
import {
  cancelAttendanceCorrection,
  AttendanceCorrectionError,
} from '@/services/attendance-correction.service';
import { cancelAttendanceCorrectionSchema } from '@/validations/attendance.validation';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';

// PUT /api/attendance-corrections/[id]/cancel - Batalkan koreksi (admin only)
export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    // Authenticate user - admin only
    const authResult = await authenticate(request, ['admin']);
    if (!authResult.isAuthenticated) {
      return renderAuthError(authResult);
    }

    const user = authResult.user;
    if (!user) {
      return NextResponse.json({ error: 'Pengguna tidak ditemukan' }, { status: 404 });
    }

    const { id } = await context.params;
    const body = await request.json();
    const input = cancelAttendanceCorrectionSchema.parse(body);

    const result = await cancelAttendanceCorrection(id, user.id, input.alasanPembatalan);

    return NextResponse.json({
      message: 'Koreksi berhasil dibatalkan',
      data: result,
    });
  } catch (error) {
    console.error('Error cancelling attendance correction:', error);
    // Error service koreksi (dataSebelum kosong, koreksi lebih baru, dsb.)
    // memuat pesan yang siap ditampilkan admin.
    if (error instanceof AttendanceCorrectionError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    if (error instanceof ZodError || (error instanceof Error && error.message.toLowerCase().includes('validation'))) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    // Error biasa dari service (aturan pembatalan dilanggar) → 409 Conflict.
    if (error instanceof Error) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    return NextResponse.json({ error: 'Terjadi kesalahan pada server' }, { status: 500 });
  }
}
