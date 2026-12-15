import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { getAttendanceSummaryByMonth, getAttendanceSummaryByYear, getActiveEmployees, getWorkingDaysForMonth, getWorkingDaysForYear } from '@/services/report.service';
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
  libur?: number;
  liburRutin?: number;
  perjalananDinas?: number;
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
    const periode = (url.searchParams.get('periode') || 'bulanan') as 'bulanan' | 'tahunan';

    if (periode === 'bulanan' && (bulan < 1 || bulan > 12)) {
      return NextResponse.json(
        { error: 'Bulan harus antara 1 dan 12' },
        { status: 400 }
      );
    }

    // Heal missing per-day leave attendance for already-approved requests.
    await backfillLeaveAttendanceThrottled();

    const data: LaporanRow[] = periode === 'tahunan'
      ? await getAttendanceSummaryByYear(tahun)
      : await getAttendanceSummaryByMonth(bulan, tahun);
    const employees = await getActiveEmployees();
    // Working days in the month: days that are neither routine holidays
    // (configured on the holiday management page) nor covered by any
    // admin-set holiday in the holiday management data.
    const hariKerja = periode === 'tahunan'
      ? await getWorkingDaysForYear(tahun)
      : await getWorkingDaysForMonth(bulan, tahun);

    return NextResponse.json({
      data,
      totalKaryawan: employees.length,
      hariKerja,
      bulan: periode === 'tahunan' ? undefined : bulan,
      tahun,
      periode,
    });
  } catch (error) {
    console.error('Error fetching rekap report:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil laporan rekap kehadiran' },
      { status: 500 }
    );
  }
}