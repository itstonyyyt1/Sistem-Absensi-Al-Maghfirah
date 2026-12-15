import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import {
  getLeaveRequestById,
  deleteLeaveRequest,
  updateLeaveRequestStatus,
  cancelLeaveRequestApproval
} from '@/services/leave.service';
import { updateLeaveRequestSchema, cancelLeaveRequestSchema } from '@/validations/leave.validation';

/**
 * GET /api/admin/leave-requests/[id]
 * Get a specific leave request by ID
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['admin', 'karyawan']);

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

    // If user is karyawan, only show their own requests
    if (authResult.user!.role === 'karyawan' && leaveRequest.employeeId !== authResult.user!.id) {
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
 * PUT /api/admin/leave-requests/[id]
 * Approve or reject a leave request
 */
export async function PUT(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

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

    const body = await request.json();
    const validatedInput = updateLeaveRequestSchema.parse(body);

    const leaveRequest = await updateLeaveRequestStatus(
      id,
      authResult.user!.id,
      validatedInput
    );

    return NextResponse.json({
      message: validatedInput.status === 'approved' 
        ? 'Pengajuan cuti berhasil disetujui' 
        : 'Pengajuan cuti berhasil ditolak',
      data: leaveRequest,
    });
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return NextResponse.json(
        { error: error.issues.map((e: any) => e.message).join(', ') },
        { status: 400 }
      );
    }
    console.error('Error updating leave request:', error);
    return NextResponse.json(
      { error: error.message || 'Gagal memperbarui pengajuan cuti' },
      { status: 400 }
    );
  }
}

/**
 * PATCH /api/admin/leave-requests/[id]
 * Cancel a previously approved leave request (Admin only)
 * Sets status to 'dibatalkan', restores cuti balance, writes audit log
 */
export async function PATCH(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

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

    const body = await request.json();
    const validatedInput = cancelLeaveRequestSchema.parse(body);

    const leaveRequest = await cancelLeaveRequestApproval(
      id,
      authResult.user!.id,
      validatedInput
    );

    return NextResponse.json({
      message: 'Pengajuan cuti berhasil dibatalkan',
      data: leaveRequest,
    });
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return NextResponse.json(
        { error: error.issues.map((e: any) => e.message).join(', ') },
        { status: 400 }
      );
    }
    console.error('Error cancelling leave request:', error);
    return NextResponse.json(
      { error: error.message || 'Gagal membatalkan pengajuan cuti' },
      { status: 400 }
    );
  }
}

/**
 * DELETE /api/admin/leave-requests/[id]
 * Delete (soft delete) a leave request
 */
export async function DELETE(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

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