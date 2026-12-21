import { buildSppdDocDefinition } from './sppd-pdf.service';
import type { SppdPdfData } from './sppd-pdf.service';

const baseData: SppdPdfData = {
  tahun: 2026,
  nomorUrut: 1,
  keperluan: 'Test Perjalanan',
  angkutan: 'darat',
  tempatBerangkat: 'Jakarta',
  tujuan: 'Bandung',
  tanggalMulai: '2026-06-20T00:00:00Z',
  tanggalSelesai: '2026-06-21T00:00:00Z',
  durasiHari: 2,
  pembebananAnggaran: 'Zakat',
  keteranganLain: null,
  peserta: [
    { namaSnapshot: 'Budi Santoso', jabatanSnapshot: 'Staff' },
    { namaSnapshot: 'Siti Aminah', jabatanSnapshot: 'Kepala Seksi' },
    { namaSnapshot: 'Ahmad Fauzi', jabatanSnapshot: 'Koordinator' },
  ],
  createdAt: '2026-06-19T00:00:00Z',
};

function makeData(over: Partial<SppdPdfData> = {}): SppdPdfData {
  return { ...baseData, ...over };
}

/** Cari tabel di `content` yang baris headernya cocok dengan `header` ("No|Nama|Jabatan"). */
function tabel(doc: any, header: string): any {
  const n = header.split('|').length;
  return (
    doc.content.find(
      (c: any) =>
        c?.table && c.table.body[0].length === n && c.table.body[0].join('|') === header,
    ) ?? null
  );
}

/** Tabel butir 1-8 halaman 1 (baris pertama ['1.','Pejabat Berwenang',...]). */
function tabelButir(doc: any): any {
  const t = doc.content.find(
    (c: any) => c?.table && c.table.body[0]?.[0] === '1.' && c.table.body[0]?.[1] === 'Pejabat Berwenang',
  );
  expect(t).not.toBeNull();
  return t.table;
}

/** Baris butir 2 (['2.', 'Nama Karyawan', ': ...']) dari tabel utama. */
function nilaiButir2(doc: any): string {
  const t = tabelButir(doc).body[1];
  expect(t[0]).toBe('2.');
  expect(t[1]).toBe('Nama Karyawan');
  return t[2];
}

