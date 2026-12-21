// API helpers untuk fitur "Perintah Perjalanan Dinas" (SPPD admin).
//
// Pola fetch ditiru persis dari shared/api.ts (API_BASE, credentials: 'include',
// Content-Type JSON, error handling dari body JSON) TANPA memodifikasi api.ts.
//
// Endpoint (admin only, lihat src/app/api/admin/perintah-perjalanan-dinas/):
//   GET    /admin/perintah-perjalanan-dinas?status=&page=&limit=
//   POST   /admin/perintah-perjalanan-dinas
//   GET    /admin/perintah-perjalanan-dinas/:id
//   PATCH  /admin/perintah-perjalanan-dinas/:id  (pembatalan)
//   GET    /admin/employees?isActive=true         (sumber data form peserta)

const API_BASE = '/api';

/** Tipe angkutan sesuai enum zod server: createPerintahPerjalananDinasSchema */
export type AngkutanSppd = 'udara' | 'darat' | 'laut';

/** Status perintah perjalanan dinas (nilai nyata: 'aktif' | 'dibatalkan') */
export type StatusSppd = 'aktif' | 'dibatalkan';

/** Snapshot peserta perintah (namaSnapshot/jabatanSnapshot dari server) */
export interface PesertaPerintah {
  id: string;
  employeeId: string;
  perintahId: string;
  namaSnapshot: string;
  jabatanSnapshot: string;
  createdAt: string;
}

/** Bentuk data perintah perjalanan dinas sesuai include server */
export interface PerintahPerjalananDinas {
  id: string;
  tahun: number;
  nomorUrut: number;
  nomorSurat: string;
  keperluan: string;
  angkutan: AngkutanSppd;
  tempatBerangkat: string;
  tujuan: string;
  tanggalMulai: string;
  tanggalSelesai: string;
  durasiHari: number;
  pembebananAnggaran: string;
  keteranganLain: string | null;
  status: StatusSppd;
  dibatalkanOlehId: string | null;
  dibatalkanPada: string | null;
  alasanPembatalan: string | null;
  pembuatId: string;
  createdAt: string;
  updatedAt: string;
  peserta: PesertaPerintah[];
  pembuat?: { id: string; name: string; nip: string };
  dibatalkanOleh?: { id: string; name: string } | null;
}

/** Payload create — harus selaras createPerintahPerjalananDinasSchema */
export interface CreatePerintahPerjalananDinasPayload {
  keperluan: string;
  angkutan: AngkutanSppd;
  tempatBerangkat: string;
  tujuan: string;
  tanggalMulai: string;
  tanggalSelesai: string;
  pembebananAnggaran: string;
  keteranganLain?: string;
  peserta: string[];
}

/** Karyawan (subset field yang dipakai form SPPD) */
export interface EmployeeOption {
  id: string;
  nip: string;
  name: string;
  role: string;
  jabatan: { kode: string; nama: string } | null;
  isActive: boolean;
}

/* ─────────────────────────────────────────────────────────────────────────
 * Fungsi pure (dapat di-test tanpa DOM/network)
 * ───────────────────────────────────────────────────────────────────────── */

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Serial (ms UTC) untuk tanggal lokal "YYYY-MM-DD" tanpa ambiguitas zona
 * waktu: diparse per-komponen, BUKAN `new Date("YYYY-MM-DD")` naif.
 * Return null bila format tidak valid atau tanggal tidak eksis
 * (mis. "2026-02-31" — Date.UTC akan menormalisasi jadi 1 Mar → round-trip gagal).
 */
export function daySerial(ymd: string): number | null {
  const m = DATE_RE.exec(ymd.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const serial = Date.UTC(y, mo - 1, d);
  const check = new Date(serial);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== mo - 1 ||
    check.getUTCDate() !== d
  ) {
    return null; // tanggal tidak eksis (overflow bulan)
  }
  return serial;
}

/**
 * Hitung jangka waktu (hari INKLUSIF) antara dua tanggal "YYYY-MM-DD".
 * Polanya sama dengan calcCalendarDays di PengajuanScreen, tapi parsing
 * lokal eksplisit sehingga bebas zona waktu.
 *
 * Return: jumlah hari inklusif (>= 1) bila valid;
 * null bila input kosong/format tidak valid/tanggal tidak eksis,
 * ATAU tanggalMulai > tanggalSelesai.
 */
export function hitungJangkaWaktuHari(
  tanggalMulai: string,
  tanggalSelesai: string
): number | null {
  const a = daySerial(tanggalMulai);
  const b = daySerial(tanggalSelesai);
  if (a === null || b === null) return null;
  const days = Math.round((b - a) / MS_PER_DAY) + 1;
  return days >= 1 ? days : null;
}

