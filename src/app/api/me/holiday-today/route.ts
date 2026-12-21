import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { getDb } from '@/lib/db';
import { getJakartaDayBounds, getDayIndexInJakarta, getCurrentDateInJakarta, getTodayStartInJakarta } from '@/lib/utils';
import { DAY_NAMES_ID } from '@/services/routine-holiday.service';
import { getPerintahPerjalananDinasAktif } from '@/services/perintah-perjalanan-dinas.service';

/**
 * GET /api/me/holiday-today
 * Return status "hari ini" untuk karyawan:
 * - Apakah hari ini merupakan hari libur (nasional/khusus/collective atau rutin)
 *   sesuai data Manajemen Hari Libur (admin)
 * - Pengajuan izin/sakit/cuti yang SUDAH DISETUJUI admin dan mencakup hari ini
 *
 * Semua perbandingan tanggal memakai hari JAKARTA (server Vercel berjalan
 * UTC; batas tanggal disimpan sebagai tengah malam UTC), sehingga konsisten
 * dengan validasi backend di processCheckIn.
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['karyawan']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const db = getDb();

    // Batas-batas hari ini dalam Zona Waktu Jakarta:
    // dayStart = 00:00 WIB hari ini (17:00 UTC hari sebelumnya),
    // dayEndExclusive = 00:00 WIB hari berikutnya.
    const now = new Date();
    const { dayStart, dayEndExclusive } = getJakartaDayBounds(now);

    // Nama hari hari ini (Jakarta) untuk cocokan hari libur rutin
    const todayName = DAY_NAMES_ID[getDayIndexInJakarta(now)] ?? null;

    // 1. Hari libur spesifik (nasional/khusus/collective_leave) yang mencakup
    //    hari Jakarta ini (overlap: batas disimpan sebagai tengah malam UTC)
    const specificHolidays = await db.holidays.findMany({
      where: {
        deletedAt: null,
        jenis: { not: 'rutin' },
        tanggalMulai: { lt: dayEndExclusive },
        tanggalSelesai: { gte: dayStart },
      },
    });

    // 2. Hari libur rutin - cocokkan nama hari yang terkonfigurasi admin
    const routineHolidays = await db.holidays.findMany({
      where: {
        deletedAt: null,
        jenis: 'rutin',
        tanggalMulai: { lt: dayEndExclusive },
        tanggalSelesai: { gte: dayStart },
      },
    });

    let isTodayHoliday = false;
    let holiday:
      | {
          id: string;
          nama: string;
          jenis: string;
          keterangan: string | null;
          namaHari: string;
        }
      | null = null;

    if (specificHolidays.length > 0) {
      isTodayHoliday = true;
      const h = specificHolidays[0];
      holiday = {
        id: h.id,
        nama: h.nama,
        jenis: h.jenis,
        keterangan: h.keterangan,
        namaHari: h.nama,
      };
    } else if (routineHolidays.length > 0 && todayName) {
      const matching = routineHolidays.find((h) => {
        try {
          const hari: string[] = JSON.parse(h.namaHari || '[]');
          return hari.includes(todayName);
        } catch {
          return false;
        }
      });
      if (matching) {
        isTodayHoliday = true;
        holiday = {
          id: matching.id,
          nama: matching.keterangan || `Hari Libur ${todayName}`,
          jenis: 'rutin',
          keterangan: matching.keterangan,
          namaHari: todayName,
        };
      }
    }

    // 3. Pengajuan izin/sakit/cuti yang SUDAH DISETUJUI dan mencakup
    //    hari Jakarta ini. Pastikan status bukan 'dibatalkan' (jika status lain selain approved ada).
    const approvedLeaves = await db.leave_requests.findMany({
      where: {
        deletedAt: null,
        employeeId: authResult.user!.id,
        status: 'approved',
        tanggalMulai: { lt: dayEndExclusive },
        tanggalSelesai: { gte: dayStart },
      },
      orderBy: { createdAt: 'desc' },
    });

    // 4. Pengajuan perjalanan dinas yang SUDAH DISETUJUI dan mencakup
    //    hari Jakarta ini (status perjalanan dinas memakai 'disetujui')
    const approvedTravels = await db.perjalanan_dinas_requests.findMany({
      where: {
        deletedAt: null,
        employeeId: authResult.user!.id,
        status: 'disetujui',
        tanggalMulai: { lt: dayEndExclusive },
        tanggalSelesai: { gte: dayStart },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Perintah perjalanan dinas aktif (SPPD) untuk karyawan ini — digabung
    // ke approvedTravels agar halaman "hari ini" bebas absen sama seperti legacy.
    const perintahAktif = await getPerintahPerjalananDinasAktif(authResult.user!.id, now);
    const allApprovedTravels = [...approvedTravels, ...perintahAktif];

    return NextResponse.json({
      data: {
        today: getTodayStartInJakarta().toISOString(),
        todayJakarta: getCurrentDateInJakarta(),
        isTodayHoliday,
        holiday,
        approvedLeaves: approvedLeaves.map((l) => ({
          id: l.id,
          jenis: l.jenis,
          tanggalMulai: l.tanggalMulai,
          tanggalSelesai: l.tanggalSelesai,
        })),
        approvedTravels: allApprovedTravels.map((t) => ({
          id: t.id,
          tujuan: t.tujuan,
          tanggalMulai: t.tanggalMulai,
          tanggalSelesai: t.tanggalSelesai,
        })),
      },
    });
  } catch (error) {
    console.error('Error checking today holiday status:', error);
    return NextResponse.json(
      { error: 'Gagal memeriksa status hari ini' },
      { status: 500 }
    );
  }
}
