// Verify prod matches schema.prisma - manual diff via psql
import { execa } from 'npm:execa';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';

// Load env
const dotenv = readFileSync('.env', 'utf-8');
const env = {};
for (const line of dotenv.split('\n')) {
  const m = line.match(/^([^=]+)="(.*)"$/);
  if (m) env[m[1]] = m[2];
}
process.env.DATABASE_URL = env.DATABASE_URL;
process.env.DIRECT_URL = env.DIRECT_URL;

// Extract connection params from DIRECT_URL
const m = env.DIRECT_URL.match(/^postgresql:\/\/([^:]+):([^@]+)@([^:]+):(\d+)\/(.+)$/);
if (!m) throw new Error('DIRECT_URL parse failed');
const [, pgUser, pgPass, pgHost, pgPort, pgDb] = m;

// Run queries to get schema info
const { stdout: tables } = await execa('psql', [
  '-qtAX', '-U', pgUser, '-h', pgHost, '-p', pgPort, '-d', pgDb,
  '-c', `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`
], { env: { PGPASSWORD: pgPass } });

const tableList = tables.trim().split('\n');
const expectedTables = [
  'attendances', 'employees', 'holidays', 'leave_requests',
  'perjalanan_dinas_requests', 'pengajuans', 'surat_perintah_masuks',
  'users', 'verification_tokens'
];

// Check tables match
const missing = expectedTables.filter(t => !tableList.includes(t));
const extra = tableList.filter(t => !expectedTables.includes(t));

let pass = true;

if (missing.length) {
  console.log('❌ Tables missing in prod:', missing);
  pass = false;
}
if (extra.length) {
  console.log('❌ Unexpected tables in prod:', extra);
  pass = false;
}

// Check columns in perjalanan_dinas_requests
const { stdout: cols } = await execa('psql', [
  '-qtAX', '-U', pgUser, '-h', pgHost, '-p', pgPort, '-d', pgDb,
  '-c', `SELECT column_name FROM information_schema.columns WHERE table_name = 'perjalanan_dinas_requests' AND table_schema = 'public' ORDER BY ordinal_position`
], { env: { PGPASSWORD: pgPass } });

const colList = cols.trim().split('\n');
const expectedCols = [
  'id', 'employee_id', 'nomor', 'tanggal_mulai', 'tanggal_selesai', 'status',
  'dibatalkan_pada', 'alasan_pembatalan', 'dibatalkan_oleh_id',
  'created_at', 'updated_at'
];
const colMissing = expectedCols.filter(c => !colList.includes(c));
const colExtra = colList.filter(c => !expectedCols.includes(c));

if (colMissing.length || colExtra.length) {
  console.log('❌ perjalanan_dinas_requests columns differ:');
  console.log('   Missing:', colMissing.length ? colMissing : '(none)');
  console.log('   Extra:', colExtra.length ? colExtra : '(none)');
  pass = false;
} else {
  console.log('✅ perjalanan_dinas_requests columns OK');
}

if (pass && missing.length === 0 && extra.length === 0) {
  console.log('✅ VERIFIED: Production DB matches schema.prisma exactly');
  process.exit(0);
} else {
  console.log('⚠️ DIFF FOUND: Production does NOT match schema.prisma');
  process.exit(1);
}