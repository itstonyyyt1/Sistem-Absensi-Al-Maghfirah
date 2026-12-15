#!/usr/bin/env npx tsx
/**
 * One-time repair script for already-cancelled requests.
 * Deletes stale per-day attendance rows (status = izin/sakit/cuti/perjalanan-dinas)
 * for requests with status 'dibatalkan' and deletedAt: null.
 * Idempotent — safe to re-run.
 *
 * Usage: npx tsx scripts/repair-cancelled-attendance.ts
 */

import { PrismaClient } from '@prisma/client';

const db = new PrismaClient();

function jktDayStartUTC(date: Date): Date {
  // date is a UTC midnight Date (e.g., leave boundary from DB)
  // Convert to 17:00 UTC of previous day = 00:00 WIB of that date
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - 1, 17, 0, 0, 0));
}

async function repairLeaveRequests() {
  console.log('\n=== Processing cancelled leave requests ===');
  const cancelled = await db.leave_requests.findMany({
    where: { status: 'dibatalkan', deletedAt: null },
    select: { id: true, employeeId: true, jenis: true, tanggalMulai: true, tanggalSelesai: true },
  });

  let totalDeleted = 0;
  let totalUpdated = 0;
  let totalCleaned = 0;
  for (const req of cancelled) {
    const rangeStart = jktDayStartUTC(req.tanggalMulai);
    const rangeEnd = new Date(
      Date.UTC(req.tanggalSelesai.getUTCFullYear(), req.tanggalSelesai.getUTCMonth(), req.tanggalSelesai.getUTCDate() + 1, 17, 0, 0, 0)
    );

    // 1. Delete rows without check-in data and without admin correction
    const delRes = await db.attendances.deleteMany({
      where: {
        employeeId: req.employeeId,
        status: req.jenis,
        tanggal: { gte: rangeStart, lt: rangeEnd },
        jamMasuk: null,
        dikoreksi: false,
        deletedAt: null,
      },
    });

    const updRes = await db.attendances.updateMany({
      where: {
        employeeId: req.employeeId,
        status: req.jenis,
        tanggal: { gte: rangeStart, lt: rangeEnd },
        dikoreksi: true,
        deletedAt: null,
      },
      data: { status: 'tidak-hadir', keterangan: 'Tidak Hadir' },
    });

    // 3. Legacy cleanup: rows already converted to 'tidak-hadir' by an
    //    earlier run (or a partial fix) still carry the stale request
    //    keterangan (e.g. "Izin - nenek saya sakit"). Normalize it.
    const label = req.jenis === 'cuti' ? 'Cuti' : req.jenis === 'izin' ? 'Izin' : 'Sakit';
    const cleanRes = await db.attendances.updateMany({
      where: {
        employeeId: req.employeeId,
        status: 'tidak-hadir',
        dikoreksi: true,
        tanggal: { gte: rangeStart, lt: rangeEnd },
        keterangan: { startsWith: `${label} -` },
        deletedAt: null,
      },
      data: { keterangan: 'Tidak Hadir' },
    });

    const total = delRes.count + updRes.count + cleanRes.count;
    if (total > 0) {
      console.log(`  ${req.id} (${req.jenis} ${req.tanggalMulai.toISOString().slice(0, 10)}..${req.tanggalSelesai.toISOString().slice(0, 10)}): deleted ${delRes.count}, updated ${updRes.count}, keterangan cleaned ${cleanRes.count}`);
      totalDeleted += delRes.count;
      totalUpdated += updRes.count;
      totalCleaned += cleanRes.count;
    }
  }
  console.log(`Leave requests processed: ${cancelled.length}, deleted: ${totalDeleted}, updated: ${totalUpdated}, keterangan cleaned: ${totalCleaned}`);
  return totalDeleted + totalUpdated;
}

async function repairTravelRequests() {
  console.log('\n=== Processing cancelled travel requests ===');
  const cancelled = await db.perjalanan_dinas_requests.findMany({
    where: { status: 'dibatalkan', deletedAt: null },
    select: { id: true, employeeId: true, tanggalMulai: true, tanggalSelesai: true },
  });

  let totalDeleted = 0;
  let totalUpdated = 0;
  for (const req of cancelled) {
    const rangeStart = jktDayStartUTC(req.tanggalMulai);
    const rangeEnd = new Date(
      Date.UTC(req.tanggalSelesai.getUTCFullYear(), req.tanggalSelesai.getUTCMonth(), req.tanggalSelesai.getUTCDate() + 1, 17, 0, 0, 0)
    );

    const delRes = await db.attendances.deleteMany({
      where: {
        employeeId: req.employeeId,
        status: 'perjalanan-dinas',
        tanggal: { gte: rangeStart, lt: rangeEnd },
        jamMasuk: null,
        dikoreksi: false,
        deletedAt: null,
      },
    });

    const updRes = await db.attendances.updateMany({
      where: {
        employeeId: req.employeeId,
        status: 'perjalanan-dinas',
        tanggal: { gte: rangeStart, lt: rangeEnd },
        dikoreksi: true,
        deletedAt: null,
      },
      data: { status: 'tidak-hadir', keterangan: 'Tidak Hadir' },
    });

    const total = delRes.count + updRes.count;
    if (total > 0) {
      console.log(`  ${req.id} (perjalanan-dinas ${req.tanggalMulai.toISOString().slice(0, 10)}..${req.tanggalSelesai.toISOString().slice(0, 10)}): deleted ${delRes.count}, updated ${updRes.count} rows`);
      totalDeleted += delRes.count;
      totalUpdated += updRes.count;
    }
  }
  console.log(`Travel requests processed: ${cancelled.length}, deleted: ${totalDeleted}, updated: ${totalUpdated}`);
  return totalDeleted + totalUpdated;
}

async function main() {
  console.log('Starting repair of cancelled requests...');

  const leaveDeleted = await repairLeaveRequests();
  const travelDeleted = await repairTravelRequests();

  console.log(`\n=== SUMMARY ===`);
  console.log(`Leave attendance rows deleted: ${leaveDeleted}`);
  console.log(`Travel attendance rows deleted: ${travelDeleted}`);
  console.log(`Total: ${leaveDeleted + travelDeleted}`);

  await db.$disconnect();
}

main().catch((e) => {
  console.error('Repair failed:', e);
  process.exit(1);
});