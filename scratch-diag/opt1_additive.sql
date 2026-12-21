-- OPTION 1 (additive, safe): fix the crash. Adds the cancellation column, its index, and the missing FK on perjalanan_dinas_requests.
-- Idempotent guards where Postgres allows them. FK has no IF NOT EXISTS in PG; introspection confirmed it is currently absent.
BEGIN;

ALTER TABLE "perjalanan_dinas_requests"
  ADD COLUMN IF NOT EXISTS "dibatalkan_pada" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "perjalanan_dinas_requests_dibatalkan_pada_idx"
  ON "perjalanan_dinas_requests"("dibatalkan_pada");

ALTER TABLE "perjalanan_dinas_requests"
  ADD CONSTRAINT "perjalanan_dinas_requests_dibatalkan_oleh_id_fkey"
  FOREIGN KEY ("dibatalkan_oleh_id") REFERENCES "employees"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
