import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { validatePositionSchema, gpsCoordinatesSchema } from '@/validations/gps.validation';
import {
  validateEmployeePosition,
  validatePositionAgainstAnyLocation,
  calculateDistance,
} from '@/services/gps.service';

/**
 * GET /api/gps/validate
 * Validate employee position against a specific GPS location
 * Query params: locationId or latitude&longitude
 * 
 * For karyawan to check if they're within the allowed radius
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['admin', 'karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const locationId = request.nextUrl.searchParams.get('locationId');
    const latitude = request.nextUrl.searchParams.get('latitude');
    const longitude = request.nextUrl.searchParams.get('longitude');
    const accuracy = request.nextUrl.searchParams.get('accuracy');

    // Validate that we have coordinates
    if (!latitude || !longitude) {
      return NextResponse.json(
        { error: 'Koordinat latitude dan longitude harus disediakan' },
        { status: 400 }
      );
    }

    const coordInput = {
      latitude: parseFloat(latitude),
      longitude: parseFloat(longitude),
      ...(accuracy && { accuracy: parseFloat(accuracy) }),
    };

    // Validate coordinates
    const validated = gpsCoordinatesSchema.safeParse(coordInput);
    if (!validated.success) {
      return NextResponse.json(
        { error: validated.error.issues[0]?.message || 'Koordinat tidak valid' },
        { status: 400 }
      );
    }

    let result;

    if (locationId) {
      // Validate against specific location
      result = await validateEmployeePosition(
        { latitude: validated.data.latitude, longitude: validated.data.longitude },
        locationId
      );
    } else {
      // Validate against any active location
      result = await validatePositionAgainstAnyLocation(validated.data);
    }

    if (!result) {
      return NextResponse.json(
        { error: 'Tidak ada lokasi GPS aktif yang ditemukan' },
        { status: 404 }
      );
    }

    return NextResponse.json(result);
  } catch (error) {
    console.error('Error validating position:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memvalidasi posisi' },
      { status: 400 }
    );
  }
}

/**
 * POST /api/gps/validate
 * Validate employee position with JSON body
 * Body: { latitude, longitude, locationId?, accuracy? }
 */
export async function POST(request: NextRequest) {
  const authResult = await authenticate(request, ['admin', 'karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const body = await request.json();
    const validated = validatePositionSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json(
        { error: validated.error.issues[0]?.message || 'Koordinat tidak valid' },
        { status: 400 }
      );
    }

    const locationId = validated.data.locationId;

    let result;
    if (locationId) {
      result = await validateEmployeePosition(validated.data, locationId);
    } else {
      result = await validatePositionAgainstAnyLocation(validated.data);
    }

    if (!result) {
      return NextResponse.json(
        { error: 'Tidak ada lokasi GPS aktif yang ditemukan' },
        { status: 404 }
      );
    }

    return NextResponse.json(result);
  } catch (error) {
    console.error('Error validating position:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memvalidasi posisi' },
      { status: 400 }
    );
  }
}
