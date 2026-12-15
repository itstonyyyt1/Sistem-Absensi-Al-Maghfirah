import { NextRequest, NextResponse } from 'next/server';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { getDb } from '@/lib/db';

/**
 * GET /api/uploads/[id]
 * Download/view a file attachment
 * Accessible by:
 * - The uploader (karyawan) - ownership check
 * - Admin - can view any file
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await authenticate(request, ['karyawan', 'admin']);

  if (!authResult.isAuthenticated) {
    return renderAuthError(authResult);
  }

  try {
    const { id } = await params;

    const db = getDb();
    const attachment = await db.request_attachments.findUnique({
      where: { id },
      select: {
        id: true,
        uploaderId: true,
        fileName: true,
        mimeType: true,
        sizeBytes: true,
        data: true,
      },
    });

    if (!attachment) {
      return NextResponse.json(
        { error: 'File tidak ditemukan' },
        { status: 404 }
      );
    }

    // Authorization: uploader can access their own, admin can access all
    const isAdmin = authResult.user!.role === 'admin';
    const isOwner = attachment.uploaderId === authResult.user!.id;

    if (!isAdmin && !isOwner) {
      return NextResponse.json(
        { error: 'Anda tidak berhak mengakses file ini' },
        { status: 403 }
      );
    }

    // Return file with proper headers
    return new NextResponse(attachment.data, {
      status: 200,
      headers: {
        'Content-Type': attachment.mimeType,
        'Content-Disposition': `inline; filename="${attachment.fileName}"`,
        'Content-Length': attachment.sizeBytes.toString(),
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch (error) {
    console.error('Error fetching file:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil file' },
      { status: 500 }
    );
  }
}