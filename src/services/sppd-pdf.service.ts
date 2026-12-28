/**
 * Service: PDF generator for Surat Perintah Perjalanan Dinas (SPPD).
 *
 * Pure function `buildSppdDocDefinition(data)` — tidak mengimpor pdfmake
 * sehingga dapat diuji unit-test-nya tanpa browser.
 */

import {
  KOTA,
  namaPejabat,
  jabatanPejabat,
  unitKerja,
  footerText,
  judulSurat,
  formatTanggalIndo,
  formatTanggalJkt,
  formatNomorUrut,
} from '@/lib/sppd-constants';
import type { PerintahPerjalananDinas } from '@/components/absensi/shared/perintah-api';

export interface SppdPdfData {
  tahun: number;
  nomorUrut: number;
  keperluan: string;
  angkutan: 'udara' | 'darat' | 'laut';
  tempatBerangkat: string;
  tujuan: string;
  tanggalMulai: string;
  tanggalSelesai: string;
  durasiHari: number;
  pembebananAnggaran: string;
  keteranganLain: string | null;
  peserta: Array<{ namaSnapshot: string; jabatanSnapshot: string }>;
  createdAt: string;
}

export function mapFromPerintah(data: PerintahPerjalananDinas): SppdPdfData {
  return {
    tahun: data.tahun,
    nomorUrut: data.nomorUrut,
    keperluan: data.keperluan,
    angkutan: data.angkutan,
    tempatBerangkat: data.tempatBerangkat,
    tujuan: data.tujuan,
    tanggalMulai: data.tanggalMulai,
    tanggalSelesai: data.tanggalSelesai,
    durasiHari: data.durasiHari,
    pembebananAnggaran: data.pembebananAnggaran,
    keteranganLain: data.keteranganLain,
    peserta: data.peserta.map((p) => ({
      namaSnapshot: p.namaSnapshot,
      jabatanSnapshot: p.jabatanSnapshot,
    })),
    createdAt: data.createdAt,
  };
}

const ANGKUTAN_LABEL: Record<'udara' | 'darat' | 'laut', string> = {
  udara: 'Angkutan Udara',
  darat: 'Angkutan Darat',
  laut: 'Angkutan Laut',
};

/**
 * Sumber gambar kop untuk browser (asset public) — dan fallback ketika
 * `buildSppdDocDefinition` dipanggil tanpa argumen gambar (mis. unit test /
 * mode Node). Di browser, `downloadSppdPdf` selalu mengganti dengan data URL
 * karena pdfmake-browser menolak meread path file biasa.
 */
const KOP_PATH = '/sppd-kop.png';

/**
 * Nomor surat sesuai template contoh: B/SPPD/{nomorUrut}/ALM/{MM}{tahun}.
 * Bulan diambil dari createdAt di zona Jakarta (sama dengan tanggal pembuatan
 * yang tercetak di surat), bukan zona UTC.
 */
function buildNomorSurat(data: SppdPdfData): string {
  const dJkt = new Date(new Date(data.createdAt).getTime() + 7 * 3600 * 1000);
  const mm = String(dJkt.getUTCMonth() + 1).padStart(2, '0');
  return `B/SPPD/${formatNomorUrut(data.nomorUrut)}/ALM/${mm}${data.tahun}`;
}

/**
 * Daftar nama peserta untuk butir 2 halaman 1 — nama langsung, tanpa jabatan.
 * Format: "Budi Santoso, Siti Aminah dan Ahmad Fauzi" (penghubung "dan" sebelum
 * nama terakhir, sesuai gaya surat resmi). Kosong -> "-" agar tidak tercetak
 * menggantung.
 */
function formatDaftarNama(data: SppdPdfData): string {
  const nama = data.peserta.map((p) => p.namaSnapshot);
  if (nama.length === 0) return '-';
  if (nama.length === 1) return nama[0];
  return `${nama.slice(0, -1).join(', ')} dan ${nama[nama.length - 1]}`;
}

