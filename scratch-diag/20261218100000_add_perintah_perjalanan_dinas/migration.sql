-- CreateTable
CREATE TABLE "perintah_perjalanan_dinas" (
    "id" TEXT NOT NULL,
    "tahun" INTEGER NOT NULL,
    "nomorUrut" INTEGER NOT NULL,
    "nomorSurat" TEXT NOT NULL,
    "keperluan" TEXT NOT NULL,
    "angkutan" TEXT NOT NULL,
    "tempatBerangkat" TEXT NOT NULL,
    "tujuan" TEXT NOT NULL,
    "tanggalMulai" TIMESTAMP(3) NOT NULL,
    "tanggalSelesai" TIMESTAMP(3) NOT NULL,
    "durasiHari" INTEGER NOT NULL,
    "pembebananAnggaran" TEXT NOT NULL,
    "keteranganLain" TEXT,
    "status" TEXT NOT NULL DEFAULT 'aktif',
    "dibatalkanOlehId" TEXT,
    "dibatalkanPada" TIMESTAMP(3),
    "alasanPembatalan" TEXT,
    "pembuatId" TEXT NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "perintah_perjalanan_dinas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "perintah_perjalanan_dinas_peserta" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "perintahId" TEXT NOT NULL,
    "namaSnapshot" TEXT NOT NULL,
    "jabatanSnapshot" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "perintah_perjalanan_dinas_peserta_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "perintah_perjalanan_dinas_nomorSurat_key" ON "perintah_perjalanan_dinas"("nomorSurat");

-- CreateIndex
CREATE INDEX "perintah_perjalanan_dinas_status_idx" ON "perintah_perjalanan_dinas"("status");

-- CreateIndex
CREATE INDEX "perintah_perjalanan_dinas_tanggalMulai_tanggalSelesai_idx" ON "perintah_perjalanan_dinas"("tanggalMulai", "tanggalSelesai");

-- CreateIndex
CREATE UNIQUE INDEX "perintah_perjalanan_dinas_tahun_nomorUrut_key" ON "perintah_perjalanan_dinas"("tahun", "nomorUrut");

-- CreateIndex
CREATE INDEX "perintah_perjalanan_dinas_peserta_employeeId_idx" ON "perintah_perjalanan_dinas_peserta"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "perintah_perjalanan_dinas_peserta_perintahId_employeeId_key" ON "perintah_perjalanan_dinas_peserta"("perintahId", "employeeId");

-- AddForeignKey
ALTER TABLE "perintah_perjalanan_dinas" ADD CONSTRAINT "perintah_perjalanan_dinas_pembuatId_fkey" FOREIGN KEY ("pembuatId") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "perintah_perjalanan_dinas" ADD CONSTRAINT "perintah_perjalanan_dinas_dibatalkanOlehId_fkey" FOREIGN KEY ("dibatalkanOlehId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "perintah_perjalanan_dinas_peserta" ADD CONSTRAINT "perintah_perjalanan_dinas_peserta_perintahId_fkey" FOREIGN KEY ("perintahId") REFERENCES "perintah_perjalanan_dinas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "perintah_perjalanan_dinas_peserta" ADD CONSTRAINT "perintah_perjalanan_dinas_peserta_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

