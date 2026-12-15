import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import {
  getPerjalananDinasById,
  updatePerjalananDinasStatus,
  updatePerjalananDinasSchema,
  cancelPerjalananDinasApproval,
  cancelPerjalananDinasSchema,
} from '@/services/perjalanan-dinas.service';

/**
 * GET /api/admin/perjalanan-dinas/[id]
 * Get a specific travel request by ID
 */
export async function GET(request: NextRequest) {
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

    const travelRequest = await getPerjalananDinasById(id);

    if (!travelRequest) {
      return NextResponse.json(
        { error: 'Pengajuan perjalanan dinas tidak ditemukan' },
        { status: 404 }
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
 * PUT /api/admin/perjalanan-dinas/[id]
 * Approve or reject a travel request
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
    const validatedInput = updatePerjalananDinasSchema.parse(body);

    const travelRequest = await updatePerjalananDinasStatus(
      id,
      authResult.user!.id,
      validatedInput
    );

    return NextResponse.json({
      message: validatedInput.status === 'disetujui'
        ? 'Pengajuan perjalanan dinas berhasil disetujui'
        : 'Pengajuan perjalanan dinas berhasil ditolak',
      data: travelRequest,
    });
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return NextResponse.json(
        { error: (error.errors ?? []).map((e: any) => e.message).join(', ') },
        { status: 400 }
      );
    }
    console.error('Error updating travel request:', error);
    return NextResponse.json(
      { error: error?.message || 'Gagal memperbarui pengajuan perjalanan dinas' },
      { status: 400 }
    );
  }
}

/**
 * PATCH /api/admin/perjalanan-dinas/[id]
 * Cancel a previously approved travel request (Admin only)
 * Sets status to 'dibatalkan', writes audit log, removes attendance exemption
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
    const validatedInput = cancelPerjalananDinasSchema.parse(body);

    const travelRequest = await cancelPerjalananDinasApproval(
      id,
      authResult.user!.id,
      validatedInput
    );

    return NextResponse.json({
      message: 'Pengajuan perjalanan dinas berhasil dibatalkan',
      data: travelRequest,
    });
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return NextResponse.json(
        { error: (error.errors ?? []).map((e: any) => e.message).join(', ') },
        { status: 400 }
      );
    }
    console.error('Error cancelling travel request:', error);
    return NextResponse.json(
      { error: error.message || 'Gagal membatalkan pengajuan perjalanan dinas' },
      { status: 400 }
    );
  }
}
