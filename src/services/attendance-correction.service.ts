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

// Jakarta (WIB) is UTC+7
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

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

  const isMasukLembur =
    correction.jenisKoreksi === 'koreksi_masuk_lembur' ||
    correction.jenisKoreksi === 'koreksi_lembur_keduanya';
  const isPulangLembur =
    correction.jenisKoreksi === 'koreksi_pulang_lembur' ||
    correction.jenisKoreksi === 'koreksi_lembur_keduanya';

  if (correction.jenisKoreksi === 'koreksi_masuk' || correction.jenisKoreksi === 'koreksi_keduanya') {
    update.jamMasuk = toWib(correction.jamMasukBaru);
  }
  if (correction.jenisKoreksi === 'koreksi_pulang' || correction.jenisKoreksi === 'koreksi_keduanya') {
    update.jamPulang = toWib(correction.jamPulangBaru);
  }
  if (isMasukLembur) {
    const masukLembur = toWib(correction.jamMasukLemburBaru ?? correction.jamMasukBaru);
    if (masukLembur) update.jamMasukLembur = masukLembur;
  }
  if (isPulangLembur) {
    const pulangLembur = toWib(correction.jamPulangLemburBaru ?? correction.jamPulangBaru);
    if (pulangLembur) update.jamPulangLembur = pulangLembur;
  }

  // D-4: Koreksi lembur TIDAK mengubah status dasar menjadi 'lembur'. Lembur
  // hanya memperbarui field lembur (jamMasukLembur/jamPulangLembur) di atas
  // record kehadiran reguler; status dasar hadir/terlambat dipertahankan, dan
  // tampilan "Hadir, Lembur"/"Terlambat, Lembur" diturunkan dari field lembur.
  if (correction.jamMasukBaru && correction.employeeId) {
    // Hitung ulang hadir/terlambat dari waktu masuk yang dikoreksi
    // terhadap jadwal kerja karyawan
    const schedule = await getWorkScheduleByEmployeeId(correction.employeeId);
    const [scheduledHour, scheduledMinute] = (schedule?.jamMasuk || '08:00').split(':').map(Number);
    const scheduledMinutes = scheduledHour * 60 + scheduledMinute;
    const correctedMasuk = toWib(correction.jamMasukBaru)!;
    const wibMinutes =
      (correctedMasuk.getUTCHours() + 7) * 60 + correctedMasuk.getUTCMinutes();
    const terlambat = wibMinutes > scheduledMinutes;
    update.status = terlambat ? 'terlambat' : 'hadir';
    update.keterangan = terlambat ? 'Terlambat' : null;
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
      attendanceId: null,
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

  // Look up attendance by employee and date
  const attendance = await getAttendanceByEmployeeAndDate(validatedInput.employeeId, validatedInput.tanggal);
  if (!attendance) {
    throw new Error('Data kehadiran untuk karyawan tersebut pada tanggal yang dipilih tidak ditemukan. Pastikan karyawan sudah melakukan absen.');
  }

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
          dikoreksi: true,
        },
      },
    },
  });

  if (!correction) {
    throw new Error('Permintaan koreksi tidak ditemukan');
  }

  if (correction.status !== 'pending') {
    throw new Error('Permintaan koreksi sudah tidak dalam status pending');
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
        },
        correction
      );
      await db.attendances.update({
        where: { id: correction.attendanceId },
        data: attendanceUpdateData,
      });
    }
  }

  // Update attendance correction with status and admin notes
  const updatedCorrection = await db.attendance_corrections.update({
    where: { id },
    data: {
      status: input.status,
      catatanAdmin: input.catatanAdmin || null,
      alasanPenolakan: input.status === 'rejected' ? input.alasanPenolakan || null : null,
      approvedAt: input.status === 'approved' ? new Date() : null,
      approvedById: adminId,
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