/** Urutan tanggal valid? (mulai <= selesai, keduanya format valid) */
export function urutanTanggalValid(
  tanggalMulai: string,
  tanggalSelesai: string
): boolean {
  return hitungJangkaWaktuHari(tanggalMulai, tanggalSelesai) !== null;
}

const dateFmt = new Intl.DateTimeFormat('id-ID', {
  day: '2-digit',
  month: 'long',
  year: 'numeric',
});

/** Format tanggal ISO (mis. "2026-12-18T00:00:00.000Z") jadi "18 Desember 2026" */
export function formatTanggalIndo(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return dateFmt.format(d);
}

/** Rangkuman tanggal "mulai s/d selesai" untuk kolom tabel */
export function rentangTanggalIndo(isoMulai: string, isoSelesai: string): string {
  return `${formatTanggalIndo(isoMulai)} s/d ${formatTanggalIndo(isoSelesai)}`;
}

/** Rangkuman nama peserta: nama pertama + "+N" bila lebih dari satu */
export function ringkasanPeserta(peserta: PesertaPerintah[]): string {
  if (peserta.length === 0) return '-';
  const pertama = peserta[0].namaSnapshot;
  return peserta.length > 1 ? `${pertama} +${peserta.length - 1}` : pertama;
}

/* ─────────────────────────────────────────────────────────────────────────
 * Fetch helpers (pola ditiru dari shared/api.ts)
 * ───────────────────────────────────────────────────────────────────────── */

async function fetchPerintah<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
    ...options,
  });

  if (!response.ok) {
    const contentType = response.headers.get('content-type');
    let errorMessage = 'Terjadi kesalahan pada server';

    try {
      if (contentType?.includes('application/json')) {
        const errorBody = await response.json() as {
          error?: string;
          message?: string;
        };
        errorMessage = errorBody.error || errorBody.message || errorMessage;
      } else {
        // Jika response bukan JSON (misal HTML error page), jangan tampilkan HTML-nya
        console.error('API non-JSON response:', await response.text());
        errorMessage = `API Error (${response.status}): ${response.statusText}`;
      }
    } catch (e) {
      errorMessage = 'Gagal memproses respon dari server';
    }

    throw new Error(errorMessage);
  }

  return response.json();
}

interface AdminEmployeesResponse {
  data: EmployeeOption[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export const perintahPerjalananDinasApi = {
  /**
   * Daftar perintah perjalanan dinas.
   * Query: status ('aktif'|'dibatalkan', undefined = semua), page, limit.
   */
  list: async (
    status?: 'aktif' | 'dibatalkan',
    page: number = 1,
    limit: number = 10
  ) => {
    const params = new URLSearchParams();
    if (status) params.append('status', status);
    params.append('page', String(page));
    params.append('limit', String(limit));
    return fetchPerintah<{
      data: PerintahPerjalananDinas[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    }>(`/admin/perintah-perjalanan-dinas?${params.toString()}`);
  },

  /** Ambil satu perintah (termasuk peserta, pembuat, dibatalkanOleh) */
  getById: async (id: string) => {
    return fetchPerintah<{ data: PerintahPerjalananDinas }>(
      `/admin/perintah-perjalanan-dinas/${id}`
    );
  },

  /** Buat perintah baru. Sukses: 201 { message, data }. */
  create: async (payload: CreatePerintahPerjalananDinasPayload) => {
    return fetchPerintah<{ message: string; data: PerintahPerjalananDinas }>(
      '/admin/perintah-perjalanan-dinas',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  /**
   * Batalkan perintah (hanya status 'aktif').
   * Sukses: 200 { message, data: perintah-ter-update }.
   */
  cancel: async (id: string, alasanPembatalan: string) => {
    return fetchPerintah<{
      message: string;
      data: PerintahPerjalananDinas;
    }>(`/admin/perintah-perjalanan-dinas/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ alasanPembatalan }),
    });
  },

  /**
   * Karyawan AKTIF untuk form multi-pilih peserta.
   * Endpoint /admin/employees sudah memfilter role='karyawan' + deletedAt
   * null; parameter isActive=true memastikan hanya yang aktif.
   * Paging (pageSize=50) karena endpoint default-nya berpaginasi.
   */
  getActiveEmployees: async (): Promise<EmployeeOption[]> => {
    const out: EmployeeOption[] = [];
    let page = 1;
    const pageSize = 50;
    for (;;) {
      const res = await fetchPerintah<AdminEmployeesResponse>(
        `/admin/employees?isActive=true&page=${page}&pageSize=${pageSize}`
      );
      out.push(...res.data);
      if (page >= res.totalPages) break;
      page += 1;
    }
    return out;
  },
};
