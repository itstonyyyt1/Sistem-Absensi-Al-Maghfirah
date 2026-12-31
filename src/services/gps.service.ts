import { getDb } from '@/lib/db';
import { 
  CreateGpsLocationInput, 
  UpdateGpsLocationInput,
  ValidatePositionInput,
  GpsCoordinatesInput,
} from '@/validations/gps.validation';
import { randomUUID } from 'crypto';

/**
 * Haversine formula to calculate distance between two GPS coordinates
 * Returns distance in meters
 */
export function calculateDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000; // Earth's radius in meters
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  
  const a = 
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const distance = R * c;
  
  return distance;
}

/**
 * Validate coordinates format and range
 * Returns true if valid, throws error if invalid
 */
export function validateCoordinates(
  latitude: number,
  longitude: number
): boolean {
  if (latitude < -90 || latitude > 90) {
    throw new Error('Latitude harus antara -90 dan 90');
  }
  if (longitude < -180 || longitude > 180) {
    throw new Error('Longitude harus antara -180 dan 180');
  }
  return true;
}

/**
 * Get all GPS locations (admin)
 */
export async function getAllGpsLocations() {
  const db = getDb();
  return await db.gps_locations.findMany({
    where: {
      deletedAt: null,
    },
    orderBy: {
      createdAt: 'desc',
    },
  });
}

/**
 * Get active GPS locations for karyawan
 */
export async function getActiveGpsLocations() {
  const db = getDb();
  return await db.gps_locations.findMany({
    where: {
      isActive: true,
      deletedAt: null,
    },
    orderBy: {
      createdAt: 'desc',
    },
  });
}

/**
 * Get GPS location by ID
 */
export async function getGpsLocationById(id: string) {
  const db = getDb();
  return await db.gps_locations.findUnique({
    where: { id },
  });
}

/**
 * Create new GPS location
 */
export async function createGpsLocation(input: CreateGpsLocationInput) {
  const db = getDb();
  // Cek duplikat nama. Catatan: constraint unik di DB ("gps_locations_nama_key")
  // mencakup BARIS YANG DIHAPUS SOFT (deletedAt != null) juga, jadi pencarian
  // duplikat TIDAK boleh memfilter deletedAt: null — kalau memfilter, baris
  // yang dihapus (soft-deleted) akan lolos dan membuat gagal dengan P2002
  // (Unique constraint failed on the fields: `nama`).
  const existing = await db.gps_locations.findFirst({
    where: {
      nama: input.nama,
    },
  });

  if (existing) {
    if (existing.deletedAt) {
      // Nama ini masih "terpendam" di baris soft-deleted yang tidak bisa
      // dihapus permanen karena masih dirujuk catatan absensi.
      throw new Error(
        `Nama "${input.nama}" masih tercatat dari lokasi yang pernah dihapus. Gunakan nama lain.`
      );
    }
    throw new Error(`Lokasi dengan nama "${input.nama}" sudah ada`);
  }

  // Validate coordinates
  validateCoordinates(input.latitude, input.longitude);

  return await db.gps_locations.create({
    data: {
      id: randomUUID(),
      nama: input.nama,
      latitude: input.latitude,
      longitude: input.longitude,
      radius: input.radius ?? 100,
      isActive: input.isActive ?? true,
      updatedAt: new Date(),
    },
  });
}

/**
 * Update GPS location
 */
export async function updateGpsLocation(
  id: string,
  input: UpdateGpsLocationInput
) {
  const db = getDb();
  const existing = await db.gps_locations.findUnique({
    where: { id },
  });

  if (!existing) {
    throw new Error('Lokasi GPS tidak ditemukan');
  }

  // Cek duplikat nama (tanpa filter deletedAt, karena constraint unik DB
  // juga berlaku untuk baris soft-deleted — lihat createGpsLocation)
  if (input.nama && input.nama !== existing.nama) {
    const duplicate = await db.gps_locations.findFirst({
      where: {
        nama: input.nama,
        id: { not: id },
      },
    });

    if (duplicate) {
      if (duplicate.deletedAt) {
        throw new Error(
          `Nama "${input.nama}" masih tercatat dari lokasi yang pernah dihapus. Gunakan nama lain.`
        );
      }
      throw new Error(`Lokasi dengan nama "${input.nama}" sudah ada`);
    }
  }

  // Validate coordinates if being changed
  if (input.latitude !== undefined || input.longitude !== undefined) {
    const lat = input.latitude ?? existing.latitude;
    const lon = input.longitude ?? existing.longitude;
    validateCoordinates(lat, lon);
  }

  return await db.gps_locations.update({
    where: { id },
    data: input,
  });
}

/**
 * Delete GPS location (hard delete)
 *
 * Catatan: foreign key attendances.gpsLocationId memakai ON DELETE SET NULL,
 * jadi catatan absensi masa lalu tetap tersimpan dengan referensi lokasinya
 * dinolkan. Baris lokasi sendiri benar-benar dihapus sehingga nama lokasinya
 * bisa dipakai kembali.
 */
export async function deleteGpsLocation(id: string) {
  const db = getDb();
  const existing = await db.gps_locations.findUnique({
    where: { id },
  });

  if (!existing) {
    throw new Error('Lokasi GPS tidak ditemukan');
  }

  return await db.gps_locations.delete({
    where: { id },
  });
}

/**
 * Validate employee position against GPS location
 * Returns validation result with distance and status
 */
