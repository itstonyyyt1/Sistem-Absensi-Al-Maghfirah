-- OPTION 2 (destructive, user-approved): remove SPPD branch drift so production matches prisma/schema.prisma (main) exactly.
-- DROPS: travel SPPD columns + indexes, attendances legacy columns, surat_sppd (0 rows), sppd_counters (1 row); resets travel.status default to 'pending'.
BEGIN;

ALTER TABLE "surat_sppd" DROP CONSTRAINT "surat_sppd_perjalanan_id_fkey";

DROP INDEX "perjalanan_dinas_requests_dibatalkan_at_idx";
DROP INDEX "perjalanan_dinas_requests_nomorSurat_key";
DROP INDEX "perjalanan_dinas_requests_surat_perintah_id_key";

ALTER TABLE "attendances"
  DROP COLUMN "keterangan_lama",
  DROP COLUMN "status_lama",
  DROP COLUMN "surat_perintah_dinas_id";

ALTER TABLE "perjalanan_dinas_requests"
  DROP COLUMN "dibatalkan_at",
  DROP COLUMN "nomorSurat",
  DROP COLUMN "peserta",
  DROP COLUMN "surat_perintah_id",
  ALTER COLUMN "status" SET DEFAULT 'pending';

DROP TABLE "sppd_counters";
DROP TABLE "surat_sppd";

COMMIT;
