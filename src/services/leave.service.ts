import { getDb } from '@/lib/db';
import { getDayIndexInJakarta, getCurrentJakartaDateTime } from '@/lib/utils';
import {
  CreateLeaveRequestInput,
  UpdateLeaveRequestInput,
  LeaveRequestSearchParams,
  LeaveRequestResponse,
  LeaveRequestListItem,
} from '@/validations/leave.validation';
import { isHoliday } from '@/services/holiday.service';
import { getEmployeeById } from '@/services/employee.service';
import {
  getRoutineHolidayDays,
  DAY_NAMES_ID,
  isRoutineHoliday,
} from '@/services/routine-holiday.service';

/**
 * Maximum leave days per year
 */
const MAX_LEAVE_DAYS_PER_YEAR = 12;

/**
 * Check if a date is a weekend (Sabtu/Minggu) in JAKARTA time.
 * The server (Vercel) runs UTC, so local getDay() can disagree with the
 * Jakarta day of week around UTC rollover; use the Jakarta day index instead.
 */
export function isWeekend(date: Date): boolean {
  const dayIndex = getDayIndexInJakarta(date); // 0 = Minggu, 6 = Sabtu
  return dayIndex === 0 || dayIndex === 6;
}

/**
 * Check if a date is a non-working day:
 * - a specific (national / Yayasan-special) holiday, OR
 * - a routine holiday per active admin config (namaHari record rutin).
 * Weekends are NOT hardcoded here; whether Sabtu/Minggu are non-working
 * follows the routine-holiday configuration (see isRoutineHoliday).
 */
export async function isNonWorkingDay(date: Date): Promise<boolean> {
  const holidayResult = await isHoliday(date);
  if (holidayResult.isHoliday) {
    return true;
  }
  return await isRoutineHoliday(date);
}

/**
 * Count non-working days between two dates inclusive.
 * Inputs are UTC-midnight instants of calendar days; iterate day-by-day
 * with UTC setters (server-local setDate can drift around UTC rollover).
 */
export async function countNonWorkingDays(tanggalMulai: Date, tanggalSelesai: Date): Promise<number> {
  let nonWorkingDays = 0;
  const currentDate = new Date(tanggalMulai.getTime());

  while (currentDate.getTime() <= tanggalSelesai.getTime()) {
    if (await isNonWorkingDay(currentDate)) {
      nonWorkingDays++;
    }
    currentDate.setUTCDate(currentDate.getUTCDate() + 1);
  }

  return nonWorkingDays;
}

/**
 * Calculate working days between two dates (excluding weekends and holidays)
 */
export async function calculateWorkingDays(tanggalMulai: Date, tanggalSelesai: Date): Promise<number> {
  const totalDays = Math.ceil(
    (tanggalSelesai.getTime() - tanggalMulai.getTime()) / (1000 * 60 * 60 * 24)
  ) + 1; // Add 1 to include both start and end dates

  const nonWorkingDays = await countNonWorkingDays(tanggalMulai, tanggalSelesai);

  return Math.max(1, totalDays - nonWorkingDays);
}

/**
 * Maps a unified status filter to the per-table status values.
 * Leave requests use 'approved'/'rejected' while travel (perjalanan dinas)
 * requests use 'disetujui'/'ditolak' — 'pending' is shared by both.
 */
function mapStatusFilter(status?: string): { leaveStatus?: string; travelStatus?: string } {
  switch (status) {
    case 'approved':
    case 'disetujui':
      return { leaveStatus: 'approved', travelStatus: 'disetujui' };
    case 'rejected':
    case 'ditolak':
      return { leaveStatus: 'rejected', travelStatus: 'ditolak' };
    case 'pending':
      return { leaveStatus: 'pending', travelStatus: 'pending' };
    default:
      // No recognized filter value — return unfiltered.
      return {};
  }
}

/**
 * Builds the Prisma where clause shared by leave + travel list queries
 * (deletedAt, date range filters).
 */
