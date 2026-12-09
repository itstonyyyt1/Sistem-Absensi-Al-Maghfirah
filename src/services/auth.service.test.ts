// Vitest globals available via globals: true in vitest.config.ts
// No explicit imports from 'vitest' to avoid Node v24 / vitest 5.x compatibility issues

// Hoisted mock store for Prisma client – survives getDb() cache() calls between tests
const employees = {
  findFirst: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
};

// Mock factories return spy instances we keep references to so we can configure them per-test
const verifyPasswordMock = vi.fn();
const generateTokenMock = vi.fn();
const hashPasswordMock = vi.fn();
const takeoverSessionMock = vi.fn();
const getSessionInfoMock = vi.fn();
const extendIdleTimeoutMock = vi.fn();
const destroyAllUserSessionsMock = vi.fn();
const destroySessionMock = vi.fn();

vi.mock('@/lib/db', () => ({
  getDb: vi.fn(() => ({ employees })),
}));

vi.mock('@/lib/auth', () => ({
  verifyPassword: verifyPasswordMock,
  generateToken: generateTokenMock,
  hashPassword: hashPasswordMock,
  takeoverSession: takeoverSessionMock,
  getSessionInfo: getSessionInfoMock,
  extendIdleTimeout: extendIdleTimeoutMock,
  destroyAllUserSessions: destroyAllUserSessionsMock,
  destroySession: destroySessionMock,
}));

let login, getUserById, getCurrentUser, changePassword, logout, clearLoginAttempts;

beforeAll(async () => {
  const mod = await import('./auth.service');
  login = mod.login;
  getUserById = mod.getUserById;
  getCurrentUser = mod.getCurrentUser;
  changePassword = mod.changePassword;
  logout = mod.logout;
  clearLoginAttempts = mod.clearLoginAttempts;
});

