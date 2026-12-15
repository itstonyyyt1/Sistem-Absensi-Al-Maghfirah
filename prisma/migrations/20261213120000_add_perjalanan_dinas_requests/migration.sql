-- CreateTable
CREATE TABLE "perjalanan_dinas_requests" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "approvedById" TEXT,
    "tujuan" TEXT NOT NULL,
    "alasan" TEXT NOT NULL,
    "lampiranUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "catatanAdmin" TEXT,
    "alasanPenolakan" TEXT,
    "tanggalMulai" TIMESTAMP(3) NOT NULL,
    "tanggalSelesai" TIMESTAMP(3) NOT NULL,
    "durasiHari" INTEGER NOT NULL,
    "approvedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "perjalanan_dinas_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "perjalanan_dinas_requests_status_idx" ON "perjalanan_dinas_requests"("status");
CREATE INDEX "perjalanan_dinas_requests_employeeId_status_idx" ON "perjalanan_dinas_requests"("employeeId", "status");
CREATE INDEX "perjalanan_dinas_requests_employeeId_tanggalMulai_idx" ON "perjalanan_dinas_requests"("employeeId", "tanggalMulai");

-- AddForeignKey
ALTER TABLE "perjalanan_dinas_requests" ADD CONSTRAINT "perjalanan_dinas_requests_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "perjalanan_dinas_requests" ADD CONSTRAINT "perjalanan_dinas_requests_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;
