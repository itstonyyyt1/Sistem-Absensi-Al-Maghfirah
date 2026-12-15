import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { checkHolidayAttendanceImpact } from '@/services/holiday.service';
import { getRoutineHolidayById } from '@/services/routine-holiday.service';

/**
 * GET /api/admin/holidays/[id]/impact
 * Get attendance impact for a holiday (used before delete confirmation)
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const { id } = await params;

    // Check if this is a routine holiday
    const routineHoliday = await getRoutineHolidayById(id);
    if (routineHoliday) {
      return NextResponse.json(
        {
          error: 'Hari libur rutin tidak dapat diakses lewat endpoint ini.',
          redirect_url: '/admin/pengaturan-hari-libur-rutin',
        },
        { status: 400 }
      );
    }

    const impact = await checkHolidayAttendanceImpact(id);

    return NextResponse.json(impact);
  } catch (error) {
    console.error('Error checking holiday attendance impact:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memeriksa dampak kehadiran' },
      { status: 500 }
    );
  }
}