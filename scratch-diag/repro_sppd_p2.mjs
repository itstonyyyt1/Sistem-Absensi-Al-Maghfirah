/**
 * Reproduksi render SPPD penuh lewat pdfmake Node — memverifikasi
 * konstruksi tabel halaman 2. Jalankan:
 *   npx esbuild src/services/sppd-pdf.service.ts --bundle --format=esm --platform=node \
 *     --outfile=scratch-diag/sppd-bundled.mjs --alias:@=./src --log-level=error
 *   node scratch-diag/repro_sppd_p2.mjs
 */
import { buildSppdDocDefinition } from './sppd-bundled.mjs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pdfMake = require('pdfmake');
pdfMake.setFonts(require('pdfmake/fonts/Roboto.js'));

const data = {
  tahun: 2026,
  nomorUrut: 2,
  keperluan: 'Test Perjalanan',
  angkutan: 'darat',
  tempatBerangkat: 'Jakarta',
  tujuan: 'Padang',
  tanggalMulai: '2026-06-20T00:00:00Z',
  tanggalSelesai: '2026-06-23T00:00:00Z',
  durasiHari: 4,
  pembebananAnggaran: 'Zakat',
  keteranganLain: null,
  peserta: [
    { namaSnapshot: 'Budi Santoso', jabatanSnapshot: 'Staff' },
    { namaSnapshot: 'Siti Aminah', jabatanSnapshot: 'Kepala Seksi' },
  ],
  createdAt: '2026-12-22T00:00:00Z',
};

const doc = buildSppdDocDefinition(data, 'public/sppd-kop.png');
// Node tidak bisa fetch data URL; ganti header dengan teks kosong.
doc.header = () => ({ text: '', width: 515 });

try {
  const buf = await pdfMake.createPdf(doc).getBuffer();
  console.log('OK - buffer size:', buf.length ?? buf.byteLength);
} catch (e) {
  console.error('CRASH:', e.message);
  console.error(e.stack?.split('\n').slice(0, 10).join('\n'));
  process.exitCode = 1;
}