function buildRequestDateWhere(options: {
  month?: number;
  year?: number;
  startDate?: string;
  endDate?: string;
  extra?: Record<string, any>;
}): any {
  const where: any = { deletedAt: null, ...(options.extra ?? {}) };

  // Date filters - filter by period of request (tanggalMulai/tanggalSelesai)
  if (options.month && options.year) {
    // Bounds are UTC-midnight instants of calendar days; use UTC explicitly.
    const tanggalMulaiFilter = new Date(Date.UTC(options.year, options.month - 1, 1)); // First day of month
    const tanggalSelesaiFilter = new Date(Date.UTC(options.year, options.month, 0)); // Last day of month (day 0 of next month)
    where.tanggalMulai = {
      gte: tanggalMulaiFilter,
      lte: tanggalSelesaiFilter,
    };
  } else if (options.startDate || options.endDate) {
    where.OR = [];
    if (options.startDate) {
      where.OR.push({ tanggalMulai: { gte: new Date(`${options.startDate}T00:00:00Z`) } });
    }
    if (options.endDate) {
      where.OR.push({ tanggalSelesai: { lte: new Date(`${options.endDate}T00:00:00Z`) } });
    }
  }

  return where;
}

/**
 * Fetches a page of unified request rows (cuti/izin/sakit + perjalanan dinas)
 * merged from both tables, sorted by createdAt desc, with combined totals.
 */
