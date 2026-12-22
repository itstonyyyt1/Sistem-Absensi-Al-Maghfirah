import { Prisma } from '@prisma/client';
import { getDb } from '@/lib/db';
import { z } from 'zod';
import {
  CreateAttendanceCorrectionInput,
  UpdateAttendanceCorrectionInput,
  AttendanceCorrectionSearchParams,
  AttendanceCorrectionResponse,
  JenisKoreksi,
  AttendanceCorrectionStatus,
  createAdminAttendanceCorrectionSchema,
} from '@/validations/attendance.validation';
import { getAttendanceById, getAttendanceByEmployeeAndDate, getAllAttendances } from '@/services/attendance.service';
import { getEmployeeById } from '@/services/employee.service';
import { getWorkScheduleByEmployeeId } from '@/services/schedule.service';
import { getRoutineHolidayDays, DAY_NAMES_ID } from '@/services/routine-holiday.service';
import { isHoliday } from '@/services/holiday.service';
import { getJakartaDayStart, getJakartaDayBounds, getDayIndexInJakarta } from '@/lib/utils';

// Jakarta (WIB) is UTC+7
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Service error for attendance corrections that carries an HTTP status code
 * plus a list of dates that actually have attendance data, so the API route
 * can forward a meaningful error to the form instead of a bare 500.
 */
export class AttendanceCorrectionError extends Error {
  readonly statusCode: number;
  readonly availableDates: string[];

  constructor(message: string, statusCode: number, availableDates: string[] = []) {
    super(message);
    this.name = 'AttendanceCorrectionError';
    this.statusCode = statusCode;
    this.availableDates = availableDates;
  }
}

/**
 * Dates (YYYY-MM-DD, WIB) that have an attendance row for the employee.
 * Attached to correction errors so the form can show which dates have data.
 */
async function getAvailableDatesForEmployee(employeeId: string): Promise<string[]> {
  try {
    const { data } = await getAllAttendances({ employeeId, limit: 100 });
    const dates = new Set<string>();
    for (const row of data) {
      // attendance.tanggal = 00:00 WIB of the day (17:00 UTC of D-1);
      // shift +7h then read UTC fields to get the WIB calendar date.
      dates.add(wibCalendarDate(row.tanggal));
    }
    return Array.from(dates).sort();
  } catch {
    return [];
  }
}

/**
 * P1: pastikan ada baris `attendances` untuk karyawan + tanggal.
 *
 * Jalur koreksi admin boleh memilih tanggal yang belum punya data absen;
 * barisnya baru dibuat di sini. Dilarang untuk hari libur rutin (tidak ada
 * kehadiran yang bisa dikoreksi pada hari libur).
 *
 * `tx` adalah client transaksi (PrismaClient / TxClient) yang harus diterima
 * helper agar seluruh operasi berada dalam satu transaksi atomik. Default
 * `getDb()` menjaga pemanggil legacy (uji P1 langsung) tetap 2-argumen.
 *
 * Race constraint unik (P2002) TIDAK ditangani di sini dengan lookup ulang
 * in-place; bentrok membuat transaksi berjalan abort sehingga pemanggil
 * (`createAdminAttendanceCorrection`) mengulang seluruh transaksi satu kali
 * (lihat runUniqueConflictRetry).
 */
export async function ensureAttendanceForCorrection(
  employeeId: string,
  date: Date,
  tx: Prisma.TransactionClient = getDb()
): Promise<{ id: string; tanggal: Date; dibuatBaru: boolean }> {
  // Lookup dalam transaksi agar melihat baris yang baru saja dibuat oleh
  // transaksi yang sama (isolasi Read Committed).
  const found = await findAttendanceInTx(tx, employeeId, date);
  if (found) return { id: found.id, tanggal: found.tanggal, dibuatBaru: false };

  // Hari libur rutin? Tolak dengan error ramah + daftar tanggal tersedia.
  const dayIndex = getDayIndexInJakarta(date);
  if (dayIndex >= 0 && DAY_NAMES_ID[dayIndex]) {
    const routineDays = await getRoutineHolidayDays();
    if (routineDays.includes(DAY_NAMES_ID[dayIndex])) {
      const availableDates = await getAvailableDatesForEmployee(employeeId);
      throw new AttendanceCorrectionError(
        `Tanggal tersebut adalah hari libur rutin (${DAY_NAMES_ID[dayIndex]}) sehingga tidak dapat dikoreksi.`,
        409,
        availableDates
      );
    }
  }

  // Hari libur spesifik (nasional/khusus/cuti bersama)? Tanggal yang jatuh di
  // dalam rentang hari libur bukan hari kerja, jadi koreksi absen ditolak —
  // tidak ada kehadiran yang perlu dikoreksi. `isHoliday` sudah mengecualikan
  // jenis 'rutin' (pola weekday) sehingga hanya hari libur bertanggal pasti
  // yang cocok.
  const { isHoliday: isSpecificHoliday, holiday } = await isHoliday(date);
  if (isSpecificHoliday) {
    const availableDates = await getAvailableDatesForEmployee(employeeId);
    throw new AttendanceCorrectionError(
      `Tanggal tersebut jatuh pada hari libur "${holiday.nama}" sehingga tidak dapat dikoreksi.`,
      409,
      availableDates
    );
  }

  const tanggal = getJakartaDayStart(date);
  // create dapat melempar P2002 (bentrok constraint unik @@unique([employeeId,
  // tanggal])) saat race create ganda. P2002 sengaja DILEMPAR (bukan di-catch
  // dan lookup ulang): itu membatalkan transaksi berjalan, dan pemanggil
  // (createAdminAttendanceCorrection) akan mengulang seluruh transaksi
  // melalui runUniqueConflictRetry — lookup ulang terjadi di transaksi
  // BARU, bukan di dalam transaksi yang sama.
  const created = await tx.attendances.create({
    data: {
      employeeId,
      tanggal,
      // Baris yang dibuat dari koreksi dimulai sebagai hadir tanpa jam;
      // jam & status koreksi ditimpa oleh applyCorrectionTimesToAttendance.
      status: 'hadir',
      dikoreksi: true,
    },
  });
  return { id: created.id, tanggal: created.tanggal, dibuatBaru: true };
}

/**
 * Lookup baris attendance untuk karyawan + tanggal dalam sebuah transaksi.
 * Sama bentuknya dengan getAttendanceByEmployeeAndDate (rentang hari Jakarta
 * dari `date`), tetapi memakai client transaksi `tx` agar baca ikut dalam
 * transaksi atomik dan melihat hasil tulis transaksi yang sama.
 */
