/**
 * Render kop asli (bukan stub) untuk memastikan gambar tertanam tajam.
 * node scratch-diag/render_kop_check.mjs
 */
import { buildSppdDocDefinition } from './sppd-bundled.mjs';
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';

const require = createRequire('c:/absensi-vercel/package.json');
const pdfMake = require('pdfmake');
pdfMake.setFonts(require('pdfmake/fonts/Roboto.js'));
pdfMake.setLocalAccessPolicy(() => true);

const data = {
  tahun: 2026,
  nomorUrut: 2,
  keperluan: 'Test Perjalanan',
  angkutan: 'darat',
  tempatBerangkat: 'Jakarta',
  tujuan: 'Bogor',
  tanggalMulai: '2026-06-20T00:00:00Z',
  tanggalSelesai: '2026-06-23T00:00:00Z',
  durasiHari: 4,
  pembebananAnggaran: 'Zakat',
  keteranganLain: null,
  peserta: [
    { namaSnapshot: 'Budi Santoso', jabatanSnapshot: 'Staff' },
  ],
  createdAt: '2026-12-22T00:00:00Z',
};

const doc = buildSppdDocDefinition(data, 'public/sppd-kop.png');
const buf = await pdfMake.createPdf(doc).getBuffer();
writeFileSync('scratch-diag/sppd-kop-check.pdf', buf);

const text = buf.toString('latin1');
const pageCount = (text.match(/\/Count\s+(\d+)/) ?? [null, -1])[1];
const kopEmbedded = text.includes('/XObject') && (text.match(/DCTDecode|Filter.*?JPX|FlateDecode/g)?.length ?? 0) > 0;
console.log('pages:', pageCount, '| buffer:', buf.length, 'bytes | kop embedded:', kopEmbedded);
