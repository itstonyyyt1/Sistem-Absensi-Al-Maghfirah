import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { attendanceHistoryQuerySchema } from '@/validations/attendance.validation';
import { getAttendanceHistory, getAllAttendances } from '@/services/attendance.service';
import { backfillLeaveAttendanceThrottled } from '@/services/leave.service';

/**
 * GET /api/attendance/history
 * Get attendance history for the authenticated employee
 * Query params: startDate, endDate, status, page, limit
 */
export async function GET(request: NextRequest) {
  // Allow both admin and karyawan
  const authResult = await authenticate(request, ['admin', 'karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const searchParams = request.nextUrl.searchParams;
    const query = {
      startDate: searchParams.get('startDate') || undefined,
      endDate: searchParams.get('endDate') || undefined,
      status: searchParams.get('status') || undefined,
      page: Number(searchParams.get('page') || '1'),
      limit: Number(searchParams.get('limit') || '10'),
    };

    // Heal missing per-day leave attendance for already-approved requests
    // before reading, so riwayat reflects approved izin/sakit/cuti.
    await backfillLeaveAttendanceThrottled();

    // Validate query params
    const validatedQuery = attendanceHistoryQuerySchema.parse(query);

    let result;
    
    if (authResult.user!.role === 'admin') {
      // Admin can see all attendances or filter by employeeId
      const employeeId = searchParams.get('employeeId') || undefined;
      result = await getAllAttendances({
        ...validatedQuery,
        employeeId,
      });
    } else {
      // Karyawan can only see their own attendance
      result = await getAttendanceHistory(authResult.user!.id, validatedQuery);
    }

    return NextResponse.json({
      data: result.data,
      total: result.total,
      page: result.page,
      totalPages: result.totalPages,
    });
  } catch (error: any) {
    console.error('Error fetching attendance history:', error);
    return NextResponse.json(
      { error: error.message || 'Gagal mengambil riwayat absensi' },
      { status: 500 }
    );
  }
}
