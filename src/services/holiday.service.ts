import { getDb } from '@/lib/db';
import { Prisma } from '@prisma/client';
import { getJakartaDayBounds } from '@/lib/utils';
import {
  CreateHolidayInput,
  UpdateHolidayInput,
  HolidayJenis
} from '@/validations/holiday.validation';

export type { HolidayJenis, CreateHolidayInput, UpdateHolidayInput };

/**
 * Jumlah percobaan maksimum untuk transaksi serializable (CREATE/UPDATE/DELETE
 * hari libur + audit log). Retry hanya untuk konflik serialisasi Prisma
 * (P2034/P2021), bukan tanpa batas; bila percobaan habis, error terakhir
 * dilempar ulang apa adanya sehingga tidak ada yang diklaim sukses padahal
 * transaksinya gagal.
 */
export const HOLIDAY_TX_MAX_ATTEMPTS = 3;

/**
 * Duck-type pada error Prisma (test-friendly: mock error biasa dengan
 * properti `.code` juga dikenali). P2034 = serialization failure
 * (PostgreSQL), P2021 = transaction protocol error.
 */
export function isRetryableTxError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const code = (err as { code?: unknown }).code;
  return code === 'P2034' || code === 'P2021';
}

/**
 * Jalankan `fn` (sebuah `db.$transaction(cb, { isolationLevel: 'Serializable' })`)
 * dengan retry terbatas: bila transaksi gagal karena konflik serialisasi
 * (P2034/P2021), coba lagi hingga HOLIDAY_TX_MAX_ATTEMPTS kali. Error bisnis
 * (mis. "Tanggal bertabrakan dengan hari libur" atau "Nama hari libur sudah
 * ada") TIDAK di-retry — dilempar langsung agar tidak ada duplikasi side
 * effect dan agar pesan error tetap konsisten dengan pola API saat ini.
 */
export async function withSerializableRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= HOLIDAY_TX_MAX_ATTEMPTS; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      // Hanya retry bila ini kegagalan transaksi serialisasi dan masih ada
      // sisa percobaan; selain itu lempar ulang apa adanya.
      if (!isRetryableTxError(err) || attempt >= HOLIDAY_TX_MAX_ATTEMPTS) {
        throw err;
      }
    }
  }
  // Unreachable: loop selalu berakhir via return atau throw.
  throw lastError;
}

/**
 * Create admin activity log entry (pattern from leave.service.ts / attendance-correction.service.ts)
 */
export async function createAdminActivityLog(
  adminId: string,
  actionType: string,
  entityId: string,
  entityType: string,
  action: string,
  reason?: string,
  notes?: string,
  metadata?: Record<string, any>,
  client?: any
) {
  const db = client ?? getDb();
  await db.admin_activity_logs.create({
    data: {
      adminId,
      actionType,
      entityId,
      entityType,
      action,
      reason,
      notes,
      metadata: metadata ? JSON.stringify(metadata) : null,
    },
  });
}

/**
 * Check how many attendance records fall within a holiday's date range.
 * Used for safe-delete impact assessment and audit metadata.
 */
export async function checkHolidayAttendanceImpact(
  holidayId: string,
  customRange?: { tanggalMulai: Date; tanggalSelesai: Date },
  client?: any
) {
  // `client` (opsional) memungkinkan perhitungan impact berjalan DI DALAM
  // transaksi soft delete, sehingga metadata audit selalu konsisten dengan
  // state data saat mutasi — tanpa mengubah perilaku baca audit yang
  // memang sengaja membaca baris apa pun (termasuk soft-deleted).
  const db = client ?? getDb();
  const holiday = await db.holidays.findUnique({ where: { id: holidayId } });

  if (!holiday) {
    return { count: 0, details: [] };
  }

  const start = customRange?.tanggalMulai ?? holiday.tanggalMulai;
  const end = customRange?.tanggalSelesai ?? holiday.tanggalSelesai;

  // Find attendances where the tanggal (attendance day) falls within the holiday range.
  // Holiday bounds are UTC-midnight instants; use the same day-overlap logic as
  // isHoliday() so a day covered by the holiday counts even when stored midday.
  const attendances = await db.attendances.findMany({
    where: {
      deletedAt: null,
      tanggal: {
        gte: start,
        lte: new Date(end.getTime() + 86_399_999),
      },
    },
    select: {
      id: true,
      employeeId: true,
      tanggal: true,
      status: true,
      employees: {
        select: { name: true, nip: true },
      },
    },
  });

  return {
    count: attendances.length,
    details: attendances.map(a => ({
      id: a.id,
      userName: a.employees?.name,
      userNip: a.employees?.nip,
      tanggal: a.tanggal,
      status: a.status,
    })),
  };
}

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
  // Hanya baris aktif: data soft-deleted tidak boleh dikembalikan sebagai
  // data aktif oleh endpoint GET/PUT/DELETE.
  return await db.holidays.findUnique({
    where: { id, deletedAt: null },
  });
}

