import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import {
  createPerjalananDinasSchema,
  createPerjalananDinas,
  getPerjalananDinasByEmployee,
} from '@/services/perjalanan-dinas.service';

/**
 * GET /api/perjalanan-dinas
 * Get travel (business trip) requests for authenticated employee
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const status = request.nextUrl.searchParams.get('status') || undefined;
    const page = request.nextUrl.searchParams.get('page')
      ? parseInt(request.nextUrl.searchParams.get('page')!)
      : 1;
    const limit = request.nextUrl.searchParams.get('limit')
      ? parseInt(request.nextUrl.searchParams.get('limit')!)
      : 10;

    const result = await getPerjalananDinasByEmployee(authResult.user!.id, {
      status,
      page,
      limit,
    });

    return NextResponse.json({
      data: result.data,
      total: result.total,
      page: result.page,
      limit: result.limit,
      totalPages: result.totalPages,
    });
  } catch (error) {
    console.error('Error fetching travel requests:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil data pengajuan perjalanan dinas' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/perjalanan-dinas
 * Create a new travel (business trip) request
 */
export async function POST(request: NextRequest) {
  const authResult = await authenticate(request, ['karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const body = await request.json();
    const input = createPerjalananDinasSchema.parse(body);

    const result = await createPerjalananDinas(authResult.user!.id, input);

    return NextResponse.json(
      {
        message: 'Pengajuan perjalanan dinas berhasil dibuat',
        data: result,
      },
      { status: 201 }
    );
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return NextResponse.json(
        { error: (error.errors ?? []).map((e: any) => e.message).join(', ') },
        { status: 400 }
      );
    }
    console.error('Error creating travel request:', error);
    return NextResponse.json(
      { error: error?.message || 'Gagal membuat pengajuan perjalanan dinas' },
      { status: 400 }
    );
  }
}
