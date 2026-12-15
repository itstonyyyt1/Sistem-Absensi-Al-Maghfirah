-- AlterTable
ALTER TABLE "leave_requests" ADD COLUMN     "alasan_pembatalan" TEXT,
ADD COLUMN     "dibatalkan_oleh_id" TEXT,
ADD COLUMN     "dibatalkan_pada" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "perjalanan_dinas_requests" ADD COLUMN     "alasan_pembatalan" TEXT,
ADD COLUMN     "dibatalkan_oleh_id" TEXT,
ADD COLUMN     "dibatalkan_pada" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "leave_requests_dibatalkan_pada_idx" ON "leave_requests"("dibatalkan_pada");

-- CreateIndex
CREATE INDEX "perjalanan_dinas_requests_dibatalkan_pada_idx" ON "perjalanan_dinas_requests"("dibatalkan_pada");

-- AddForeignKey
ALTER TABLE "perjalanan_dinas_requests" ADD CONSTRAINT "perjalanan_dinas_requests_dibatalkan_oleh_id_fkey" FOREIGN KEY ("dibatalkan_oleh_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_dibatalkan_oleh_id_fkey" FOREIGN KEY ("dibatalkan_oleh_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;
