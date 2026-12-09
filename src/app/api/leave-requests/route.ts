import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import {
  createLeaveRequestSchema,
  leaveRequestSearchParamsSchema,
} from '@/validations/leave.validation';
import {
  createLeaveRequest as createLeaveRequestService,
  getLeaveRequestsByEmployee,
} from '@/services/leave.service';

/**
 * GET /api/leave-requests
 * Get leave requests for authenticated employee
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const searchParams = {
      jenis: request.nextUrl.searchParams.get('jenis') || undefined,
      status: request.nextUrl.searchParams.get('status') || undefined,
      page: request.nextUrl.searchParams.get('page')
        ? parseInt(request.nextUrl.searchParams.get('page')!)
        : 1,
      limit: request.nextUrl.searchParams.get('limit')
        ? parseInt(request.nextUrl.searchParams.get('limit')!)
        : 10,
      month: request.nextUrl.searchParams.get('month')
        ? parseInt(request.nextUrl.searchParams.get('month')!)
        : undefined,
      year: request.nextUrl.searchParams.get('year')
        ? parseInt(request.nextUrl.searchParams.get('year')!)
        : undefined,
      startDate: request.nextUrl.searchParams.get('startDate') || undefined,
      endDate: request.nextUrl.searchParams.get('endDate') || undefined,
    };

    const validatedParams = leaveRequestSearchParamsSchema.parse(searchParams);

    const result = await getLeaveRequestsByEmployee(
      authResult.user!.id,
      {
        jenis: validatedParams.jenis,
        status: validatedParams.status,
        page: validatedParams.page,
        limit: validatedParams.limit,
        month: validatedParams.month,
        year: validatedParams.year,
        startDate: validatedParams.startDate,
        endDate: validatedParams.endDate,
      }
    );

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

/**
 * POST /api/leave-requests
 * Create a new leave request
 */
export async function POST(request: NextRequest) {
  const authResult = await authenticate(request, ['karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const body = await request.json();
    const validatedInput = createLeaveRequestSchema.parse(body);

    const leaveRequest = await createLeaveRequestService(
      authResult.user!.id,
      validatedInput
    );

    return NextResponse.json(
      {
        message: 'Pengajuan cuti/izin/sakit berhasil dibuat',
        data: leaveRequest,
      },
      { status: 201 }
    );
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return NextResponse.json(
        { error: error.issues.map((e: any) => e.message).join(', ') },
        { status: 400 }
      );
    }
    console.error('Error creating leave request:', error);
    return NextResponse.json(
      { error: error.message || 'Gagal membuat pengajuan cuti' },
      { status: 400 }
    );
  }
}
