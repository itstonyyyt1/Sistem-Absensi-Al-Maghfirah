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
import { getJakartaDayStart, getDayIndexInJakarta } from '@/lib/utils';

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
 * kehadiran yang bisa dikoreksi pada hari libur). Aman dari race karena
 * constraint unik @@unique([employeeId, tanggal]) — bila create bentrok
 * (P2000), ulangi lookup.
 */
export async function ensureAttendanceForCorrection(
  employeeId: string,
  date: Date
): Promise<{ id: string; tanggal: Date }> {
  const found = await getAttendanceByEmployeeAndDate(employeeId, date);
  if (found) return found;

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

  const db = getDb();
  const tanggal = getJakartaDayStart(date);
  try {
    const created = await db.attendances.create({
      data: {
        employeeId,
        tanggal,
        // Baris yang dibuat dari koreksi dimulai sebagai hadir tanpa jam;
        // jam & status koreksi ditimpa oleh applyCorrectionTimesToAttendance.
        status: 'hadir',
        dikoreksi: true,
      },
    });
    return { id: created.id, tanggal: created.tanggal };
  } catch (error: any) {
    // Bentrok constraint unik (race create ganda) → baris sudah ada,
    // cukup ulangi lookup.
    if (error?.code === 'P2000' || /Unique constraint/i.test(error?.message || '')) {
      const existing = await getAttendanceByEmployeeAndDate(employeeId, date);
      if (existing) return existing;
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
  if (
    correction.jenisKoreksi === 'koreksi_pulang' ||
    correction.jenisKoreksi === 'koreksi_keduanya' ||
    isPulangLembur
  ) {
    update.jamPulang = toWib(correction.jamPulangBaru);
  }
  if (isPulangLembur) {
    const pulangLembur = toWib(correction.jamPulangLemburBaru ?? correction.jamPulangBaru);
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
 * Apply the corrected times of a correction to the underlying attendance
 * record so that Laporan & Rekap (admin) dan Riwayat Kehadiran (karyawan)
 * menampilkan data yang sudah dikoreksi.
 */
async function applyCorrectionTimesToAttendance(correctionId: string) {
  const db = getDb();
  const correction = await db.attendance_corrections.findUnique({
    where: { id: correctionId },
  });
  if (!correction || !correction.attendanceId) return;

  const attendance = await db.attendances.findUnique({
    where: { id: correction.attendanceId },
  });
  if (!attendance) return;

  const update = await buildAttendanceUpdateForCorrection(attendance, correction);

  await db.attendances.update({
    where: { id: attendance.id },
    data: update,
  });
}

/**
 * Get all attendance corrections for admin with pagination and filtering
 */
export async function getAttendanceCorrections(
  params: AttendanceCorrectionSearchParams
): Promise<AttendanceCorrectionResponse> {
  const { status, jenisKoreksi, adminId, page = 1, limit = 10 } = params;
  const skip = (page - 1) * limit;
  const db = getDb();

  const where: any = {};

  if (status) where.status = status;
  if (jenisKoreksi) where.jenisKoreksi = jenisKoreksi;
  if (adminId) where.adminId = adminId;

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

  const db = getDb();
  // Create attendance correction
  const correction = await db.attendance_corrections.create({
    data: {
      tanggal: input.tanggal,
      attendanceId: attendance.id,
      employeeId: input.employeeId,
      jenisKoreksi: input.jenisKoreksi,
      deskripsi: input.deskripsi,
      jamMasukBaru: input.jamMasukBaru ? new Date(`1970-01-01T${input.jamMasukBaru}:00.000Z`) : null,
      jamPulangBaru: input.jamPulangBaru ? new Date(`1970-01-01T${input.jamPulangBaru}:00.000Z`) : null,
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

  // Look up attendance by employee and date; bila tanggal belum punya baris
  // data, baris dibuat di sini (P1). Hari libur rutin ditolak dengan error
  // ramah + daftar tanggal tersedia.
  const attendance = await ensureAttendanceForCorrection(validatedInput.employeeId, validatedInput.tanggal);

  const db = getDb();
  // Create attendance correction
  const correction = await db.attendance_corrections.create({
    data: {
      employeeId: validatedInput.employeeId,
      adminId: input.adminId,
      attendanceId: attendance.id,
      tanggal: validatedInput.tanggal,
      jenisKoreksi: validatedInput.jenisKoreksi,
      deskripsi: validatedInput.deskripsi,
      jamMasukBaru: validatedInput.jamMasukBaru ? new Date(`1970-01-01T${validatedInput.jamMasukBaru}:00.000Z`) : null,
      jamPulangBaru: validatedInput.jamPulangBaru ? new Date(`1970-01-01T${validatedInput.jamPulangBaru}:00.000Z`) : null,
      jamMasukLemburBaru: validatedInput.jamMasukLemburBaru ? new Date(`1970-01-01T${validatedInput.jamMasukLemburBaru}:00.000Z`) : null,
      jamPulangLemburBaru: validatedInput.jamPulangLemburBaru ? new Date(`1970-01-01T${validatedInput.jamPulangLemburBaru}:00.000Z`) : null,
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
  // data yang sudah dikoreksi.
  await applyCorrectionTimesToAttendance(correction.id);

  // Koreksi langsung diterapkan oleh admin, tandai statusnya approved
  const updatedCorrection = await db.attendance_corrections.update({
    where: { id: correction.id },
    data: {
      status: 'approved' as AttendanceCorrectionStatus,
      approvedAt: new Date(),
      approvedById: input.adminId,
    },
  });

  return {
    ...correction,
    ...updatedCorrection,
    employee: correction.employee
      ? { ...correction.employee, jabatan: correction.employee.jabatan?.nama ?? null }
      : null,
  };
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

  // Guard atomik: transisi pending → approved/rejected hanya boleh dilakukan
  // sekali (anti double-apply / race). updateMany dengan kondisi status
  // 'pending' memastikan hanya satu pemroses yang menang.
  const pendingTransition = await db.attendance_corrections.updateMany({
    where: { id, status: 'pending' },
    data: { status: input.status },
  });
  if (pendingTransition.count !== 1) {
    throw new Error('Permintaan koreksi sudah tidak dalam status pending');
  }

  // If approved, apply the corrected times to the attendance record so
  // Laporan & Rekap dan Riwayat Kehadiran menampilkan data yang dikoreksi.
  if (input.status === 'approved' && correction.attendanceId) {
    const attendance = correction.attendances;
    if (attendance) {
      const attendanceUpdateData = await buildAttendanceUpdateForCorrection(
        {
          tanggal: attendance.tanggal,
          jamMasukLembur: attendance.jamMasukLembur,
          jamPulangLembur: attendance.jamPulangLembur,
          keterangan: attendance.keterangan ?? null,
        },
        correction
      );
      await db.attendances.update({
        where: { id: correction.attendanceId },
        data: attendanceUpdateData,
      });
    }
  }

  // Update attendance correction with status and admin notes.
  // approvedById/approvedAt hanya terisi saat approved; rejection
  // menyimpan alasanPenolakan.
  const updatedCorrection = await db.attendance_corrections.update({
    where: { id },
    data: {
      catatanAdmin: input.catatanAdmin || null,
      alasanPenolakan: input.status === 'rejected' ? input.alasanPenolakan || null : null,
      approvedAt: input.status === 'approved' ? new Date() : null,
      approvedById: input.status === 'approved' ? adminId : null,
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