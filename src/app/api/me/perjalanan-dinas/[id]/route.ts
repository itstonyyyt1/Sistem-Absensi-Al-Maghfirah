import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import {
  getPerjalananDinasById,
  deletePerjalananDinas,
} from '@/services/perjalanan-dinas.service';

/**
 * GET /api/me/perjalanan-dinas/[id]
 * Get a specific employee's own travel request by ID
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const id = request.nextUrl.pathname.split('/').pop();

    if (!id) {
      return NextResponse.json(
        { error: 'ID pengajuan tidak ditemukan' },
        { status: 400 }
      );
    }

    const travelRequest = await getPerjalananDinasById(id);

    if (!travelRequest) {
      return NextResponse.json(
        { error: 'Pengajuan perjalanan dinas tidak ditemukan' },
        { status: 404 }
      );
    }

    // Only show own requests
    if (travelRequest.employeeId !== authResult.user!.id) {
      return NextResponse.json(
        { error: 'Anda tidak memiliki akses ke pengajuan ini' },
        { status: 403 }
      );
    }

    return NextResponse.json({ data: travelRequest });
  } catch (error) {
    console.error('Error fetching travel request:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil data pengajuan perjalanan dinas' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/me/perjalanan-dinas/[id]
 * Delete (soft delete) own travel request (only pending)
 */
export async function DELETE(request: NextRequest) {
  const authResult = await authenticate(request, ['karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const id = request.nextUrl.pathname.split('/').pop();

    if (!id) {
      return NextResponse.json(
        { error: 'ID pengajuan tidak ditemukan' },
        { status: 400 }
      );
    }

    await deletePerjalananDinas(id, authResult.user!.id);

    return NextResponse.json({
      message: 'Pengajuan perjalanan dinas berhasil dihapus',
    });
  } catch (error: any) {
    console.error('Error deleting travel request:', error);
    return NextResponse.json(
      { error: error?.message || 'Gagal menghapus pengajuan perjalanan dinas' },
      { status: 400 }
    );
  }
}
