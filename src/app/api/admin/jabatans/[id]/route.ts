import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { getDb } from '@/lib/db';

/**
 * GET /api/admin/jabatans/[id]
 * Get jabatan by ID
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const db = getDb();
    const { id } = await params;

    const jabatan = await db.jabatans.findUnique({
      where: { id },
      select: {
        id: true,
        kode: true,
        nama: true,
      },
    });

    if (!jabatan) {
      return NextResponse.json(
        { error: 'Jabatan tidak ditemukan' },
        { status: 404 }
      );
    }

    return NextResponse.json(jabatan);
  } catch (error) {
    console.error('Error fetching jabatan:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil jabatan' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/admin/jabatans/[id]
 * Delete jabatan (only if no employees are using it)
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authResult = await authenticate(request, ['admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const db = getDb();
    const { id } = await params;

    // Check if jabatan is being used by any employee
    // (removed incorrect intermediate count that checked for null jabatanKode)

    // Get the jabatan to delete
    const jabatan = await db.jabatans.findUnique({
      where: { id },
    });

    if (!jabatan) {
      return NextResponse.json(
        { error: 'Jabatan tidak ditemukan' },
        { status: 404 }
      );
    }

    // Check if any employee uses this position code
    // Note: We need to check jabatanKode field - but the relation maps jabatanKode to kode
    // The employees table has jabatanKode field that references jabatans.kode
    const employeesWithJabatan = await db.employees.count({
      where: { jabatanKode: jabatan.kode, role: 'karyawan' },
    });

    if (employeesWithJabatan > 0) {
      return NextResponse.json(
        { error: `Tidak dapat menghapus jabatan. Ada ${employeesWithJabatan} karyawan yang menggunakan posisi ini.` },
        { status: 409 }
      );
    }

    await db.jabatans.delete({
      where: { id },
    });

    return NextResponse.json({ message: 'Jabatan berhasil dihapus' });
  } catch (error) {
    console.error('Error deleting jabatan:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal menghapus jabatan' },
      { status: 500 }
    );
  }
}