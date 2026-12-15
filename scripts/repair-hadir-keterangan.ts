#!/usr/bin/env npx tsx
/**
 * One-time repair script for attendance rows with stale "Tidak Hadir" keterangan.
 *
 * Problem: When a leave/travel request is cancelled, rows with dikoreksi:true
 * are updated to status="tidak-hadir", keterangan="Tidak Hadir". Later, if the
 * employee does koreksi_pulang then koreksi_masuk, status becomes "hadir" but
 * the stale "Tidak Hadir" keterangan persists.
 *
 * This script:
 * 1. Clears keterangan where status="hadir" AND keterangan case-insensitively
 *    equals "tidak hadir" (stale marker from cancellation) AND deletedAt:null.
 * 2. Sets keterangan="Terlambat" where status="terlambat" with the same
 *    stale "tidak hadir" marker AND deletedAt:null.
 *
 * Idempotent — safe to re-run.
 *
 * Usage: npx tsx scripts/repair-hadir-keterangan.ts
 */

import { PrismaClient } from '@prisma/client';

const db = new PrismaClient();

async function main() {
  console.log('Starting repair of stale "Tidak Hadir" keterangan...\n');

  // 1. Clear keterangan on hadir rows with stale "tidak hadir" marker
  const cleared = await db.attendances.updateMany({
    where: {
      status: 'hadir',
      keterangan: {
        equals: 'Tidak Hadir',
        mode: 'insensitive',
      },
      deletedAt: null,
    },
    data: { keterangan: null },
  });
  console.log(`Cleared keterangan on ${cleared.count} rows (status=hadir, stale "Tidak Hadir")`);

  // 2. Fix keterangan on terlambat rows with stale "tidak hadir" marker
  const fixed = await db.attendances.updateMany({
    where: {
      status: 'terlambat',
      keterangan: {
        equals: 'Tidak Hadir',
        mode: 'insensitive',
      },
      deletedAt: null,
    },
    data: { keterangan: 'Terlambat' },
  });
  console.log(`Fixed keterangan on ${fixed.count} rows (status=terlambat, stale "Tidak Hadir")`);

  console.log(`\n=== SUMMARY ===`);
  console.log(`Rows cleared (hadir): ${cleared.count}`);
  console.log(`Rows fixed (terlambat): ${fixed.count}`);
  console.log(`Total: ${cleared.count + fixed.count}`);

  await db.$disconnect();
}

main().catch((e) => {
  console.error('Repair failed:', e);
  process.exit(1);
});