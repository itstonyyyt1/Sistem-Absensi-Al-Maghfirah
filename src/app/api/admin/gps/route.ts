import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { createGpsLocationSchema, updateGpsLocationSchema, validatePositionSchema } from '@/validations/gps.validation';
import {
  getAllGpsLocations,
  createGpsLocation as createGpsLocationService,
} from '@/services/gps.service';
import {
  getGpsLocationById,
  updateGpsLocation as updateGpsLocationService,
  deleteGpsLocation as deleteGpsLocationService,
  validateEmployeePosition,
} from '@/services/gps.service';

/**
 * GET /api/admin/gps
 * Get list of all GPS locations (admin only)
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const locations = await getAllGpsLocations();
    return NextResponse.json({ data: locations });
  } catch (error) {
    console.error('Error fetching GPS locations:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil daftar lokasi GPS' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/admin/gps
 * Create new GPS location
 */
export async function POST(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const body = await request.json();
    const validated = createGpsLocationSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json(
        { 
          error: validated.error.issues[0]?.message || 'Data tidak valid',
          issues: validated.error.issues,
        },
        { status: 400 }
      );
    }

    const location = await createGpsLocationService(validated.data);
    return NextResponse.json(location, { status: 201 });
  } catch (error) {
    console.error('Error creating GPS location:', error);
    // P2002 = violation constraint unik (race condition antar dua request).
    // Tampilkan pesan ramah, jangan membocorkan detail internal Prisma.
    if (
      typeof error === 'object' &&
      error !== null &&
      (error as { code?: string }).code === 'P2002'
    ) {
      return NextResponse.json(
        { error: 'Lokasi dengan nama tersebut sudah ada. Gunakan nama lain.' },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal membuat lokasi GPS' },
      { status: 400 }
    );
  }
}
