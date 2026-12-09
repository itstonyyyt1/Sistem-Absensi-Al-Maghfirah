import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import {
  updateGpsLocationSchema,
  validatePositionSchema,
} from '@/validations/gps.validation';
import {
  getGpsLocationById,
  updateGpsLocation as updateGpsLocationService,
  deleteGpsLocation as deleteGpsLocationService,
  validateEmployeePosition,
} from '@/services/gps.service';

/**
 * GET /api/admin/gps/[id]
 * Get GPS location by ID
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const location = await getGpsLocationById(id);
    
    if (!location) {
      return NextResponse.json(
        { error: 'Lokasi GPS tidak ditemukan' },
        { status: 404 }
      );
    }

    return NextResponse.json(location);
  } catch (error) {
    console.error('Error fetching GPS location:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil lokasi GPS' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/admin/gps/[id]
 * Update GPS location
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const body = await request.json();
    const validated = updateGpsLocationSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json(
        { 
          error: validated.error.issues[0]?.message || 'Data tidak valid',
          issues: validated.error.issues,
        },
        { status: 400 }
      );
    }

    const location = await updateGpsLocationService(id, validated.data);
    return NextResponse.json(location);
  } catch (error) {
    console.error('Error updating GPS location:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memperbarui lokasi GPS' },
      { status: 400 }
    );
  }
}

/**
 * DELETE /api/admin/gps/[id]
 * Delete GPS location
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    if (!id) {
      return NextResponse.json(
        { error: 'ID tidak valid' },
        { status: 400 }
      );
    }

    const location = await deleteGpsLocationService(id);
    return NextResponse.json({ message: 'Lokasi GPS berhasil dihapus', data: location });
  } catch (error) {
    console.error('Error deleting GPS location:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal menghapus lokasi GPS' },
      { status: 400 }
    );
  }
}
