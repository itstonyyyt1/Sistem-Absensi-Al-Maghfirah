import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { getAttendanceDetailByEmployee, getAttendanceDetailByEmployeeYear, getActiveEmployees } from '@/services/report.service';
import { backfillLeaveAttendanceThrottled } from '@/services/leave.service';

interface DetailLaporanRow {
  id: number;
  nama: string;
  tanggal: string;
  hari: string;
  jamMasuk: string | null;
  jamPulang: string | null;
  jamPulangLembur: string | null;
  status: string;
  keterangan: string;
}

/**
 * GET /api/admin/reports/detail/[employeeId]
 * Get detailed attendance record for a specific employee
 * Query params: bulan (1-12), tahun (4-digit)
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const url = new URL(request.url);
    const employeeId = url.pathname.split('/').pop();

    if (!employeeId) {
      return NextResponse.json(
        { error: 'Employee ID diperlukan' },
        { status: 400 }
      );
    }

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

    const data: DetailLaporanRow[] = periode === 'tahunan'
      ? await getAttendanceDetailByEmployeeYear(employeeId, tahun)
      : await getAttendanceDetailByEmployee(employeeId, bulan, tahun);
    const employees = await getActiveEmployees();
    const employee = employees.find(e => e.id === employeeId);

    return NextResponse.json({
      data,
      totalHari: periode === 'tahunan'
        ? Math.round((new Date(Date.UTC(tahun + 1, 0, 0)).getTime() - new Date(Date.UTC(tahun, 0, 0)).getTime()) / 86400000)
        : new Date(Date.UTC(tahun, bulan, 0)).getUTCDate(),
      karyawan: {
        id: employee?.id || employeeId,
        nama: employee?.nama || 'Tidak ditemukan',
        nip: employee?.nip || '',
        jabatan: employee?.jabatan || '',
      },
      bulan: periode === 'tahunan' ? undefined : bulan,
      tahun,
      periode,
    });
  } catch (error) {
    console.error('Error fetching detail report:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil detail laporan kehadiran' },
      { status: 500 }
    );
  }
}
