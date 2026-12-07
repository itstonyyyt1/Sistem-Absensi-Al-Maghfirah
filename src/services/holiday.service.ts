import { getDb } from '@/lib/db';
import { getJakartaDayBounds } from '@/lib/utils';
import {
  CreateHolidayInput,
  UpdateHolidayInput,
  HolidayJenis
} from '@/validations/holiday.validation';

export type { HolidayJenis, CreateHolidayInput, UpdateHolidayInput };

/**
 * Get all holidays with pagination and filtering
 */
export async function getAllHolidays(
  page: number = 1,
  limit: number = 10,
  jenis?: HolidayJenis,
  year?: string
) {
  const db = getDb();
  const skip = (page - 1) * limit;
  
  const where: any = {
    deletedAt: null,
  };

  if (jenis) {
    where.jenis = jenis;
  }

  // Filter berdasarkan tahun (hari libur yang rentang tanggalnya menyentuh tahun tsb).
  // Batas disimpan sebagai tengah malam UTC, jadi pakai UTC-midnight secara eksplisit.
  if (year) {
    const yearNum = Number(year);
    const startDate = new Date(Date.UTC(yearNum, 0, 1));
    const endDate = new Date(Date.UTC(yearNum + 1, 0, 1)); // 1 Jan tahun berikutnya
    where.OR = [
      {
        tanggalMulai: { gte: startDate, lt: endDate },
      },
      {
        tanggalSelesai: { gte: startDate, lt: endDate },
      },
      {
        tanggalMulai: { lt: startDate },
        tanggalSelesai: { gte: endDate },
      },
    ];
  }

  // Saat difilter (jenis/tahun) tampilkan semua hasil tanpa paginasi agar admin
  // bisa melihat seluruh hari libur pada filter yang dipilih.
  const isFiltered = Boolean(jenis || year);

  const [holidays, total] = await Promise.all([
    db.holidays.findMany({
      skip: isFiltered ? undefined : skip,
      take: isFiltered ? 200 : limit,
      where,
      orderBy: {
        tanggalMulai: 'asc',
      },
    }),
    db.holidays.count({
      where,
    }),
  ]);

  return {
    data: holidays,
    total,
    page,
    totalPages: Math.ceil(total / (isFiltered ? 200 : limit)),
  };
}

/**
 * Check if a date is a specific (national / Yayasan-special) holiday.
 *
 * Holiday bounds are stored as UTC-midnight instants of their calendar days,
 * while the "today" we query with is the 17:00-UTC start of the Jakarta day.
 * A plain inclusive window (tanggalMulai <= X <= tanggalSelesai) would MISS a
 * single-day holiday on its own day (its 00:00 UTC is 7h ahead of the query
 * point), so we test overlap with the Jakarta day containing `date`:
 *   holiday covers day D  <=>  tanggalMulai < dayEndExclusive
 *                               AND tanggalSelesai >= dayStart
 */
export async function isHoliday(date: Date): Promise<{ isHoliday: boolean; holiday?: any }> {
  const db = getDb();
  const { dayStart, dayEndExclusive } = getJakartaDayBounds(date);

  const holiday = await db.holidays.findFirst({
    where: {
      deletedAt: null,
      // Exclude routine holidays: they are recurring weekday patterns,
      // not a specific date range (their saved range spans 1970-2100
      // and would otherwise match every date).
      jenis: { not: 'rutin' },
      OR: [
        {
          tanggalMulai: { lt: dayEndExclusive },
          tanggalSelesai: { gte: dayStart },
        },
      ],
    },
  });

  return {
    isHoliday: !!holiday,
    holiday,
  };
}

/**
 * Get holiday statistics
 */
export async function getHolidayStats() {
  const db = getDb();
  const [total, nasional, khusus, rutin, collectiveLeave] = await Promise.all([
    db.holidays.count({ where: { deletedAt: null } }),
    db.holidays.count({ where: { jenis: 'nasional', deletedAt: null } }),
    db.holidays.count({ where: { jenis: 'khusus', deletedAt: null } }),
    db.holidays.count({ where: { jenis: 'rutin', deletedAt: null } }),
    db.holidays.count({ where: { jenis: 'collective_leave', deletedAt: null } }),
  ]);

  return {
    total,
    nasional,
    khusus,
    rutin,
    collectiveLeave,
  };
}

/**
 * Get holiday by ID
 */
export async function getHolidayById(id: string) {
  const db = getDb();
  return await db.holidays.findUnique({
    where: { id },
  });
}

/**
 * Check for duplicate date overlap
 *
 * Hari libur "rutin" (mis. Sabtu & Minggu) adalah pola berulang mingguan,
 * bukan rentang tanggal yang benar-benar terpakai. Karena itu hari libur rutin
 * TIDAK ikut dihitung sebagai bentrok agar tidak memblokir pembuatan hari libur
 * nasional/khusus pada tanggal apa pun.
 */
