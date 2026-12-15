-- Backfill: the "sessions" table was created out-of-band (prisma db push)
-- and is missing from the migration history, causing drift. This migration
-- records it idempotently so `prisma migrate dev/deploy` works again.
-- No data is dropped or modified: every statement is a no-op if the object
-- already exists.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'sessions') THEN
    CREATE TABLE "sessions" (
        "id" TEXT NOT NULL,
        "userId" TEXT NOT NULL,
        "userAgent" TEXT,
        "ipAddress" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "lastActivity" TIMESTAMP(3) NOT NULL,
        "expiresAt" TIMESTAMP(3) NOT NULL,
        "absoluteExpiresAt" TIMESTAMP(3) NOT NULL,
        "isActive" BOOLEAN NOT NULL DEFAULT true,
        CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
    );
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "sessions_userId_key" ON "sessions"("userId");
CREATE INDEX IF NOT EXISTS "sessions_userId_idx" ON "sessions"("userId");
CREATE INDEX IF NOT EXISTS "sessions_expiresAt_idx" ON "sessions"("expiresAt");
CREATE INDEX IF NOT EXISTS "sessions_absoluteExpiresAt_idx" ON "sessions"("absoluteExpiresAt");
CREATE INDEX IF NOT EXISTS "sessions_isActive_idx" ON "sessions"("isActive");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sessions_userId_fkey') THEN
    ALTER TABLE "sessions" ADD CONSTRAINT "sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