async function findAttendanceInTx(
  tx: Prisma.TransactionClient,
  employeeId: string,
  date: Date
) {
  const { dayStart, dayEndExclusive } = getJakartaDayBounds(date);
  return await tx.attendances.findFirst({
    where: {
      employeeId,
      deletedAt: null,
      tanggal: { gte: dayStart, lt: dayEndExclusive },
    },
    include: {
      employees: {
        select: {
          id: true,
          name: true,
          nip: true,
          jabatan: { select: { kode: true, nama: true } },
        },
      },
      gps_locations: {
        select: {
          id: true,
          nama: true,
        },
      },
    },
  });
}

/**
 * Jalankan sebuah transaksi atomik (`body(tx)`) dengan satu retry penuh bila
 * terbentur race constraint unik Prisma P2002.
 *
 * - Attempt 1: buka transaksi baru lewat db.$transaction dan jalankan body.
 * - Bila body reject dengan P2002 (bentrok @@unique saat dua koreksi/worker
 *   menulis baris yang sama), ULANGI SELURUH TRANSAKSI SATU KALI lagi —
 *   attempt kedua membuka transaksi segar yang melakukan lookup ulang dari
 *   awal, sehingga baris yang dibuat pemenang race ditemukan & dipakai
 *   (tidak di-create ulang).
 * - Error apa pun selain P2002 (termasuk guard updateMany count=0) dilempar
 *   apa adanya tanpa retry.
 */
async function runUniqueConflictRetry<T>(
  body: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  const db = getDb();
  try {
    return await db.$transaction(async (tx) => body(tx));
  } catch (error: any) {
    // P2002 = unique constraint violation (Postgres/Prisma). Ulangi seluruh
    // transaksi satu kali; attempt kedua membuka transaksi baru.
    if (String(error?.code ?? '') === 'P2002') {
      return await db.$transaction(async (tx) => body(tx));
    }
    throw error;
  }
}

/**
 * hadir/terlambat for a corrected check-in instant (real UTC instant whose
 * WIB wall clock is the corrected time) against the schedule, INCLUDING the
 * lateness tolerance (toleransiTerlambat).
 */
function computeStatusForCheckInWib(
  correctedMasuk: Date,
  schedule: { jamMasuk?: string | null; toleransiTerlambat?: number | null } | null | undefined
): { status: string; keterangan: string | null } {
  const [scheduledHour, scheduledMinute] = (schedule?.jamMasuk || '08:00').split(':').map(Number);
  const scheduledMinutes = scheduledHour * 60 + scheduledMinute + (schedule?.toleransiTerlambat ?? 0);
  // correctedMasuk is a UTC instant; +7h shifts it to the WIB wall clock,
  // which for 00:00-23:59 WIB lands in [0, 1440) minutes-of-day.
  const wibMinutes = ((correctedMasuk.getTime() + WIB_OFFSET_MS) / 60000) % 1440;
  const terlambat = wibMinutes > scheduledMinutes;
  return {
    status: terlambat ? 'terlambat' : 'hadir',
    keterangan: terlambat ? 'Terlambat' : null,
  };
}

