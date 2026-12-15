// Skenario 18: Employee tidak dapat mengelola hari libur.
//
// Route admin /api/admin/holidays/* memanggil authenticate(request, ['admin']).
// Test ini membuktikan lapisan server-side-nya: role `karyawan` → FORBIDDEN
// (403 via renderAuthError), role `admin` → terautentikasi, dan tanpa token →
// 401. Tidak ada jalur UI/role lain yang bisa melewati guard ini.

// Vitest globals available via globals: true in vitest.config.ts
// No explicit imports from 'vitest' to avoid Node v24 / vitest 5.x compatibility issues
const mocks = {
  verifyToken: vi.fn(),
  getSessionInfo: vi.fn(),
  SESSION_INVALID_ERROR: 'Sesi tidak valid atau sudah berakhir. Silakan login kembali.',
  getUserById: vi.fn(),
};
vi.mock('@/lib/auth', () => ({
  verifyToken: mocks.verifyToken,
  getSessionInfo: mocks.getSessionInfo,
  SESSION_INVALID_ERROR: mocks.SESSION_INVALID_ERROR,
}));
vi.mock('@/services/auth.service', () => ({
  getUserById: mocks.getUserById,
}));

import { NextRequest } from 'next/server';

let middleware: typeof import('./auth-middleware');

beforeAll(async () => {
  middleware = await import('./auth-middleware');
});

beforeEach(() => {
  vi.clearAllMocks();
});

function makeRequest(role: string, token = 'fake-token'): NextRequest {
  return new NextRequest('http://localhost:3000/api/admin/holidays', {
    headers: { cookie: `auth-token=${token}` },
  });
}

function mockAuthenticated(role: string, userOverrides: Record<string, unknown> = {}) {
  const user = {
    id: 'user-1',
    email: 'budi@instansi.go.id',
    role,
    name: 'Budi',
    nip: '111',
    jabatan: 'Staf',
    isActive: true,
    ...userOverrides,
  };
  mocks.verifyToken.mockReturnValue({
    id: user.id,
    role,
    sessionId: 'sess-1',
  });
  mocks.getSessionInfo.mockResolvedValue({
    id: 'sess-1',
    userId: user.id,
    lastActivity: new Date(),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  mocks.getUserById.mockResolvedValue(user);
}

describe("skenario 18 — employee tidak dapat mengelola hari libur", () => {
  it("role karyawan ditolak dengan FORBIDDEN, renderAuthError → HTTP 403", async () => {
    mockAuthenticated('karyawan');
    const result = await middleware.authenticate(
      makeRequest('karyawan'),
      ['admin']
    );

    expect(result.isAuthenticated).toBe(false);
    expect(result.errorCode).toBe('FORBIDDEN');
    // Sesi valid, hanya izin yang kurang → tanpa requiresLogout
    expect(result.requiresLogout).toBeUndefined();

    const response = middleware.renderAuthError(result);
    expect(response.status).toBe(403);
    const body: any = await response.json();
    expect(body.code).toBe('FORBIDDEN');
    expect(body.requiresLogout).toBeUndefined();
  });

  it("role admin lolos guard, data user admin diteruskan", async () => {
    mockAuthenticated('admin');
    const result = await middleware.authenticate(makeRequest('admin'), ['admin']);

    expect(result.isAuthenticated).toBe(true);
    expect(result.user).toMatchObject({
      id: 'user-1',
      role: 'admin',
    });
  });

  it("tanpa token → SESSION_INVALID, renderAuthError → HTTP 401", async () => {
    const request = new NextRequest('http://localhost:3000/api/admin/holidays');
    const result = await middleware.authenticate(request, ['admin']);

    expect(result.isAuthenticated).toBe(false);
    expect(result.errorCode).toBe('SESSION_INVALID');
    expect(result.error).toBe(mocks.SESSION_INVALID_ERROR);
    expect(result.requiresLogout).toBe(true);

    const response = middleware.renderAuthError(result);
    expect(response.status).toBe(401);
    const body: any = await response.json();
    expect(body.code).toBe('SESSION_INVALID');
    expect(body.requiresLogout).toBe(true);
    // Tidak ada verifikasi token/DB yang dilakukan
    expect(mocks.verifyToken).not.toHaveBeenCalled();
    expect(mocks.getUserById).not.toHaveBeenCalled();
  });

  it("token tanpa sessionId → ditolak (session lifecycle wajib)", async () => {
    mocks.verifyToken.mockReturnValue({ id: 'user-1', role: 'admin' });
    const result = await middleware.authenticate(makeRequest('admin'), ['admin']);

    expect(result.isAuthenticated).toBe(false);
    expect(result.errorCode).toBe('SESSION_INVALID');
    const response = middleware.renderAuthError(result);
    expect(response.status).toBe(401);
  });
});
