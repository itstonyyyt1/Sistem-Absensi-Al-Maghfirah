import { NextRequest, NextResponse } from 'next/server';
import * as z from 'zod';
import { authenticate, renderAuthError } from '@/lib/auth-middleware';
import { changePassword } from '@/services/auth.service';
import { changePasswordSchema } from '@/validations/auth.validation';

function getZodErrorMessage(error: z.ZodError): string {
  const issues = error.issues;
  if (issues.length > 0) {
    return issues[0].message;
  }
  return 'Validasi gagal';
}

export async function PUT(request: NextRequest) {
  try {
    // Mandatory session gate: a valid, unexpired server-side session is
    // required before the password may be changed (check-only, validates
    // against absolute timeout).
    const auth = await authenticate(request);
    if (!auth.isAuthenticated || !auth.user) {
      return renderAuthError(auth);
    }

    const body = await request.json();

    // Validate input
    const validated = changePasswordSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json(
        { error: getZodErrorMessage(validated.error) },
        { status: 400 }
      );
    }

    // Change password. NOTE: changePassword() destroys ALL of the user's
    // sessions (single-device enforcement), so the very session that made
    // this request is invalidated as well. The client must re-login.
    await changePassword(
      auth.user.id,
      validated.data.currentPassword,
      validated.data.newPassword
    );

    return NextResponse.json({
      message: 'Password berhasil diubah',
      requiresReLogin: true,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Terjadi kesalahan' },
      { status: 400 }
    );
  }
}
