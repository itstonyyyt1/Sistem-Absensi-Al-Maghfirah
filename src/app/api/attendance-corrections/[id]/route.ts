import { NextRequest, NextResponse } from 'next/server';
import { getAttendanceCorrectionById } from '@/services/attendance-correction.service';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';

// GET /api/attendance-corrections/[id] - Get correction by ID (admin only)
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    // Authenticate user
    const authResult = await authenticate(request, ['admin']);
    if (!authResult.isAuthenticated) {
      return renderAuthError(authResult);
    }

    const { id } = await context.params;

    // Get correction
    const result = await getAttendanceCorrectionById(id);
    if (!result) {
      return NextResponse.json({ error: 'Permintaan koreksi tidak ditemukan' }, { status: 404 });
    }

    return NextResponse.json({ data: result });
  } catch (error) {
    console.error('Error fetching attendance correction:', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Terjadi kesalahan pada server' }, { status: 500 });
  }
}