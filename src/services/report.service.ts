import { getDb } from '@/lib/db';
import { LaporanRow, DetailLaporanRow } from '@/components/absensi/shared/data';
import { isRoutineHoliday, getRoutineHolidayDays, DAY_NAMES_ID } from './routine-holiday.service';

/**
 * Holiday type display labels, mirroring the labels used on the
 * holiday management page: 'collective_leave' is shown as "Nasional".
 */
function holidayJenisLabel(jenis: string): string {
  if (jenis === 'nasional' || jenis === 'collective_leave') return 'Nasional';
  if (jenis === 'khusus') return 'Khusus';
  if (jenis === 'rutin') return 'Rutin';
  return jenis;
}

/**
 * Convert any stored date (or ISO string) to the Jakarta calendar date
 * string (YYYY-MM-DD) using the same +7h WIB convention as the report loop.
 */
function toJakartaDateString(value: Date | string): string {
  const jakartaDay = new Date(new Date(value).getTime() + WIB_OFFSET_MS);
  return `${jakartaDay.getUTCFullYear()}-${String(jakartaDay.getUTCMonth() + 1).padStart(2, '0')}-${String(jakartaDay.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Find the first non-routine (admin-set) holiday whose date range covers the
 * given Jakarta day. The comparison uses YYYY-MM-DD Jakarta date strings so
 * the stored holiday ranges and the report loop lines up regardless of the
 * server's local timezone.
 */
function findMatchingHoliday(
  jakartaDateStr: string,
  holidays: { tanggalMulai: Date | string; tanggalSelesai: Date | string }[]
): any | undefined {
  return holidays.find(h => {
    const start = toJakartaDateString(h.tanggalMulai);
    const end = toJakartaDateString(h.tanggalSelesai);
    return jakartaDateStr >= start && jakartaDateStr <= end;
  });
}

/**
 * Keterangan label for a holiday day based on its type in the holiday
 * management data, e.g. "Libur Rutin", "Libur Nasional (Tahun Baru)",
 * "Libur Khusus (Kondangan)".
 */
function holidayKeteranganLabel(match: any | undefined, isRoutine: boolean): string {
  if (isRoutine) return 'Libur Rutin';
  if (match) {
    return `Libur ${holidayJenisLabel(match.jenis)} (${match.nama})`;
  }
  return 'Libur';
}

/**
 * Count working days in a month: calendar days that are NOT a routine
 * holiday day (based on the routine holiday days configured in the
 * holiday management data) and are NOT covered by any admin-set holiday.
 */
export async function getWorkingDaysForMonth(bulan: number, tahun: number): Promise<number> {
  // Jumlah hari bulan via eksplisit UTC (tidak bergantung zona lokal server).
  const daysInMonth = new Date(Date.UTC(tahun, bulan, 0)).getUTCDate();
  const routineDays = await getRoutineHolidayDays();

  // All non-routine holidays in the holiday management data that overlap
  // the month (same overlap logic as the detail report).
  const db = getDb();
  const holidays = await db.holidays.findMany({
    where: {
      jenis: { not: 'rutin' },
      // Batas bulan sebagai tengah malam UTC (konsisten dengan penyimpanan
      // tanggalMulai/tanggalSelesai libur = tengah malam UTC); eksplisit UTC
      // agar tidak bergantung zona waktu lokal server.
      tanggalMulai: { lte: new Date(Date.UTC(tahun, bulan - 1, daysInMonth)) },      // akhir bulan
      tanggalSelesai: { gte: new Date(Date.UTC(tahun, bulan - 1, 1)) },           // awal bulan
      deletedAt: null,
    },
    select: {
      tanggalMulai: true,
      tanggalSelesai: true,
    },
  });

  let workingDays = 0;
  for (let day = 1; day <= daysInMonth; day++) {
    // Indeks hari (0=Minggu..6=Sabu) dihitung dari tanggal kalendar UTC agar
    // tidak bergantung zona waktu lokal server.
    const dayIndex = new Date(Date.UTC(tahun, bulan - 1, day)).getUTCDay();
    // Skip days that are routine holidays (e.g. Sabtu/Minggu configured
    // in the routine holiday data).
    if (routineDays.includes(DAY_NAMES_ID[dayIndex])) continue;
    // Skip days covered by any admin-set holiday in the management data.
    if (findMatchingHoliday(jakartaDateString(tahun, bulan, day), holidays)) continue;
    workingDays++;
  }

  return workingDays;
}

/**
 * Count working days in the full year (Jan 1 - Dec 31), summing the same
 * per-month working-day logic as getWorkingDaysForMonth: calendar days that
 * are NOT a routine holiday day and NOT covered by any admin-set holiday.
 */
export async function getWorkingDaysForYear(tahun: number): Promise<number> {
  const months = await Promise.all(
    Array.from({ length: 12 }, (_, i) => getWorkingDaysForMonth(i + 1, tahun))
  );
  return months.reduce((sum, days) => sum + days, 0);
}

// Jakarta is UTC+7
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Convert attendance.tanggal (stored as 17:00 UTC = 00:00 WIB of Jakarta day)
 * to the Jakarta calendar date string (YYYY-MM-DD) for comparison.
 */
function attendanceDateToJakartaDateString(attendanceTanggal: Date): string {
  // attendance.tanggal is 17:00 UTC of previous day = 00:00 WIB of target day
  // Adding 7 hours gives us the Jakarta day in UTC terms
  const jakartaDay = new Date(attendanceTanggal.getTime() + WIB_OFFSET_MS);
  return `${jakartaDay.getUTCFullYear()}-${String(jakartaDay.getUTCMonth() + 1).padStart(2, '0')}-${String(jakartaDay.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Create a date string (YYYY-MM-DD) for a given day in Jakarta timezone.
 * Used for the report loop to match against attendance dates.
 */
function jakartaDateString(year: number, month: number, day: number): string {
  // month is 1-12, convert to 0-11 for Date constructor
  // The date is created in local time, but we want to treat it as Jakarta date
  // We'll construct it in UTC to represent 00:00 WIB of that day
  // 00:00 WIB = 17:00 UTC previous day
  const utcDate = new Date(Date.UTC(year, month - 1, day - 1, 17, 0, 0, 0));
  const jakartaDay = new Date(utcDate.getTime() + WIB_OFFSET_MS);
  return `${jakartaDay.getUTCFullYear()}-${String(jakartaDay.getUTCMonth() + 1).padStart(2, '0')}-${String(jakartaDay.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Format duration (jam) from minutes to human readable format
 */
function formatDuration(totalMinutes: number | null): string {
  if (totalMinutes === null || totalMinutes === 0) return '-';
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) {
    return `${hours}j ${minutes}m`;
  } else if (hours > 0) {
    return `${hours}j`;
  } else if (minutes > 0) {
    return `${minutes}m`;
  }
  return '-';
}

/**
 * Get annual attendance summary for admin
 * Aggregates all monthly reports for the year
 */
export async function getAttendanceSummaryByYear(tahun: number): Promise<LaporanRow[]> {
  const allMonths = await Promise.all(
    Array.from({ length: 12 }, (_, i) => getAttendanceSummaryByMonth(i + 1, tahun))
  );

  // Group by employee and aggregate status counts
  const employeeMap = new Map<string, LaporanRow>();

  for (const monthReports of allMonths) {
    for (const row of monthReports) {
      const existing = employeeMap.get(row.nip) || {
        ...row,
        hadir: 0,
        terlambat: 0,
        tidakHadir: 0,
        izin: 0,
        sakit: 0,
        cuti: 0,
        lembur: 0,
        libur: 0,
        liburRutin: 0,
        perjalananDinas: 0,
      };

      existing.hadir += row.hadir;
      existing.terlambat += row.terlambat;
      existing.tidakHadir += row.tidakHadir;
      existing.izin += row.izin;
      existing.sakit += row.sakit;
      existing.cuti += row.cuti;
      existing.lembur += row.lembur;
      existing.libur = (existing.libur || 0) + (row.libur || 0);
      existing.liburRutin = (existing.liburRutin || 0) + (row.liburRutin || 0);
      existing.perjalananDinas = (existing.perjalananDinas || 0) + (row.perjalananDinas || 0);

      employeeMap.set(row.nip, existing);
    }
  }

  return Array.from(employeeMap.values()).map((row, index) => ({ ...row, id: index + 1 }));
}

/**
 * Get annual detailed attendance for a specific employee
 */
export async function getAttendanceDetailByEmployeeYear(
  employeeId: string,
  tahun: number
): Promise<DetailLaporanRow[]> {
  const allMonthsDetail = await Promise.all(
    Array.from({ length: 12 }, (_, i) => getAttendanceDetailByEmployee(employeeId, i + 1, tahun))
  );

  // Flatten and filter/sort as needed
  const flattened = allMonthsDetail.flat();
  // Filter out records if unnecessary, but here we want the full year's detail.
  // The sorting will be done in the frontend or we can ensure it here.
  return flattened;
}

/**
 * Get monthly attendance summary for admin (Laporan Rekap Kehadiran)
 * Returns aggregated status counts per employee for a given month
 */
export async function getAttendanceSummaryByMonth(bulan: number, tahun: number): Promise<LaporanRow[]> {
  const db = getDb();
  // Get all active employees (karyawan only)
  const employees = await db.employees.findMany({
    where: {
      role: 'karyawan',
      isActive: true,
      deletedAt: null,
    },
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
    orderBy: { name: 'asc' },
  });

  // Calculate date range for the month aligned with 17:00-UTC storage convention.
  // attendance.tanggal is stored as 17:00 UTC = 00:00 WIB of the Jakarta calendar day.
  // Jakarta month M (1-indexed) starts at 17:00 UTC of the previous month's last day.
  const tanggalMulai = new Date(Date.UTC(tahun, bulan - 1, 0, 17, 0, 0, 0)); // 17:00 UTC last day of month (bulan-1) 0-indexed
  const tanggalSelesai = new Date(Date.UTC(tahun, bulan, 0, 17, 0, 0, 0));   // 17:00 UTC last day of month M 0-indexed

  // Get all attendances for the month
  const attendances = await db.attendances.findMany({
    where: {
      tanggal: {
        gte: tanggalMulai,
        lt: tanggalSelesai,
      },
      deletedAt: null,
    },
    select: {
      status: true,
      employeeId: true,
      jamPulangLembur: true,
    },
  });

  // Group attendances by employee and count by status
  const attendanceCounts = new Map<string, Map<string, number>>();
  // Lembur per employee: a day counts as lembur when jamPulangLembur is set
  // (overtime check-out performed on a regular attendance record), NOT when
  // the record's base status is 'lembur' (historical data only).
  const lemburCounts = new Map<string, number>();

  // Initialize counts for each employee
  for (const emp of employees) {
    const statusMap = new Map<string, number>();
    statusMap.set('hadir', 0);
    statusMap.set('terlambat', 0);
    statusMap.set('izin', 0);
    statusMap.set('sakit', 0);
    statusMap.set('cuti', 0);
    statusMap.set('tidak-hadir', 0);
    statusMap.set('lembur', 0);
    statusMap.set('libur', 0);
    statusMap.set('libur-rutin', 0);
    statusMap.set('perjalanan-dinas', 0);
    attendanceCounts.set(emp.id, statusMap);
  }

  // Count attendances by status
  for (const att of attendances) {
    const empId = att.employeeId;
    const status = att.status;
    const existingMap = attendanceCounts.get(empId);
    if (existingMap) {
      existingMap.set(status, (existingMap.get(status) || 0) + 1);
    }
    if (att.jamPulangLembur) {
      lemburCounts.set(empId, (lemburCounts.get(empId) || 0) + 1);
    }
  }

  // Get routine holiday days to count libur-rutin
  const routineHolidayDays = await getRoutineHolidayDays();

  // Count routine holiday days in the month
  let routineHolidayCount = 0;
  for (let day = 1; day <= new Date(Date.UTC(tahun, bulan, 0)).getUTCDate(); day++) {
    const dayName = DAY_NAMES_ID[new Date(Date.UTC(tahun, bulan - 1, day)).getUTCDay()];
    if (routineHolidayDays.includes(dayName)) {
      routineHolidayCount++;
    }
  }

  // Build result
  const hasil: LaporanRow[] = [];
  for (const emp of employees) {
    const counts = attendanceCounts.get(emp.id);
    if (counts) {
      hasil.push({
        id: employees.indexOf(emp) + 1,
        nama: emp.name,
        nip: emp.nip,
        jabatan: emp.jabatan?.kode ?? null,
        // Hari terlambat tetap dihitung hadir (karyawan melakukan absensi
        // pada hari itu), sambil kolom "Terlambat" tetap ditampilkan terpisah
        // agar jumlahnya tetap terlihat.
        hadir: (counts.get('hadir') || 0) + (counts.get('terlambat') || 0),
        terlambat: counts.get('terlambat') || 0,
        tidakHadir: counts.get('tidak-hadir') || 0,
        izin: counts.get('izin') || 0,
        sakit: counts.get('sakit') || 0,
        cuti: counts.get('cuti') || 0,
        lembur: lemburCounts.get(emp.id) || 0,
        libur: counts.get('libur') || 0,
        liburRutin: routineHolidayCount,
        perjalananDinas: counts.get('perjalanan-dinas') || 0,
      });
    }
  }

  return hasil;
}

/**
 * Get detailed attendance by employee (Detail Laporan Perkaryawan)
 * Returns daily attendance records for a specific employee
 */
export async function getAttendanceDetailByEmployee(
  employeeId: string,
  bulan: number,
  tahun: number
): Promise<DetailLaporanRow[]> {
  const db = getDb();
  // Calculate date range for the month aligned with 17:00-UTC storage convention.
  // attendance.tanggal is stored as 17:00 UTC = 00:00 WIB of the Jakarta calendar day.
  // Jakarta month M (1-indexed) starts at 17:00 UTC of the previous month's last day.
  const tanggalMulai = new Date(Date.UTC(tahun, bulan - 1, 0, 17, 0, 0, 0)); // 17:00 UTC last day of month (bulan-1) 0-indexed
  const tanggalSelesai = new Date(Date.UTC(tahun, bulan, 0, 17, 0, 0, 0));   // 17:00 UTC last day of month M 0-indexed

  // Get employee
  const employee = await db.employees.findUnique({
    where: {
      id: employeeId,
      isActive: true,
      deletedAt: null,
    },
    select: {
      id: true,
      name: true,
      nip: true,
    },
  });

  if (!employee) {
    return [];
  }

  // Get attendances for the employee in the month
  const attendances = await db.attendances.findMany({
    where: {
      employeeId,
      tanggal: {
        gte: tanggalMulai,
        lt: tanggalSelesai,
      },
      deletedAt: null,
    },
    orderBy: { tanggal: 'asc' },
  });

  // Get holidays for the month
  // Exclude routine holidays (jenis='rutin'): their stored range spans
  // 1970-2100, so they would match every date in the month and cause
  // all days to show as "Libur". Routine days are handled separately
  // via routineDays below.
  const holidays = await db.holidays.findMany({
    where: {
      jenis: { not: 'rutin' },
      tanggalMulai: {
        lte: tanggalSelesai,
      },
      tanggalSelesai: {
        gte: tanggalMulai,
      },
      deletedAt: null,
    },
  });

  // Get routine holiday days to check them in the loop
  const routineDays = await getRoutineHolidayDays();

  // Build result
  const hasil: DetailLaporanRow[] = [];
  let id = 1;

  // Day names in Indonesian
  const hariNames = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agt", "Sep", "Okt", "Nov", "Des"];

  // Iterate through each day of the month
  for (let day = 1; day <= new Date(Date.UTC(tahun, bulan, 0)).getUTCDate(); day++) {
    // Create the date in Jakarta timezone terms
    // 00:00 WIB of this day = 17:00 UTC of previous day
    const tanggal = new Date(Date.UTC(tahun, bulan - 1, day));
    const hariNama = hariNames[tanggal.getUTCDay()];
    const tanggalStr = `${String(day).padStart(2, '0')} ${monthNames[bulan - 1]} ${tahun}`;

    // Create the Jakarta date string for comparison (YYYY-MM-DD in Jakarta time)
    const jakartaDateStr = jakartaDateString(tahun, bulan, day);

    // Check if it's a routine holiday (based on day of week)
    const dayName = DAY_NAMES_ID[tanggal.getUTCDay()];
    const isRoutineHariLibur = routineDays.includes(dayName);

    // Find the admin-set holiday matching this day (Jakarta date string).
    const matchedHoliday = findMatchingHoliday(jakartaDateStr, holidays);

    // Find attendance for this date
    // attendance.tanggal is stored as 17:00 UTC = 00:00 WIB of target Jakarta day
    // Convert both to Jakarta date strings for comparison
    const attendance = attendances.find(
      a => attendanceDateToJakartaDateString(new Date(a.tanggal)) === jakartaDateStr
    );

    if (isRoutineHariLibur) {
      // Routine holiday (configured on the holiday management page).
      // Even if an attendance record exists for the day, the keterangan
      // must reflect that it is a routine holiday, not "Tidak Hadir".
      hasil.push({
        id,
        nama: employee.name,
        tanggal: tanggalStr,
        hari: hariNama,
        jamMasuk: attendance?.jamMasuk?.toISOString() ?? null,
        jamPulang: attendance?.jamPulang?.toISOString() ?? null,
        jamPulangLembur: attendance?.jamPulangLembur?.toISOString() ?? null,
        status: (attendance?.status || 'libur-rutin') as any,
        keterangan: attendance?.keterangan?.trim() && attendance.keterangan.trim().toLowerCase() !== 'tidak hadir'
          ? attendance.keterangan
          : holidayKeteranganLabel(matchedHoliday, true),
      });
    } else if (matchedHoliday) {
      // Admin-set holiday from the holiday management data. The
      // keterangan follows the holiday's type (Nasional / Khusus / Rutin),
      // so a holiday day never shows "Tidak Hadir".
      hasil.push({
        id,
        nama: employee.name,
        tanggal: tanggalStr,
        hari: hariNama,
        jamMasuk: attendance?.jamMasuk?.toISOString() ?? null,
        jamPulang: attendance?.jamPulang?.toISOString() ?? null,
        jamPulangLembur: attendance?.jamPulangLembur?.toISOString() ?? null,
        status: (attendance?.status || 'libur') as any,
        keterangan: attendance?.keterangan?.trim() && attendance.keterangan.trim().toLowerCase() !== 'tidak hadir'
          ? attendance.keterangan
          : holidayKeteranganLabel(matchedHoliday, false),
      });
    } else if (attendance) {
      // Regular attendance record on a working day.
      hasil.push({
        id,
        nama: employee.name,
        tanggal: tanggalStr,
        hari: hariNama,
        jamMasuk: attendance.jamMasuk?.toISOString() ?? null,
        jamPulang: attendance.jamPulang?.toISOString() ?? null,
        jamPulangLembur: attendance.jamPulangLembur?.toISOString() ?? null,
        status: attendance.status as any,
        keterangan: attendance.keterangan || '',
      });
    } else {
      // No attendance and not a holiday - tidak-hadir
      hasil.push({
        id,
        nama: employee.name,
        tanggal: tanggalStr,
        hari: hariNama,
        jamMasuk: null,
        jamPulang: null,
        jamPulangLembur: null,
        status: 'tidak-hadir' as any,
        keterangan: 'Tidak Hadir',
      });
    }

    id++;
  }

  return hasil;
}

/**
 * Get all active employees (for dropdowns in detail report)
 */
export async function getActiveEmployees() {
  const db = getDb();
  const employees = await db.employees.findMany({
    where: {
      role: 'karyawan',
      isActive: true,
      deletedAt: null,
    },
    select: {
      id: true,
      name: true,
      nip: true,
      jabatan: { select: { kode: true, nama: true } },
    },
    orderBy: { name: 'asc' },
  });

  // The frontend report screens expect a `nama` field (not Prisma's `name`),
  // otherwise the employee dropdowns render as "undefined - <nip>".
  // jabatan is now a relation; extract kode (string) for backward compatibility.
  return employees.map((e) => ({
    id: e.id,
    nama: e.name,
    nip: e.nip,
    jabatan: e.jabatan?.kode ?? null,
  }));
}

/**
 * Get months with attendance data for the current year
 */
export async function getMonthsWithAttendanceData(tahun: number) {
  const db = getDb();
  const months: { bulan: number; jumlahKaryawan: number }[] = [];

  for (let bulan = 1; bulan <= 12; bulan++) {
    // Jakarta month M (1-indexed) starts at 17:00 UTC of the previous month's last day
    const tanggalMulai = new Date(Date.UTC(tahun, bulan - 1, 0, 17, 0, 0, 0)); // 17:00 UTC last day of month (bulan-1) 0-indexed
    const tanggalSelesai = new Date(Date.UTC(tahun, bulan, 0, 17, 0, 0, 0));   // 17:00 UTC last day of month M 0-indexed

    const count = await db.attendances.count({
      where: {
        tanggal: {
          gte: tanggalMulai,
          lt: tanggalSelesai,
        },
        deletedAt: null,
      },
    });

    if (count > 0) {
      // Get unique employee count
      const uniqueEmployees = await db.attendances.groupBy({
        by: ['employeeId'],
        where: {
          tanggal: {
            gte: tanggalMulai,
            lt: tanggalSelesai,
          },
          deletedAt: null,
        },
      });

      months.push({
        bulan,
        jumlahKaryawan: uniqueEmployees.length,
      });
    }
  }

  return months;
}