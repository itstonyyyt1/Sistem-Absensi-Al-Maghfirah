import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { getDb } from '@/lib/db';

const JWT_SECRET = process.env.NEXTAUTH_SECRET || 'default-secret-key-change-in-production';
const JWT_EXPIRES_IN = '7d';

// Timezone offset for Asia/Jakarta (UTC+7)
const JAKARTA_TZ_OFFSET = 7 * 60; // in minutes

export interface JWTPayload {
  id: string;
  email: string;
  role: 'admin' | 'karyawan';
  sessionId?: string;
}

// Hash password using bcrypt
export async function hashPassword(password: string): Promise<string> {
  const saltRounds = 12;
  return bcrypt.hash(password, saltRounds);
}

// Verify password against hash
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

// Generate JWT token
export function generateToken(payload: JWTPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

// Verify JWT token
export function verifyToken(token: string): JWTPayload | null {
  try {
    return jwt.verify(token, JWT_SECRET) as JWTPayload;
  } catch (error) {
    return null;
  }
}

// Generate secure random token for password reset
export function generateSecureToken(): string {
  return jwt.sign(
    { random: Math.random().toString(36).substring(2) },
    JWT_SECRET,
    { expiresIn: '1h' }
  );
}

// Session configuration
export const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
export const ABSOLUTE_TIMEOUT_MS = 8 * 60 * 60 * 1000; // 8 hours

// Single-device takeover threshold: a new login is rejected only when the
// existing session had genuine user activity within the last 2 minutes.
export const TAKEOVER_ACTIVITY_THRESHOLD_MS = 2 * 60 * 1000; // 2 minutes

// Standard 401 message for any session-related auth failure (missing/invalid
// token, missing sessionId, expired or inactive session).
export const SESSION_INVALID_ERROR =
  'Sesi tidak valid atau sudah berakhir. Silakan login kembali.';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'karyawan';
  isActive: boolean;
}

export interface SessionInfo {
  id: string;
  userId: string;
  lastActivity: Date;
  expiresAt: Date;
  absoluteExpiresAt: Date;
  isActive: boolean;
  user: SessionUser;
}

/**
 * Single-device login with session takeover (strategy 4b).
 *
 * - Condition A: an existing session is active, unexpired, and had genuine
 *   user activity within TAKEOVER_ACTIVITY_THRESHOLD_MS -> the new login is
 *   REJECTED and the old session is left untouched.
 * - Conditions B/C: the old session is inactive/expired, or its last activity
 *   is older than the threshold -> the old session row is DELETED and a new
 *   session row is created with a fresh (different) cuid, so tokens bound to
 *   the old session ID become invalid immediately.
 *
 * The check-then-act runs inside a Prisma transaction; the unique `userId`
 * column guards against concurrent takeovers (a losing concurrent create
 * fails with P2002 and the operation is re-evaluated once).
 */
export async function takeoverSession(
  userId: string,
  userAgent?: string,
  ipAddress?: string,
  retry = true
): Promise<
  | { outcome: 'rejected'; message: string }
  | { outcome: 'created'; sessionId: string }
> {
  const db = getDb();
  const now = new Date();
  const thresholdCutoff = new Date(
    now.getTime() - TAKEOVER_ACTIVITY_THRESHOLD_MS
  );

  try {
    return await db.$transaction(async (tx) => {
      const existing = await tx.sessions.findUnique({ where: { userId } });

      // Condition A: active, unexpired session with recent genuine activity.
      if (
        existing &&
        existing.isActive &&
        now <= existing.expiresAt &&
        now <= existing.absoluteExpiresAt &&
        existing.lastActivity >= thresholdCutoff
      ) {
        return {
          outcome: 'rejected' as const,
          message:
            'Akun ini sedang digunakan pada perangkat lain. Silakan logout dari perangkat sebelumnya terlebih dahulu.',
        };
      }

      // Conditions B/C: remove the old session (deleteMany so a concurrent
      // takeover that already replaced the row cannot fail this one),
      // then create a fresh session with a NEW session ID.
      if (existing) {
        await tx.sessions.deleteMany({
          where: { id: existing.id, userId },
        });
      }

      const session = await tx.sessions.create({
        data: {
          userId,
          userAgent,
          ipAddress,
          lastActivity: now,
          expiresAt: new Date(now.getTime() + IDLE_TIMEOUT_MS),
          absoluteExpiresAt: new Date(now.getTime() + ABSOLUTE_TIMEOUT_MS),
        },
      });

      return { outcome: 'created' as const, sessionId: session.id };
    });
  } catch (error: any) {
    // A concurrent login won the race: its new session row now holds the
    // unique userId slot. Re-evaluate once against the fresh state.
    if (retry && String(error?.code) === 'P2002') {
      return takeoverSession(userId, userAgent, ipAddress, false);
    }
    throw error;
  }
}

