import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { getLeaveStats } from '@/services/leave.service';

/**
 * GET /api/admin/leave-stats
 * Get leave request statistics for dashboard
 * Returns count of leave requests by type and status
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const stats = await getLeaveStats();

    return NextResponse.json({
      data: stats,
    });
  } catch (error) {
    console.error('Error fetching leave stats:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil statistik pengajuan cuti' },
      { status: 500 }
    );
  }
}