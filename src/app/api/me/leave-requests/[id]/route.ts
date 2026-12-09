import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { getLeaveRequestById, deleteLeaveRequest } from '@/services/leave.service';

/**
 * GET /api/me/leave-requests/[id]
 * Get a specific employee's own leave request by ID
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

    const leaveRequest = await getLeaveRequestById(id);

    if (!leaveRequest) {
      return NextResponse.json(
        { error: 'Pengajuan cuti tidak ditemukan' },
        { status: 404 }
      );
    }

    // Only show own requests
    if (leaveRequest.employeeId !== authResult.user!.id) {
      return NextResponse.json(
        { error: 'Anda tidak memiliki akses ke pengajuan ini' },
        { status: 403 }
      );
    }

    return NextResponse.json({
      data: leaveRequest,
    });
  } catch (error) {
    console.error('Error fetching leave request:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil data pengajuan cuti' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/me/leave-requests/[id]
 * Delete (soft delete) own leave request (only pending)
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

    await deleteLeaveRequest(id, authResult.user!.id);

    return NextResponse.json({
      message: 'Pengajuan cuti berhasil dihapus',
    });
  } catch (error: any) {
    console.error('Error deleting leave request:', error);
    return NextResponse.json(
      { error: error.message || 'Gagal menghapus pengajuan cuti' },
      { status: 400 }
    );
  }
}