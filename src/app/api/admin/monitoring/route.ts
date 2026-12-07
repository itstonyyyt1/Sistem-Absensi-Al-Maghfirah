import { NextRequest, NextResponse } from 'next/server';
import { authenticate } from '@/lib/auth-middleware';
import { getDb } from '@/lib/db';
import { backfillLeaveAttendanceThrottled } from '@/services/leave.service';

/**
 * GET /api/admin/monitoring
 * Monitoring umum untuk admin dashboard
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return NextResponse.json(
      { error: authResult.error || 'Tidak terautentikasi' },
      { status: 401 }
    );
  }

  try {
    const url = new URL(request.url);
    const type = url.searchParams.get('type') || 'overview';

    switch (type) {
      case 'holidays':
        return getHolidayMonitoring(request);
      case 'chart':
        return getChart7Days(request);
      default:
        return getOverview(request);
    }
  } catch (error) {
    console.error('Error in monitoring:', error);
    return NextResponse.json(
      { error: 'Gagal mendapatkan data monitoring' },
      { status: 500 }
    );
  }
}

async function getOverview(request: NextRequest) {
  const db = getDb();
  try {
    const url = new URL(request.url);
    const dateParam = url.searchParams.get('tanggal');
    const statusFilter = url.searchParams.get('status');

    // Hari yang dihitung: dari parameter (format YYYY-MM-DD, tanggal Jakarta),
    // atau hari ini dalam Zona Waktu Jakarta jika parameter tidak diberikan.
    // attendance.tanggal disimpan sebagai 17:00 UTC hari D-1 (= 00:00 WIB hari D),
    // sedangkan batas leave/holiday disimpan sebagai tengah malam UTC — jadi dua
    // konvensi window berbeda (lihat getChart7Days di file ini).
    const now = new Date();
    let y: number, m: number, d: number;
    if (dateParam) {
      const parts = dateParam.split('-').map(Number);
      y = parts[0]; m = parts[1] - 1; d = parts[2];
    } else {
      const jakartaNow = new Date(now.getTime() + 7 * 60 * 60 * 1000);
      y = jakartaNow.getUTCFullYear();
      m = jakartaNow.getUTCMonth();
      d = jakartaNow.getUTCDate();
    }

    // Window hari Jakarta D: [dayStart, dayEndExclusive) — 17:00 UTC D-1 s.d. 17:00 UTC D
    const dayStart = new Date(Date.UTC(y, m, d - 1, 17, 0, 0, 0));
    const dayEndExclusive = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

    const dayWhere = {
      tanggal: { gte: dayStart, lt: dayEndExclusive },
      deletedAt: null,
    };

    // Leave/holiday bounds (tengah malam UTC) memakai tes overlap:
    // rentang mencakup hari Jakarta D  <=>  tanggalMulai < dayEndExclusive
    //                                    AND tanggalSelesai >= dayStart
    const dayOverlapWhere = {
      tanggalMulai: { lt: dayEndExclusive },
      tanggalSelesai: { gte: dayStart },
    };

    // Ensure any approved leave requests have attendance records created first
    await backfillLeaveAttendanceThrottled();

    const [
      totalKaryawan,
      totalHadir,
      totalTerlambat,
      totalIzin,
      totalSakit,
      totalCuti,
      employeeIds,
    ] = await Promise.all([
      db.employees.count({ where: { role: 'karyawan', isActive: true, deletedAt: null } }),
      db.attendances.count({ where: { ...dayWhere, status: 'hadir' } }),
      db.attendances.count({ where: { ...dayWhere, status: 'terlambat' } }),
      db.attendances.count({ where: { ...dayWhere, status: 'izin' } }),
      db.attendances.count({ where: { ...dayWhere, status: 'sakit' } }),
      db.attendances.count({ where: { ...dayWhere, status: 'cuti' } }),
      db.employees.findMany({
        where: { role: 'karyawan', isActive: true, deletedAt: null },
        select: { id: true },
      }),
    ]);

    const existingEmployeeIds = new Set(employeeIds.map(e => e.id));

    // Count pending leave requests whose period covers today
    const pendingAbsentCount = await db.leave_requests.count({
      where: {
        employeeId: { in: Array.from(existingEmployeeIds) },
        status: 'pending',
        deletedAt: null,
        ...dayOverlapWhere,
      },
    });

    // Tidak Hadir = karyawan aktif yang belum absen, tidak punya jadwal cuti/izin/sakit yang disetujui, dan tidak punya pengajuan pending hari ini
    const sudahDihitung = totalHadir + totalTerlambat + totalIzin + totalSakit + totalCuti;
    const totalTidakHadir = Math.max(0, totalKaryawan - sudahDihitung - pendingAbsentCount);

    // Count Tepat Waktu: employees who checked in at or before their scheduled time.
    // The attendance.status === 'hadir' already encodes this per attendance.service
    // logic (status is 'terlambat' only when jamMasuk is after the schedule).
    const totalTepatWaktu = await db.attendances.count({
      where: { ...dayWhere, status: 'hadir', deletedAt: null },
    });

    const stats = {
      total: totalKaryawan,
      hadir: totalHadir,
      terlambat: totalTerlambat,
      tidakHadir: totalTidakHadir,
      izin: totalIzin,
      sakit: totalSakit,
      cuti: totalCuti,
      tepatWaktu: totalTepatWaktu,
    };

    // Daftar detail per karyawan hanya untuk request ber-parameter tanggal
    if (dateParam) {
      const employees = await db.employees.findMany({
        where: { role: 'karyawan', isActive: true, deletedAt: null },
        include: {
          jabatan: {
            select: {
              kode: true,
              nama: true,
            },
          },
          attendances: {
            where: {
              tanggal: { gte: dayStart, lt: dayEndExclusive },
              deletedAt: null,
            },
          },
          leave_requests: {
            where: {
              status: 'pending',
              deletedAt: null,
              ...dayOverlapWhere,
            },
          },
        },
        orderBy: { name: 'asc' },
      });

      // Identify absent employees for the list response
      const absentEmployeeIds = new Set<string>();
      for (const emp of employees) {
        const hasAttendance = emp.attendances.some((a: any) => a?.status !== undefined);
        const isOnPendingLeave = emp.leave_requests.length > 0;
        if (!hasAttendance && !isOnPendingLeave) {
          absentEmployeeIds.add(emp.id);
        }
      }

      const rows = employees
        .map((emp) => {
          const att = emp.attendances[0];
          const isAbsent = absentEmployeeIds.has(emp.id);
          return {
            id: emp.id,
            nama: emp.name,
            nip: emp.nip,
            email: emp.email,
            jabatan: emp.jabatan?.nama ?? null,
            jamMasuk: att?.jamMasuk ?? null,
            jamPulang: att?.jamPulang ?? null,
            jamMasukLembur: att?.jamMasukLembur ?? null,
            jamPulangLembur: att?.jamPulangLembur ?? null,
            status: att?.status ?? (isAbsent ? 'tidak-hadir' : 'hadir'),
            // For status 'hadir', show 'Tepat Waktu' if no custom keterangan
            keterangan: att?.keterangan
              || (att?.status === 'hadir' ? 'Tepat Waktu' : 'Tidak ada data kehadiran'),
            dikoreksi: att?.dikoreksi ?? false,
          };
        })
        .filter((row) => !statusFilter || statusFilter === 'all' || row.status === statusFilter);

      // Also include list of absent employees by ID/name/jabatan
      const absentList = Array.from(absentEmployeeIds)
        .map((id) => employees.find((e: any) => e.id === id))
        .filter((e: any) => e)
        .map((emp: any) => ({
          id: emp.id,
          nama: emp.name,
          jabatan: emp.jabatan?.nama ?? null,
        }));

      return NextResponse.json({
        success: true,
        type: 'list',
        data: rows,
        total: rows.length,
        stats,
        tidakHadirList: absentList,
      });
    }

    return NextResponse.json({
      success: true,
      type: 'overview',
      total: totalKaryawan,
      stats,
      data: {
        totalKaryawan,
        totalHadir,
        totalIzin,
        totalSakit,
      },
    });
  } catch (e) {
    // Return default data jika tabel tidak ada
    const zeroStats = {
      total: 0,
      hadir: 0,
      terlambat: 0,
      tidakHadir: 0,
      izin: 0,
      sakit: 0,
      cuti: 0,
    };
    return NextResponse.json({
      success: true,
      type: 'overview',
      total: 0,
      stats: zeroStats,
      data: {
        totalKaryawan: 0,
        totalHadir: 0,
        totalIzin: 0,
        totalSakit: 0,
      },
    });
  }
}

async function getChart7Days(request: NextRequest) {
  const db = getDb();
  try {
    const TOTAL_EMPLOYEES = await db.employees.count({
      where: { role: 'karyawan', isActive: true, deletedAt: null },
    });

    if (TOTAL_EMPLOYEES === 0) {
      return NextResponse.json({ success: true, type: 'chart-7days', data: [] });
    }

    const now = new Date();
    const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;

    // Current Jakarta wall-clock date parts
    const jakartaNow = new Date(now.getTime() + JAKARTA_OFFSET_MS);
    const wkY = jakartaNow.getUTCFullYear();
    const wkM = jakartaNow.getUTCMonth();
    const wkD = jakartaNow.getUTCDate();
    const wkWd = jakartaNow.getUTCDay(); // 0=Sun .. 6=Sat in Jakarta

    // Monday of current Jakarta week (in UTC epoch ms)
    // weekday 0=Sun means Monday is 6 days back
    const mondayOffset = wkWd >= 1 ? -(wkWd - 1) : -6;
    const mondayAbsUTC = Date.UTC(wkY, wkM, wkD + mondayOffset);

    // Convert a UTC epoch ms timestamp to its Jakarta wall-clock date parts.
    // A UTC ts T maps to Jakarta date: read UTC at T+7h, extract year/month/day.
    function jakartaDateParts(ts: number): { y: number; m: number; d: number } {
      const p = new Date(ts + JAKARTA_OFFSET_MS);
      return { y: p.getUTCFullYear(), m: p.getUTCMonth(), d: p.getUTCDate() };
    }

    // Check whether a given Jakarta-date index (0=Mon … 4=Fri) represents a past day
    // or today itself. Fully queryable = strictly past OR today.
    function isCompleted(idx: number): boolean {
      const ts = mondayAbsUTC + idx * 24 * 60 * 60 * 1000;
      const { y, m, d } = jakartaDateParts(ts);
      return y < wkY || (y === wkY && m < wkM) || (y === wkY && m === wkM && d <= wkD);
    }

    const chartDaysOrder = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum'];
    const results: Array<{ hari: string; tgl: string; persen: number | null }> = [];

    for (let i = 0; i < 5; i++) {
      const dayAbsUTC = mondayAbsUTC + i * 24 * 60 * 60 * 1000;
      const { y, m, d } = jakartaDateParts(dayAbsUTC);
      const dayName = chartDaysOrder[i];
      const tanggalNum = String(d).padStart(2, '0');

      // Jakarta stores its "date D" as Date.UTC(y, m, d-1, 17, 0, 0, 0)
      // Query window: [start, start + 24h)
      const dayStartUTC = new Date(Date.UTC(y, m, d - 1, 17, 0, 0, 0));
      const dayEndUTC = new Date(dayStartUTC.getTime() + 24 * 60 * 60 * 1000);

      let persen: number | null = null;
      if (isCompleted(i)) {
        const hadirCount = await db.attendances.count({
          where: {
            tanggal: { gte: dayStartUTC, lt: dayEndUTC },
            status: { in: ['hadir', 'terlambat'] },
            deletedAt: null,
          },
        });
        persen = Math.round((hadirCount / TOTAL_EMPLOYEES) * 100);
      }

      results.push({ hari: dayName, tgl: tanggalNum, persen });
    }

    return NextResponse.json({ success: true, type: 'chart-7days', data: results });
  } catch (error) {
    console.error('Error fetching weekly chart data:', error);
    return NextResponse.json({ success: true, type: 'chart-7days', data: [] });
  }
}

async function getHolidayMonitoring(request: NextRequest) {
  const db = getDb();
  try {
    const url = new URL(request.url);
    const year = parseInt(url.searchParams.get('year') || new Date().getFullYear().toString());

    // Holiday bounds are UTC-midnight instants; use explicit UTC year boundaries
    // (a UTC server's local midnight == UTC midnight, but be explicit).
    const startDate = new Date(Date.UTC(year, 0, 1));
    const endDate = new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999));

    const totalHolidays = await db.holidays.count({
      where: {
        tanggalMulai: {
          gte: startDate,
          lte: endDate,
        },
        deletedAt: null,
      },
    });

    const holidaysByJenis = await db.holidays.groupBy({
      by: ['jenis'],
      where: {
        tanggalMulai: {
          gte: startDate,
          lte: endDate,
        },
        deletedAt: null,
      },
      _count: {
        _all: true,
      },
    });

    return NextResponse.json({
      success: true,
      type: 'holidays',
      year,
      stats: {
        totalHolidays,
        byJenis: holidaysByJenis.reduce((acc, curr) => {
          acc[curr.jenis] = curr._count._all;
          return acc;
        }, {} as Record<string, number>),
      },
    });
  } catch (error) {
    console.error('Error fetching holiday monitoring:', error);
    return NextResponse.json({
      success: true,
      type: 'holidays',
      year: 0,
      stats: {
        totalHolidays: 0,
        byJenis: {},
      },
    });
  }
}