/**
 * Check for duplicate date overlap
 *
 * Hari libur "rutin" (mis. Sabtu & Minggu) adalah pola berulang mingguan,
 * bukan rentang tanggal yang benar-benar terpakai. Karena itu hari libur rutin
 * TIDAK ikut dihitung sebagai bentrok agar tidak memblokir pembuatan hari libur
 * nasional/khusus pada tanggal apa pun.
 *
 * Overlap logic: two date ranges [A_start, A_end] and [B_start, B_end] overlap iff
 * A_start <= B_end AND B_start <= A_end
 * This is equivalent to the 3-branch OR but simpler and less error-prone.
 */
export async function checkHolidayOverlap(
  tanggalMulai: Date,
  tanggalSelesai: Date,
  excludeId?: string,
  client?: any
) {
  const db = client ?? getDb();

  // Use the standard interval overlap formula:
  // Range [start1, end1] overlaps [start2, end2] iff start1 <= end2 AND start2 <= end1
  // This is more robust than the 3-branch OR and avoids edge cases.
  const overlapping = await db.holidays.findMany({
    where: {
      deletedAt: null,
      jenis: { not: 'rutin' },
      id: excludeId ? { not: excludeId } : undefined,
      // Standard interval overlap: existing.tanggalMulai <= new.tanggalSelesai
      // AND new.tanggalMulai <= existing.tanggalSelesai
      tanggalMulai: { lte: tanggalSelesai },
      tanggalSelesai: { gte: tanggalMulai },
    },
  });

  return overlapping;
}

/**
 * Create new holiday
 */
