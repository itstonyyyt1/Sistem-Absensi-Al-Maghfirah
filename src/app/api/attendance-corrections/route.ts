import { NextRequest, NextResponse } from 'next/server';
import { getAttendanceCorrections, createAttendanceCorrection, createAdminAttendanceCorrection } from '@/services/attendance-correction.service';
import { createAttendanceCorrectionSchema, createAdminAttendanceCorrectionSchema, attendanceCorrectionSearchParamsSchema } from '@/validations/attendance.validation';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';

// GET /api/attendance-corrections - Get all corrections (admin only)
export async function GET(request: NextRequest) {
  try {
    // Authenticate user
    const authResult = await authenticate(request, ['admin']);
    if (!authResult.isAuthenticated) {
      return renderAuthError(authResult);
    }

    // Parse query params
    const searchParams = Object.fromEntries(request.nextUrl.searchParams);
    const params = attendanceCorrectionSearchParamsSchema.parse({
      ...searchParams,
      page: searchParams.page ? parseInt(searchParams.page, 10) : 1,
      limit: searchParams.limit ? parseInt(searchParams.limit, 10) : 10,
    });

    // Get corrections
    const result = await getAttendanceCorrections(params);

    return NextResponse.json(result);
  } catch (error) {
    console.error('Error fetching attendance corrections:', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Terjadi kesalahan pada server' }, { status: 500 });
  }
}

// POST /api/attendance-corrections - Create correction (admin or karyawan)
export async function POST(request: NextRequest) {
  try {
    // Authenticate user - allow both admin and karyawan
    const authResult = await authenticate(request, ['admin', 'karyawan']);
    if (!authResult.isAuthenticated) {
      return renderAuthError(authResult);
    }

    const user = authResult.user;
    if (!user) {
      return NextResponse.json({ error: 'Pengguna tidak ditemukan' }, { status: 404 });
    }

    // Parse body with type annotation
    const body = await request.json() as { employeeId?: string; tanggal?: string; jenisKoreksi?: string; jamMasukBaru?: string; jamPulangBaru?: string; deskripsi?: string };

    // Determine if admin is creating correction for another employee
    const isCreatingByAdmin = user.role === 'admin' && body.employeeId;

    let result;

    if (isCreatingByAdmin) {
      // Admin creating correction for another employee
      // Use admin schema which validates employeeId + tanggal + time fields based on jenisKoreksi
      const input = createAdminAttendanceCorrectionSchema.parse(body);
      result = await createAdminAttendanceCorrection({
        ...input,
        adminId: user.id,
      });
    } else {
      // Employee creating correction for themselves
      const input = createAttendanceCorrectionSchema.parse(body);
      result = await createAttendanceCorrection({
        ...input,
        employeeId: user.id,
      });
    }

    return NextResponse.json({
      message: 'Permintaan koreksi berhasil dibuat',
      data: result,
    }, { status: 201 });
  } catch (error) {
    console.error('Error creating attendance correction:', error);
    if (error instanceof Error && error.message.toLowerCase().includes('validation')) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Terjadi kesalahan pada server' }, { status: 500 });
  }
}