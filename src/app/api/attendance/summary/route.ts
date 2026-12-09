import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { getAttendanceSummaryStats } from '@/services/attendance.service';
import { backfillLeaveAttendanceThrottled } from '@/services/leave.service';
import { getFirstDayOfMonth, getFirstDayOfNextMonth } from '@/lib/utils';

/**
 * GET /api/attendance/summary
 * Get attendance summary statistics for the authenticated employee
 * Query params: bulan (1-12), tahun (4 digits) | startDate, endDate
 */
export async function GET(request: NextRequest) {
  // Only karyawan can access their own summary
  const authResult = await authenticate(request, ['karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const searchParams = request.nextUrl.searchParams;
    const bulan = searchParams.get('bulan');
    const tahun = searchParams.get('tahun');
    const startDate = searchParams.get('startDate') || undefined;
    const endDate = searchParams.get('endDate') || undefined;

    let query: { startDate?: string; endDate?: string };

    // If bulan/tahun provided, calculate date range
    if (bulan && tahun) {
      const monthNum = parseInt(bulan, 10);
      const yearNum = parseInt(tahun, 10);
      
      if (isNaN(monthNum) || isNaN(yearNum) || monthNum < 1 || monthNum > 12) {
        return NextResponse.json(
          { error: 'Bulan atau tahun tidak valid' },
          { status: 400 }
        );
      }

      query = {
        startDate: getFirstDayOfMonth(yearNum, monthNum),
        endDate: getFirstDayOfNextMonth(yearNum, monthNum),
      };
    } else if (startDate || endDate) {
      query = { startDate, endDate };
    } else {
      // Default to current month
      const now = new Date();
      const currentMonth = now.getMonth() + 1;
      const currentYear = now.getFullYear();
      query = {
        startDate: getFirstDayOfMonth(currentYear, currentMonth),
        endDate: getFirstDayOfNextMonth(currentYear, currentMonth),
      };
    }

    // Heal missing per-day leave attendance for already-approved requests.
    await backfillLeaveAttendanceThrottled();

    const result = await getAttendanceSummaryStats(authResult.user!.id, query);

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('Error fetching attendance summary:', error);
    return NextResponse.json(
      { error: error.message || 'Gagal mengambil statistik absensi' },
      { status: 500 }
    );
  }
}
