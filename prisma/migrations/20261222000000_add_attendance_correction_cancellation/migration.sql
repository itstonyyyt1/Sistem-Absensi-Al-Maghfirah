-- AlterTable: tambah kolom nullable untuk fitur pembatalan koreksi absensi.
-- Kolom camelCase tanpa @map, sesuai DDL tabel "attendance_corrections"
-- (nama kolom sama dengan nama field Prisma).
ALTER TABLE "attendance_corrections" ADD COLUMN "dataSebelum" JSONB,
ADD COLUMN "dataSesudah" JSONB,
ADD COLUMN "dibatalkanPada" TIMESTAMP(3),
ADD COLUMN "dibatalkanOlehId" TEXT,
ADD COLUMN "alasanPembatalan" TEXT;
