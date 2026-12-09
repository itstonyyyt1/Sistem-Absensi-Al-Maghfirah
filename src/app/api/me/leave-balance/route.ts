import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { getEmployeeLeaveBalance } from '@/services/leave.service';

/**
 * GET /api/me/leave-balance
 * Get leave balance for authenticated employee
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const year = request.nextUrl.searchParams.get('year') || new Date().getFullYear().toString();
    
    const balance = await getEmployeeLeaveBalance(
      parseInt(year),
      authResult.user!.id
    );
    
    console.log('DEBUG: Leave Balance for', authResult.user!.id, ':', balance);

    return NextResponse.json({
      data: balance,
    });
  } catch (error) {
    console.error('Error fetching leave balance:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil data sisa cuti' },
      { status: 500 }
    );
  }
}
