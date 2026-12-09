import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { z } from 'zod';
import { getDb } from '@/lib/db';

const createJabatanSchema = z.object({
  kode: z.string().min(1, 'Kode jabatan tidak boleh kosong'),
  nama: z.string().min(1, 'Nama jabatan tidak boleh kosong'),
});

/**
 * GET /api/admin/jabatans
 * Get list of all jabatan options (kode and nama)
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const db = getDb();
    const jabatans = await db.jabatans.findMany({
      select: {
        id: true,
        kode: true,
        nama: true,
      },
      orderBy: {
        nama: 'asc',
      },
    });

    return NextResponse.json(jabatans);
  } catch (error) {
    console.error('Error fetching jabatans:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil data jabatan' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/admin/jabatans
 * Create new jabatan
 */
export async function POST(request: NextRequest) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const db = getDb();
    const body = await request.json();
    const validated = createJabatanSchema.parse(body);

    // Check if kode already exists
    const existing = await db.jabatans.findUnique({
      where: { kode: validated.kode },
    });

    if (existing) {
      return NextResponse.json(
        { error: 'Kode jabatan sudah ada' },
        { status: 409 }
      );
    }

    const jabatan = await db.jabatans.create({
      data: validated,
      select: {
        id: true,
        kode: true,
        nama: true,
      },
    });

    return NextResponse.json(
      { message: 'Jabatan berhasil ditambahkan', data: jabatan },
      { status: 201 }
    );
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return NextResponse.json(
        { error: error.issues.map((e: any) => e.message).join(', ') },
        { status: 400 }
      );
    }
    console.error('Error creating jabatan:', error);
    return NextResponse.json(
      { error: 'Gagal menambahkan jabatan' },
      { status: 500 }
    );
  }
}