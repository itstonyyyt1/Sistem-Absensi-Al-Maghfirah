import type { LaporanRow, DetailLaporanRow } from '@/components/absensi/shared/data';
import { formatTimeInJakarta } from '@/lib/utils';

let pdfMakeInstance: any;

// Identik dengan kop surat SPPD (sppd-pdf.service.ts): gambar /sppd-kop.png
// disematkan sebagai header di setiap halaman, top margin 180.
const KOP_PATH = '/sppd-kop.png';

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

/** Definisi header (kop surat) yang sama dengan PDF SPPD. */
function buildKopHeader(kopImage?: string): any {
  return () => ({
    image: kopImage ?? KOP_PATH,
    // Sumber PNG 3816px lebar, jadi skala ke 420pt (±720 PPI) tetap tajam.
    width: 420,
    alignment: 'left',
    margin: [0, 15, 0, 0],
  });
}

// Lazily load pdfmake only on the client to avoid SSR errors in Next.js.
// The browser build uses the bundled Roboto fonts as its default, but the font
// data (virtual file system) is NOT registered automatically — without it,
// pdfmake tries to read 'Roboto-Medium.ttf' from the file system and throws
// "file paths are not supported outside of Node". So we import vfs_fonts and
// attach it via addVirtualFileSystem exactly once.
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

/**
 * Format status cell for PDF detail report.
 * Maps status slug to human-readable Indonesian label, and only appends
 * keterangan when it adds information beyond the base status (e.g. holiday name).
 *
 * Combined labels (per business rule "Wajib Memiliki Absensi Reguler"):
 * a day whose base status is hadir/terlambat AND whose jamPulangLembur is set
 * renders as "Hadir, Lembur" / "Terlambat, Lembur". Historical rows whose
 * base status is the legacy 'lembur' slug render as "Lembur".
 */
export function formatStatusCell(
  status: string,
  keterangan: string,
  jamPulangLembur?: string | null
): string {
  const statusMap: Record<string, string> = {
    hadir: 'Hadir',
    terlambat: 'Terlambat',
    izin: 'Izin',
    sakit: 'Sakit',
    cuti: 'Cuti',
    'tidak-hadir': 'Tidak Hadir',
    libur: 'Libur',
    'libur-rutin': 'Libur Rutin',
    lembur: 'Lembur',
    'perjalanan-dinas': 'Perjalanan Dinas',
  };

  const baseLabel = statusMap[status] || status;

  // Combined label when overtime was performed on a regular attendance day
  // (base status hadir/terlambat): renders "Hadir, Lembur" /
  // "Terlambat, Lembur". A keterangan that merely repeats the base label
  // adds nothing, so it is dropped in favour of the combined label.
  if (jamPulangLembur && (status === 'hadir' || status === 'terlambat')) {
    const combined = `${baseLabel}, Lembur`;
    const k = (keterangan ?? '').trim();
    if (!k || k === combined || k.toLowerCase() === baseLabel.toLowerCase()) {
      return combined;
    }
    return `${combined} (${k})`;
  }

  // If keterangan is present and is NOT just a repeat of the base label,
  // append it in parentheses to add useful info (e.g. "Libur (Nama Hari Libur)")
  // but if keterangan merely repeats the base label, omit it.
  if (!keterangan) {
    return baseLabel;
  }

  // Check if keterangan is just the base label in different casing
  const keteranganNormalized = keterangan.trim();
  const baseNormalized = baseLabel.trim().toLowerCase();

  // If keterangan is the same as the base label (case-insensitive), don't duplicate
  if (keteranganNormalized.toLowerCase() === baseNormalized) {
    return baseLabel;
  }

  // Otherwise append keterangan as useful additional info
  return `${baseLabel} (${keterangan})`;
}

/**
 * Generate PDF for Laporan Rekap Kehadiran Bulanan
 */
