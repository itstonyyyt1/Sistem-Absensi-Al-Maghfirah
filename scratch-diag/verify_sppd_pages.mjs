/**
 * Verifikasi jumlah halaman PDF SPPD setelah perubahan layout hal. 2.
 * Jalankan: node scratch-diag/verify_sppd_pages.mjs
 */
import { buildSppdDocDefinition } from './sppd-bundled.mjs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pdfMake = require('pdfmake');
pdfMake.setFonts(require('pdfmake/fonts/Roboto.js'));

const peserta = [
  { namaSnapshot: 'Budi Santoso', jabatanSnapshot: 'Staff' },
  { namaSnapshot: 'Siti Aminah', jabatanSnapshot: 'Kepala Seksi' },
];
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
  peserta,
  createdAt: '2026-12-22T00:00:00Z',
};

function pageCountOf(buf) {
  const text = buf.toString('latin1');
  const m = text.match(/\/Pages\s*[^>]*?\/Count\s+(\d+)/) ?? text.match(/\/Count\s+(\d+)/);
  return m ? Number(m[1]) : -1;
}

const doc = buildSppdDocDefinition(data, 'public/sppd-kop.png');
doc.header = () => ({ text: '', width: 515 });
const buf = await pdfMake.createPdf(doc).getBuffer();
const pages = pageCountOf(buf);
console.log('Jumlah halaman:', pages, '(buffer', buf.length, 'bytes)');
console.log(pages === 3 ? 'OK — tetap 3 halaman' : 'FAIL — bukan 3 halaman');
process.exitCode = pages === 3 ? 0 : 1;
