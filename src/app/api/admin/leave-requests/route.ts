import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { leaveRequestSearchParamsSchema } from '@/validations/leave.validation';
import { getAllLeaveRequests, getPendingLeaveRequests } from '@/services/leave.service';

/**
 * GET /api/admin/leave-requests
 * Get all leave requests for admin with filtering
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const searchParams = {
      jenis: request.nextUrl.searchParams.get('jenis') || undefined,
      status: request.nextUrl.searchParams.get('status') || undefined,
      employeeId: request.nextUrl.searchParams.get('employeeId') || undefined,
      page: request.nextUrl.searchParams.get('page')
        ? parseInt(request.nextUrl.searchParams.get('page')!)
        : 1,
      limit: request.nextUrl.searchParams.get('limit')
        ? parseInt(request.nextUrl.searchParams.get('limit')!)
        : 10,
    };

    const validatedParams = leaveRequestSearchParamsSchema.parse(searchParams);

    const result = await getAllLeaveRequests(validatedParams);

    return NextResponse.json({
      data: result.data,
      total: result.total,
      page: result.page,
      limit: result.limit,
      totalPages: result.totalPages,
    });
  } catch (error) {
    console.error('Error fetching leave requests:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil data pengajuan cuti' },
      { status: 500 }
    );
  }
}
