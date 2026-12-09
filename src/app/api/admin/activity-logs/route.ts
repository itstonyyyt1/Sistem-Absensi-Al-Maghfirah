import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { getDb } from '@/lib/db';

/**
 * GET /api/admin/activity-logs
 * Get admin activity logs with filtering
 */
export async function GET(request: NextRequest) {
  const db = getDb();
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const page = request.nextUrl.searchParams.get('page')
      ? parseInt(request.nextUrl.searchParams.get('page')!)
      : 1;
    const limit = request.nextUrl.searchParams.get('limit')
      ? parseInt(request.nextUrl.searchParams.get('limit')!)
      : 50;
    const actionType = request.nextUrl.searchParams.get('actionType') || undefined;
    const adminId = request.nextUrl.searchParams.get('adminId') || undefined;

    const skip = (page - 1) * limit;

    const where: any = {};
    if (actionType) where.actionType = actionType;
    if (adminId) where.adminId = adminId;

    const [data, total] = await Promise.all([
      db.admin_activity_logs.findMany({
        skip,
        take: limit,
        where,
        orderBy: { createdAt: 'desc' },
        include: {
          admin: {
            select: {
              id: true,
              name: true,
              nip: true,
            },
          },
        },
      }),
      db.admin_activity_logs.count({ where }),
    ]);

    return NextResponse.json({
      data,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    });
  } catch (error) {
    console.error('Error fetching activity logs:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil log aktivitas' },
      { status: 500 }
    );
  }
}
