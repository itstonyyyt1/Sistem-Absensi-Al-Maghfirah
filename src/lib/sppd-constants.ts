/**
 * Konstanta statis untuk template Surat Perintah Perjalanan Dinas (SPPD).
 * Diperbarui saat perlu; nilai diambil langsung dari contoh surat SPPD.pdf.
 */

export const KOTA = 'Jakarta';
export const namaPejabat = 'Chamdilah Chosasih';
export const jabatanPejabat = 'Ketua Yayasan Al-Maghfirah';
export const unitKerja = 'Yayasan Al-Maghfirah';

export const footerText =
  'Sekretariat: Grha BPJS Ketenagakerjaan Jl. Jend. Gatot Subroto No. 79 Jakarta 12930 Telp. (021) 5207797 Pes.4007';

export const judulSurat = 'SURAT PERINTAH PERJALANAN DINAS';

/** Nama bulan dalam bahasa Indonesia (Januari = bulan 1) */
export const NAMA_BULAN_ID = [
  '', // placeholder agar index = nomor bulan
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

/** Format tanggal dd-mm-yyyy: 20-06-2026 (format contoh surat SPPD) */
export function formatTanggalIndo(tgl: Date): string {
  const d = new Date(tgl);
  const day = d.getUTCDate().toString().padStart(2, '0');
  const month = (d.getUTCMonth() + 1).toString().padStart(2, '0');
  const year = d.getUTCFullYear();
  return `${day}-${month}-${year}`;
}

/**
 * Format tanggal panjang zona Jakarta (WIB = UTC+7, tanpa DST): 19 Juni 2026.
 * Pergeseran +7 jam tetap: Asia/Jakarta tidak mengenal DST.
 */
export function formatTanggalJkt(tgl: Date): string {
  const d = new Date(tgl.getTime() + 7 * 3600 * 1000);
  const day = d.getUTCDate().toString().padStart(2, '0');
  const month = NAMA_BULAN_ID[d.getUTCMonth() + 1];
  const year = d.getUTCFullYear();
  return `${day} ${month} ${year}`;
}

/** Format nomor urut 3 digit: 031 */
export function formatNomorUrut(n: number): string {
  return n.toString().padStart(3, '0');
}