export async function generateLaporanRekapPdf(
  data: LaporanRow[],
  options: {
    bulan: number;
    tahun: number;
    periode?: 'bulanan' | 'tahunan';
    totalKaryawan: number;
    hariKerja?: number;
  }
): Promise<void> {
  const [pdfMake, kopImage] = await Promise.all([loadPdfMake(), loadKopImage()]);
  const bulanNama = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];

  const isTahunan = options.periode === 'tahunan';
  const periodeLabel = isTahunan
    ? `Januari - Desember ${options.tahun}`
    : `${bulanNama[options.bulan - 1]} ${options.tahun}`;

  const docDefinition: any = {
    pageSize: 'a4',
    pageMargins: [40, 180, 40, 60],
    header: buildKopHeader(kopImage),
    content: [
      // Header
      {
        text: isTahunan ? 'LAPORAN REKAP KEHADIRAN TAHUNAN' : 'LAPORAN REKAP KEHADIRAN BULANAN',
        style: 'header',
        alignment: 'center',
        margin: [0, 0, 0, 10]
      },
      {
        text: 'Yayasan Al-Maghfirah',
        style: 'companyName',
        alignment: 'center',
        margin: [0, 0, 0, 20]
      },
      {
        text: `Periode: ${periodeLabel}`,
        style: 'period',
        alignment: 'center',
        margin: [0, 0, 0, 20]
      },
      {
        text: `Total Karyawan: ${options.totalKaryawan}`,
        style: 'subheader',
        alignment: 'right',
        margin: [0, 0, 0, 10]
      },
      {
        text: isTahunan
          ? `Hari Kerja Tahunan: ${options.hariKerja ?? 0} hari`
          : options.hariKerja !== undefined ? `Hari Kerja Bulanan: ${options.hariKerja} hari` : '',
        style: 'subheader',
        alignment: 'right',
        margin: [0, 0, 0, 10]
      },
      // Table
      {
        table: {
          headerRows: 1,
          widths: ['4%', '11%', '9%', '10%', '6%', '9%', '11%', '5%', '5%', '5%', '16%', '9%'],
          body: [
            // Header row
            [
              { text: 'No', style: 'tableHeader' },
              { text: 'Nama', style: 'tableHeader' },
              { text: 'NIP', style: 'tableHeader' },
              { text: 'Jabatan', style: 'tableHeader' },
              { text: 'Hadir', style: 'tableHeader' },
              { text: 'Terlambat', style: 'tableHeader' },
              { text: 'Tidak Hadir', style: 'tableHeader' },
              { text: 'Izin', style: 'tableHeader' },
              { text: 'Sakit', style: 'tableHeader' },
              { text: 'Cuti', style: 'tableHeader' },
              { text: 'Perjalanan Dinas', style: 'tableHeader' },
              { text: 'Lembur', style: 'tableHeader' }
            ],
            // Data rows
            ...data.map((row, index) => [
              { text: (index + 1).toString(), alignment: 'center' },
              { text: row.nama },
              { text: row.nip },
              { text: row.jabatan },
              { text: row.hadir.toString(), alignment: 'center', bold: true, color: '#065f46' },
              { text: row.terlambat.toString(), alignment: 'center', bold: true, color: '#92400e' },
              { text: row.tidakHadir.toString(), alignment: 'center', bold: true, color: '#991b1b' },
              { text: row.izin.toString(), alignment: 'center' },
              { text: row.sakit.toString(), alignment: 'center' },
              { text: row.cuti.toString(), alignment: 'center' },
              { text: (row.perjalananDinas ?? 0).toString(), alignment: 'center', color: '#6d28d9' },
              { text: row.lembur.toString(), alignment: 'center', color: '#0284c4' },
            ]),
          ]
        },
        layout: {
          hLineWidth: (i: number, node: any) => (i === 0 || i === node.table.body.length) ? 1 : 0.5,
          vLineWidth: (i: number, node: any) => (i === 0 || i === node.table.widths.length) ? 1 : 0.5,
          hLineColor: (i: number) => (i === 0 || i === 1) ? '#1e3a8a' : '#cbd5e1',
          vLineColor: (i: number) => '#cbd5e1',
          paddingLeft: (i: number) => 2,
          paddingRight: (i: number) => 2,
          paddingTop: (i: number) => 5,
          paddingBottom: (i: number) => 5,
        }
      },
      // Footer
      {
        text: `Dicetak pada: ${new Date().toLocaleDateString('id-ID')} - ${new Date().toLocaleTimeString('id-ID')} WIB`,
        fontSize: 8,
        color: '#94a3b8',
        alignment: 'center',
        margin: [0, 20]
      }
    ],
    styles: {
      header: {
        fontSize: 16,
        bold: true,
        color: '#1e3a8a',
        margin: [0, 0, 0, 2]
      },
      companyName: {
        fontSize: 11,
        bold: true,
        color: '#64748b'
      },
      period: {
        fontSize: 10,
        color: '#475569',
        margin: [0, 0, 0, 5]
      },
      subheader: {
        fontSize: 9,
        color: '#64748b'
      },
      tableHeader: {
        fontSize: 8,
        bold: true,
        color: '#ffffff',
        fillColor: '#1e40af',
        alignment: 'center',
        noWrap: true
      }
    },
    defaultStyle: {
      fontSize: 8
    }
  };

  // Open PDF in new tab
  const pdfDoc = pdfMake.createPdf(docDefinition);
  pdfDoc.open();
}

/**
 * Generate PDF for Detail Laporan Perkaryawan
 */
export function formatPdfTimeCell(value: string | null | undefined): string {
  if (!value) return '-';
  return formatTimeInJakarta(value) || '-';
}

