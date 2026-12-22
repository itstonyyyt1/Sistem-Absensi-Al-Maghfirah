import { NextRequest, NextResponse } from 'next/server';
import {
  updateAttendanceCorrectionStatus,
  AttendanceCorrectionError,
} from '@/services/attendance-correction.service';
import { updateAttendanceCorrectionSchema } from '@/validations/attendance.validation';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';

// PUT /api/attendance-corrections/[id]/status - Update correction status (admin only)
export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    // Authenticate user
    const authResult = await authenticate(request, ['admin']);
    if (!authResult.isAuthenticated) {
      return renderAuthError(authResult);
    }

    const { id } = await context.params;

    // Parse body
    const body = await request.json();
    const input = updateAttendanceCorrectionSchema.parse(body);

    // Update correction
    const result = await updateAttendanceCorrectionStatus(id, authResult.user!.id, input);

    return NextResponse.json({
      message: input.status === 'approved' ? 'Koreksi berhasil disetujui' : 'Koreksi berhasil ditolak',
      data: result,
    });
  } catch (error) {
    // Error service koreksi (validasi waktu/tanggal) → teruskan status code
    // aslinya (400/409) + pesan, sama seperti route utama.
    if (error instanceof AttendanceCorrectionError) {
      const payload: Record<string, unknown> = { error: error.message };
      if (error.availableDates.length > 0) {
        payload.availableDates = error.availableDates;
      }
      return NextResponse.json(payload, { status: error.statusCode });
    }
    console.error('Error updating attendance correction:', error);
    if (error instanceof Error && error.message.includes('validation')) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Terjadi kesalahan pada server' }, { status: 500 });
  }
}