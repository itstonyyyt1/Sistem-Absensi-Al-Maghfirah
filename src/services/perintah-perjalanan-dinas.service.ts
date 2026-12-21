import { getDb } from '@/lib/db';
import {
  getCurrentJakartaDateTime,
  getCurrentYearInJakarta,
  getTodayStartInJakarta,
  getJakartaDayBounds,
} from '@/lib/utils';
import {
  getRoutineHolidayDays,
  DAY_NAMES_ID,
} from '@/services/routine-holiday.service';
import { isHoliday } from '@/services/holiday.service';
import { z } from 'zod';

// ─────────────────────────────────────────────────────────────────────────────
// "Perintah Perjalanan Dinas" (SPPD) — fitur admin-only.
//
// Karyawan TIDAK lagi membuat pengajuan; admin membuat perintah, sistem
// membuat nomor surat otomatis (B/SPPD/{NNN}/ALM/{MMYYYY}), membuat baris
// absensi 'perjalanan-dinas' per peserta per hari kerja, dan mencatat ke
// admin_activity_logs. Fitur lama (perjalanan_dinas_requests) tidak diubah.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Awal hari kalender (UTC-midnight) dalam konvensi Jakarta:
 * 00:00 WIB hari D = 17:00 UTC hari D-1. (Konvensi sama dengan fitur lama.)
 */
function jktDayStartUTC(day: Date): Date {
  return new Date(
    Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() - 1, 17, 0, 0, 0)
  );
}

/**
 * Kode MMYYYY untuk bulan+tahun pembuatan surat dalam zona Jakarta (WIB).
 * Contoh: 18 Des 2026 09:00 WIB → '122026'.
 */
function jakartaMonthYearCode(now: Date): string {
  const jakarta = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return `${String(jakarta.getUTCMonth() + 1).padStart(2, '0')}${jakarta.getUTCFullYear()}`;
}

export const createPerintahPerjalananDinasSchema = z.object({
  keperluan: z.string().min(1, 'Keperluan wajib diisi'),
  angkutan: z.enum(['udara', 'darat', 'laut']),
  tempatBerangkat: z.string().min(1, 'Tempat berangkat wajib diisi'),
  tujuan: z.string().min(1, 'Tujuan wajib diisi'),
  tanggalMulai: z.string().transform((v) => new Date(v)),
  tanggalSelesai: z.string().transform((v) => new Date(v)),
  pembebananAnggaran: z.string().min(1, 'Pembebanan anggaran wajib diisi'),
  keteranganLain: z.string().optional(),
  peserta: z.array(z.string().min(1)).min(1, 'Pilih minimal satu karyawan'),
}).refine((data) => data.tanggalMulai <= data.tanggalSelesai, {
  message: 'Tanggal mulai tidak boleh melebihi tanggal selesai',
  path: ['tanggalMulai'],
});

export const cancelPerintahPerjalananDinasSchema = z.object({
  alasanPembatalan: z.string()
    .min(1, 'Alasan pembatalan wajib diisi')
    .max(500, 'Alasan pembatalan terlalu panjang (maksimal 500 karakter)'),
});

export type CreatePerintahPerjalananDinasInput = z.infer<typeof createPerintahPerjalananDinasSchema>;

/**
 * Buat Perintah Perjalanan Dinas (admin only).
 *
 * Dapat terjadi P2002 (unique constraint) bila ada concurrent creation di tahun yang sama.
 * Retry dilakukan dengan menjalankan seluruh transaksi lagi (bukan retry internal).
 */