export async function checkHolidayOverlap(
  tanggalMulai: Date,
  tanggalSelesai: Date,
  excludeId?: string
) {
  const db = getDb();
  const overlapping = await db.holidays.findMany({
    where: {
      deletedAt: null,
      jenis: { not: 'rutin' },
      id: excludeId ? { not: excludeId } : undefined,
      OR: [
        {
          tanggalMulai: { gte: tanggalMulai, lte: tanggalSelesai },
        },
        {
          tanggalSelesai: { gte: tanggalMulai, lte: tanggalSelesai },
        },
        {
          tanggalMulai: { lte: tanggalMulai },
          tanggalSelesai: { gte: tanggalSelesai },
        },
      ],
    },
  });

  return overlapping;
}

/**
 * Create new holiday
 */
export async function createHoliday(input: CreateHolidayInput) {
  const db = getDb();
  // Hari libur rutin adalah pola berulang (Sabtu & Minggu), tidak perlu dicek bentrok tanggal.
  if (input.jenis !== 'rutin') {
    // Check for overlapping holidays
    const overlapping = await checkHolidayOverlap(input.tanggalMulai, input.tanggalSelesai);
    if (overlapping.length > 0) {
      throw new Error(`Tanggal bertabrakan dengan hari libur: ${overlapping.map(h => h.nama).join(', ')}`);
    }
  }

  // Check for duplicate nama
  const existingName = await db.holidays.findFirst({
    where: {
      nama: input.nama,
      deletedAt: null,
    },
  });

  if (existingName) {
    throw new Error('Nama hari libur sudah ada');
  }

  // Serialize namaHari array back to JSON string for database storage
  const dataForDb = {
    ...input,
    namaHari: input.namaHari ? JSON.stringify(input.namaHari) : undefined,
  };

  return await db.holidays.create({
    data: dataForDb,
  });
}

/**
 * Update holiday
 */
export async function updateHoliday(id: string, input: UpdateHolidayInput) {
  const db = getDb();
  const existing = await db.holidays.findUnique({ where: { id } });

  if (!existing) {
    throw new Error('Hari libur tidak ditemukan');
  }

  // Check for overlapping holidays if dates are provided
  // Hari libur rutin tidak dicek bentrok tanggalnya karena merupakan pola berulang
  if ((input.tanggalMulai && input.tanggalSelesai) && input.jenis !== 'rutin') {
    const overlapping = await checkHolidayOverlap(
      input.tanggalMulai,
      input.tanggalSelesai,
      id
    );
    if (overlapping.length > 0) {
      throw new Error(`Tanggal bertabrakan dengan hari libur: ${overlapping.map(h => h.nama).join(', ')}`);
    }
  }

  // Serialize namaHari array back to JSON string for database storage
  const dataForDb = {
    ...input,
    namaHari: input.namaHari ? JSON.stringify(input.namaHari) : undefined,
  };

  return await db.holidays.update({
    where: { id },
    data: dataForDb,
  });
}

/**
 * Delete holiday permanently (hard delete)
 */
export async function deleteHoliday(id: string) {
  const db = getDb();
  const existing = await db.holidays.findUnique({ where: { id } });

  if (!existing) {
    throw new Error('Hari libur tidak ditemukan');
  }

  return await db.holidays.delete({
    where: { id },
  });
}

/**
 * Get holidays by type
 */
export async function getHolidaysByType(jenis: HolidayJenis) {
  const db = getDb();
  return await db.holidays.findMany({
    where: {
      jenis,
      deletedAt: null,
    },
    orderBy: {
      tanggalMulai: 'asc',
    },
  });
}

/**
 * Get holidays by type with date range filter
 */
export async function getHolidaysByTypeAndYear(jenis: HolidayJenis, year: string) {
  const db = getDb();
  const yearNum = Number(year);
  // Batas tahun eksplisit UTC (konsisten dengan seluruh kode yang sudah
  // timezone-aware; tidak bergantung zona waktu lokal server).
  const startDate = new Date(Date.UTC(yearNum, 0, 1));
  const endDate = new Date(Date.UTC(yearNum, 11, 31, 23, 59, 59, 999));

  return await db.holidays.findMany({
    where: {
      jenis,
      deletedAt: null,
      OR: [
        {
          tanggalMulai: { gte: startDate, lte: endDate },
        },
        {
          tanggalSelesai: { gte: startDate, lte: endDate },
        },
        {
          tanggalMulai: { lte: startDate },
          tanggalSelesai: { gte: endDate },
        },
      ],
    },
    orderBy: {
      tanggalMulai: 'asc',
    },
  });
}

/**
 * Get holidays within year
 */
export async function getHolidaysByYear(year: string) {
  const db = getDb();
  const yearNum = Number(year);
  // Batas tahun eksplisit UTC (konsisten dengan seluruh kode yang sudah
  // timezone-aware; tidak bergantung zona waktu lokal server).
  const startDate = new Date(Date.UTC(yearNum, 0, 1));
  const endDate = new Date(Date.UTC(yearNum, 11, 31, 23, 59, 59, 999));

  return await db.holidays.findMany({
    where: {
      deletedAt: null,
      OR: [
        {
          tanggalMulai: { gte: startDate, lte: endDate },
        },
        {
          tanggalSelesai: { gte: startDate, lte: endDate },
        },
        {
          tanggalMulai: { lte: startDate },
          tanggalSelesai: { gte: endDate },
        },
      ],
    },
    orderBy: {
      tanggalMulai: 'asc',
    },
  });
}