/**
 * Check-only session validation.
 *
 * NEVER extends the idle timeout: it does not update `lastActivity` or
 * `expiresAt`. Used by the Proxy, /api/auth/me (including heartbeat polls)
 * and every API route, so background polling can never keep a session
 * alive. Expired sessions are marked inactive as a side effect.
 * Returns null when the session does not exist, is inactive, or has passed
 * its idle or absolute timeout.
 */
export async function getSessionInfo(sessionId: string): Promise<SessionInfo | null> {
  const db = getDb();
  const now = new Date();

  const session = await db.sessions.findUnique({
    where: { id: sessionId },
    include: { user: true },
  });

  if (!session || !session.isActive) {
    return null;
  }

  if (now > session.expiresAt || now > session.absoluteExpiresAt) {
    await db.sessions.update({
      where: { id: sessionId },
      data: { isActive: false },
    });
    return null;
  }

  return {
    id: session.id,
    userId: session.userId,
    lastActivity: session.lastActivity,
    expiresAt: session.expiresAt,
    absoluteExpiresAt: session.absoluteExpiresAt,
    isActive: session.isActive,
    user: {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      // Prisma types role as plain string; the app only ever uses these two values
      role: session.user.role as 'admin' | 'karyawan',
      isActive: session.user.isActive,
    },
  };
}

/**
 * The ONLY mechanism that updates `lastActivity` / extends the idle timeout.
 * Driven exclusively by POST /api/auth/activity on genuine user interaction.
 *
 * Updates `lastActivity` and `expiresAt` only — it NEVER extends
 * `absoluteExpiresAt`, so the 8-hour absolute limit still applies from the
 * original session start. Returns null if the session is missing, inactive,
 * or already past its idle/absolute timeout.
 */
export async function extendIdleTimeout(
  sessionId: string
): Promise<SessionInfo | null> {
  const db = getDb();
  const now = new Date();

  const session = await db.sessions.findUnique({
    where: { id: sessionId },
    include: { user: true },
  });

  if (!session || !session.isActive) {
    return null;
  }

  if (now > session.expiresAt || now > session.absoluteExpiresAt) {
    await db.sessions.update({
      where: { id: sessionId },
      data: { isActive: false },
    });
    return null;
  }

  await db.sessions.update({
    where: { id: sessionId },
    data: {
      lastActivity: now,
      expiresAt: new Date(now.getTime() + IDLE_TIMEOUT_MS),
    },
  });

  return {
    id: session.id,
    userId: session.userId,
    lastActivity: now,
    expiresAt: new Date(now.getTime() + IDLE_TIMEOUT_MS),
    absoluteExpiresAt: session.absoluteExpiresAt,
    isActive: true,
    user: {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      // Prisma types role as plain string; the app only ever uses these two values
      role: session.user.role as 'admin' | 'karyawan',
      isActive: session.user.isActive,
    },
  };
}

/**
 * Destroy a session (logout). Idempotent: uses updateMany so a session that
 * is already missing, expired, or replaced by a single-device takeover does
 * NOT throw — logout must always succeed in clearing the client cookie.
 */
export async function destroySession(sessionId: string) {
  const db = getDb();

  await db.sessions.updateMany({
    where: { id: sessionId },
    data: { isActive: false },
  });
}

/**
 * Destroy all sessions for a user (force logout from other devices)
 */
export async function destroyAllUserSessions(userId: string, excludeSessionId?: string) {
  const db = getDb();

  await db.sessions.updateMany({
    where: {
      userId,
      id: { not: excludeSessionId },
      isActive: true,
    },
    data: { isActive: false },
  });
}