export function buildSppdDocDefinition(data: SppdPdfData, kopImage?: string): any {
  const tglBuat = new Date(data.createdAt);
  const tglMulai = new Date(data.tanggalMulai);
  const tglSelesai = new Date(data.tanggalSelesai);
  const angkutan = ANGKUTAN_LABEL[data.angkutan];
  const nomorSurat = buildNomorSurat(data);

  return {
    pageSize: 'A4',
    pageMargins: [40, 180, 40, 60],
    defaultStyle: { font: 'Roboto', fontSize: 10 },
    header: () => ({
      // pdfmake di browser TIDAK bisa membaca path file ("/sppd-kop.png") —
      // harus data URL / binary. `kopImage` diisi `downloadSppdPdf`; default
      // KOP_PATH menjaga pemanggil lain (unit test) tetap bisa berjalan.
      image: kopImage ?? KOP_PATH,
      // Sumber PNG 3816px lebar, jadi skala ke 420pt (±720 PPI) tetap tajam.
      width: 420,
      // Logo yayasan di kiri atas; blok teks (Akta Notaris/NPWP) mengikuti di kanan logo.
      alignment: 'left',
      margin: [0, 15, 0, 0],
    }),
    footer: () => ({
      text: footerText,
      fontSize: 8,
      alignment: 'center',
      margin: [0, 10, 0, 0],
    }),
    content: [
      { text: judulSurat, style: 'header', alignment: 'center' },
      { text: `NOMOR: ${nomorSurat}`, alignment: 'center', margin: [0, 5, 0, 15] },
      {
        table: {
          widths: ['auto', 'auto', '*', 'auto', 'auto', '*'],
          body: [
            ['1.', 'Pejabat Berwenang', ': Yayasan Al-Maghfirah', '', '', ''],
            ['2.', 'Nama Karyawan', `: ${formatDaftarNama(data)}`, '', '', ''],
            ['3.', 'Keperluan', `: ${data.keperluan}`, '', '', ''],
            ['4.', 'Angkutan', `: ${angkutan}`, '', '', ''],
            ['5.', 'Tempat Berangkat', `: ${data.tempatBerangkat}`, 'Tempat Tujuan', ':', data.tujuan],
            ['6.', 'Dari Tanggal', `: ${formatTanggalIndo(tglMulai)} s/d ${formatTanggalIndo(tglSelesai)}`, 'Jangka Waktu', ':', `${data.durasiHari} hari`],
            ['7.', 'Pembebanan Anggaran', `: ${data.pembebananAnggaran}`, '', '', ''],
            ['8.', 'Keterangan Lain', `: ${data.keteranganLain || '-'}`, '', '', ''],
          ],
        },
        layout: 'noBorders',
      },
      {
        text: `Dikeluarkan di: ${KOTA}\nPada Tanggal: ${formatTanggalJkt(tglBuat)}\n\n\n\n\n\n\n\n${namaPejabat}\n${jabatanPejabat}`,
        alignment: 'right',
      },
      { text: '', pageBreak: 'after' },

      // PAGE 2
      { text: 'BERANGKAT DARI : ' + data.tempatBerangkat, alignment: 'right', margin: [0, 0, 0, 5] },
      { text: 'PADA TANGGAL : ' + formatTanggalJkt(tglMulai), alignment: 'right', margin: [0, 0, 0, 5] },
      { text: 'TUJUAN : ' + data.tujuan, alignment: 'right', margin: [0, 0, 0, 5] },
      // 5 baris kosong antara MENGETAHUI dan nama pejabat = ruang tanda tangan.
      { text: 'MENGETAHUI\n\n\n\n\n' + namaPejabat + '\n' + jabatanPejabat, alignment: 'right', margin: [0, 0, 0, 10] },
      ...(['III.', 'III.', 'V.'].map(title => ({
        table: {
          widths: ['*', '*', '*', '*'],
          body: [
            [{ text: `${title} TIBA DI` }, { text: ':' }, { text: 'BERANGKAT DARI' }, { text: ':' }],
            ['PADA TANGGAL', ':', 'PADA TANGGAL', ':'],
            [
              title === 'V.'
                ? {
                    // Blok V: label MENGETAHUI rata kiri, lalu ruang tanda
                    // tangan, lalu nama + jabatan pejabat.
                    text: `MENGETAHUI\n\n\n\n\n${namaPejabat}\n${jabatanPejabat}`,
                    alignment: 'left',
                    colSpan: 4,
                  }
                : {
                    // Rata tengah, dengan ruang tanda tangan & cap dinas
                    // antara label "KANTOR/PERUSAHAAN" dan label nama.
                    text: 'KANTOR/PERUSAHAAN\n\n\n\n\nNama Tanda Tangan & cap dinas',
                    alignment: 'center',
                    colSpan: 4,
                  },
              {},
              {},
              {},
            ],
          ],
        },
        margin: [0, 0, 0, 20],
      }))),
      { text: 'VI. Keterangan Lain-Lain :', margin: [0, 0, 0, 10] },
      { text: '', pageBreak: 'after' },

      // PAGE 3
      { text: 'LAMPIRAN', alignment: 'center', bold: true, fontSize: 12, margin: [0, 0, 0, 10] },
      {
        table: {
          headerRows: 1,
          widths: [30, '*', '*', '*'],
          body: [
            ['No', 'Nama', 'Unit Kerja', 'Jabatan'],
            ...data.peserta.map((p, i) => [String(i + 1), p.namaSnapshot, unitKerja, p.jabatanSnapshot]),
          ],
        },
        layout: 'lightHorizontalLines',
      },
      {
        text: `\n\nDikeluarkan di: ${KOTA}\nPada Tanggal: ${formatTanggalJkt(tglBuat)}\n\n\n\n\n\n\n\n${namaPejabat}\n${jabatanPejabat}`,
        alignment: 'right',
        margin: [0, 50, 0, 0],
      }
    ],
    styles: {
      header: { fontSize: 14, bold: true },
    }
  };
}

