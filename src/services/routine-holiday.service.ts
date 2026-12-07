// Service untuk mengelola hari libur rutin (Sabtu/Minggu)
// Digunakan untuk absensi otomatis pada hari libur rutin

import { getDb } from '@/lib/db';
import { getDayIndexInJakarta } from '@/lib/utils';

/**
 * Nama hari dalam bahasa Indonesia (array indexed by day of week)
 * 0 = Minggu, 1 = Senin, ..., 6 = Sabtu
 */
export const DAY_NAMES_ID = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

/**
 * Dapatkan hari libur rutin sebagai array nama hari
 * Digunakan untuk laporan dan pengecekan kehadiran
 */
export async function getRoutineHolidayDays(): Promise<string[]> {
  const db = getDb();
  const holidays = await db.holidays.findMany({
    where: {
      jenis: 'rutin',
      deletedAt: null,
    },
  });

  const daySet = new Set<string>();
  for (const h of holidays) {
    try {
      const namaHari = JSON.parse(h.namaHari || '[]');
      namaHari.forEach((d: string) => daySet.add(d));
    } catch {
      // ignore parse errors
    }
  }
  return Array.from(daySet);
}

export interface RoutineHoliday {
  id?: string;
  namaHari: string[]; // ['Minggu', 'Sabtu'] atau ['Minggu']
  tanggalMulai: Date;
  tanggalSelesai: Date;
  aktif: boolean;
  keterangan?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface CreateRoutineHolidayInput {
  hari: string[];
  tanggalMulai?: string;
  tanggalSelesai?: string;
  keterangan?: string;
  nama?: string;  // Optional custom nama (for routine holidays with unique names)
}

export interface UpdateRoutineHolidayInput {
  hari?: string[];
  tanggalMulai?: string;
  tanggalSelesai?: string;
  keterangan?: string;
  aktif?: boolean;
}

/**
 * Buat hari libur rutin baru
 */
export async function createRoutineHoliday(input: CreateRoutineHolidayInput, adminId?: string): Promise<{
  success: boolean;
  data?: any;
  error?: string;
}> {
  const db = getDb();
  try {
    const tanggalMulai = input.tanggalMulai ? new Date(input.tanggalMulai) : new Date(new Date().setHours(0, 0, 0, 0));
    const tanggalSelesai = input.tanggalSelesai ? new Date(input.tanggalSelesai) : new Date('2999-12-31');

    const holiday = await db.holidays.create({
      data: {
        nama: input.nama || `Hari Libur Rutin`,
        tanggalMulai,
        tanggalSelesai,
        jenis: 'rutin',
        keterangan: input.keterangan || `Hari libur rutin: ${input.hari.join(', ')}`,
        namaHari: JSON.stringify(input.hari),
      },
    });

    return {
      success: true,
      data: holiday,
    };
  } catch (error) {
    console.error('Error creating routine holiday:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Gagal membuat hari libur rutin',
    };
  }
}

/**
 * Dapatkan semua hari libur rutin
 */
export async function getRoutineHolidays(): Promise<any[]> {
  const db = getDb();
  return await db.holidays.findMany({
    where: {
      jenis: 'rutin',
      deletedAt: null,
    },
    orderBy: {
      createdAt: 'desc',
    },
  });
}

/**
 * Dapatkan satu hari libur rutin berdasarkan ID
 */
export async function getRoutineHolidayById(id: string): Promise<any | null> {
  const db = getDb();
  return await db.holidays.findFirst({
    where: {
      id,
      jenis: 'rutin',
      deletedAt: null,
    },
  });
}

/**
 * Update hari libur rutin
 */
export async function updateRoutineHoliday(id: string, input: UpdateRoutineHolidayInput, adminId?: string): Promise<{
  success: boolean;
  data?: any;
  error?: string;
}> {
  const db = getDb();
  try {
    const updateData: any = {};

    if (input.hari) {
      updateData.namaHari = JSON.stringify(input.hari);
      updateData.keterangan = `Hari libur rutin: ${input.hari.join(', ')}`;
    }

    if (input.tanggalMulai) {
      updateData.tanggalMulai = new Date(input.tanggalMulai);
    }

    if (input.tanggalSelesai) {
      updateData.tanggalSelesai = new Date(input.tanggalSelesai);
    }

    if (input.keterangan !== undefined) {
      updateData.keterangan = input.keterangan;
    }

    if (input.aktif !== undefined) {
      // Jika aktif = false, soft delete
      if (!input.aktif) {
        updateData.deletedAt = new Date();
      } else {
        updateData.deletedAt = null;
      }
    }

    const holiday = await db.holidays.update({
      where: { id },
      data: updateData,
    });

    return {
      success: true,
      data: holiday,
    };
  } catch (error) {
    console.error('Error updating routine holiday:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Gagal mengupdate hari libur rutin',
    };
  }
}

/**
 * Upsert hari libur rutin menjadi satu record tunggal yang menampung semua hari.
 * Menggunakan pola UPDATE-first: update record pertama yang ada, lalu soft-delete sisa record lain.
 * Ini memastikan tidak ada momen dimana tidak ada record rutin aktif sama sekali.
 */
export async function upsertSingleRoutineHoliday(
  days: string[],
  adminId?: string
): Promise<{ success: boolean; data?: any; error?: string }> {
  const db = getDb();
  try {
    const allActiveRoutines = await db.holidays.findMany({
      where: { jenis: 'rutin', deletedAt: null },
    });

    const tanggalMulai = new Date(new Date().setHours(0, 0, 0, 0));
    const tanggalSelesai = new Date('2999-12-31');
    const keterangan = `Hari libur rutin: ${days.join(', ')}`;

    if (allActiveRoutines.length > 0) {
      // UPDATE record pertama dengan semua hari (aman: tidak menghapus apa pun dulu)
      const targetId = allActiveRoutines[0].id;
      await db.holidays.update({
        where: { id: targetId },
        data: {
          namaHari: JSON.stringify(days),
          keterangan,
          tanggalMulai,
          tanggalSelesai,
        },
      });

      // Baru setelah update berhasil, soft-delete record-record lain
      for (let i = 1; i < allActiveRoutines.length; i++) {
        await db.holidays.update({
          where: { id: allActiveRoutines[i].id },
          data: { deletedAt: new Date() },
        });
      }

      const updated = await db.holidays.findUnique({ where: { id: targetId } });
      return { success: true, data: updated };
    }

    // Untuk PostgreSQL, UNIQUE constraint tidak enforced pada record soft-deleted, tidak perlu hard-delete

    const holiday = await db.holidays.create({
      data: {
        nama: 'Hari Libur Rutin',
        tanggalMulai,
        tanggalSelesai,
        jenis: 'rutin',
        keterangan,
        namaHari: JSON.stringify(days),
      },
    });

    return { success: true, data: holiday };
  } catch (error) {
    console.error('Error upserting single routine holiday:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Gagal menyimpan hari libur rutin',
    };
  }
}

/**
 * Soft delete hari libur rutin
 */
export async function deleteRoutineHoliday(id: string): Promise<{
  success: boolean;
  error?: string;
}> {
  const db = getDb();
  try {
    await db.holidays.update({
      where: { id },
      data: {
        deletedAt: new Date(),
      },
    });

    return { success: true };
  } catch (error) {
    console.error('Error deleting routine holiday:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Gagal menghapus hari libur rutin',
    };
  }
}

/**
 * Hard delete hari libur rutin (permanent)
 */
export async function forceDeleteRoutineHoliday(id: string): Promise<{
  success: boolean;
  error?: string;
}> {
  const db = getDb();
  try {
    await db.holidays.delete({
      where: { id },
    });

    return { success: true };
  } catch (error) {
    console.error('Error force deleting routine holiday:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Gagal menghapus hari libur rutin',
    };
  }
}

/**
 * Cek apakah suatu tanggal merupakan hari libur rutin
 */
export async function isRoutineHoliday(date: Date): Promise<boolean> {
  const db = getDb();

  // Tentukan hari berdasarkan zona waktu Jakarta (WIB).
  const dayOfWeek = getDayIndexInJakarta(date);

  if (dayOfWeek !== 0 && dayOfWeek !== 6) {
    return false;
  }

  const dayName = DAY_NAMES_ID[dayOfWeek];

  // Ambil tanggal kalender Jakarta dari tanggal yang diperiksa.
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find(p => p.type === 'year')?.value;
  const month = parts.find(p => p.type === 'month')?.value;
  const day = parts.find(p => p.type === 'day')?.value;

  if (!year || !month || !day) {
    return false;
  }

  // Samakan tanggal pembanding dengan format tanggal di database.
  const jakartaDate = new Date(`${year}-${month}-${day}T00:00:00.000Z`);

  const holidays = await db.holidays.findMany({
    where: {
      jenis: 'rutin',
      deletedAt: null,
      tanggalMulai: {
        lte: jakartaDate,
      },
      tanggalSelesai: {
        gte: jakartaDate,
      },
    },
  });

  return holidays.some(h => {
    try {
      const namaHari = JSON.parse(h.namaHari || '[]');
      return namaHari.includes(dayName);
    } catch {
      return false;
    }
  });
}