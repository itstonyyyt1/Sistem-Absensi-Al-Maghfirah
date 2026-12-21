-- Migration for Perintah Perjalanan Dinas
-- Creates tables for admin-created travel orders with automatic attendance exemption

BEGIN;

-- Main table: perintah_perjalanan_dinas
CREATE TABLE IF NOT EXISTS "perintah_perjalanan_dinas" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "nomor_sur" TEXT NOT NULL UNIQUE,
    "keperluan" TEXT NOT NULL,
    "angkutan" TEXT,
    "tempat_berangkat" TEXT NOT NULL,
    "tujuan" TEXT NOT NULL,
    "tanggal_mulai" TIMESTAMP(3) NOT NULL,
    "tanggal_selesai" TIMESTAMP(3) NOT NULL,
    "durasi_hari" INTEGER NOT NULL,
    "pembebanan_anggaran" TEXT,
    "keterangan_lain" TEXT,
    "status" TEXT NOT NULL DEFAULT 'aktif', -- aktif / dibatalkan
    "dibatalkan_oleh_id" UUID REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    "dibatalkan_pada" TIMESTAMP(3),
    "alasan_pembatalan" TEXT,
    "pembuat_id" UUID NOT NULL REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Index for letter number lookup
CREATE INDEX IF NOT EXISTS "perintah_perjalanan_dinas_nomor_sur_idx"
    ON "perintah_perjalanan_dinas"("nomor_sur");

-- Index for status filtering
CREATE INDEX IF NOT EXISTS "perintah_perjalanan_dinas_status_idx"
    ON "perintah_perjalanan_dinas"("status");

-- Index for date filtering
CREATE INDEX IF NOT EXISTS "perintah_perjalanan_dinas_tanggal_mulai_idx"
    ON "perintah_perjalanan_dinas"("tanggal_mulai");

-- Join table: perintah_perjalanan_dinas_peserta
CREATE TABLE IF NOT EXISTS "perintah_perjalanan_dinas_peserta" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "perintah_id" UUID NOT NULL REFERENCES "perintah_perjalanan_dinas"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "employee_id" UUID NOT NULL REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "nama_snapshot" TEXT NOT NULL,
    "jabatan_snapshot" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Index for perintah lookups
CREATE INDEX IF NOT EXISTS "perintah_perjalanan_dinas_peserta_perintah_id_idx"
    ON "perintah_perjalanan_dinas_peserta"("perintah_id");

-- Index for employee lookups
CREATE INDEX IF NOT EXISTS "perintah_perjalanan_dinas_peserta_employee_id_idx"
    ON "perintah_perjalanan_dinas_peserta"("employee_id");

-- Ensure unique participant per travel order
CREATE UNIQUE INDEX IF NOT EXISTS "perintah_perjalanan_dinas_peserta_perintah_employee_unique_idx"
    ON "perintah_perjalanan_dinas_peserta"("perintah_id", "employee_id");

COMMIT;