/** Calendar date (YYYY-MM-DD) in WIB of a UTC instant. */
function wibCalendarDate(date: Date): string {
  const d = new Date(date.getTime() + WIB_OFFSET_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Menit dalam hari (WIB) dari instans UTC yang tersimpan di `attendances`
 * (wall clock WIB-nya adalah jam hari itu).
 */
function wibMinutesOfDay(instant: Date | null | undefined): number | null {
  if (!instant) return null;
  return ((instant.getTime() + WIB_OFFSET_MS) / 60000) % 1440;
}

/**
 * Menit dalam hari dari nilai "jam" pseudo-epoch 1970 UTC yang tersimpan
 * di baris koreksi (field jam*Baru).
 */
function rawWallClockMinutesOfDay(raw: Date | null | undefined): number | null {
  if (!raw) return null;
  return raw.getUTCHours() * 60 + raw.getUTCMinutes();
}

/**
 * Tolak tanggal koreksi di masa depan (zona Asia/Jakarta); hari ini boleh.
 */
function assertDateNotInFuture(date: Date): void {
  const wibNow = new Date(Date.now() + WIB_OFFSET_MS);
  const wibDate = new Date(date.getTime() + WIB_OFFSET_MS);
  const dayMs = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  if (dayMs(wibDate) > dayMs(wibNow)) {
    throw new AttendanceCorrectionError('Tanggal tidak boleh berada di masa depan.', 400);
  }
}

/** Batas pulang lembur: 20:00 WIB (inklusif). */
const LEMBUR_PULANG_MAX_MINUTES = 20 * 60;

/**
 * Validasi waktu AKHIR koreksi (nilai koreksi digabung data absensi yang
 * ada). Dipanggil SEBELUM menulis apa pun (pembuatan baris P1 / transisi
 * status), sehingga penolakan tidak meninggalkan baris absen baru:
 *
 * - `koreksi_pulang` / `koreksi_pulang_lembur` ditolak bila jam masuk
 *   belum ada (baik dari koreksi ini maupun data absensi):
 *   "Jam masuk belum ada. Gunakan Koreksi Absen Keduanya."
 * - jam pulang harus setelah jam masuk;
 * - jam pulang lembur harus setelah jam pulang;
 * - jam pulang lembur maksimal 20:00 WIB.
 *
 * Khusus `koreksi_pulang_lembur`: jamPulangBaru tidak wajib; bila tidak diisi
 * dipakai jamPulang yang sudah ada di absensi. Bila keduanya tidak ada,
 * ditolak: "Jam pulang baru wajib diisi karena absensi belum memiliki jam pulang."
 */
function assertCorrectionTimesValid(
  jenisKoreksi: string,
  finalMasukMin: number | null,
  finalPulangMin: number | null,
  finalLemburMin: number | null
): void {
  if (jenisKoreksi === 'koreksi_pulang' || jenisKoreksi === 'koreksi_pulang_lembur') {
    if (finalMasukMin === null) {
      throw new AttendanceCorrectionError(
        'Jam masuk belum ada. Gunakan Koreksi Absen Keduanya.',
        400
      );
    }
  }
  if (
    jenisKoreksi === 'koreksi_pulang' ||
    jenisKoreksi === 'koreksi_keduanya' ||
    jenisKoreksi === 'koreksi_pulang_lembur'
  ) {
    if (finalPulangMin !== null && finalMasukMin !== null && finalPulangMin <= finalMasukMin) {
      throw new AttendanceCorrectionError('Jam pulang harus setelah jam masuk.', 400);
    }
  }
  if (jenisKoreksi === 'koreksi_pulang_lembur') {
    if (finalPulangMin === null) {
      throw new AttendanceCorrectionError(
        'Jam pulang baru wajib diisi karena absensi belum memiliki jam pulang.',
        400
      );
    }
    if (finalLemburMin !== null) {
      if (finalLemburMin <= finalPulangMin) {
        throw new AttendanceCorrectionError('Jam pulang lembur harus setelah jam pulang.', 400);
      }
      if (finalLemburMin > LEMBUR_PULANG_MAX_MINUTES) {
        throw new AttendanceCorrectionError('Jam pulang lembur maksimal 20:00 WIB.', 400);
      }
    }
  }
}

/** Jenis koreksi yang menulis field jamMasuk (koreksi masuk/keduanya). */
function jenisMenulisMasuk(jenis: string): boolean {
  return jenis === 'koreksi_masuk' || jenis === 'koreksi_keduanya';
}

/**
 * Jenis koreksi yang MENULIS field jamPulang reguler ke absensi. Untuk
 * `koreksi_pulang_lembur` jamPulangBaru opsional: baris koreksi hanya
 * menulis jamPulang bila nilainya diisi, dan absensi yang sudah punya
 * jamPulang tidak ditimpa.
 */
function jenisMenulisPulang(jenis: string): boolean {
  return (
    jenis === 'koreksi_pulang' ||
    jenis === 'koreksi_keduanya' ||
    jenis === 'koreksi_pulang_lembur'
  );
}
/**
 * Gabungkan nilai koreksi dengan data absensi yang ada menjadi waktu
 * AKHIR (menit dalam hari), lalu jalankan `assertCorrectionTimesValid`.
 *
 * Field yang ditulis koreksi (lihat `jenisMenulisMasuk`/`jenisMenulisPulang`)
 * memakai nilai koreksi; sisanya memakai nilai absensi. Bila baris absensi
 * tidak ada (P1 akan membuatnya tanpa jam), nilai absensi dianggap null —
 * sehingga `koreksi_pulang`/`koreksi_pulang_lembur` tanpa jam masuk yang
 * sudah ada akan ditolak SEBELUM baris dibuat.
 *
 * Khusus `koreksi_pulang_lembur`, jamPulangBaru opsional: bila tidak diisi,
 * jamPulang yang sudah ada di absensi dipakai (dan tidak akan ditimpa);
 * bila keduanya tidak ada, validasi menolak (jamPulangBaru wajib).
 *
 * `correctionTimes` berisi nilai string "HH:MM" (input form).
 */
export function assertCorrectionTimesForInput(
  jenisKoreksi: string,
  input: {
    jamMasukBaru?: string | null;
    jamPulangBaru?: string | null;
    jamPulangLemburBaru?: string | null;
  },
  attendance: {
    jamMasuk?: Date | null;
    jamPulang?: Date | null;
    jamPulangLembur?: Date | null;
  } | null
): void {
  const hmmm = (v: string | null | undefined): number | null => {
    if (!v) return null;
    const [h, m] = v.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };

  const finalMasukMin =
    jenisMenulisMasuk(jenisKoreksi) ?
      hmmm(input.jamMasukBaru)
      : wibMinutesOfDay(attendance?.jamMasuk);
  // koreksi_pulang_lembur: jamPulangBaru opsional — jatuh ke jamPulang
  // absensi yang sudah ada bila tidak diisi (juga ditolak bila keduanya
  // kosong, lihat assertCorrectionTimesValid).
  const finalPulangMin =
    jenisKoreksi === 'koreksi_pulang_lembur' ?
      hmmm(input.jamPulangBaru) ?? wibMinutesOfDay(attendance?.jamPulang)
      : jenisMenulisPulang(jenisKoreksi) ?
        hmmm(input.jamPulangBaru)
        : wibMinutesOfDay(attendance?.jamPulang);
  const finalLemburMin =
    jenisKoreksi === 'koreksi_pulang_lembur' ?
      hmmm(input.jamPulangLemburBaru)
      : wibMinutesOfDay(attendance?.jamPulangLembur);

  assertCorrectionTimesValid(jenisKoreksi, finalMasukMin, finalPulangMin, finalLemburMin);
}

/**
 * Versi untuk baris koreksi tersimpan (field jam*Baru sebagai pseudo-epoch
 * UTC) yang akan diterapkan saat persetujuan: nilai koreksi diprioritaskan
 * sesuai jenis koreksi, sisanya diambil dari data absensi.
 */
export function assertStoredCorrectionTimesValid(
  correction: {
    jenisKoreksi: string;
    jamMasukBaru: Date | null;
    jamPulangBaru: Date | null;
    jamPulangLemburBaru: Date | null;
  },
  attendance: {
    jamMasuk?: Date | null;
    jamPulang?: Date | null;
    jamPulangLembur?: Date | null;
  } | null
): void {
  const jenisKoreksi = correction.jenisKoreksi;
  const finalMasukMin =
    jenisMenulisMasuk(jenisKoreksi) ?
      rawWallClockMinutesOfDay(correction.jamMasukBaru)
      : wibMinutesOfDay(attendance?.jamMasuk);
  // koreksi_pulang_lembur: jamPulangBaru opsional — bila baris koreksi tidak
  // menyimpannya, dipakai jamPulang absensi yang sudah ada.
  const finalPulangMin =
    jenisKoreksi === 'koreksi_pulang_lembur' ?
      rawWallClockMinutesOfDay(correction.jamPulangBaru) ?? wibMinutesOfDay(attendance?.jamPulang)
      : jenisMenulisPulang(jenisKoreksi) ?
        rawWallClockMinutesOfDay(correction.jamPulangBaru)
        : wibMinutesOfDay(attendance?.jamPulang);
  const finalLemburMin =
    jenisKoreksi === 'koreksi_pulang_lembur' ?
      rawWallClockMinutesOfDay(correction.jamPulangLemburBaru)
      : wibMinutesOfDay(attendance?.jamPulangLembur);

  assertCorrectionTimesValid(jenisKoreksi, finalMasukMin, finalPulangMin, finalLemburMin);
}

/**
 * Normalisasi field jam*Baru yang tersimpan: hanya field yang sesuai jenis
 * koreksi yang diisi; yang lain dipaksa null.
 */
function storeTimesForJenis(
  jenisKoreksi: string,
  times: {
    jamMasukBaru?: string | null;
    jamPulangBaru?: string | null;
    jamMasukLemburBaru?: string | null;
    jamPulangLemburBaru?: string | null;
  }
): {
  jamMasukBaru: Date | null;
  jamPulangBaru: Date | null;
  jamMasukLemburBaru: Date | null;
  jamPulangLemburBaru: Date | null;
} {
  const toStored = (v: string | null | undefined): Date | null =>
    v ? new Date(`1970-01-01T${v}:00.000Z`) : null;
  const keep = (v: string | null | undefined, written: boolean): Date | null =>
    written ? toStored(v) : null;

  // koreksi_pulang_lembur: jamPulangBaru opsional (hanya disimpan bila
  // diisi; absensi yang sudah punya jamPulang tidak ditimpa).
  const pulangLemburJenis = jenisKoreksi === 'koreksi_pulang_lembur';
  return {
    jamMasukBaru: keep(times.jamMasukBaru, jenisMenulisMasuk(jenisKoreksi)),
    jamPulangBaru: pulangLemburJenis
      ? toStored(times.jamPulangBaru)
      : keep(times.jamPulangBaru, jenisMenulisPulang(jenisKoreksi)),
    // jamMasukLemburBaru tidak ditulis oleh keempat jenis koreksi saat ini
    // (D-4: koreksi lembur hanya memakai jamPulangLembur).
    jamMasukLemburBaru: null,
    jamPulangLemburBaru: pulangLemburJenis ? toStored(times.jamPulangLemburBaru) : null,
  };
}

/**
 * Convert the raw "jam" values stored on correction rows (HH:MM wall-clock
 * times read as UTC on the 1970-01-01 epoch) into real UTC instants that,
 * when rendered in Asia/Jakarta, show the intended WIB wall-clock time on
 * the given attendance date.
 */
function rawUtcWallClockToWibInstant(baseDate: Date, rawUtcTime: Date): Date {
  // Determine the Jakarta calendar day of the base instant
  // (shift +7h, then read the UTC date fields).
  const jakartaDay = new Date(baseDate.getTime() + WIB_OFFSET_MS);
  const ms = Date.UTC(
    jakartaDay.getUTCFullYear(),
    jakartaDay.getUTCMonth(),
    jakartaDay.getUTCDate(),
    rawUtcTime.getUTCHours(),
    rawUtcTime.getUTCMinutes()
  );
  return new Date(ms - WIB_OFFSET_MS);
}

async function buildAttendanceUpdateForCorrection(
  attendance: {
    tanggal: Date;
    jamMasukLembur: Date | null;
    jamPulangLembur: Date | null;
    keterangan: string | null;
  },
  correction: {
    employeeId: string | null;
    jenisKoreksi: string;
    jamMasukBaru: Date | null;
    jamPulangBaru: Date | null;
    jamMasukLemburBaru: Date | null;
    jamPulangLemburBaru: Date | null;
  }
): Promise<Record<string, any>> {
  const toWib = (raw: Date | null | undefined): Date | null =>
    raw ? rawUtcWallClockToWibInstant(attendance.tanggal, raw) : null;

  const update: Record<string, unknown> = { dikoreksi: true };

  // Jenis koreksi yang valid hanya 4 (lihat attendance.validation.ts):
  // koreksi_masuk, koreksi_pulang, koreksi_keduanya, koreksi_pulang_lembur.
  const isPulangLembur = correction.jenisKoreksi === 'koreksi_pulang_lembur';

  if (correction.jenisKoreksi === 'koreksi_masuk' || correction.jenisKoreksi === 'koreksi_keduanya') {
    update.jamMasuk = toWib(correction.jamMasukBaru);
  }
  // koreksi_pulang_lembur juga menulis jamPulang reguler (jamPulangBaru
  // diwajibkan oleh validasi) sebelum jamPulangLembur.
  if (correction.jenisKoreksi === 'koreksi_pulang' || correction.jenisKoreksi === 'koreksi_keduanya') {
    update.jamPulang = toWib(correction.jamPulangBaru);
  }
  // koreksi_pulang_lembur: jamPulangBaru opsional — hanya menulis jamPulang
  // reguler bila koreksi mengisinya; nilai jamPulang yang sudah ada di
  // absensi dipertahankan (jangan ditimpa).
  if (isPulangLembur) {
    if (correction.jamPulangBaru) update.jamPulang = toWib(correction.jamPulangBaru);
    const pulangLembur = toWib(correction.jamPulangLemburBaru);
    if (pulangLembur) update.jamPulangLembur = pulangLembur;
  }

  // D-4: Koreksi lembur TIDAK mengubah status dasar menjadi 'lembur'. Lembur
  // hanya memperbarui field lembur (jamPulangLembur) di atas record
  // kehadiran reguler; status dasar hadir/terlambat dipertahankan, dan
  // tampilan "Hadir, Lembur"/"Terlambat, Lembur" diturunkan dari field lembur.
  if (correction.jamMasukBaru && correction.employeeId) {
    // Hitung ulang hadir/terlambat dari waktu masuk yang dikoreksi terhadap
    // jadwal kerja karyawan, termasuk toleransi terlambat.
    // - Saat status menjadi "hadir": JANGAN timpa keterangan yang bermakna
    //   (izin/sakit/cuti/perjalanan-dinas). TAPI HAPUS marker stale
    //   "Tidak Hadir" (case-insensitive) jika tersisa dari pembatalan cuti/
    //   perjalanan-dinas sebelumnya.
    // - Saat status menjadi "terlambat": TULIS keterangan "Terlambat" (override).
    const schedule = await getWorkScheduleByEmployeeId(correction.employeeId);
    const correctedMasuk = toWib(correction.jamMasukBaru)!;
    const { status, keterangan } = computeStatusForCheckInWib(correctedMasuk, schedule);
    update.status = status;
    if (keterangan !== null) {
      update.keterangan = keterangan;
    } else if (status === 'hadir' && attendance.keterangan) {
      const existing = attendance.keterangan.trim().toLowerCase();
      if (existing === 'tidak hadir') {
        update.keterangan = null;
      }
    }
  }

  return update;
}

/**
 * Field snapshot absensi yang disimpan di dataSebelum/dataSesudah koreksi
 * (dipakai pembatalan koreksi untuk memverifikasi & memulihkan nilai).
 */
export const CANCELLATION_SNAPSHOT_FIELDS = [
  'jamMasuk',
  'jamPulang',
  'jamMasukLembur',
  'jamPulangLembur',
  'status',
  'keterangan',
  'dikoreksi',
] as const;

/**
 * Ambil subset snapshot dari sebuah baris/objek dan normalisasi Date →
 * ISO string agar perbandingan dengan nilai JSONB (ISO string) konsisten.
 */
function normalizeSnapshot(row: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of CANCELLATION_SNAPSHOT_FIELDS) {
    const value = row?.[field];
    out[field] = value instanceof Date ? value.toISOString() : value ?? null;
  }
  return out;
}

/** Apakah dua snapshot (ISO-normal) memiliki nilai yang sama. */
function snapshotsEqual(a: unknown, b: unknown): boolean {
  return (
    JSON.stringify(normalizeSnapshot(a as Record<string, unknown>)) ===
    JSON.stringify(normalizeSnapshot(b as Record<string, unknown>))
  );
}

/**
 * Apply the corrected times of a correction to the underlying attendance
 * record so that Laporan & Rekap (admin) dan Riwayat Kehadiran (karyawan)
 * menampilkan data yang sudah dikoreksi.
 *
 * `tx` (opsional) adalah client transaksi; default `getDb()`. Saat dipanggil
 * dari dalam transaksi atomik koreksi admin, seluruh baca/tulis di sini ikut
 * berada dalam transaksi yang sama.
 *
 * Mengembalikan `{ dataSebelum, dataSesudah }`: snapshot nilai absensi
 * SEBELUM dan SESUDAH penerapan, untuk disimpan di baris koreksi (fitur
 * pembatalan). `barisDibuatOlehKoreksi` (marker apakah baris absen dibuat
 * oleh koreksi ini) ditambahkan oleh pemanggil karena diketahui dari
 * konteks pemanggil, bukan dari barisnya.
 */
async function applyCorrectionTimesToAttendance(
  correctionId: string,
  tx: Prisma.TransactionClient = getDb()
): Promise<{ dataSebelum: Record<string, unknown>; dataSesudah: Record<string, unknown> } | null> {
  const correction = await tx.attendance_corrections.findUnique({
    where: { id: correctionId },
  });
  if (!correction || !correction.attendanceId) return null;

  const attendance = await tx.attendances.findUnique({
    where: { id: correction.attendanceId },
    select: {
      id: true,
      tanggal: true,
      jamMasuk: true,
      jamPulang: true,
      jamMasukLembur: true,
      jamPulangLembur: true,
      status: true,
      keterangan: true,
      dikoreksi: true,
    },
  });
  if (!attendance) return null;

  const dataSebelum = normalizeSnapshot(attendance);

  const update = await buildAttendanceUpdateForCorrection(
    {
      tanggal: attendance.tanggal,
      jamMasukLembur: attendance.jamMasukLembur,
      jamPulangLembur: attendance.jamPulangLembur,
      keterangan: attendance.keterangan ?? null,
    },
    correction
  );

  await tx.attendances.update({
    where: { id: attendance.id },
    data: update,
  });

  const dataSesudah: Record<string, unknown> = { ...dataSebelum };
  for (const [key, value] of Object.entries(update)) {
    dataSesudah[key] = value instanceof Date ? value.toISOString() : value ?? null;
  }

  return { dataSebelum, dataSesudah };
}

/**
 * Get all attendance corrections for admin with pagination and filtering
 */
export async function getAttendanceCorrections(
  params: AttendanceCorrectionSearchParams
): Promise<AttendanceCorrectionResponse> {
  const { status, jenisKoreksi, adminId, employeeId, tanggal, page = 1, limit = 10 } = params;
  const skip = (page - 1) * limit;
  const db = getDb();

  const where: any = {};

  if (status) where.status = status;
  if (jenisKoreksi) where.jenisKoreksi = jenisKoreksi;
  if (adminId) where.adminId = adminId;
  if (employeeId) where.employeeId = employeeId;
  if (tanggal) {
    // Filter satu hari penuh zona Asia/Jakarta: `tanggal` (YYYY-MM-DD)
    // mewakili 00:00–24:00 WIB, yang tersimpan sebagai rentang UTC
    // [17:00 D-1, 17:00 D).
    const dayDate = new Date(`${tanggal}T00:00:00Z`);
    const { dayStart, dayEndExclusive } = getJakartaDayBounds(dayDate);
    where.tanggal = { gte: dayStart, lt: dayEndExclusive };
  }

  const [data, total] = await Promise.all([
    db.attendance_corrections.findMany({
      skip,
      take: limit,
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        attendances: {
          select: {
            id: true,
            employeeId: true,
            tanggal: true,
            jamMasuk: true,
            jamPulang: true,
            jamMasukLembur: true,
            jamPulangLembur: true,
            status: true,
            dikoreksi: true,
          },
        },
        employee: {
          select: {
            id: true,
            name: true,
            nip: true,
            jabatan: {
              select: {
                kode: true,
                nama: true,
              },
            },
          },
        },
      },
    }),
    db.attendance_corrections.count({ where }),
  ]);

  const normalizedData = data.map(item => ({
    ...item,
    employee: item.employee
      ? { ...item.employee, jabatan: item.employee.jabatan?.nama ?? null }
      : null,
  }));

  return {
    data: normalizedData,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

/**
 * Get attendance correction by ID
 */
export async function getAttendanceCorrectionById(
  id: string
): Promise<any | null> {
  const db = getDb();
  const result = await db.attendance_corrections.findUnique({
    where: { id },
    include: {
      attendances: {
        select: {
          id: true,
          employeeId: true,
          tanggal: true,
          jamMasuk: true,
          jamPulang: true,
          jamMasukLembur: true,
          jamPulangLembur: true,
          status: true,
          dikoreksi: true,
        },
      },
      employee: {
        select: {
          id: true,
          name: true,
          nip: true,
          jabatan: {
            select: {
              kode: true,
              nama: true,
            },
          },
        },
      },
    },
  });

  if (!result) return null;

  return {
    ...result,
    employee: result.employee
      ? { ...result.employee, jabatan: result.employee.jabatan?.nama ?? null }
      : null,
  };
}

/**
 * Create a new attendance correction request
 * For employees to request corrections on their attendance records
 */
export async function createAttendanceCorrection(
  input: CreateAttendanceCorrectionInput & { employeeId: string }
): Promise<any> {
  // Verify employee exists
  const employee = await getEmployeeById(input.employeeId);
  if (!employee) {
    throw new Error('Karyawan tidak ditemukan');
  }

  // Verify attendance exists for this employee on this date
  const attendance = await getAttendanceByEmployeeAndDate(input.employeeId, input.tanggal);
  if (!attendance) {
    throw new Error('Data kehadiran tidak ditemukan');
  }

  // Validasi waktu akhir (nilainya digabung data absensi) — ditolak tanpa
  // menulis apa-apa.
  assertDateNotInFuture(input.tanggal);
  assertCorrectionTimesForInput(input.jenisKoreksi, input, attendance);

  const db = getDb();
  // Create attendance correction
  const correction = await db.attendance_corrections.create({
    data: {
      tanggal: input.tanggal,
      attendanceId: attendance.id,
      employeeId: input.employeeId,
      jenisKoreksi: input.jenisKoreksi,
      deskripsi: input.deskripsi,
      ...storeTimesForJenis(input.jenisKoreksi, input),
      status: 'pending' as AttendanceCorrectionStatus,
    },
    include: {
      attendances: {
        select: {
          id: true,
          employeeId: true,
          tanggal: true,
          jamMasuk: true,
          jamPulang: true,
          jamMasukLembur: true,
          jamPulangLembur: true,
          status: true,
          dikoreksi: true,
        },
      },
      employee: {
        select: {
          id: true,
          name: true,
          nip: true,
          jabatan: {
            select: {
              kode: true,
              nama: true,
            },
          },
        },
      },
    },
  });

  return {
    ...correction,
    employee: correction.employee
      ? { ...correction.employee, jabatan: correction.employee.jabatan?.nama ?? null }
      : null,
  };
}

/**
 * Create attendance correction by admin
 * Admin can create correction with just employeeId + tanggal (attendanceId is optional)
 * If attendanceId not provided, will look up attendance by employee + date
 */
export async function createAdminAttendanceCorrection(
  input: z.infer<typeof createAdminAttendanceCorrectionSchema> & { adminId: string }
): Promise<any> {
  // Input is already validated & parsed by the API route (createAdminAttendanceCorrectionSchema),
  // so `tanggal` is already a Date object here. Do not re-parse it.
  const validatedInput = input;

  // Verify employee exists
  const employee = await getEmployeeById(validatedInput.employeeId);
  if (!employee) {
    throw new Error('Karyawan tidak ditemukan');
  }

  // Verifikasi tanggal & nilai akhir SEBELUM menulis apa pun, sehingga
  // penolakan (termasuk "jam masuk belum ada") tidak meninggalkan baris
  // absen baru. Bila baris belum ada, nilai absensi dianggap null.
  assertDateNotInFuture(validatedInput.tanggal);
  const existingAttendance = await getAttendanceByEmployeeAndDate(
    validatedInput.employeeId,
    validatedInput.tanggal
  );
  assertCorrectionTimesForInput(
    validatedInput.jenisKoreksi,
    validatedInput,
    existingAttendance ?? null
  );

  // Look up attendance by employee and date; bila tanggal belum punya baris
  // data, baris dibuat di sini (P1). Hari libur rutin ditolak dengan error
  // ramah + daftar tanggal tersedia.
  //
  // Seluruh operasi TULIS (ensure P1 → create koreksi → apply ke absen →
  // tandai approved) berjalan dalam SATU transaksi atomik agar tidak ada
  // setengah-kerja bila salah satu gagal. Pada race constraint unik
  // (P2002) seluruh transaksi diulang SATU KALI (bukan lookup ulang di
  // transaksi yang sama).
  const correction = await runUniqueConflictRetry(async (tx: Prisma.TransactionClient) => {
    const attendance = await ensureAttendanceForCorrection(
      validatedInput.employeeId,
      validatedInput.tanggal,
      tx
    );

    // Create attendance correction
    const created = await tx.attendance_corrections.create({
      data: {
        employeeId: validatedInput.employeeId,
        adminId: input.adminId,
        attendanceId: attendance.id,
        tanggal: validatedInput.tanggal,
        jenisKoreksi: validatedInput.jenisKoreksi,
        deskripsi: validatedInput.deskripsi,
        ...storeTimesForJenis(validatedInput.jenisKoreksi, validatedInput),
        status: 'pending' as AttendanceCorrectionStatus,
      },
      include: {
        attendances: {
          select: {
            id: true,
            employeeId: true,
            tanggal: true,
            jamMasuk: true,
            jamPulang: true,
            jamMasukLembur: true,
            jamPulangLembur: true,
            status: true,
            dikoreksi: true,
          },
        },
        employee: {
          select: {
            id: true,
            name: true,
            nip: true,
            jabatan: {
              select: {
                kode: true,
                nama: true,
              },
            },
          },
        },
        adminPerson: {
          select: {
            id: true,
            name: true,
            nip: true,
          },
        },
      },
    });

    // Apply the correction to the attendance record immediately so that
    // Laporan & Rekap (admin) dan Riwayat Kehadiran (karyawan) menampilkan
    // data yang sudah dikoreksi. Snapshot sebelum/ sesudah diambil di sini
    // untuk fitur pembatalan (restore + verifikasi).
    const snapshot = await applyCorrectionTimesToAttendance(created.id, tx);

    // Koreksi langsung diterapkan oleh admin, tandai statusnya approved.
    // Sertakan dataSebelum/dataSesudah; marker barisDibuatOlehKoreksi di
    // dataSebelum menandakan apakah baris absen dibuat oleh koreksi ini.
    const updatedCorrection = await tx.attendance_corrections.update({
      where: { id: created.id },
      data: {
        status: 'approved' as AttendanceCorrectionStatus,
        approvedAt: new Date(),
        approvedById: input.adminId,
        ...(snapshot
          ? {
              dataSebelum: {
                ...snapshot.dataSebelum,
                barisDibuatOlehKoreksi: attendance.dibuatBaru,
              } as Prisma.InputJsonValue,
              dataSesudah: snapshot.dataSesudah as Prisma.InputJsonValue,
            }
          : {}),
      },
    });

    return {
      ...created,
      ...updatedCorrection,
      employee: created.employee
        ? { ...created.employee, jabatan: created.employee.jabatan?.nama ?? null }
        : null,
    };
  });

  return correction;
}

/**
 * Create admin activity log
 */
export async function createAdminActivityLog(params: {
  adminId: string;
  actionType: string;
  entityId: string;
  entityType: string;
  action: string;
  reason?: string;
  notes?: string;
  metadata?: any;
}) {
  const db = getDb();
  return await db.admin_activity_logs.create({
    data: {
      adminId: params.adminId,
      actionType: params.actionType,
      entityId: params.entityId,
      entityType: params.entityType,
      action: params.action,
      reason: params.reason || null,
      notes: params.notes || null,
      metadata: params.metadata ? JSON.stringify(params.metadata) : undefined,
    },
  });
}

/**
 * Batalkan koreksi absensi yang sudah disetujui (status 'approved').
 *
 * Hanya boleh dilakukan oleh admin. Syarat:
 *  - koreksi statusnya 'approved' dan dataSebelum tersimpan (koreksi lama
 *    tanpa snapshot ditolak dengan pesan jelas);
 *  - tidak ada koreksi approved yang lebih baru untuk baris absen yang sama;
 *  - nilai absensi sekarang sama dengan dataSesudah (belum diubah setelah
 *    koreksi diterapkan);
 *  - bila baris absen dibuat oleh koreksi ini, tidak boleh ada
 *    quiz_submissions yang mereferensinya.
 *
 * Semua aksi berada dalam SATU transaksi atomik (db.$transaction):
 *  - pulihkan absensi ke dataSebelum;
 *  - bila baris dibuat oleh koreksi ini: null-kan attendanceId pada SEMUA
 *    koreksi yang mereferensinya, lalu hapus baris absen (FK
 *    attendance_corrections onDelete Cascade);
 *  - guard updateMany status 'approved' → 'dibatalkan' (count === 1);
 *  - catat di admin_activity_logs.
 */
export async function cancelAttendanceCorrection(
  id: string,
  adminId: string,
  alasan: string
): Promise<any> {
  const db = getDb();

  const result = await db.$transaction(async (tx: Prisma.TransactionClient) => {
    // 1. Ambil koreksi.
    const correction = await tx.attendance_corrections.findUnique({
      where: { id },
    });
    if (!correction) {
      throw new Error('Permintaan koreksi tidak ditemukan');
    }

    // 2. Status harus 'approved'.
    if (correction.status !== 'approved') {
      throw new Error(
        'Koreksi hanya dapat dibatalkan bila statusnya "disetujui" (approved). ' +
        `Status saat ini: ${correction.status}.`
      );
    }

    // 3. dataSebelum wajib tersimpan (koreksi lama tanpa snapshot ditolak).
    if (!correction.dataSebelum) {
      throw new Error(
        'Koreksi ini tidak memiliki data sebelum koreksi sehingga tidak dapat ' +
        'dibatalkan. Ini kemungkinan koreksi lama yang dibuat sebelum fitur ' +
        'pembatalan tersedia.'
      );
    }
    if (!correction.attendanceId) {
      throw new Error('Koreksi ini tidak terkait baris absensi, sehingga tidak dapat dibatalkan.');
    }

    const dataSebelum = correction.dataSebelum as Record<string, unknown>;
    const dataSesudah = correction.dataSesudah as Record<string, unknown>;
    const dibuatBaru = dataSebelum.barisDibuatOlehKoreksi === true;

    // 4. Tolak bila ada koreksi approved yang lebih baru untuk absen sama.
    const newerApproved = await tx.attendance_corrections.findFirst({
      where: {
        attendanceId: correction.attendanceId,
        status: 'approved',
        id: { not: correction.id },
        createdAt: { gt: correction.createdAt },
      },
      select: { id: true },
    });
    if (newerApproved) {
      throw new Error(
        'Ada koreksi lain yang lebih baru dan sudah disetujui untuk data absensi ' +
        'yang sama. Batalkan koreksi yang lebih baru terlebih dahulu.'
      );
    }

    // 5. Nilai absensi sekarang harus sama dengan dataSesudah.
    const attendance = await tx.attendances.findUnique({
      where: { id: correction.attendanceId },
      select: {
        jamMasuk: true,
        jamPulang: true,
        jamMasukLembur: true,
        jamPulangLembur: true,
        status: true,
        keterangan: true,
        dikoreksi: true,
      },
    });
    if (!attendance) {
      throw new Error('Data absensi terkait tidak ditemukan.');
    }
    if (!snapshotsEqual(attendance, dataSesudah)) {
      throw new Error(
        'Data absensi saat ini tidak sama dengan data yang tercatat setelah ' +
        'koreksi diterapkan, sehingga koreksi tidak dapat dibatalkan.'
      );
    }

    // 6. Bila baris dibuat oleh koreksi ini, tolak bila ada quiz_submissions.
    if (dibuatBaru) {
      const quizCount = await tx.quiz_submissions.count({
        where: { attendanceId: correction.attendanceId },
      });
      if (quizCount > 0) {
        throw new Error(
          'Baris absensi ini dibuat oleh koreksi dan sudah memiliki jawaban kuis ' +
          'yang terikat, sehingga koreksi tidak dapat dibatalkan.'
        );
      }
    }

    // 7. Pulihkan absensi ke dataSebelum.
    // Nilai di dataSebelum (JSONB): tanggal disimpan sebagai ISO string,
    // jadi konversi kembali ke Date untuk field DateTime.
    const DATE_SNAPSHOT_FIELDS = new Set([
      'jamMasuk',
      'jamPulang',
      'jamMasukLembur',
      'jamPulangLembur',
    ]);
    const restore: Record<string, unknown> = {};
    for (const field of CANCELLATION_SNAPSHOT_FIELDS) {
      const value = dataSebelum[field];
      if (value === null || value === undefined) {
        restore[field] = null;
      } else if (field === 'dikoreksi') {
        restore[field] = Boolean(value);
      } else if (DATE_SNAPSHOT_FIELDS.has(field)) {
        restore[field] = value instanceof Date ? value : new Date(String(value));
      } else {
        restore[field] = value;
      }
    }
    await tx.attendances.update({
      where: { id: correction.attendanceId },
      data: restore,
    });

    // 8. Bila baris dibuat oleh koreksi: null-kan semua koreksi yang
    //    mereferensinya, lalu hapus baris absen (FK Cascade).
    if (dibuatBaru) {
      await tx.attendance_corrections.updateMany({
        where: { attendanceId: correction.attendanceId },
        data: { attendanceId: null },
      });
      await tx.attendances.delete({
        where: { id: correction.attendanceId },
      });
    }

    // 9. Guard transisi: approved → dibatalkan (hanya jika masih 'approved').
    const now = new Date();
    const guard = await tx.attendance_corrections.updateMany({
      where: { id: correction.id, status: 'approved' },
      data: {
        status: 'dibatalkan',
        dibatalkanPada: now,
        dibatalkanOlehId: adminId,
        alasanPembatalan: alasan,
      },
    });
    if (guard.count !== 1) {
      throw new Error(
        'Koreksi sudah tidak dalam status approved; pembatalan gagal ' +
        '(kemungkinan koreksi sudah dibatalkan atau diubah oleh admin lain).'
      );
    }

    // 10. Catat di admin_activity_logs (dalam transaksi yang sama).
    await tx.admin_activity_logs.create({
      data: {
        adminId,
        actionType: 'attendance_correction_cancellation',
        entityId: correction.id,
        entityType: 'attendance_corrections',
        action: 'Koreksi absensi dibatalkan',
        reason: alasan,
        metadata: JSON.stringify({
          attendanceId: correction.attendanceId,
          barisDibuatOlehKoreksi: dibuatBaru,
          dataSebelum,
        }),
      },
    });

    return {
      id: correction.id,
      status: 'dibatalkan',
      dibatalkanPada: now,
      dibatalkanOlehId: adminId,
      alasanPembatalan: alasan,
    };
  });

  return result;
}

/**
 * Update attendance correction status (admin approval/rejection)
 * Admin can approve corrections and the system will update the attendance record
 */
export async function updateAttendanceCorrectionStatus(
  id: string,
  adminId: string,
  input: UpdateAttendanceCorrectionInput
): Promise<any> {
  const db = getDb();
  const correction = await db.attendance_corrections.findUnique({
    where: { id },
    include: {
      attendances: {
        select: {
          id: true,
          employeeId: true,
          tanggal: true,
          jamMasuk: true,
          jamPulang: true,
          jamMasukLembur: true,
          jamPulangLembur: true,
          status: true,
          keterangan: true,
          dikoreksi: true,
        },
      },
    },
  });

  if (!correction) {
    throw new Error('Permintaan koreksi tidak ditemukan');
  }

  // 'dibatalkan' tidak dapat disetel lewat endpoint [id]/status —
  // pembatalan koreksi hanya boleh lewat endpoint [id]/cancel. Skema
  // Zod sudah menolak 'dibatalkan'; pengecekan ini guard tambahan.
  if ((input.status as string) === 'dibatalkan') {
    throw new Error(
      "Status 'dibatalkan' tidak dapat disetel lewat endpoint ini. " +
      'Gunakan endpoint pembatalan koreksi untuk membatalkan koreksi yang sudah disetujui.'
    );
  }

  // Get admin info
  const admin = await db.employees.findUnique({
    where: { id: adminId, role: 'admin' },
    select: {
      id: true,
      name: true,
      nip: true,
    },
  });

  if (!admin) {
    throw new Error('Admin tidak ditemukan');
  }

  // Validasi nilai akhir koreksi SEBELUM transisi status: bila aturan
  // (jam masuk ada, jam pulang > jam masuk, lembur > pulang, lembur maks
  // 20:00) dilanggar, koreksi ditolak tanpa mengubah status baris (tetap
  // 'pending') dan tanpa menyentuh data absensi.
  if (input.status === 'approved') {
    assertStoredCorrectionTimesValid(
      {
        jenisKoreksi: correction.jenisKoreksi,
        jamMasukBaru: correction.jamMasukBaru,
        jamPulangBaru: correction.jamPulangBaru,
        jamPulangLemburBaru: correction.jamPulangLemburBaru,
      },
      correction.attendances ?? null
    );
  }

  // Guard atomik: transisi pending → approved/rejected hanya boleh dilakukan
  // sekali (anti double-apply / race) DAN seluruh write (transisi guard,
  // apply ke absen, update akhir koreksi) berada dalam SATU transaksi
  // atomik. Guard updateMany status 'pending' tetap ada, di dalam transaksi.
  const updatedCorrection = await db.$transaction(async (tx: Prisma.TransactionClient) => {
    const pendingTransition = await tx.attendance_corrections.updateMany({
      where: { id, status: 'pending' },
      data: { status: input.status },
    });
    if (pendingTransition.count !== 1) {
      throw new Error('Permintaan koreksi sudah tidak dalam status pending');
    }

    // If approved, apply the corrected times to the attendance record so
    // Laporan & Rekap dan Riwayat Kehadiran menampilkan data yang dikoreksi.
    // Snapshot dataSebelum/dataSesudah disimpan di baris koreksi untuk
    // mendukung fitur pembatalan. (Jalur approval hanya
    // pending→approved untuk baris yang sudah ada, jadi marker
    // barisDibuatOlehKoreksi tidak diperlukan di sini.)
    let snapshot: { dataSebelum: Record<string, unknown>; dataSesudah: Record<string, unknown> } | null = null;
    if (input.status === 'approved' && correction.attendanceId) {
      snapshot = await applyCorrectionTimesToAttendance(id, tx);
    }

    // Update attendance correction with status and admin notes.
    // approvedById/approvedAt hanya terisi saat approved; rejection
    // menyimpan alasanPenolakan.
    return tx.attendance_corrections.update({
      where: { id },
      data: {
        catatanAdmin: input.catatanAdmin || null,
        alasanPenolakan: input.status === 'rejected' ? input.alasanPenolakan || null : null,
        approvedAt: input.status === 'approved' ? new Date() : null,
        approvedById: input.status === 'approved' ? adminId : null,
        ...(snapshot
          ? {
              dataSebelum: snapshot.dataSebelum as Prisma.InputJsonValue,
              dataSesudah: snapshot.dataSesudah as Prisma.InputJsonValue,
            }
          : {}),
      },
      include: {
        attendances: {
          select: {
            id: true,
            employeeId: true,
            tanggal: true,
            jamMasuk: true,
            jamPulang: true,
            jamMasukLembur: true,
            jamPulangLembur: true,
            status: true,
            dikoreksi: true,
          },
        },
        employee: {
          select: {
            id: true,
            name: true,
            nip: true,
            jabatan: {
              select: {
                kode: true,
                nama: true,
              },
            },
          },
        },
        adminPerson: {
          select: {
            id: true,
            name: true,
            nip: true,
          },
        },
      },
    });
  });

  // Note: Data karyawan and jabatan are now included in attendance correction response
  // No need for separate audit log since data is now saved to attendance corrections

  // Normalize jabatan from object to string for React compatibility
  return {
    ...updatedCorrection,
    employee: updatedCorrection.employee
      ? { ...updatedCorrection.employee, jabatan: updatedCorrection.employee.jabatan?.nama ?? null }
      : null,
  };
}