export async function validateEmployeePosition(
  input: ValidatePositionInput,
  locationId: string
): Promise<{
  isValid: boolean;
  distance: number;
  radius: number;
  location: { id: string; nama: string; latitude: number; longitude: number };
  accuracy?: number;
}> {
  const db = getDb();
  const location = await db.gps_locations.findUnique({
    where: { 
      id: locationId,
      isActive: true,
      deletedAt: null,
    },
  });

  if (!location) {
    throw new Error('Lokasi tidak ditemukan atau tidak aktif');
  }

  // Validate coordinates from employee
  validateCoordinates(input.latitude, input.longitude);

  // Calculate distance using Haversine formula
  const distance = calculateDistance(
    input.latitude,
    input.longitude,
    location.latitude,
    location.longitude
  );

  // Check if within radius
  const isValid = distance <= location.radius;

  return {
    isValid,
    distance,
    radius: location.radius,
    location: {
      id: location.id,
      nama: location.nama,
      latitude: location.latitude,
      longitude: location.longitude,
    },
  };
}

/**
 * Validate position against any active GPS location
 * Validates employee position against ALL active locations:
 * - accepted when inside at least one official radius (no tolerance beyond
 *   the stored radii); when several locations match, the nearest one is
 *   returned deterministically (ties broken by location id)
 * - rejected (isValid: false) when outside every radius; the nearest
 *   location is then returned purely as a diagnostic
 * Returns null when no active location exists.
 */
export async function validatePositionAgainstAnyLocation(
  input: ValidatePositionInput & { accuracy?: number }
): Promise<{
  isValid: boolean;
  distance: number;
  radius: number;
  location: { id: string; nama: string; latitude: number; longitude: number };
  accuracy?: number;
} | null> {
  const db = getDb();
  const activeLocations = await db.gps_locations.findMany({
    where: {
      isActive: true,
      deletedAt: null,
    },
  });

  if (activeLocations.length === 0) {
    return null;
  }

  // Check ALL active locations and collect every location whose radius
  // contains the position. When more than one location matches, return the
  // NEAREST one (deterministic tie-break by location id) so the outcome
  // never depends on database row order.
  let best: { location: (typeof activeLocations)[number]; distance: number } | null = null;
  for (const location of activeLocations) {
    const distance = calculateDistance(
      input.latitude,
      input.longitude,
      location.latitude,
      location.longitude
    );

    if (distance <= location.radius) {
      if (
        !best ||
        distance < best.distance ||
        (distance === best.distance && location.id < best.location.id)
      ) {
        best = { location, distance };
      }
    }
  }

  if (best) {
    return {
      isValid: true,
      distance: best.distance,
      radius: best.location.radius,
      location: {
        id: best.location.id,
        nama: best.location.nama,
        latitude: best.location.latitude,
        longitude: best.location.longitude,
      },
      accuracy: input.accuracy,
    };
  }

  // No valid location found within radius
  // Return the nearest location with isValid: false for display purposes
  // (diagnostic only — a position outside every radius is NEVER valid)
  let nearest: { id: string; nama: string; latitude: number; longitude: number; radius: number; distance: number } | null = null;

  for (const loc of activeLocations) {
    const distance = calculateDistance(
      input.latitude,
      input.longitude,
      loc.latitude,
      loc.longitude
    );

    if (
      !nearest ||
      distance < nearest.distance ||
      (distance === nearest.distance && loc.id < nearest.id)
    ) {
      nearest = {
        id: loc.id,
        nama: loc.nama,
        latitude: loc.latitude,
        longitude: loc.longitude,
        radius: loc.radius,
        distance,
      };
    }
  }

  if (nearest) {
    return {
      isValid: false,
      distance: nearest.distance,
      radius: nearest.radius,
      location: {
        id: nearest.id,
        nama: nearest.nama,
        latitude: nearest.latitude,
        longitude: nearest.longitude,
      },
      accuracy: input.accuracy,
    };
  }

  return null;
}

/**
 * Get GPS coordinates of a location by ID
 */
export async function getGpsCoordinates(id: string) {
  const db = getDb();
  const location = await db.gps_locations.findUnique({
    where: { 
      id,
      deletedAt: null,
    },
  });

  if (!location) {
    return null;
  }

  return {
    latitude: location.latitude,
    longitude: location.longitude,
    radius: location.radius,
    isActive: location.isActive,
  };
}

/**
 * Get nearest GPS location for employee position
 */
export async function findNearestLocation(
  latitude: number,
  longitude: number
): Promise<{
  location: { id: string; nama: string; latitude: number; longitude: number; radius: number };
  distance: number;
} | null> {
  const db = getDb();
  const activeLocations = await db.gps_locations.findMany({
    where: {
      isActive: true,
      deletedAt: null,
    },
  });

  if (activeLocations.length === 0) {
    return null;
  }

  let nearest: { id: string; nama: string; latitude: number; longitude: number; radius: number; distance: number } | null = null;

  for (const loc of activeLocations) {
    const distance = calculateDistance(
      latitude,
      longitude,
      loc.latitude,
      loc.longitude
    );

    if (
      !nearest ||
      distance < nearest.distance ||
      (distance === nearest.distance && loc.id < nearest.id)
    ) {
      nearest = {
        id: loc.id,
        nama: loc.nama,
        latitude: loc.latitude,
        longitude: loc.longitude,
        radius: loc.radius,
        distance,
      };
    }
  }

  return nearest ? {
    location: {
      id: nearest.id,
      nama: nearest.nama,
      latitude: nearest.latitude,
      longitude: nearest.longitude,
      radius: nearest.radius,
    },
    distance: nearest.distance,
  } : null;
}
