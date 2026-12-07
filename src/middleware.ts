
import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/auth';
import { getUserById } from '@/services/auth.service';

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Halaman dan file yang boleh diakses tanpa login
  const isPublicPath =
    pathname === '/' ||
    pathname === '/login' ||
    pathname === '/favicon.ico' ||
    pathname === '/_next' ||
    pathname.startsWith('/_next/') ||
    pathname === '/static' ||
    pathname.startsWith('/static/');

  if (isPublicPath) {
    return NextResponse.next();
  }

  // Periksa token autentikasi
  const token = request.cookies.get('auth-token')?.value;

  if (!token) {
    return redirectToLogin(request);
  }

  // Verifikasi token JWT
  const payload = verifyToken(token);

  if (!payload) {
    return redirectToLogin(request);
  }

  // Periksa apakah akun masih tersedia dan aktif
  const user = await getUserById(payload.id);

  if (!user || !user.isActive) {
    return redirectToLogin(request);
  }

  return NextResponse.next();
}

// Arahkan pengguna ke halaman login dan hapus cookie yang tidak valid
function redirectToLogin(request: NextRequest) {
  const response = NextResponse.redirect(new URL('/', request.url));

  response.cookies.set({
    name: 'auth-token',
    value: '',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });

  return response;
}

export const config = {
  matcher: [
    '/((?!api/auth).*)',
  ],
};