async function fetchUnifiedRequestPage(options: {
  page: number;
  limit: number;
  employeeId?: string;
  jenis?: string;
  status?: string;
  month?: number;
  year?: number;
  startDate?: string;
  endDate?: string;
}): Promise<LeaveRequestResponse> {
  const {
    page = 1,
    limit = 10,
    employeeId,
    jenis,
    status,
    month,
    year,
    startDate,
    endDate,
  } = options;

  const db = getDb();
  const { leaveStatus, travelStatus } = mapStatusFilter(status);

  // A jenis filter selects exactly one table; otherwise both are queried.
  const includeLeave = !jenis || jenis === 'izin' || jenis === 'sakit' || jenis === 'cuti';
  // "Pengajuan Perjalanan Dinas" (travel requests from employees) is legacy/removed from dashboard.
  // We only include it if explicitly requested by jenis, or if we still want it in history.
  // The user said it is no longer needed on the dashboard.
  const includeTravel = jenis === 'perjalanan-dinas';

  const extra: Record<string, any> = {};
  if (employeeId) extra.employeeId = employeeId;
  if (includeLeave && leaveStatus) extra.status = leaveStatus;
  if (includeLeave && (jenis === 'izin' || jenis === 'sakit' || jenis === 'cuti')) {
    extra.jenis = jenis;
  }

  const leaveWhere = includeLeave
    ? buildRequestDateWhere({ month, year, startDate, endDate, extra })
    : null;

  const travelWhere = includeTravel
    ? buildRequestDateWhere({
        month,
        year,
        startDate,
        endDate,
        extra: {
          ...(employeeId ? { employeeId } : {}),
          ...(travelStatus ? { status: travelStatus } : {}),
        },
      })
    : null;

  const [leaveRows, leaveTotal, travelRows, travelTotal] = await Promise.all([
    leaveWhere
      ? db.leave_requests.findMany({
          where: leaveWhere,
          orderBy: { createdAt: 'desc' },
          include: {
            employee: {
              select: {
                id: true,
                name: true,
                nip: true,
                jabatan: { select: { kode: true, nama: true } },
                sisaCuti: true,
              },
            },
            approvedBy: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        })
      : Promise.resolve([]),
    leaveWhere
      ? db.leave_requests.count({ where: leaveWhere })
      : Promise.resolve(0),
    travelWhere
      ? db.perjalanan_dinas_requests.findMany({
          where: travelWhere,
          orderBy: { createdAt: 'desc' },
          include: {
            employee: {
              select: {
                id: true,
                name: true,
                nip: true,
                jabatan: { select: { kode: true, nama: true } },
                sisaCuti: true,
              },
            },
            approvedBy: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        })
      : Promise.resolve([]),
    travelWhere
      ? db.perjalanan_dinas_requests.count({ where: travelWhere })
      : Promise.resolve(0),
  ]);

  const total = leaveTotal + travelTotal;

  const mapEmployee = (item: any) => ({
    ...item,
    employee: item.employee
      ? { ...item.employee, jabatan: item.employee.jabatan?.nama ?? null }
      : null,
  });

  const leaveMapped: LeaveRequestListItem[] = leaveRows.map(mapEmployee);
  const travelMapped: LeaveRequestListItem[] = travelRows.map((item) =>
    mapEmployee({
      ...item,
      jenis: 'perjalanan-dinas',
      // Travel rows carry no izin-keperluan; keep the unified shape explicit.
      izinKeperluan: null,
    })
  );

  const merged = [...leaveMapped, ...travelMapped].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  const start = (page - 1) * limit;
  const paged = merged.slice(start, start + limit);

  return {
    data: paged,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

/**
 * Get all leave requests for admin with pagination and filtering.
 *
 * Returns a UNIFIED list: leave requests (izin/sakit/cuti) merged with
 * business-trip requests (perjalanan-dinas) so the admin approval screen
 * shows every request type in one interface.
 */
export async function getAllLeaveRequests(
  params: LeaveRequestSearchParams
): Promise<LeaveRequestResponse> {
  const { jenis, status, employeeId, page = 1, limit = 10, month, year, startDate, endDate } =
    params;

  return await fetchUnifiedRequestPage({
    page,
    limit,
    employeeId,
    jenis,
    status,
    month,
    year,
    startDate,
    endDate,
  });
}

/**
 * Get leave requests for a specific employee with optional filters.
 *
 * Returns a UNIFIED list: leave requests (izin/sakit/cuti) merged with
 * business-trip requests (perjalanan-dinas) so the employee "Riwayat
 * Pengajuan" screen shows every request type.
 */
export async function getLeaveRequestsByEmployee(
  employeeId: string,
  options?: {
    jenis?: string;
    status?: string;
    page?: number;
    limit?: number;
    month?: number;
    year?: number;
    startDate?: string;
    endDate?: string;
  }
): Promise<LeaveRequestResponse> {
  const {
    jenis,
    status,
    page = 1,
    limit = 10,
    month,
    year,
    startDate,
    endDate,
  } = options || {};

  return await fetchUnifiedRequestPage({
    page,
    limit,
    employeeId,
    jenis,
    status,
    month,
    year,
    startDate,
    endDate,
  });
}

/**
 * Get leave request by ID
 */
export async function getLeaveRequestById(id: string): Promise<any | null> {
  const db = getDb();
  const result = await db.leave_requests.findUnique({
    where: { id, deletedAt: null },
    include: {
      employee: {
        select: {
          id: true,
          name: true,
          nip: true,
          jabatan: { select: { kode: true, nama: true } },
          sisaCuti: true,
        },
      },
      approvedBy: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });

  if (!result) return null;

  return {
    ...result,
    employee: result.employee
      ? { ...result.employee, jabatan: result.employee.jabatan?.nama ?? null }
      : undefined,
  };
}

/**
 * Get pending leave requests for admin approval
 */
export async function getPendingLeaveRequests(
  adminId: string,
  page = 1,
  limit = 10
): Promise<LeaveRequestResponse> {
  const skip = (page - 1) * limit;
  const db = getDb();

  const [data, total] = await Promise.all([
    db.leave_requests.findMany({
      skip,
      take: limit,
      where: {
        status: 'pending',
        deletedAt: null,
      },
      orderBy: { createdAt: 'desc' },
      include: {
        employee: {
          select: {
            id: true,
            name: true,
            nip: true,
            jabatan: { select: { kode: true, nama: true } },
            sisaCuti: true,
          },
        },
        approvedBy: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    }),
    db.leave_requests.count({
      where: {
        status: 'pending',
        deletedAt: null,
      },
    }),
  ]);

  return {
    data: data.map(item => ({
      ...item,
      employee: item.employee
        ? { ...item.employee, jabatan: item.employee.jabatan?.nama ?? null }
        : null,
    })),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

/**
 * Create a new leave request
 */
export async function createLeaveRequest(
  employeeId: string,
  input: CreateLeaveRequestInput
): Promise<any> {
  const employee = await getEmployeeById(employeeId);
  if (!employee) {
    throw new Error('Karyawan tidak ditemukan');
  }

  const db = getDb();
  // Check if employee already has pending requests for the same period
  const existingPending = await db.leave_requests.findFirst({
    where: {
      employeeId,
      status: 'pending',
      OR: [
        {
          tanggalMulai: { lte: input.tanggalSelesai },
          tanggalSelesai: { gte: input.tanggalMulai },
        },
      ],
      deletedAt: null,
    },
  });

  if (existingPending) {
    throw new Error('Anda sudah memiliki pengajuan cuti/izin yang menunggu persetujuan untuk periode tersebut');
  }

  // Block both directions: also reject leave that overlaps a pending/approved
  // business trip request (perjalanan dinas)
  const overlappingTrip = await db.perjalanan_dinas_requests.findFirst({
    where: {
      employeeId,
      status: { in: ['pending', 'disetujui'] },
      OR: [
        {
          tanggalMulai: { lte: input.tanggalSelesai },
          tanggalSelesai: { gte: input.tanggalMulai },
        },
      ],
      deletedAt: null,
    },
  });

  if (overlappingTrip) {
    throw new Error('Anda memiliki pengajuan perjalanan dinas untuk periode tersebut. Tidak dapat mengajukan cuti/izin.');
  }

  // For cuti, check leave balance
  let durasiHari = 1;
  if (input.jenis === 'cuti') {
    durasiHari = Math.ceil(
      (input.tanggalSelesai.getTime() - input.tanggalMulai.getTime()) / (1000 * 60 * 60 * 24)
    ) + 1;

    if (durasiHari > MAX_LEAVE_DAYS_PER_YEAR) {
      throw new Error(`Cuti tidak boleh lebih dari ${MAX_LEAVE_DAYS_PER_YEAR} hari`);
    }

    // Calculate working days (excluding weekends and holidays)
    const workingDays = await calculateWorkingDays(input.tanggalMulai, input.tanggalSelesai);
    durasiHari = workingDays;

    // Check if employee has enough leave balance
    if (employee.sisaCuti < durasiHari) {
      throw new Error(`Sisa cuti (${employee.sisaCuti} hari) tidak mencukupi untuk permintaan ${durasiHari} hari kerja`);
    }
  } else {
    // For izin/sakit, durasi adalah total hari (weekend juga dihitung)
    durasiHari = Math.ceil(
      (input.tanggalSelesai.getTime() - input.tanggalMulai.getTime()) / (1000 * 60 * 60 * 24)
    ) + 1;
  }

  // For all sick leave (tanpa batasan hari), require doctor's note (lampiran)
  if (input.jenis === 'sakit' && !input.lampiranUrl) {
    throw new Error('Untuk izin sakit, lampiran surat dokter wajib diunggah');
  }

  // Create leave request
  const leaveRequest = await db.leave_requests.create({
    data: {
      employeeId,
      jenis: input.jenis,
      tanggalMulai: input.tanggalMulai,
      tanggalSelesai: input.tanggalSelesai,
      durasiHari: durasiHari,
      alasan: input.alasan,
      lampiranUrl: input.lampiranUrl || null,
      izinKeperluan: input.izinKeperluan || null,
    },
    include: {
      employee: {
        select: {
          id: true,
          name: true,
          nip: true,
          jabatan: { select: { kode: true, nama: true } },
        },
      },
    },
  });

  return {
    ...leaveRequest,
    employee: leaveRequest.employee
      ? { ...leaveRequest.employee, jabatan: leaveRequest.employee.jabatan?.nama ?? null }
      : undefined,
  };
}

/**
 * Create admin activity log
 */
async function createAdminActivityLog(params: {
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

// ===== Attendance record helpers for approved leaves =====
//
// Attendance rows store `tanggal` as 17:00 UTC of the PREVIOUS UTC day,
// which equals 00:00 WIB of the target Jakarta calendar day. All leave
// attendance creation goes through the helpers below so the convention
// stays consistent with the rest of the system (check-in/check-out).

function jakartaDayFromDateUTC(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** 17:00 UTC of the previous day (= 00:00 WIB of the given Jakarta day) */
function jktDayStartUTC(day: Date): Date {
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() - 1, 17, 0, 0, 0));
}

/** 00:00 UTC of the given day — used only to detect legacy rows */
function jktDayLegacyUTC(day: Date): Date {
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
}

/**
 * Create per-day attendance records (status = izin/sakit/cuti) for an
 * approved leave request, skipping weekend/routine-libur days.
 * Idempotent: skips days that already have a record. Returns the number
 * of records created.
 */
async function ensureLeaveAttendanceForRequest(leaveRequest: any): Promise<number> {
  const { employeeId, jenis, tanggalMulai, tanggalSelesai, alasan } = leaveRequest;
  const routineDays = await getRoutineHolidayDays();
  const start = new Date(tanggalMulai);
  const end = new Date(tanggalSelesai);
  const label = jenis === 'cuti' ? 'Cuti' : jenis === 'izin' ? 'Izin' : 'Sakit';

  // Fetch all existing attendance for the period once (covers both the
  // current 17:00-UTC convention and legacy 00:00-UTC rows).
  const rangeStart = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() - 1, 17, 0, 0, 0));
  const rangeEnd = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate() + 1, 17, 0, 0, 0));
  const db = getDb();
  const existing = await db.attendances.findMany({
    where: { employeeId, tanggal: { gte: rangeStart, lt: rangeEnd }, deletedAt: null },
    select: { tanggal: true },
  });
  const coveredDays = new Set<string>();
  for (const att of existing) {
    const t = att.tanggal;
    coveredDays.add(jakartaDayFromDateUTC(new Date(t.getTime() + 7 * 60 * 60 * 1000))); // current convention
    coveredDays.add(jakartaDayFromDateUTC(t)); // legacy 00:00 UTC rows
  }

  const toCreate: { tanggal: Date; status: string; keterangan: string }[] = [];
  const cursor = new Date(start);
  let guard = 0;
  while (cursor.getTime() <= end.getTime() && guard < 400) {
    guard += 1;
    // Create a leave-attendance record only on days that are NOT configured
    // as routine holidays by admin (routineDays). Weekend days are covered by
    // the routine config when the admin includes Sabtu/Minggu; a day is
    // skipped here when and only when it matches the active routine days.
    const dayUTC = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate()));
    if (!routineDays.includes(DAY_NAMES_ID[dayUTC.getUTCDay()])) {
      const dayStr = jakartaDayFromDateUTC(dayUTC);
      if (!coveredDays.has(dayStr)) {
        toCreate.push({
          tanggal: jktDayStartUTC(dayUTC),
          status: jenis,
          keterangan: `${label} - ${alasan || ''}`,
        });
      }
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  for (const rec of toCreate) {
    await db.attendances.create({ data: { employeeId, ...rec } });
  }
  return toCreate.length;
}

/**
 * Delete per-day attendance rows created for an approved leave request when
 * the request is later cancelled (admin "Batalkan Persetujuan").
 *
 * Without this, the pages that read attendances.status directly (riwayat
 * kehadiran, monitoring, rekap bulanan, detail laporan) would keep showing
 * the day as Izin/Sakit/Cuti even after cancellation.
 *
 * - Rows without check-in data (jamMasuk: null) AND without admin correction
 *   (dikoreksi: false) are DELETED. They fall back to synthesized
 *   "Tidak Hadir" / "Libur" / "Libur Rutin" display.
 * - Rows WITH admin correction (dikoreksi: true) are UPDATED: status is
 *   changed from the exemption type (izin/sakit/cuti) to 'tidak-hadir',
 *   PRESERVING jamMasuk, jamPulang, dikoreksi, and all other fields.
 *   This makes corrected rows appear as regular working days in reports.
 * Idempotent. Returns the number of rows affected (deleted + updated).
 */
async function clearCancelledLeaveAttendance(
  tx: any,
  leaveRequest: {
    employeeId: string;
    jenis: string;
    tanggalMulai: Date;
    tanggalSelesai: Date;
  }
): Promise<number> {
  // Same 17:00-UTC range math as ensureLeaveAttendanceForRequest
  const start = new Date(leaveRequest.tanggalMulai);
  const end = new Date(leaveRequest.tanggalSelesai);
  const rangeStart = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() - 1, 17, 0, 0, 0)
  );
  const rangeEnd = new Date(
    Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate() + 1, 17, 0, 0, 0)
  );

  // 1. Delete rows without check-in and without admin correction
  const delRes = await tx.attendances.deleteMany({
    where: {
      employeeId: leaveRequest.employeeId,
      status: leaveRequest.jenis,
      tanggal: { gte: rangeStart, lt: rangeEnd },
      jamMasuk: null,
      dikoreksi: false,
      deletedAt: null,
    },
  });

  // 2. Update status of admin-corrected rows (preserve jamMasuk/jamPulang/dikoreksi).
  //    The keterangan is replaced with the standard "Tidak Hadir" text so the
  //    day looks like a regular working day — no trace of the cancelled
  //    request (e.g. "Izin - nenek saya sakit") remains in any report.
  const updRes = await tx.attendances.updateMany({
    where: {
      employeeId: leaveRequest.employeeId,
      status: leaveRequest.jenis,
      tanggal: { gte: rangeStart, lt: rangeEnd },
      dikoreksi: true,
      deletedAt: null,
    },
    data: { status: 'tidak-hadir', keterangan: 'Tidak Hadir' },
  });

  return delRes.count + updRes.count;
}

/**
 * Backfill attendance records for all already-approved leave requests
 * that are missing them (e.g. requests approved before the per-day
 * attendance creation existed, or approved while the buggy 00:00-UTC
 * date convention was in use). Idempotent and cheap: existing records
 * are detected by the helpers above and skipped.
 */
export async function backfillLeaveAttendance(): Promise<number> {
  const db = getDb();
  const approved = await db.leave_requests.findMany({
    where: { status: 'approved', deletedAt: null },
  });
  let created = 0;
  for (const req of approved) {
    try {
      created += await ensureLeaveAttendanceForRequest(req);
    } catch (e) {
      console.error('Failed to backfill leave attendance for request', req.id, e);
    }
  }
  return created;
}

// Throttle the backfill so repeated page loads don't re-query everything.
let lastBackfillAt = 0;
const BACKFILL_THROTTLE_MS = 5 * 60 * 1000;
export async function backfillLeaveAttendanceThrottled(): Promise<void> {
  const now = Date.now();
  if (now - lastBackfillAt < BACKFILL_THROTTLE_MS) return;
  lastBackfillAt = now;
  try {
    await backfillLeaveAttendance();
  } catch (e) {
    console.error('Leave attendance backfill failed:', e);
  }
}

/**
 * Update leave request status (admin approval/rejection)
 */
export async function updateLeaveRequestStatus(
  id: string,
  adminId: string,
  input: UpdateLeaveRequestInput
): Promise<any> {
  const db = getDb();
  const leaveRequest = await db.leave_requests.findUnique({
    where: { id, deletedAt: null },
    include: {
      employee: {
        select: {
          id: true,
          name: true,
          nip: true,
          jabatan: { select: { kode: true, nama: true } },
          sisaCuti: true,
        },
      },
      approvedBy: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });

  if (!leaveRequest) {
    throw new Error('Pengajuan cuti tidak ditemukan');
  }

  if (leaveRequest.status !== 'pending') {
    throw new Error('Pengajuan sudah tidak dalam status pending');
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

  // Store old values for audit log
  const sisaCutiSebelum = leaveRequest.employee?.sisaCuti ?? MAX_LEAVE_DAYS_PER_YEAR;

  // Deduct leave balance for cuti when approved
  if (input.status === 'approved' && leaveRequest.jenis === 'cuti') {
    await db.employees.update({
      where: { id: leaveRequest.employeeId },
      data: {
        sisaCuti: {
          decrement: leaveRequest.durasiHari,
        },
      },
    });
  }

  // Calculate new balance after change
  let sisaCutiSetelah = sisaCutiSebelum;
  if (input.status === 'approved' && leaveRequest.jenis === 'cuti') {
    sisaCutiSetelah = sisaCutiSebelum - leaveRequest.durasiHari;
  }
  // Note: When rejected, balance stays the same (no adjustment)

  // Create attendance records for each working day in the leave period
  // when approved (idempotent, uses the 17:00-UTC-previous-day convention)
  if (input.status === 'approved') {
    await ensureLeaveAttendanceForRequest(leaveRequest);
  }

  // Update leave request
  const updatedRequest = await db.leave_requests.update({
    where: { id },
    data: {
      status: input.status,
      catatanAdmin: input.catatanAdmin || null,
      approvedById: adminId,
      approvedAt: input.status === 'approved' ? new Date() : null,
    },
    include: {
      employee: {
        select: {
          id: true,
          name: true,
          nip: true,
          jabatan: { select: { kode: true, nama: true } },
          sisaCuti: true,
        },
      },
      approvedBy: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });

  // Create activity log
  await createAdminActivityLog({
    adminId: admin.id,
    actionType: 'leave_approval',
    entityId: id,
    entityType: 'LeaveRequest',
    action: input.status,
    reason: input.status === 'rejected' ? input.alasanPenolakan : undefined,
    notes: input.catatanAdmin || undefined,
    metadata: {
      karyawan: {
        id: updatedRequest.employee?.id,
        nama: updatedRequest.employee?.name,
        nip: updatedRequest.employee?.nip,
        jabatan: updatedRequest.employee?.jabatan?.nama ?? null,
      },
      jenis: updatedRequest.jenis,
      tanggalMulai: updatedRequest.tanggalMulai,
      tanggalSelesai: updatedRequest.tanggalSelesai,
      durasiHari: updatedRequest.durasiHari,
      sisaCutiSebelum,
      sisaCutiSetelah,
    },
  });

  return {
    ...updatedRequest,
    employee: updatedRequest.employee
      ? { ...updatedRequest.employee, jabatan: updatedRequest.employee.jabatan?.nama ?? null }
      : undefined,
  };
}

/**
 * Delete (soft delete) a leave request
 * Only pending, not-yet-deleted requests can be deleted.
 * SPPD (perjalanan dinas) live in a separate table (perjalanan_dinas) and are
 * therefore never reachable through this function / the admin leave-requests
 * delete endpoint — deleting a travel id fails with "tidak ditemukan".
 */
export async function deleteLeaveRequest(id: string, employeeId: string | null): Promise<void> {
  const db = getDb();
  const leaveRequest = await db.leave_requests.findUnique({
    where: { id, deletedAt: null },
  });

  if (!leaveRequest) {
    throw new Error('Pengajuan cuti tidak ditemukan atau sudah dihapus');
  }

  // Only creator can delete; null = admin (role already checked by the route)
  if (employeeId !== null && leaveRequest.employeeId !== employeeId) {
    throw new Error('Anda tidak memiliki izin untuk menghapus pengajuan ini');
  }

  // Only pending requests can be deleted to maintain data integrity.
  // Approved, Rejected, or Cancelled requests must stay in the record or be
  // processed through the proper cancellation flow before deletion.
  if (leaveRequest.status !== 'pending') {
    throw new Error('Hanya pengajuan dalam status pending yang dapat dihapus. Untuk pengajuan yang sudah disetujui, silakan batalkan persetujuan terlebih dahulu.');
  }

  await db.leave_requests.updateMany({
    where: { id, deletedAt: null, status: 'pending' },
    data: {
      deletedAt: new Date(),
    },
  });
}

/**
 * Cancel leave request approval (Admin only) — Opsi A
 * Sets status to 'dibatalkan', restores cuti balance if applicable,
 * removes the per-day exemption attendance rows created at approval
 * (so cancelled days count as regular working days: Tidak Hadir /
 * Libur / Libur Rutin depending on the day), and writes an audit log.
 * dibatalkanPada = getCurrentJakartaDateTime() (cancellation date =
 * today Jakarta when admin clicks). Runs atomically in one transaction.
 */
export async function cancelLeaveRequestApproval(
  id: string,
  adminId: string,
  input: { alasanPembatalan: string; catatanAdmin?: string }
): Promise<any> {
  const db = getDb();

  const leaveRequest = await db.leave_requests.findUnique({
    where: { id, deletedAt: null },
    include: {
      employee: {
        select: {
          id: true,
          name: true,
          nip: true,
          jabatan: { select: { kode: true, nama: true } },
          sisaCuti: true,
        },
      },
      approvedBy: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });

  if (!leaveRequest) {
    throw new Error('Pengajuan cuti tidak ditemukan');
  }

  // Only approved requests can be cancelled
  if (leaveRequest.status !== 'approved') {
    throw new Error('Hanya pengajuan dengan status disetujui yang dapat dibatalkan');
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

  // Jakarta timestamp = effective date (Opsi A)
  const dibatalkanPada = getCurrentJakartaDateTime();

  // Store old values for audit log
  const sisaCutiSebelum = leaveRequest.employee?.sisaCuti ?? MAX_LEAVE_DAYS_PER_YEAR;
  let sisaCutiSetelah = sisaCutiSebelum;

  // Atomic: restore cuti balance + flip status + clear exemption
  // attendance rows + audit log — either all succeed or nothing changes.
  let clearedAttendanceCount = 0;
  const updatedRequest = await db.$transaction(async (tx) => {
    // Atomic guard: only one concurrent cancellation may pass, so the
    // balance below cannot be restored twice.
    const claimed = await tx.leave_requests.updateMany({
      where: { id, status: 'approved', deletedAt: null },
      data: { status: 'dibatalkan' },
    });
    if (claimed.count === 0) {
      throw new Error('Hanya pengajuan dengan status disetujui yang dapat dibatalkan');
    }

    // Restore cuti balance if this was a cuti request (full durasiHari restored)
    if (leaveRequest.jenis === 'cuti') {
      await tx.employees.update({
        where: { id: leaveRequest.employeeId },
        data: {
          sisaCuti: {
            increment: leaveRequest.durasiHari,
          },
        },
      });
      sisaCutiSetelah = sisaCutiSebelum + leaveRequest.durasiHari;
    }

    // Update leave request with cancellation fields
    const updated = await tx.leave_requests.update({
      where: { id },
      data: {
        status: 'dibatalkan',
        dibatalkanOlehId: adminId,
        dibatalkanPada,
        alasanPembatalan: input.alasanPembatalan,
        catatanAdmin: input.catatanAdmin || null,
      },
      include: {
        employee: {
          select: {
            id: true,
            name: true,
            nip: true,
            jabatan: { select: { kode: true, nama: true } },
            sisaCuti: true,
          },
        },
        approvedBy: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });

    // Cancelled days become regular working days: remove the per-day
    // exemption rows created at approval (preserving rows with real
    // check-in data or admin corrections).
    clearedAttendanceCount = await clearCancelledLeaveAttendance(tx, leaveRequest);

    // Create activity log (inside the transaction so the audit trail
    // matches the DB state)
    await tx.admin_activity_logs.create({
      data: {
        adminId: admin.id,
        actionType: 'leave_cancellation',
        entityId: id,
        entityType: 'LeaveRequest',
        action: 'dibatalkan',
        reason: input.alasanPembatalan,
        notes: input.catatanAdmin || null,
        metadata: JSON.stringify({
          karyawan: {
            id: updated.employee?.id,
            nama: updated.employee?.name,
            nip: updated.employee?.nip,
            jabatan: updated.employee?.jabatan?.nama ?? null,
          },
          jenis: updated.jenis,
          tanggalMulai: updated.tanggalMulai,
          tanggalSelesai: updated.tanggalSelesai,
          durasiHari: updated.durasiHari,
          dibatalkanPada,
          sisaCutiSebelum,
          sisaCutiSetelah,
          barisAbsensiDibersihkan: clearedAttendanceCount,
          dibatalkanOleh: { id: admin.id, nama: admin.name, nip: admin.nip },
        }),
      },
    });

    return updated;
  });

  return {
    ...updatedRequest,
    employee: updatedRequest.employee
      ? { ...updatedRequest.employee, jabatan: updatedRequest.employee.jabatan?.nama ?? null }
      : undefined,
  };
}

/**
 * Get employee's leave balance for current year
 */
export async function getEmployeeLeaveBalance(year: number, employeeId: string): Promise<{
  sisaCuti: number;
  terpakaiCuti: number;
  totalCuti: number;
}> {
  const employee = await getEmployeeById(employeeId);
  if (!employee) {
    throw new Error('Karyawan tidak ditemukan');
  }

  // Count used cuti days in the current year (UTC-midnight instants)
  const startOfYear = new Date(Date.UTC(year, 0, 1));
  const endOfYear = new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999));

  const db = getDb();
  const approvedCutiRequests = await db.leave_requests.findMany({
    where: {
      employeeId,
      jenis: 'cuti',
      status: 'approved',
      createdAt: {
        gte: startOfYear,
        lte: endOfYear,
      },
      deletedAt: null,
    },
  });

  const terpakaiCuti = approvedCutiRequests.reduce(
    (sum, req) => sum + req.durasiHari,
    0
  );

  return {
    sisaCuti: MAX_LEAVE_DAYS_PER_YEAR - terpakaiCuti,
    terpakaiCuti,
    totalCuti: MAX_LEAVE_DAYS_PER_YEAR,
  };
}

/**
 * Get statistics for leave requests grouped by jenis and status
 * Used for dashboard KPI cards
 */
export async function getLeaveStats() {
  const db = getDb();
  const [pendingCount, totalPendingCount, approvedCount, rejectedCount, dibatalkanCount, totalCount] = await Promise.all([
    db.leave_requests.count({ where: { status: 'pending' } }),
    db.leave_requests.count({ where: { status: 'pending', deletedAt: null } }),
    db.leave_requests.count({ where: { status: 'approved', deletedAt: null } }),
    db.leave_requests.count({ where: { status: 'rejected', deletedAt: null } }),
    db.leave_requests.count({ where: { status: 'dibatalkan', deletedAt: null } }),
    db.leave_requests.count({ where: { deletedAt: null } }),
  ]);

  // Count pending requests by jenis (izin, sakit, cuti)
  const pendingByJenis = await db.leave_requests.groupBy({
    by: ['jenis'],
    where: { status: 'pending', deletedAt: null },
    _count: true,
  });

  const izinCount = pendingByJenis.find(b => b.jenis === 'izin')?._count || 0;
  const sakitCount = pendingByJenis.find(b => b.jenis === 'sakit')?._count || 0;
  const cutiCount = pendingByJenis.find(b => b.jenis === 'cuti')?._count || 0;

  // Count active "Perintah Perjalanan Dinas"
  const perintahDinasCount = await db.perintah_perjalanan_dinas.count({
    where: { status: 'aktif', deletedAt: null }
  });

  return {
    total: totalCount,
    pending: pendingCount,
    approved: approvedCount,
    rejected: rejectedCount,
    dibatalkan: dibatalkanCount,
    byJenis: {
      izin: izinCount,
      sakit: sakitCount,
      cuti: cutiCount,
    },
    perintahDinasCount,
  };
}