describe('sppd-pdf.service', () => {
  it('nomor surat tampil: B/SPPD/001/ALM/062026', () => {
    const doc = buildSppdDocDefinition(makeData());
    expect(JSON.stringify(doc)).toContain('NOMOR: B/SPPD/001/ALM/062026');
  });

  it('nomor urut dibuat 3 digit (031, bukan 31)', () => {
    const doc = buildSppdDocDefinition(makeData({ nomorUrut: 31 }));
    expect(JSON.stringify(doc)).toContain('B/SPPD/031/ALM/062026');
  });

  it('butir 2 menampilkan daftar nama peserta langsung (tanpa tabel & tanpa jabatan)', () => {
    const peserta = makeData().peserta;
    const doc = buildSppdDocDefinition({ ...baseData, peserta });
    // Nama langsung di baris butir 2: "Budi Santoso, Siti Aminah dan Ahmad Fauzi"
    expect(nilaiButir2(doc)).toBe(': Budi Santoso, Siti Aminah dan Ahmad Fauzi');
    // Tabel "No|Nama|Jabatan" di bawah daftar sudah dihapus — tidak ada di doc.
    expect(tabel(doc, 'No|Nama|Jabatan')).toBeNull();
    // Lampiran (hal. 3) tetap menampilkan semua nama sesuai urutan.
    const namaUrutanLampiran = tabel(doc, 'No|Nama|Unit Kerja|Jabatan').table.body.slice(1).map((b: any[]) => b[1]);
    expect(namaUrutanLampiran).toEqual(peserta.map((p) => p.namaSnapshot));
  });

  it('butir 2: dua nama dihubungkan "dan", satu nama polos, kosong "-"', () => {
    const dua = makeData({ peserta: baseData.peserta.slice(0, 2) });
    expect(nilaiButir2(buildSppdDocDefinition(dua))).toBe(': Budi Santoso dan Siti Aminah');
    const satu = makeData({ peserta: baseData.peserta.slice(0, 1) });
    expect(nilaiButir2(buildSppdDocDefinition(satu))).toBe(': Budi Santoso');
    const kosong = makeData({ peserta: [] });
    expect(nilaiButir2(buildSppdDocDefinition(kosong))).toBe(': -');
  });

  it('jabatan peserta tidak lagi tercetak di butir 2 halaman 1, tetap di lampiran', () => {
    const peserta = makeData().peserta;
    const doc = buildSppdDocDefinition({ ...baseData, peserta });
    // Halaman 1 (sebelum pageBreak pertama) tidak lagi punya tabel No|Nama|Jabatan
    // dan butir 2 hanya menuliskan nama.
    const pageBreak = doc.content.findIndex((c: any) => c?.pageBreak === 'after');
    const halaman1 = JSON.stringify(doc.content.slice(0, pageBreak));
    expect(halaman1).not.toContain('Jabatan');
    // Lampiran tetap memakai nilai snapshot jabatan.
    const jabatanUrutanLampiran = tabel(doc, 'No|Nama|Unit Kerja|Jabatan').table.body.slice(1).map((b: any[]) => b[3]);
    expect(jabatanUrutanLampiran).toEqual(peserta.map((p) => p.jabatanSnapshot));
  });

  it('baris 6: "dd-mm-yyyy s/d dd-mm-yyyy" dan "N hari"', () => {
    const body = tabelButir(buildSppdDocDefinition(makeData())).body;
    expect(body[5][2]).toBe(': 20-06-2026 s/d 21-06-2026');
    expect(body[5][5]).toBe('2 hari');
  });

  it('kasus satu hari (inklusif): tanggalMulai = tanggalSelesai, "1 hari"', () => {
    const doc = buildSppdDocDefinition(
      makeData({
        tanggalMulai: '2026-06-21T00:00:00Z',
        tanggalSelesai: '2026-06-21T00:00:00Z',
        durasiHari: 1,
      }),
    );
    const body = tabelButir(doc).body;
    expect(body[5][2]).toBe(': 21-06-2026 s/d 21-06-2026');
    expect(body[5][5]).toBe('1 hari');
  });

  it('tanggal pembuatan "19 Juni 2026" diambil dari createdAt di zona Jakarta (2 tempat)', () => {
    const doc = buildSppdDocDefinition(makeData({ createdAt: '2026-06-19T00:00:00Z' }));
    const n = JSON.stringify(doc).split('Pada Tanggal: 19 Juni 2026').length - 1;
    // Dua tempat: tanda tangan halaman 1 dan lampiran halaman 3.
    expect(n).toBe(2);
  });

  it('createdAt 00:30 WIB (2026-06-18T17:30:00Z) tetap "19 Juni 2026", bukan 18', () => {
    const doc = buildSppdDocDefinition(makeData({ createdAt: '2026-06-18T17:30:00Z' }));
    const docStr = JSON.stringify(doc);
    expect(docStr).toContain('Pada Tanggal: 19 Juni 2026');
    expect(docStr).not.toContain('18 Juni 2026');
    // Bulan nomor surat tetap 06 (Juni) karena memakai zona Jakarta.
    expect(docStr).toContain('B/SPPD/001/ALM/062026');
  });

  it.each([
    ['udara', 'Angkutan Udara'],
    ['darat', 'Angkutan Darat'],
    ['laut', 'Angkutan Laut'],
  ] as const)('label angkutan "%s" tercetak sebagai "%s"', (angkutan, label) => {
    const body = tabelButir(buildSppdDocDefinition(makeData({ angkutan }))).body;
    expect(body[3][2]).toBe(`: ${label}`);
  });

  it('keteranganLain kosong (null) tidak mencetak teks aneh, hanya "-"', () => {
    const body = tabelButir(buildSppdDocDefinition(makeData({ keteranganLain: null }))).body;
    expect(body[7][2]).toBe(': -');
  });

  it('keteranganLain string kosong ("") juga "-"', () => {
    const body = tabelButir(buildSppdDocDefinition(makeData({ keteranganLain: '' }))).body;
    expect(body[7][2]).toBe(': -');
  });

  it('tidak ada teks template contoh: Biarkan kosong / wajib di isi / otomatis terisi / (ini no. suratnya)', () => {
    const docStr = JSON.stringify(buildSppdDocDefinition(makeData()));
    expect(docStr).not.toContain('Biarkan kosong');
    expect(docStr).not.toContain('wajib di isi');
    expect(docStr).not.toContain('otomatis terisi');
    expect(docStr).not.toContain('(ini no. suratnya)');
  });

  it('halaman 2 memakai penomoran III, III, V sesuai template contoh', () => {
    const docStr = JSON.stringify(buildSppdDocDefinition(makeData()));
    expect(docStr).toContain('III. TIBA DI');
    expect(docStr).toContain('V. TIBA DI');
  });

  it('header memakai kopImage (data URL) bila diberikan — pdfmake browser butuh data URL', () => {
    const doc = buildSppdDocDefinition(makeData(), 'data:image/png;base64,AAA=');
    expect(doc.header().image).toBe('data:image/png;base64,AAA=');
  });

  it('header fallback ke path KOP_PATH tanpa argumen (mode Node / unit test)', () => {
    const doc = buildSppdDocDefinition(makeData());
    expect(doc.header().image).toBe('/sppd-kop.png');
  });
});