export async function createPerintahPerjalananDinas(
  adminId: string,
  input: CreatePerintahPerjalananDinasInput
) {
  const db = getDb();

  // Validasi admin (pola sama dengan pembatalan fitur lama)
  const admin = await db.employees.findUnique({
    where: { id: adminId, role: 'admin' },
    select: { id: true, name: true, nip: true },
  });
  if (!admin) {
    throw new Error('Admin tidak ditemukan');
  }

  const pesertaIds = [...new Set(input.peserta)];

  // Fungsi untuk menjalankan transaksi (didefinisikan di luar retry loop untuk P2002)
  async function runCreationTx(admin: { id: string; name: string; nip: string }): Promise<any> {
    return await db.$transaction(async (tx: any) => {
      // Ambil peserta di dalam transaksi untuk cek tumpang tindih
      const found = await tx.employees.findMany({
        where: { id: { in: pesertaIds }, deletedAt: null },
        select: {
          id: true,
          name: true,
          nip: true,
          isActive: true,
          jabatan: { select: { nama: true } },
        },
      });

      const missing = pesertaIds.filter((id) => !found.some((e: any) => e.id === id));
      if (missing.length > 0) {
        throw new Error(`Karyawan tidak ditemukan: ${missing.join(', ')}`);
      }
      const inactive = found.filter((e: any) => !e.isActive);
      if (inactive.length > 0) {
        throw new Error(
          `Karyawan tidak aktif: ${inactive.map((e: any) => e.name).join(', ')}`
        );
      }
      const peserta = pesertaIds
        .map((id) => found.find((e: any) => e.id === id)!)
        .filter(Boolean);

      // ── (a) Cek tumpang tindih per peserta ──
      for (const emp of peserta) {
        // (a1) perintah lain berstatus aktif
        const bentrokPerintah = await tx.perintah_perjalanan_dinas_peserta.findFirst({
          where: {
            employeeId: emp.id,
            perintah: { status: 'aktif', deletedAt: null },
            AND: [
              { perintah: { tanggalMulai: { lte: input.tanggalSelesai } } },
              { perintah: { tanggalSelesai: { gte: input.tanggalMulai } } },
            ],
          },
        });
        if (bentrokPerintah) {
          throw new Error(
            `${emp.name} sudah terlibat dalam perintah perjalanan dinas aktif yang tumpang tindih tanggalnya`
          );
        }

        // (a2) pengajuan perjalanan dinas lama (pending/disetujui)
        const bentrokTravel = await tx.perjalanan_dinas_requests.findFirst({
          where: {
            employeeId: emp.id,
            status: { in: ['pending', 'disetujui'] },
            deletedAt: null,
            tanggalMulai: { lte: input.tanggalSelesai },
            tanggalSelesai: { gte: input.tanggalMulai },
          },
        });
        if (bentrokTravel) {
          throw new Error(
            `${emp.name} memiliki pengajuan perjalanan dinas yang belum diproses/disetujui untuk periode tersebut`
          );
        }

        // (a3) cuti/izin (pending/approved)
        const bentrokIzin = await tx.leave_requests.findFirst({
          where: {
            employeeId: emp.id,
            status: { in: ['pending', 'approved'] },
            deletedAt: null,
            tanggalMulai: { lte: input.tanggalSelesai },
            tanggalSelesai: { gte: input.tanggalMulai },
          },
        });
        if (bentrokIzin) {
          throw new Error(
            `${emp.name} memiliki pengajuan cuti/izin yang belum diproses/disetujui untuk periode tersebut`
          );
        }
      }

      // ── (b) Nomor surat otomatis (atomik) ──
      // MMYYYY & tahun diambil dari waktu pembuatan di Jakarta.
      // Error (termasuk P2002 bentrok unique (tahun, nomorUrut) antar-transaksi)
      // langsung naik ke loop retry luar: seluruh transaksi diulang, bukan
      // retry di dalam transaksi.
      const now = getCurrentJakartaDateTime();
      const tahun = getCurrentYearInJakarta(now);
      const mmYYYY = jakartaMonthYearCode(now);

      const last = await tx.perintah_perjalanan_dinas.findFirst({
        where: { tahun },
        orderBy: { nomorUrut: 'desc' },
        select: { nomorUrut: true },
      });
      const nomorUrut = (last?.nomorUrut ?? 0) + 1;
      const nomorSurat = `B/SPPD/${String(nomorUrut).padStart(3, '0')}/ALM/${mmYYYY}`;

      const perintah = await tx.perintah_perjalanan_dinas.create({
        data: {
          tahun,
          nomorUrut,
          nomorSurat,
          keperluan: input.keperluan,
          angkutan: input.angkutan,
          tempatBerangkat: input.tempatBerangkat,
          tujuan: input.tujuan,
          tanggalMulai: input.tanggalMulai,
          tanggalSelesai: input.tanggalSelesai,
          durasiHari:
            Math.ceil(
              (input.tanggalSelesai.getTime() - input.tanggalMulai.getTime()) /
                (1000 * 60 * 60 * 24)
            ) + 1,
          pembebananAnggaran: input.pembebananAnggaran,
          keteranganLain: input.keteranganLain || null,
          status: 'aktif',
          pembuatId: admin.id,
          peserta: {
            create: peserta.map((e: any) => ({
              employeeId: e.id,
              namaSnapshot: e.name,
              jabatanSnapshot: e.jabatan?.nama ?? '',
            })),
          },
        },
        include: { peserta: true },
      });

      // ── (d) Baris absensi per peserta per hari kerja ──
      const barisAbsensiDibuat = await ensurePerintahAttendance(
        tx,
        peserta.map((e: any) => e.id),
        input.tanggalMulai,
        input.tanggalSelesai
      );

      // ── (e) Audit log ──
      await tx.admin_activity_logs.create({
        data: {
          adminId: admin.id,
          actionType: 'perintah_dinas_creation',
          entityId: perintah.id,
          entityType: 'PerintahPerjalananDinas',
          action: 'dibuat',
          metadata: JSON.stringify({
            nomorSurat: perintah.nomorSurat,
            tujuan: perintah.tujuan,
            tanggalMulai: perintah.tanggalMulai,
            tanggalSelesai: perintah.tanggalSelesai,
            durasiHari: perintah.durasiHari,
            peserta: peserta.map((e: any) => ({
              id: e.id,
              nama: e.name,
              nip: e.nip,
              jabatan: e.jabatan?.nama ?? null,
            })),
            barisAbsensiDibuat,
            dibuatOleh: { id: admin.id, nama: admin.name, nip: admin.nip },
          }),
        },
      });

      return perintah;
    }, { timeout: 30000, maxWait: 10000 });
  }

  // Retry loop di luar transaksi (bila P2002, ulang seluruh transaksi)
  const MAX_RETRIES = 5;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      return await runCreationTx(admin);
    } catch (err: any) {
      if (err?.code === 'P2002' && attempt < MAX_RETRIES - 1) {
        // Bentrok unique: ulang seluruh transaksi untuk nomor berikutnya
        continue;
      }
      throw err;
    }
  }
  throw new Error('Gagal membuat nomor surat (bentrok berulang)');
}

