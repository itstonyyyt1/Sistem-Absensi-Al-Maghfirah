import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { getAttendanceSummaryByMonth, getActiveEmployees, getWorkingDaysForMonth } from '@/services/report.service';
import { backfillLeaveAttendanceThrottled } from '@/services/leave.service';

interface LaporanRow {
  id: number;
  nama: string;
  nip: string;
  jabatan: string | null;
  hadir: number;
  terlambat: number;
  tidakHadir: number;
  izin: number;
  sakit: number;
  cuti: number;
  lembur: number;
}

/**
 * GET /api/admin/reports/rekap
 * Get attendance summary report for a specific month
 * Query params: bulan (1-12), tahun (4-digit)
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const url = new URL(request.url);
    const bulan = parseInt(url.searchParams.get('bulan') || '11');
    const tahun = parseInt(url.searchParams.get('tahun') || new Date().getFullYear().toString());

    if (bulan < 1 || bulan > 12) {
      return NextResponse.json(
        { error: 'Bulan harus antara 1 dan 12' },
        { status: 400 }
      );
    }

    // Heal missing per-day leave attendance for already-approved requests.
    await backfillLeaveAttendanceThrottled();

    const data: LaporanRow[] = await getAttendanceSummaryByMonth(bulan, tahun);
    const employees = await getActiveEmployees();
    // Working days in the month: days that are neither routine holidays
    // (configured on the holiday management page) nor covered by any
    // admin-set holiday in the holiday management data.
    const hariKerja = await getWorkingDaysForMonth(bulan, tahun);

    return NextResponse.json({
      data,
      totalKaryawan: employees.length,
      hariKerja,
      bulan,
      tahun,
    });
  } catch (error) {
    console.error('Error fetching rekap report:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil laporan rekap kehadiran' },
      { status: 500 }
    );
  }
}