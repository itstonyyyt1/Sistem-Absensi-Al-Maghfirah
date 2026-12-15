import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { getAllPerjalananDinas } from '@/services/perjalanan-dinas.service';

/**
 * GET /api/admin/perjalanan-dinas
 * Get all travel (business trip) requests for admin with filtering
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const status = request.nextUrl.searchParams.get('status') || undefined;
    const employeeId = request.nextUrl.searchParams.get('employeeId') || undefined;
    const page = request.nextUrl.searchParams.get('page')
      ? parseInt(request.nextUrl.searchParams.get('page')!)
      : 1;
    const limit = request.nextUrl.searchParams.get('limit')
      ? parseInt(request.nextUrl.searchParams.get('limit')!)
      : 10;

    const result = await getAllPerjalananDinas({ status, employeeId, page, limit });

    return NextResponse.json({
      data: result.data,
      total: result.total,
      page: result.page,
      limit: result.limit,
      totalPages: result.totalPages,
    });
  } catch (error) {
    console.error('Error fetching admin travel requests:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil data pengajuan perjalanan dinas' },
      { status: 500 }
    );
  }
}