/**
 * Buat baris absensi 'perjalanan-dinas' per peserta per hari dalam rentang,
 * MENYALIN pola `ensureTravelAttendanceForRequest` (fungsi lama tidak diubah):
 * - hari libur rutin (getRoutineHolidayDays + DAY_NAMES_ID) dilewati,
 * - hari libur spesifik (isHoliday) dilewati,
 * - timestamp disimpan sebagai jktDayStartUTC (00:00 WIB = 17:00 UTC hari sebelumnya),
 * - baris yang SUDAH punya jamMasuk (karyawan check-in) atau dikoreksi admin
 *   TIDAK di-timpa.
 * Return jumlah baris yang dibuat/di-update.
 */
async function ensurePerintahAttendance(
  tx: any,
  pesertaIds: string[],
  mulai: Date,
  selesai: Date
): Promise<number> {
  // ── Fix #2: Hitung working-day list ONCE di luar loop peserta ──
  const routineDays = await getRoutineHolidayDays();

  // Kumpulkan semua tanggal yang harus dibuat (satu kali untuk seluruh range)
  const tanggalKerja: Date[] = [];
  const cursor = new Date(mulai);
  while (cursor.getTime() <= selesai.getTime()) {
    const dayUTC = new Date(
      Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate())
    );
    if (!routineDays.includes(DAY_NAMES_ID[dayUTC.getUTCDay()])) {
      // Check isHoliday ONCE per tanggal (bukan per peserta)
      const holiday = await isHoliday(dayUTC);
      if (!holiday.isHoliday) {
        tanggalKerja.push(jktDayStartUTC(dayUTC));
      }
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  // Sekarang upsert untuk setiap peserta
  const createdCount = { value: 0 };
  for (const employeeId of pesertaIds) {
    for (const tanggal of tanggalKerja) {
      const existing = await tx.attendances.findFirst({
        where: { employeeId, tanggal },
      });
      // Jangan menimpa baris yang sudah punya jamMasuk / dikoreksi
      if (!existing?.jamMasuk && !existing?.dikoreksi) {
        await tx.attendances.upsert({
          where: { employeeId_tanggal: { employeeId, tanggal } },
          update: { status: 'perjalanan-dinas', keterangan: 'Perjalanan Dinas' },
          create: {
            employeeId,
            tanggal,
            status: 'perjalanan-dinas',
            keterangan: 'Perjalanan Dinas',
          },
        });
        createdCount.value += 1;
      }
    }
  }

  return createdCount.value;
}

/**
 * Batalkan Perintah Perjalanan Dinas (admin only).
 *
 * Hanya perintah berstatus 'aktif'. Dalam SATU transaksi atomik:
 * - status → 'dibatalkan' (+ dibatalkanOlehId, dibatalkanPada = waktu Jakarta
 *   saat ini, alasanPembatalan);
 * - hapus penanda absensi 'perjalanan-dinas' milik peserta MULAI HARI INI
 *   (Jakarta) ke depan s.d. tanggalSelesai (jika tanggal mulai belum tiba,
 *   seluruh rentang); hari yang sudah lewat tetap tercatat;
 * - perlakuan baris absensi sama seperti `clearCancelledTravelAttendance`:
 *   baris tanpa jamMasuk & tanpa koreksi → dihapus; baris dikoreksi →
 *   status 'tidak-hadir' + keterangan 'Tidak Hadir' (jam dipertahankan);
 * - catat ke admin_activity_logs.
 *
 * Karena guard absensi hanya memeriksa status 'aktif', karyawan kembali
 * wajib absen segera setelah pembatalan.
 */
export async function cancelPerintahPerjalananDinas(
  id: string,
  adminId: string,
  input: z.infer<typeof cancelPerintahPerjalananDinasSchema>
) {
  const db = getDb();

  const perintah = await db.perintah_perjalanan_dinas.findUnique({
    where: { id, deletedAt: null },
    include: {
      peserta: true,
      pembuat: { select: { id: true, name: true, nip: true } },
    },
  });

  if (!perintah) {
    throw new Error('Perintah perjalanan dinas tidak ditemukan');
  }

  if (perintah.status !== 'aktif') {
    throw new Error('Hanya perintah berstatus aktif yang dapat dibatalkan');
  }

  const admin = await db.employees.findUnique({
    where: { id: adminId, role: 'admin' },
    select: { id: true, name: true, nip: true },
  });
  if (!admin) {
    throw new Error('Admin tidak ditemukan');
  }

  const dibatalkanPada = getCurrentJakartaDateTime();

  // Batas bersih: mulai HARI INI (Jakarta) — jika tanggalMulai masih di masa
  // depan, mulai dari tanggalMulai (seluruh rentang).
  const todayJkt = getTodayStartInJakarta();
  const mulaiJkt = jktDayStartUTC(new Date(perintah.tanggalMulai));
  const rangeStart = mulaiJkt.getTime() > todayJkt.getTime() ? mulaiJkt : todayJkt;
  const rangeEnd = new Date(
    jktDayStartUTC(new Date(perintah.tanggalSelesai)).getTime() + 24 * 60 * 60 * 1000
  );

  let updatedPerintah;
  let barisAbsensiDibersihkan = 0;

  try {
    updatedPerintah = await db.$transaction(async (tx: any) => {
      // Fix #4: gunakan updateMany dengan where { id, status: 'aktif' }
      const updated = await tx.perintah_perjalanan_dinas.updateMany({
        where: { id, status: 'aktif' },
        data: {
          status: 'dibatalkan',
          dibatalkanOlehId: admin.id,
          dibatalkanPada,
          alasanPembatalan: input.alasanPembatalan,
        },
      });

      if (updated.count === 0) {
        throw new Error('Sudah dibatalkan atau tidak ditemukan');
      }

      // Bersihkan baris absensi 'perjalanan-dinas' per peserta (jika rentang
      // masih relevan — rangeStart < rangeEnd).
      let localCount = 0;
      if (rangeStart.getTime() < rangeEnd.getTime()) {
        for (const p of perintah.peserta) {
          const delRes = await tx.attendances.deleteMany({
            where: {
              employeeId: p.employeeId,
              status: 'perjalanan-dinas',
              tanggal: { gte: rangeStart, lt: rangeEnd },
              jamMasuk: null,
              dikoreksi: false,
              deletedAt: null,
            },
          });
          const updRes = await tx.attendances.updateMany({
            where: {
              employeeId: p.employeeId,
              status: 'perjalanan-dinas',
              tanggal: { gte: rangeStart, lt: rangeEnd },
              dikoreksi: true,
              deletedAt: null,
            },
            data: { status: 'tidak-hadir', keterangan: 'Tidak Hadir' },
          });
          localCount += delRes.count + updRes.count;
        }
        barisAbsensiDibersihkan = localCount;
      }

      await tx.admin_activity_logs.create({
        data: {
          adminId: admin.id,
          actionType: 'perintah_dinas_cancellation',
          entityId: id,
          entityType: 'PerintahPerjalananDinas',
          action: 'dibatalkan',
          reason: input.alasanPembatalan,
          metadata: JSON.stringify({
            nomorSurat: perintah.nomorSurat,
            tujuan: perintah.tujuan,
            tanggalMulai: perintah.tanggalMulai,
            tanggalSelesai: perintah.tanggalSelesai,
            durasiHari: perintah.durasiHari,
            peserta: perintah.peserta.map((p: any) => ({
              id: p.employeeId,
              nama: p.namaSnapshot,
            })),
            dibatalkanPada,
            barisAbsensiDibersihkan,
            dibatalkanOleh: { id: admin.id, nama: admin.name, nip: admin.nip },
          }),
        },
      });

      return { ...perintah, status: 'dibatalkan', dibatalkanOlehId: admin.id, dibatalkanPada, alasanPembatalan: input.alasanPembatalan };
    });
  } catch (err: any) {
    // Jika gagal setelah transaksi (misal: updateMany count 0), tidak ada audit log
    throw err;
  }

  return updatedPerintah;
}

// ─────────────────────────────────────────────────────────────────────────────
// Helper untuk integrasi guard absensi (tahap B) & banner dashboard karyawan
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Apakah karyawan terlibat dalam perintah berstatus 'aktif' yang rentangnya
 * mencakup hari `refDay` (zona Jakarta)?
 * Dipakai oleh 3 guard attendance.service.ts: terlibat + aktif → bebas absen.
 *
 * Fix #3: Ganti dengan single query yang tepat, bukan load semua dan filter di memory.
 */
export async function isPesertaPerintahPerjalananAktif(
  employeeId: string,
  refDay: Date = new Date()
): Promise<{ terlibat: boolean; perintah: any | null }> {
  const db = getDb();
  // Rumus tumpang-tindih legacy (/api/me/holiday-today):
  // rentang [tanggalMulai, tanggalSelesai) (tanggalSelesai +1 hari) mencakup
  // hari `refDay` (Jakarta) iff tanggalMulai < akhirHari (eksklusif) DAN
  // tanggalSelesai >= awalHari.
  const { dayStart, dayEndExclusive } = getJakartaDayBounds(refDay);

  const perintah = await db.perintah_perjalanan_dinas.findFirst({
    where: {
      status: 'aktif',
      deletedAt: null,
      peserta: {
        some: {
          employeeId,
        },
      },
      tanggalMulai: { lt: dayEndExclusive },
      tanggalSelesai: { gte: dayStart },
    },
    include: { peserta: { select: { employeeId: true } } },
  });

  return { terlibat: Boolean(perintah), perintah };
}

/**
 * Daftar perintah aktif untuk SATU karyawan pada hari `refDay` (zona Jakarta)
 * (untuk merge ke `approvedTravels` di /api/me/holiday-today — bentuk field
 * sama: id, tujuan, tanggalMulai, tanggalSelesai).
 *
 * Filter peserta + rentang memakai rumus tumpang-tindih yang sama dengan
 * `isPesertaPerintahPerjalananAktif`: tanggalMulai < akhirHari (eksklusif)
 * DAN tanggalSelesai >= awalHari.
 */
export async function getPerintahPerjalananDinasAktif(
  employeeId: string,
  refDay: Date = new Date()
) {
  const db = getDb();
  const { dayStart, dayEndExclusive } = getJakartaDayBounds(refDay);

  return db.perintah_perjalanan_dinas.findMany({
    where: {
      status: 'aktif',
      deletedAt: null,
      peserta: { some: { employeeId } },
      tanggalMulai: { lt: dayEndExclusive },
      tanggalSelesai: { gte: dayStart },
    },
    select: { id: true, tujuan: true, tanggalMulai: true, tanggalSelesai: true },
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Daftar untuk tabel halaman admin (tahap B/C)
// ─────────────────────────────────────────────────────────────────────────────

export async function getAllPerintahPerjalananDinas(params: {
  status?: string;
  page?: number;
  limit?: number;
}) {
  const { status, page = 1, limit = 10 } = params;
  const db = getDb();

  const where: any = { deletedAt: null };
  if (status) where.status = status;

  const [data, total] = await Promise.all([
    db.perintah_perjalanan_dinas.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        peserta: true,
        pembuat: { select: { id: true, name: true, nip: true } },
        dibatalkanOleh: { select: { id: true, name: true } },
      },
    }),
    db.perintah_perjalanan_dinas.count({ where }),
  ]);

  return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
}

export async function getPerintahPerjalananDinasById(id: string) {
  const db = getDb();
  return db.perintah_perjalanan_dinas.findUnique({
    where: { id, deletedAt: null },
    include: {
      peserta: true,
      pembuat: { select: { id: true, name: true, nip: true } },
      dibatalkanOleh: { select: { id: true, name: true } },
    },
  });
}