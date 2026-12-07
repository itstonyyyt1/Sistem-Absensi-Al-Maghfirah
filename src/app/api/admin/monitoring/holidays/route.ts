import { NextRequest, NextResponse } from 'next/server';
import { authenticate } from '@/lib/auth-middleware';
import { getDb } from '@/lib/db';

/**
 * GET /api/admin/monitoring/holidays
 * Monitoring status dan statistik hari libur
 */
export async function GET(request: NextRequest) {
  const db = getDb();
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return NextResponse.json(
      { error: authResult.error || 'Tidak terautentikasi' },
      { status: 401 }
    );
  }

  try {
    const url = new URL(request.url);
    const year = parseInt(url.searchParams.get('year') || new Date().getFullYear().toString());

    // Batas tahun eksplisit UTC (batas tanggal libur disimpan sebagai
    // tengah malam UTC; server Vercel berjalan UTC, tetap ditulis eksplisit)
    const startDate = new Date(Date.UTC(year, 0, 1));
    const endDate = new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999));

    // Statistik hari libur per tahun
    const totalHolidays = await db.holidays.count({
      where: {
        tanggalMulai: {
          gte: startDate,
          lte: endDate,
        },
        deletedAt: null,
      },
    });

    // Statistik per jenis
    const holidaysByJenis = await db.holidays.groupBy({
      by: ['jenis'],
      where: {
        tanggalMulai: {
          gte: startDate,
          lte: endDate,
        },
        deletedAt: null,
      },
      _count: {
        _all: true,
      },
    });

    // List holiday names
    const holidayList = await db.holidays.findMany({
      where: {
        tanggalMulai: {
          gte: startDate,
          lte: endDate,
        },
        deletedAt: null,
      },
      orderBy: {
        tanggalMulai: 'asc',
      },
      select: {
        nama: true,
        tanggalMulai: true,
        jenis: true,
        keterangan: true,
      },
    });

    return NextResponse.json({
      success: true,
      year,
      stats: {
        totalHolidays,
        byJenis: holidaysByJenis.reduce((acc, curr) => {
          acc[curr.jenis] = curr._count._all;
          return acc;
        }, {} as Record<string, number>),
      },
      holidays: holidayList,
    });
  } catch (error) {
    console.error('Error fetching holiday monitoring:', error);
    return NextResponse.json({
      success: true,
      year: 0,
      stats: {
        totalHolidays: 0,
        byJenis: {},
      },
      holidays: [],
    });
  }
}