export async function createHoliday(input: CreateHolidayInput, client?: any) {
  const db = client ?? getDb();
  // Hari libur rutin adalah pola berulang (Sabtu & Minggu), tidak perlu dicek bentrok tanggal.
  if (input.jenis !== 'rutin') {
    // Check for overlapping holidays
    const overlapping = await checkHolidayOverlap(input.tanggalMulai, input.tanggalSelesai, undefined, db);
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
 * Create new holiday + audit log CREATE dalam satu transaksi Serializable.
 * Bila penulisan audit log gagal, pembuatan hari libur ikut di-rollback.
 * Bila transaksi membatalkan diri karena konflik serialisasi (P2034/P2021),
 * seluruhnya (cek overlap, create, audit log) diulang utuh hingga
 * HOLIDAY_TX_MAX_ATTEMPTS kali; error bisnis tidak di-retry.
 */
export async function createHolidayWithAudit(input: CreateHolidayInput, adminId?: string) {
  const db = getDb();
  return await withSerializableRetry(
    async () =>
      await db.$transaction(
        async (tx) => {
          const holiday = await createHoliday(input, tx);
          if (adminId) {
            await createAdminActivityLog(
              adminId,
              'CREATE',
              holiday.id,
              'holiday',
              'Created holiday',
              undefined,
              undefined,
              {
                createdHoliday: {
                  nama: holiday.nama,
                  tanggalMulai: holiday.tanggalMulai,
                  tanggalSelesai: holiday.tanggalSelesai,
                  jenis: holiday.jenis,
                  keterangan: holiday.keterangan,
                },
              },
              tx
            );
          }
          return holiday;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      )
  );
}

/**
 * Update holiday
 */
export async function updateHoliday(id: string, input: UpdateHolidayInput, adminId?: string) {
  const db = getDb();
  // Hanya baris aktif: data soft-deleted tidak boleh diproses kembali
  // (perubahan terhadap baris yang sudah dihapus ditolak dengan Not Found
  // sesuai pola error yang sudah ada).
  const existing = await db.holidays.findUnique({ where: { id, deletedAt: null } });

  if (!existing) {
    throw new Error('Hari libur tidak ditemukan');
  }

  // Capture before state for audit logging
  const beforeState = {
    nama: existing.nama,
    tanggalMulai: existing.tanggalMulai,
    tanggalSelesai: existing.tanggalSelesai,
    jenis: existing.jenis,
    keterangan: existing.keterangan,
    namaHari: existing.namaHari,
  };

  // Serialize namaHari array back to JSON string for database storage
  const dataForDb = {
    ...input,
    namaHari: input.namaHari ? JSON.stringify(input.namaHari) : undefined,
  };

  // Mutasi + audit log UPDATE dalam satu transaksi Serializable dengan retry
  // terbatas (P2034/P2021). Pemeriksaan overlap DILAKUKAN DI DALAM transaksi
  // yang sama dengan update sehingga dua admin yang mengubah hari libur yang
  // sama bersamaan tidak bisa melewati cek bentrok secara serentak (TOCTOU).
  // Bila penulisan audit log gagal, pembaruan hari libur ikut di-rollback.
  return await withSerializableRetry(
    async () =>
      await db.$transaction(
        async (tx) => {
          // Cek bentrok di dalam transaksi (transaksi lain yang sudah commit
          // baris bertabrakan akan terlihat oleh bacaan ini).
          //
          // Fix: Check overlap for ALL updates, including partial date updates.
          // Merge input with existing holiday to get the effective date range.
          if (input.jenis !== 'rutin') {
            // If jenis is being changed to 'rutin', skip overlap check
            const effectiveJenis = input.jenis ?? existing.jenis;
            if (effectiveJenis !== 'rutin') {
              const effectiveTanggalMulai = input.tanggalMulai ?? existing.tanggalMulai;
              const effectiveTanggalSelesai = input.tanggalSelesai ?? existing.tanggalSelesai;

              const overlapping = await checkHolidayOverlap(
                effectiveTanggalMulai,
                effectiveTanggalSelesai,
                id,
                tx
              );
              if (overlapping.length > 0) {
                throw new Error(`Tanggal bertabrakan dengan hari libur: ${overlapping.map(h => h.nama).join(', ')}`);
              }
            }
          }

          const updated = await tx.holidays.update({
            where: { id },
            data: dataForDb,
          });

          // Write audit log if adminId provided
          if (adminId) {
            const afterState = {
              nama: updated.nama,
              tanggalMulai: updated.tanggalMulai,
              tanggalSelesai: updated.tanggalSelesai,
              jenis: updated.jenis,
              keterangan: updated.keterangan,
              namaHari: updated.namaHari,
            };
            await createAdminActivityLog(
              adminId,
              'UPDATE',
              id,
              'holiday',
              'Updated holiday',
              undefined,
              undefined,
              { before: beforeState, after: afterState },
              tx
            );
          }

          return updated;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      )
  );
}

/**
 * Delete holiday (soft delete with audit logging and attendance impact check)
 */
export async function deleteHoliday(id: string, adminId?: string) {
  const db = getDb();
  // Hanya baris aktif: soft delete terhadap baris yang sudah dihapus
  // ditolak dengan Not Found (tidak ada data yang berubah, tidak ada log
  // baru, dan transaksi tidak pernah dimulai).
  const existing = await db.holidays.findUnique({ where: { id, deletedAt: null } });

  if (!existing) {
    throw new Error('Hari libur tidak ditemukan');
  }

  // Soft delete + audit log DELETE dalam satu transaksi Serializable dengan
  // retry terbatas (P2034/P2021). Perhitungan attendance impact dilakukan
  // DI DALAM transaksi yang sama sehingga metadata audit selalu konsisten
  // dengan state data saat mutasi; query impact memakai client transaksi
  // (tx) dan tidak mengubah data attendance. Bila transaksi batal, soft
  // delete dan audit log sama-sama di-rollback.
  return await withSerializableRetry(
    async () =>
      await db.$transaction(
        async (tx) => {
          // Hitung dampak attendance di dalam transaksi (read-only, semua
          // query lewat tx).
          const impact = await checkHolidayAttendanceImpact(id, undefined, tx);

          // Soft delete by setting deletedAt
          const deleted = await tx.holidays.update({
            where: { id },
            data: { deletedAt: new Date() },
          });

          // Write audit log if adminId provided
          if (adminId) {
            await createAdminActivityLog(
              adminId,
              'DELETE',
              id,
              'holiday',
              'Deleted holiday',
              undefined,
              undefined,
              {
                deletedHoliday: {
                  nama: existing.nama,
                  tanggalMulai: existing.tanggalMulai,
                  tanggalSelesai: existing.tanggalSelesai,
                  jenis: existing.jenis,
                  keterangan: existing.keterangan,
                },
                attendanceImpact: impact,
              },
              tx
            );
          }

          return deleted;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      )
  );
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
