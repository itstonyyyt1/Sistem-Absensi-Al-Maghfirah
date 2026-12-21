import { PrismaClient } from '@prisma/client';

// Faithful reproduction of the production crash: the activeTravel guard at
// attendance.service.ts:93. Prisma SELECTs all scalar fields incl. dibatalkan_pada.
// If the column is missing this throws "The column ... does not exist".
const db = new PrismaClient();

try {
  const r = await db.perjalanan_dinas_requests.findFirst({
    where: {
      status: 'disetujui',
      tanggalMulai: { lte: new Date('2026-12-18') },
      tanggalSelesai: { gte: new Date('2026-12-18') },
      deletedAt: null,
    },
  });
  console.log('findFirst OK ->', r ? `row: ${r.id} (${r.status})` : 'null (no active travel)');
  // Also exercise a query that filters ON the new column to prove it is queryable.
  const byCol = await db.perjalanan_dinas_requests.findFirst({
    where: { dibatalkanPada: { not: null } },
  });
  console.log('query on dibatalkan_pada OK ->', byCol ? byCol.id : 'none');
} catch (e) {
  console.error('QUERY FAILED:', e.message);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