describe('Auth Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearLoginAttempts('test@example.com');
    clearLoginAttempts('12345');
    // Default single-device behavior: takeover succeeds and creates a new session
    takeoverSessionMock.mockResolvedValue({ outcome: 'created', sessionId: 'sess-1' });
    destroyAllUserSessionsMock.mockResolvedValue(undefined);
    destroySessionMock.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('login', () => {
    it('should authenticate user with valid credentials', async () => {
      const mockEmployee = {
        id: 'emp-1',
        email: 'admin@example.com',
        name: 'Admin User',
        role: 'admin',
        passwordHash: 'hashedPassword',
        isActive: true,
        nip: 'ADMIN-001',
        jabatan: { kode: 'ADM', nama: 'Administrator' },
      };

      employees.findFirst.mockResolvedValue(mockEmployee);
      verifyPasswordMock.mockResolvedValue(true);
      generateTokenMock.mockReturnValue('mock-token');

      const result = await login({
        identifier: 'admin@example.com',
        password: 'password123',
        rememberMe: false,
      });

      expect(result.user.id).toBe('emp-1');
      expect(result.user.role).toBe('admin');
      expect(result.token).toBe('mock-token');
      // The token must be bound to the (new) session ID
      expect(takeoverSessionMock).toHaveBeenCalledWith('emp-1', undefined, undefined);
      expect(generateTokenMock).toHaveBeenCalledWith({
        id: 'emp-1',
        email: 'admin@example.com',
        role: 'admin',
        sessionId: 'sess-1',
      });
      expect(result.sessionId).toBe('sess-1');
    });

    it('should reject login with invalid password', async () => {
      const mockEmployee = {
        id: 'emp-1',
        email: 'user@example.com',
        name: 'User',
        role: 'karyawan',
        passwordHash: 'hashedPassword',
        isActive: true,
        nip: 'YAM-001',
        jabatan: { kode: 'STF', nama: 'Staf Program' },
      };

      employees.findFirst.mockResolvedValue(mockEmployee);
      verifyPasswordMock.mockResolvedValue(false);

      await expect(
        login({ identifier: 'user@example.com', password: 'wrongpassword', rememberMe: false })
      ).rejects.toThrow('Email/NIP atau password tidak valid');

      // Failed password verification must never reach session takeover
      expect(takeoverSessionMock).not.toHaveBeenCalled();
    });

    it('should reject login for inactive user', async () => {
      const mockEmployee = {
        id: 'emp-1',
        email: 'inactive@example.com',
        name: 'Inactive User',
        role: 'karyawan',
        passwordHash: 'hashedPassword',
        isActive: false,
        nip: 'YAM-002',
        jabatan: { kode: 'STF', nama: 'Staf Program' },
      };

      employees.findFirst.mockResolvedValue(mockEmployee);

      await expect(
        login({ identifier: 'inactive@example.com', password: 'password123', rememberMe: false })
      ).rejects.toThrow('Akun tidak aktif. Mohon hubungi admin.');

      expect(takeoverSessionMock).not.toHaveBeenCalled();
    });

    it('should reject login when user not found', async () => {
      employees.findFirst.mockResolvedValue(null);

      await expect(
        login({ identifier: 'nonexistent@example.com', password: 'password123', rememberMe: false })
      ).rejects.toThrow('Email/NIP atau password tidak valid');

      expect(takeoverSessionMock).not.toHaveBeenCalled();
    });

    it('should lock account after 5 failed attempts', async () => {
      const mockEmployee = {
        id: 'emp-1',
        email: 'test@example.com',
        name: 'Test User',
        role: 'karyawan',
        passwordHash: 'hashedPassword',
        isActive: true,
        nip: 'YAM-003',
        jabatan: { kode: 'STF', nama: 'Staf Program' },
      };

      employees.findFirst.mockResolvedValue(mockEmployee);
      verifyPasswordMock.mockResolvedValue(false);

      // Exhaust 5 failed attempts
      for (let i = 0; i < 5; i++) {
        try {
          await login({ identifier: 'test@example.com', password: 'wrongpassword', rememberMe: false });
        } catch {}
      }

      // Now correct password but account locked
      verifyPasswordMock.mockResolvedValue(true);

      await expect(
        login({ identifier: 'test@example.com', password: 'correctpassword', rememberMe: false })
      ).rejects.toThrow('Terlalu banyak percobaan login. Silakan coba lagi setelah 15 menit.');

      expect(takeoverSessionMock).not.toHaveBeenCalled();
    });

    it('should allow NIP login for employees', async () => {
      const mockEmployee = {
        id: 'emp-1',
        email: 'user@example.com',
        name: 'User',
        role: 'karyawan',
        passwordHash: 'hashedPassword',
        isActive: true,
        nip: 'YAM-001',
        jabatan: { kode: 'STF', nama: 'Staf Program' },
      };

      employees.findFirst.mockResolvedValue(mockEmployee);
      verifyPasswordMock.mockResolvedValue(true);
      generateTokenMock.mockReturnValue('mock-token');

      const result = await login({ identifier: 'YAM-001', password: 'password123', rememberMe: false });
      expect(result.user.id).toBe('emp-1');
    });

    // --- Single-device login / takeover (strategy 4b) ---

    it('should reject the new login (Condition A) when the existing session is recent', async () => {
      const mockEmployee = {
        id: 'emp-1',
        email: 'user@example.com',
        name: 'User',
        role: 'karyawan',
        passwordHash: 'hashedPassword',
        isActive: true,
        nip: 'YAM-001',
        jabatan: { kode: 'STF', nama: 'Staf Program' },
      };

      employees.findFirst.mockResolvedValue(mockEmployee);
      verifyPasswordMock.mockResolvedValue(true);
      takeoverSessionMock.mockResolvedValue({
        outcome: 'rejected',
        message:
          'Akun ini sedang digunakan pada perangkat lain. Silakan logout dari perangkat sebelumnya terlebih dahulu.',
      });

      await expect(
        login({ identifier: 'user@example.com', password: 'password123', rememberMe: false })
      ).rejects.toThrow(
        'Akun ini sedang digunakan pada perangkat lain. Silakan logout dari perangkat sebelumnya terlebih dahulu.'
      );

      // No token must be issued when takeover is rejected
      expect(generateTokenMock).not.toHaveBeenCalled();
    });

    it('should create a NEW session ID (Condition B/C) when takeover succeeds', async () => {
      const mockEmployee = {
        id: 'emp-1',
        email: 'user@example.com',
        name: 'User',
        role: 'karyawan',
        passwordHash: 'hashedPassword',
        isActive: true,
        nip: 'YAM-001',
        jabatan: { kode: 'STF', nama: 'Staf Program' },
      };

      employees.findFirst.mockResolvedValue(mockEmployee);
      verifyPasswordMock.mockResolvedValue(true);
      generateTokenMock.mockReturnValue('mock-token');
      takeoverSessionMock.mockResolvedValue({ outcome: 'created', sessionId: 'sess-new' });

      const result = await login({
        identifier: 'user@example.com',
        password: 'password123',
        rememberMe: true,
        userAgent: 'Mozilla/5.0 TestAgent',
        ipAddress: '203.0.113.1',
      });

      // User agent / IP are forwarded for session audit
      expect(takeoverSessionMock).toHaveBeenCalledWith(
        'emp-1',
        'Mozilla/5.0 TestAgent',
        '203.0.113.1'
      );
      expect(result.sessionId).toBe('sess-new');
      expect(generateTokenMock).toHaveBeenCalledWith(
        expect.objectContaining({ sessionId: 'sess-new' })
      );
    });
  });

  describe('getUserById', () => {
    const validSession = {
      id: 'sess-1',
      userId: 'emp-1',
      role: 'karyawan',
      expiresAt: new Date('2030-01-01T00:00:00Z'),
      absoluteExpiresAt: new Date('2030-01-02T00:00:00Z'),
    };

    it('should return user if found and the session is valid', async () => {
      const mockEmployee = {
        id: 'emp-1',
        email: 'user@example.com',
        name: 'User',
        role: 'karyawan',
        isActive: true,
      };

      employees.findUnique.mockResolvedValue(mockEmployee);
      getSessionInfoMock.mockResolvedValue(validSession);

      const result = await getUserById('emp-1', 'sess-1');
      expect(result.id).toBe('emp-1');
      expect(result.email).toBe('user@example.com');
      expect(result.role).toBe('karyawan');
      expect(result.isActive).toBe(true);
      expect(result.jabatan).toBeNull();
    });

    it('should return null if user not found', async () => {
      employees.findUnique.mockResolvedValue(null);
      getSessionInfoMock.mockResolvedValue({ ...validSession, userId: 'nonexistent' });

      const result = await getUserById('nonexistent', 'sess-1');
      expect(result).toBeNull();
    });

    it('should return null when the session does not exist', async () => {
      const mockEmployee = {
        id: 'emp-1',
        email: 'user@example.com',
        name: 'User',
        role: 'karyawan',
        isActive: true,
      };

      employees.findUnique.mockResolvedValue(mockEmployee);
      getSessionInfoMock.mockResolvedValue(null);

      const result = await getUserById('emp-1', 'sess-missing');
      expect(result).toBeNull();
      // No user lookup may happen without a valid session
      expect(employees.findUnique).not.toHaveBeenCalled();
    });

    it('should return null when the session belongs to another user', async () => {
      const mockEmployee = {
        id: 'emp-1',
        email: 'user@example.com',
        name: 'User',
        role: 'karyawan',
        isActive: true,
      };

      employees.findUnique.mockResolvedValue(mockEmployee);
      getSessionInfoMock.mockResolvedValue({ ...validSession, userId: 'emp-2' });

      const result = await getUserById('emp-1', 'sess-other');
      expect(result).toBeNull();
      expect(employees.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('getCurrentUser', () => {
    it('should delegate to getUserById with the session ID', async () => {
      const mockEmployee = {
        id: 'emp-1',
        email: 'user@example.com',
        name: 'User',
        role: 'karyawan',
        isActive: true,
      };

      employees.findUnique.mockResolvedValue(mockEmployee);
      getSessionInfoMock.mockResolvedValue({
        id: 'sess-1',
        userId: 'emp-1',
        role: 'karyawan',
        expiresAt: new Date('2030-01-01T00:00:00Z'),
        absoluteExpiresAt: new Date('2030-01-02T00:00:00Z'),
      });

      const result = await getCurrentUser('emp-1', 'sess-1');
      expect(result.id).toBe('emp-1');
      expect(getSessionInfoMock).toHaveBeenCalledWith('sess-1');
    });
  });

  describe('changePassword', () => {
    it('should change password successfully and destroy all user sessions', async () => {
      const mockEmployee = {
        id: 'emp-1',
        passwordHash: 'oldHash',
      };

      employees.findUnique.mockResolvedValue(mockEmployee);
      verifyPasswordMock.mockResolvedValue(true);
      hashPasswordMock.mockResolvedValue('newHash');
      employees.update.mockResolvedValue({} as any);

      await changePassword('emp-1', 'oldpassword', 'newpassword');

      expect(employees.update).toHaveBeenCalledWith({
        where: { id: 'emp-1' },
        data: { passwordHash: 'newHash' },
      });
      // Every session is invalidated after a password change (forced re-login)
      expect(destroyAllUserSessionsMock).toHaveBeenCalledWith('emp-1');
    });

    it('should reject if current password is wrong', async () => {
      const mockEmployee = {
        id: 'emp-1',
        passwordHash: 'oldHash',
      };

      employees.findUnique.mockResolvedValue(mockEmployee);
      verifyPasswordMock.mockResolvedValue(false);

      await expect(changePassword('emp-1', 'wrongpassword', 'newpassword')).rejects.toThrow(
        'Password lama tidak valid'
      );

      expect(destroyAllUserSessionsMock).not.toHaveBeenCalled();
    });
  });

  describe('logout', () => {
    it('should destroy the session for a valid session ID', async () => {
      await logout('sess-1');
      expect(destroySessionMock).toHaveBeenCalledWith('sess-1');
    });
  });
});