let pdfMakeInstance: any;

async function loadPdfMake() {
  if (pdfMakeInstance) return pdfMakeInstance;
  const [pdfMakeModule, vfsFontsModule] = await Promise.all([
    import('pdfmake'),
    import('pdfmake/build/vfs_fonts'),
  ]);
  const pdfMake: any = pdfMakeModule.default;
  const vfsFonts: any = (vfsFontsModule as any).default ?? vfsFontsModule;
  if (pdfMake && typeof pdfMake.addVirtualFileSystem === 'function' && vfsFonts) {
    pdfMake.addVirtualFileSystem(vfsFonts);
  }
  pdfMakeInstance = pdfMake;
  return pdfMake;
}

let kopDataUrl: string | null = null;

/**
 * Muat gambar kop sekali, ubah ke data URL (base64), dan cache hasilnya.
 * pdfmake di browser menolak path file ("file paths are not supported
 * outside of Node"), sehingga kop harus disematkan sebagai data URL.
 */
async function loadKopImage(): Promise<string> {
  if (kopDataUrl) return kopDataUrl;
  const res = await fetch(KOP_PATH);
  if (!res.ok) throw new Error(`Gagal memuat ${KOP_PATH} (HTTP ${res.status})`);
  const blob = await res.blob();
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  kopDataUrl = base64;
  return kopDataUrl;
}

export async function downloadSppdPdf(data: SppdPdfData, filename?: string): Promise<void> {
  const [pdfMake, kopImage] = await Promise.all([loadPdfMake(), loadKopImage()]);
  const doc = buildSppdDocDefinition(data, kopImage);
  pdfMake.createPdf(doc).download(filename || `Surat_Perintah_Perjalanan_Dinas_${buildNomorSurat(data)}.pdf`);
}

/**
 * Buka PDF surat SPPD di tab browser baru — pola yang sama dengan
 * "Ekspor PDF" di halaman laporan (`pdfMake.createPdf(doc).open()`).
 */
export async function openSppdPdf(data: SppdPdfData): Promise<void> {
  const [pdfMake, kopImage] = await Promise.all([loadPdfMake(), loadKopImage()]);
  const doc = buildSppdDocDefinition(data, kopImage);
  pdfMake.createPdf(doc).open();
}

/**
 * Buat Blob PDF surat SPPD tanpa mengunduh — untuk pratinjau inline
 * (iframe blob: di layar daftar perintah). Di build browser, hasil
 * `pdf.getBlob()` berupa Blob; `new Blob(...)` hanyalah pelindung
 * defensive untuk environment lain yang mengembalikan Uint8Array.
 */
export async function getSppdPdfBlob(data: SppdPdfData): Promise<Blob> {
  const [pdfMake, kopImage] = await Promise.all([loadPdfMake(), loadKopImage()]);
  const doc = buildSppdDocDefinition(data, kopImage);
  const out: unknown = await pdfMake.createPdf(doc).getBlob();
  return out instanceof Blob ? out : new Blob([out as BlobPart], { type: 'application/pdf' });
}
