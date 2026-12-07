import { NextRequest, NextResponse } from 'next/server';
import { authenticate } from '@/lib/auth-middleware';
import { getAttendanceDetailByEmployee, getActiveEmployees } from '@/services/report.service';
import { backfillLeaveAttendanceThrottled } from '@/services/leave.service';

interface DetailLaporanRow {
  id: number;
  nama: string;
  tanggal: string;
  hari: string;
  jamMasuk: string | null;
  jamPulang: string | null;
  jamMasukLembur: string | null;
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
    return NextResponse.json(
      { error: authResult.error || 'Tidak terautentikasi' },
      { status: 401 }
    );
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

    if (bulan < 1 || bulan > 12) {
      return NextResponse.json(
        { error: 'Bulan harus antara 1 dan 12' },
        { status: 400 }
      );
    }

    // Heal missing per-day leave attendance for already-approved requests.
    await backfillLeaveAttendanceThrottled();

    const data: DetailLaporanRow[] = await getAttendanceDetailByEmployee(employeeId, bulan, tahun);
    const employees = await getActiveEmployees();
    const employee = employees.find(e => e.id === employeeId);

    return NextResponse.json({
      data,
      totalHari: new Date(Date.UTC(tahun, bulan, 0)).getUTCDate(),
      karyawan: {
        id: employee?.id || employeeId,
        nama: employee?.nama || 'Tidak ditemukan',
        nip: employee?.nip || '',
        jabatan: employee?.jabatan || '',
      },
      bulan,
      tahun,
    });
  } catch (error) {
    console.error('Error fetching detail report:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil detail laporan kehadiran' },
      { status: 500 }
    );
  }
}