export async function generateDetailLaporanPdf(
  data: DetailLaporanRow[],
  options: {
    employeeId: string;
    nama: string;
    nip: string;
    jabatan: string;
    bulan: number;
    tahun: number;
    periode?: 'bulanan' | 'tahunan';
    totalHari: number;
  }
): Promise<void> {
  const [pdfMake, kopImage] = await Promise.all([loadPdfMake(), loadKopImage()]);
  const bulanNama = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];

  const isTahunan = options.periode === 'tahunan';
  const periodeLabel = isTahunan
    ? `Januari - Desember ${options.tahun}`
    : `${bulanNama[options.bulan - 1]} ${options.tahun}`;

  const docDefinition: any = {
    pageSize: 'a4',
    pageMargins: [40, 180, 40, 60],
    header: buildKopHeader(kopImage),
    content: [
      // Header
      {
        text: 'DETAIL LAPORAN PERKARYAWAN',
        style: 'header',
        alignment: 'center',
        margin: [0, 0, 0, 10]
      },
      {
        text: 'Yayasan Al-Maghfirah',
        style: 'companyName',
        alignment: 'center',
        margin: [0, 0, 0, 20]
      },
      {
        text: `Periode: ${periodeLabel}`,
        style: 'period',
        alignment: 'center',
        margin: [0, 0, 0, 10]
      },
      // Employee info
      {
        table: {
          widths: ['20%', '80%'],
          body: [
            [
              { text: 'Nama:', bold: true },
              { text: options.nama }
            ],
            [
              { text: 'NIP:', bold: true },
              { text: options.nip }
            ],
            [
              { text: 'Jabatan:', bold: true },
              { text: options.jabatan }
            ],
            [
              { text: 'Total Hari:', bold: true },
              { text: `${options.totalHari} hari` }
            ]
          ]
        },
        margin: [0, 0, 0, 20]
      },
      // Table
      {
        table: {
          headerRows: 1,
          widths: ['5%', '12%', '9%', '11%', '12%', '14%', '37%'],
          body: [
            // Header row
            [
              { text: 'No', style: 'tableHeader' },
              { text: 'Tanggal', style: 'tableHeader' },
              { text: 'Hari', style: 'tableHeader' },
              { text: 'Masuk', style: 'tableHeader' },
              { text: 'Pulang', style: 'tableHeader' },
              { text: 'Pulang Lembur', style: 'tableHeader' },
              { text: 'Status / Keterangan', style: 'tableHeader' }
            ],
            // Data rows with monthly dividers
            ...(() => {
              let lastMonth = '';
              const rows: any[] = [];
              data.forEach((row, index) => {
                const currentMonth = row.tanggal.split(' ')[1]; // "DD Mon YYYY" -> "Mon"
                if (currentMonth !== lastMonth) {
                  rows.push([
                    {
                      text: `BULAN: ${row.tanggal.split(' ').slice(1).join(' ').toUpperCase()}`,
                      colSpan: 7,
                      fillColor: '#f1f5f9',
                      bold: true,
                      fontSize: 8,
                      color: '#475569'
                    },
                    {}, {}, {}, {}, {}, {}
                  ]);
                  lastMonth = currentMonth;
                }
                rows.push([
                  { text: (index + 1).toString(), alignment: 'center', noWrap: true },
                  { text: row.tanggal },
                  { text: row.hari },
                  { text: formatPdfTimeCell(row.jamMasuk), alignment: 'center' },
                  { text: formatPdfTimeCell(row.jamPulang), alignment: 'center' },
                  { text: formatPdfTimeCell(row.jamPulangLembur), alignment: 'center' },
                  { text: formatStatusCell(row.status, row.keterangan, row.jamPulangLembur), style: 'tdStatus' }
                ]);
              });
              return rows;
            })()
          ]
        },
        layout: {
          hLineWidth: (i: number, node: any) => (i === 0 || i === node.table.body.length) ? 1 : 0.5,
          vLineWidth: (i: number, node: any) => (i === 0 || i === node.table.widths.length) ? 1 : 0.5,
          hLineColor: (i: number) => (i === 0 || i === 1) ? '#1e3a8a' : '#cbd5e1',
          vLineColor: (i: number) => '#cbd5e1',
          paddingLeft: (i: number) => 3,
          paddingRight: (i: number) => 3,
          paddingTop: (i: number) => 4,
          paddingBottom: (i: number) => 4,
        }
      },
      // Footer
      {
        text: `Dicetak pada: ${new Date().toLocaleDateString('id-ID')} - ${new Date().toLocaleTimeString('id-ID')} WIB`,
        fontSize: 8,
        color: '#94a3b8',
        alignment: 'center',
        margin: [0, 20]
      }
    ],
    styles: {
      header: {
        fontSize: 16,
        bold: true,
        color: '#1e3a8a',
        margin: [0, 0, 0, 2]
      },
      companyName: {
        fontSize: 11,
        bold: true,
        color: '#64748b'
      },
      period: {
        fontSize: 10,
        color: '#475569',
        margin: [0, 0, 0, 5]
      },
      tableHeader: {
        fontSize: 8,
        bold: true,
        color: '#ffffff',
        fillColor: '#1e40af',
        alignment: 'center',
        noWrap: true
      },
      tdStatus: {
        fontSize: 7
      }
    },
    defaultStyle: {
      fontSize: 8
    }
  };

  // Open PDF in new tab
  const pdfDoc = pdfMake.createPdf(docDefinition);
  pdfDoc.open();
}