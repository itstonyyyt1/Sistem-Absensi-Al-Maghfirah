import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { getWorkScheduleByEmployeeId } from '@/services/schedule.service';

/**
 * GET /api/me/schedule
 * Get current authenticated employee's work schedule
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const schedule = await getWorkScheduleByEmployeeId(authResult.user!.id);
    
    if (!schedule) {
      return NextResponse.json({ 
        namaJadwal: 'Default',
        jamMasuk: '08:00',
        jamPulang: '17:00',
        hariKerja: 'Senin - Jumat'
      });
    }

    return NextResponse.json({
      id: schedule.id,
      namaJadwal: schedule.namaJadwal,
      jamMasuk: schedule.jamMasuk,
      jamPulang: schedule.jamPulang,
      hariKerja: schedule.hariKerja,
    });
  } catch (error: any) {
    console.error('Error fetching work schedule:', error);
    return NextResponse.json(
      { error: error.message || 'Gagal mengambil jadwal kerja' },
      { status: 500 }
    );
  }
}
