import { NextRequest, NextResponse } from 'next/server';
import * as z from 'zod';
import { loginSchema } from '@/validations/auth.validation';
import { login } from '@/services/auth.service';

function getZodErrorMessage(error: z.ZodError): string {
  const issues = error.issues;
  if (issues.length > 0) {
    return issues[0].message;
  }
  return 'Validasi gagal';
}

// Helper to get real IP address from various headers
function getRealIp(request: NextRequest): string | undefined {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  const realIp = request.headers.get('x-real-ip');
  if (realIp) {
    return realIp.trim();
  }
  return undefined;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    // Validate input
    const validated = loginSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json(
        { error: getZodErrorMessage(validated.error) },
        { status: 400 }
      );
    }

    // Get user agent and IP for session tracking
    const userAgent = request.headers.get('user-agent') || 'unknown';
    const ipAddress = getRealIp(request);

    // Authenticate user with session data
    const result = await login({
      ...validated.data,
      userAgent,
      ipAddress,
    });

    // Set HTTP-only cookie
    const response = NextResponse.json({
      user: result.user,
      message: 'Login berhasil',
    });

    // Cookie behaviour:
    // - rememberMe ON  -> persistent cookie with a 7-day maxAge (matches the
    //   server-side JWT/session TTL upper bound).
    // - rememberMe OFF -> NON-persistent session cookie: NO maxAge and NO
    //   expires are set, so the browser treats it as a session cookie that
    //   is discarded when the browser closes. The server-side session is
    //   still governed by the 30-min idle / 8-hour absolute timeouts.
    const cookieOptions: {
      name: string;
      value: string;
      httpOnly: boolean;
      secure: boolean;
      sameSite: 'lax';
      path: string;
      maxAge?: number;
      expires?: Date;
    } = {
      name: 'auth-token',
      value: result.token,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    };

    if (validated.data.rememberMe) {
      cookieOptions.maxAge = 60 * 60 * 24 * 7;
      cookieOptions.expires = new Date(
        Date.now() + 60 * 60 * 24 * 7 * 1000
      );
    }

    response.cookies.set(cookieOptions);

    return response;
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Terjadi kesalahan' },
      { status: 401 }
    );
  }
}