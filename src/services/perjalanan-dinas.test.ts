/**
 * Suite pengajuan perjalanan dinas karyawan.
 *
 * Cakupan:
 *  - createPerjalananDinas:
 *    - diblokir jika tumpang tindih dengan pengajuan perjalanan dinas lain
 *      (pending/disetujui),
 *    - diblokir jika tumpang tindih dengan cuti/izin (pending/approved),
 *    - durasiHari = selisih hari + 1, status awal 'pending', lampiranUrl
 *      null saat dikecualikan.
 *  - updatePerjalananDinasStatus (alur persetujuan admin):
 *    - disetujui → upsert baris absensi per-hari dengan timestamp
 *      `jktDayStartUTC` (00:00 WIB = 17:00 UTC hari sebelumnya), status
 *      'perjalanan-dinas', hari libur rutin dilewati (tanpa baris),
 *      hari libur spesifik (konfigurasi) dilewati (tanpa baris).
 *    - ditolak → tidak ada upsert, `alasanPenolakan` diisi,
 *      `approvedAt` null.
 *    - guard atomik: `updateMany` count 0 → tolak (approve kedua kali).
 *  - deletePerjalananDinas: tidak ditemukan / milik orang lain /
 *    bukan pending / sukses (soft delete).
 *  - getAllPerjalananDinas: penataan data `jabatan` dari `employee.jabatan`
 *    (flatten `nama` → string) + paginasi (skip/take, totalPages).
 *
 * DB di-mock hoisted (`@/lib/db`), fungsi diuji di-import dinamis di
 * beforeAll — mengikuti pola `attendance-correction.test.ts`.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Hoisted mocks (vi.mock di-hoist ke puncak file oleh Vitest)
// ─────────────────────────────────────────────────────────────────────────────
const perjalanan_dinas_requests = {
  findFirst:  vi.fn(),
  findUnique: vi.fn(),
  findMany:   vi.fn(),
  count:      vi.fn(),
  create:     vi.fn(),
  update:     vi.fn(),
  updateMany: vi.fn(),
};
const leave_requests = {
  findFirst: vi.fn(),
};
const attendances = {
  upsert: vi.fn(),
};

const dbMock: Record<string, any> = {
  perjalanan_dinas_requests,
  leave_requests,
  attendances,
  $transaction: vi.fn(),
};
dbMock.$transaction.mockImplementation((fn: (tx: any) => Promise<any>) =>
  fn(dbMock),
);

vi.mock('@/lib/db', () => ({
  getDb: vi.fn(() => dbMock),
}));

// Mock service libur rutin → return ['Sabtu'] agar hari Sabtu dilewati
// (tanpa baris absensi), hari lain tidak.
vi.mock('@/services/routine-holiday.service', () => ({
  getRoutineHolidayDays: vi.fn(async () => ['Sabtu']),
  DAY_NAMES_ID: ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"],
}));

// Mock isHoliday (libur spesifik) → default bukan libur;
// per-test bisa menyetel mockImplementation untuk skenario libur.
vi.mock('@/services/holiday.service', () => ({
  isHoliday: vi.fn(async () => ({ isHoliday: false })),
}));

// ─────────────────────────────────────────────────────────────────────────────
// Referensi fungsi (diisi di beforeAll)
// ─────────────────────────────────────────────────────────────────────────────
let createPerjalananDinas:
  typeof import('./perjalanan-dinas.service').createPerjalananDinas;
let updatePerjalananDinasStatus:
  typeof import('./perjalanan-dinas.service').updatePerjalananDinasStatus;
let deletePerjalananDinas:
  typeof import('./perjalanan-dinas.service').deletePerjalananDinas;
let getAllPerjalananDinas:
  typeof import('./perjalanan-dinas.service').getAllPerjalananDinas;

import { isHoliday as isHolidayImported } from '@/services/holiday.service';
/**
 * Referensi `isHoliday` yang sudah di-vi.mock di atas (modul mock).
 * Cast ke bentuk spy agar `mockResolvedValue`/`mockImplementation` ter-tipe.
 */
const isHolidayFn = isHolidayImported as unknown as {
  (...args: any[]): Promise<{ isHoliday: boolean; holiday?: any }>;
} & ReturnType<typeof vi.fn>;

// ─────────────────────────────────────────────────────────────────────────────
// Konstanta & fixture
// ─────────────────────────────────────────────────────────────────────────────
const EMPLOYEE_ID = 'emp-travel-01';
const ADMIN_ID = 'admin-travel-01';
const REQUEST_ID = 'req-travel-01';

/**
 * Rentang perjalanan dinas (uji): tanggalMulai = 2026-12-05 00:00 UTC,
 * tanggalSelesai = 2026-12-09 00:00 UTC.
 *
 * Loop `ensureTravelAttendanceForRequest` berjalan per-UTC-day dari 12-05
 * s.d. 12-09. Hari ke (getUTCDay) per tanggal UTC-midnight:
 *   12-05 = Sabtu   → dilewati (libur rutin 'Sabtu')
 *   12-06 = Minggu  → upsert (jktDayStartUTC → 5 Des 2026 17:00 UTC = 6 Des 2026 WIB)
 *   12-07 = Senin   → upsert
 *   12-08 = Selasa  → upsert
 *   12-09 = Rabu    → upsert
 * Jadi 4 upsert (Minggu–Rabu), Sabtu dilewati.
 *
 * `jktStart(dayUTC)` mereplikasi `jktDayStartUTC`: menggeser -1 hari 17:00 UTC.
 */
const MULAI_UTC = new Date(Date.UTC(2026, 11, 5)); // 12-05 UTC (Sabtu)
const SELESAI_UTC = new Date(Date.UTC(2026, 11, 9)); // 12-09 UTC (Rabu)

/** Timestamp jktDayStartUTC untuk hari UTC yang diberikan. */
function jktStart(dayUTC: Date): Date {
  return new Date(
    Date.UTC(
      dayUTC.getUTCFullYear(),
      dayUTC.getUTCMonth(),
      dayUTC.getUTCDate() - 1,
      17, 0, 0, 0
    )
  );
}

const UPSERT_JADWAL = [
  jktStart(new Date(Date.UTC(2026, 11, 6))), // 6 Des 2026 WIB (Minggu)
  jktStart(new Date(Date.UTC(2026, 11, 7))), // 7 Des 2026 WIB (Senin)
  jktStart(new Date(Date.UTC(2026, 11, 8))), // 8 Des 2026 WIB (Selasa)
  jktStart(new Date(Date.UTC(2026, 11, 9))), // 9 Des 2026 WIB (Rabu)
];

/**
 * Fixture request untuk `updatePerjalananDinasStatus` / `deletePerjalananDinas`.
 * `tanggalMulai` & `tanggalSelesai` sebagai instans UTC-midnight yang sesuai
 * dengan skenario loop di atas.
 */
const TRAVEL_REQUEST = {
  id: REQUEST_ID,
  employeeId: EMPLOYEE_ID,
  tujuan: 'Kantor Cabang Surabaya',
  alasan: 'Pelatihan',
  tanggalMulai: MULAI_UTC,
  tanggalSelesai: SELESAI_UTC,
  durasiHari: 5,
  status: 'pending',
  catatanAdmin: null,
  alasanPenolakan: null,
  lampiranUrl: null,
  approvedById: null,
  approvedAt: null,
  deletedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
function resetMocks() {
  vi.clearAllMocks();
  // Default: tidak ada bentrok (findFirst null untuk kedua arah)
  perjalanan_dinas_requests.findFirst.mockResolvedValue(null);
  leave_requests.findFirst.mockResolvedValue(null);

  // Default create → return request dengan field di-set
  perjalanan_dinas_requests.create.mockImplementation(
    ({ data }: any) => Promise.resolve({ id: REQUEST_ID, ...data, status: 'pending' })
  );

  // Default updateMany → count 1 (guard atomik dilewati)
  perjalanan_dinas_requests.updateMany.mockResolvedValue({ count: 1 });
  // Default findUnique (untuk updateStatus & delete) → TRAVEL_REQUEST
  perjalanan_dinas_requests.findUnique.mockResolvedValue(TRAVEL_REQUEST);
  // Default upsert → resolve
  attendances.upsert.mockResolvedValue({});

  // Default isHoliday → bukan libur
  vi.mocked(isHolidayFn).mockResolvedValue({ isHoliday: false });
}

// ─────────────────────────────────────────────────────────────────────────────
// Setup
// ─────────────────────────────────────────────────────────────────────────────
beforeAll(async () => {
  const svc = await import('./perjalanan-dinas.service');
  createPerjalananDinas = svc.createPerjalananDinas;
  updatePerjalananDinasStatus = svc.updatePerjalananDinasStatus;
  deletePerjalananDinas = svc.deletePerjalananDinas;
  getAllPerjalananDinas = svc.getAllPerjalananDinas;
});

beforeEach(() => {
  resetMocks();
});

// ═══════════════════════════════════════════════════════════════════════════
// createPerjalananDinas
// ═══════════════════════════════════════════════════════════════════════════
describe('createPerjalananDinas', () => {
  test('diblokir jika tumpang tindih dengan pengajuan perjalanan dinas lain (pending/disetujui)', async () => {
    // findFirst #1 (perjalanan_dinas_requests) → ada bentrok
    perjalanan_dinas_requests.findFirst.mockResolvedValue({ id: 'req-other', status: 'pending' });

    await expect(
      createPerjalananDinas(EMPLOYEE_ID, {
        tujuan: 'Kantor Pusat',
        alasan: 'Audit',
        tanggalMulai: MULAI_UTC,
        tanggalSelesai: SELESAI_UTC,
      })
    ).rejects.toThrow('Anda sudah memiliki pengajuan perjalanan dinas atau cuti/izin untuk periode tersebut');

    // Tidak ada create dipanggil
    expect(perjalanan_dinas_requests.create).not.toHaveBeenCalled();
    // leave_requests.findFirst TIDAK dipanggil (diblokir di tahap 1)
    expect(leave_requests.findFirst).not.toHaveBeenCalled();
  });

  test('diblokir jika tumpang tindih dengan cuti/izin (pending/approved)', async () => {
    // findFirst #1 (perjalanan_dinas_requests) → null
    perjalanan_dinas_requests.findFirst.mockResolvedValue(null);
    // findFirst #2 (leave_requests) → ada bentrok
    leave_requests.findFirst.mockResolvedValue({ id: 'leave-other', status: 'approved' });

    await expect(
      createPerjalananDinas(EMPLOYEE_ID, {
        tujuan: 'Kantor Pusat',
        alasan: 'Audit',
        tanggalMulai: MULAI_UTC,
        tanggalSelesai: SELESAI_UTC,
      })
    ).rejects.toThrow('Anda sudah memiliki pengajuan perjalanan dinas atau cuti/izin untuk periode tersebut');

    expect(perjalanan_dinas_requests.create).not.toHaveBeenCalled();
  });

  test('berhasil membuat pengajuan (durasiHari, status pending, lampiranUrl null saat dikecualikan)', async () => {
    const result = await createPerjalananDinas(EMPLOYEE_ID, {
      tujuan: 'Kantor Cabang Surabaya',
      alasan: 'Pelatihan Internal',
      tanggalMulai: MULAI_UTC,
      tanggalSelesai: SELESAI_UTC,
    });

    expect(perjalanan_dinas_requests.create).toHaveBeenCalledTimes(1);
    const createCall = perjalanan_dinas_requests.create.mock.calls[0][0];
    expect(createCall.data.employeeId).toBe(EMPLOYEE_ID);
    expect(createCall.data.tujuan).toBe('Kantor Cabang Surabaya');
    expect(createCall.data.alasan).toBe('Pelatihan Internal');
    // durasiHari = ceil(SELISIH / 86400000) + 1 → 5 hari (12-05 s.d. 12-09 = 4 selisih hari + 1 = 5)
    expect(createCall.data.durasiHari).toBe(5);
    expect(createCall.data.status).toBe('pending');
    // lampiranUrl tidak di-set → null
    expect(createCall.data.lampiranUrl).toBeNull();
    // Return value dari DB create
    expect(result.id).toBe(REQUEST_ID);
  });

  test('lampiranUrl diisi saat diberikan', async () => {
    const url = 'blob:https://example.com/abc123';
    await createPerjalananDinas(EMPLOYEE_ID, {
      tujuan: 'Kantor Pusat',
      alasan: 'Rapat',
      lampiranUrl: url,
      tanggalMulai: MULAI_UTC,
      tanggalSelesai: SELESAI_UTC,
    });
    const createCall = perjalanan_dinas_requests.create.mock.calls[0][0];
    expect(createCall.data.lampiranUrl).toBe(url);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// updatePerjalananDinasStatus
// ═══════════════════════════════════════════════════════════════════════════
describe('updatePerjalananDinasStatus', () => {
  test('disetujui → upsert per hari kerja (Minggu s.d. Rabu), Sabtu (libur rutin) dilewati', async () => {
    const result = await updatePerjalananDinasStatus(
      REQUEST_ID,
      ADMIN_ID,
      { status: 'disetujui' }
    );

    expect(perjalanan_dinas_requests.updateMany).toHaveBeenCalledTimes(1);
    const updateData = perjalanan_dinas_requests.updateMany.mock.calls[0][0].data;
    expect(updateData.status).toBe('disetujui');
    expect(updateData.approvedById).toBe(ADMIN_ID);
    expect(updateData.approvedAt).toBeInstanceOf(Date);

    // 4 upsert (Minggu 12-06 s.d. Rabu 12-09 — Sabtu 12-05 dilewati)
    expect(attendances.upsert).toHaveBeenCalledTimes(4);

    // Verifikasi timestamp jktDayStartUTC untuk setiap upsert
    const upsertDates = attendances.upsert.mock.calls.map((c: any[]) => c[0].where.employeeId_tanggal.tanggal);
    expect(upsertDates).toEqual(UPSERT_JADWAL);

    // Verifikasi data upsert
    const firstUpsert = attendances.upsert.mock.calls[0][0];
    expect(firstUpsert.update.status).toBe('perjalanan-dinas');
    expect(firstUpsert.update.keterangan).toBe('Perjalanan Dinas');
    expect(firstUpsert.create.status).toBe('perjalanan-dinas');
    expect(firstUpsert.create.employeeId).toBe(EMPLOYEE_ID);

    // Return value = request (findUnique)
    if (!result) throw new Error('expected non-null result');
    expect(result.id).toBe(REQUEST_ID);
  });

  test('disetujui + hari libur spesifik → hari tersebut dilewati (tanpa upsert)', async () => {
    // 12-06 UTC-midnight = Minggu → setel sebagai libur spesifik → dilewati
    vi.mocked(isHolidayFn).mockImplementation(async (d: Date | null) => {
      if (d && d.getUTCDate() === 6 && d.getUTCMonth() === 11) {
        return { isHoliday: true, holiday: { id: 'hol-spesifik', nama: 'Libur Yayasan' } };
      }
      return { isHoliday: false };
    });

    await updatePerjalananDinasStatus(REQUEST_ID, ADMIN_ID, { status: 'disetujui' });

    // 3 upsert (Senin, Selasa, Rabu — Minggu libur spesifik; Sabtu libur rutin)
    expect(attendances.upsert).toHaveBeenCalledTimes(3);
    const upsertDates = attendances.upsert.mock.calls.map((c: any[]) => c[0].where.employeeId_tanggal.tanggal);
    // Tidak ada tanggal untuk 12-06 UTC (Minggu)
    expect(upsertDates).not.toContain(jktStart(new Date(Date.UTC(2026, 11, 6))));
  });

  test('ditolak → tidak ada upsert, alasanPenolakan diisi, approvedAt null', async () => {
    const result = await updatePerjalananDinasStatus(
      REQUEST_ID,
      ADMIN_ID,
      { status: 'ditolak', alasanPenolakan: 'Jadwal bentrok', catatanAdmin: 'Silakan ajukan ulang' }
    );

    expect(attendances.upsert).not.toHaveBeenCalled();
    const updateData = perjalanan_dinas_requests.updateMany.mock.calls[0][0].data;
    expect(updateData.status).toBe('ditolak');
    expect(updateData.alasanPenolakan).toBe('Jadwal bentrok');
    expect(updateData.catatanAdmin).toBe('Silakan ajukan ulang');
    expect(updateData.approvedAt).toBeNull();

    if (!result) throw new Error('expected non-null result');
    expect(result.id).toBe(REQUEST_ID);
  });

  test('guard atomik: updateMany count 0 → tolak "Pengajuan tidak ditemukan atau sudah diproses"', async () => {
    perjalanan_dinas_requests.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      updatePerjalananDinasStatus(REQUEST_ID, ADMIN_ID, { status: 'disetujui' })
    ).rejects.toThrow('Pengajuan tidak ditemukan atau sudah diproses');

    expect(attendances.upsert).not.toHaveBeenCalled();
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// deletePerjalananDinas
// ═══════════════════════════════════════════════════════════════════════════
describe('deletePerjalananDinas', () => {
  test('pengajuan tidak ditemukan → throw', async () => {
    perjalanan_dinas_requests.findUnique.mockResolvedValue(null);
    await expect(deletePerjalananDinas(REQUEST_ID, EMPLOYEE_ID))
      .rejects.toThrow('Pengajuan perjalanan dinas tidak ditemukan');
  });

  test('milik karyawan lain → throw izin', async () => {
    // request.employeeId !== employeeId yang dipanggil
    await expect(
      deletePerjalananDinas(REQUEST_ID, 'emp-lain')
    ).rejects.toThrow('Anda tidak memiliki izin untuk menghapus pengajuan ini');
    expect(perjalanan_dinas_requests.update).not.toHaveBeenCalled();
  });

  test('status bukan pending → throw', async () => {
    // Setel findUnique → request dengan status 'disetujui'
    perjalanan_dinas_requests.findUnique.mockResolvedValue({
      ...TRAVEL_REQUEST,
      status: 'disetujui',
    });
    await expect(deletePerjalananDinas(REQUEST_ID, EMPLOYEE_ID))
      .rejects.toThrow('Hanya pengajuan dalam status pending yang dapat dihapus');
    expect(perjalanan_dinas_requests.update).not.toHaveBeenCalled();
  });

  test('sukses → soft delete (deletedAt di-set)', async () => {
    await deletePerjalananDinas(REQUEST_ID, EMPLOYEE_ID);
    expect(perjalanan_dinas_requests.update).toHaveBeenCalledTimes(1);
    const updateCall = perjalanan_dinas_requests.update.mock.calls[0][0];
    expect(updateCall.where.id).toBe(REQUEST_ID);
    expect(updateCall.data.deletedAt).toBeInstanceOf(Date);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// getAllPerjalananDinas
// ═══════════════════════════════════════════════════════════════════════════
describe('getAllPerjalananDinas', () => {
  test('jabatan di-flatten dari employee.jabatan.nama → string (?? null jika null)', async () => {
    perjalanan_dinas_requests.findMany.mockResolvedValue([
      {
        id: 'req-1',
        employeeId: EMPLOYEE_ID,
        tujuan: 'Surabaya',
        alasan: 'Pelatihan',
        tanggalMulai: MULAI_UTC,
        tanggalSelesai: SELESAI_UTC,
        durasiHari: 5,
        status: 'pending',
        employee: {
          id: EMPLOYEE_ID,
          name: 'Karyawan A',
          nip: 'EMP-001',
          jabatan: { nama: 'Staff Administrasi' },
        },
      },
      {
        id: 'req-2',
        employeeId: 'emp-2',
        tujuan: 'Bekasi',
        alasan: 'Inspeksi',
        tanggalMulai: MULAI_UTC,
        tanggalSelesai: SELESAI_UTC,
        durasiHari: 1,
        status: 'disetujui',
        employee: {
          id: 'emp-2',
          name: 'Karyawan B',
          nip: 'EMP-002',
          jabatan: null, // tidak punya jabatan
        },
      },
      {
        id: 'req-3',
        employeeId: 'emp-3',
        tujuan: 'Bandung',
        alasan: 'Seminar',
        tanggalMulai: MULAI_UTC,
        tanggalSelesai: SELESAI_UTC,
        durasiHari: 2,
        status: 'pending',
        employee: null, // karyawan terhapus
      },
    ]);
    perjalanan_dinas_requests.count.mockResolvedValue(3);

    const result = await getAllPerjalananDinas({ page: 1, limit: 10 });

    expect(result.data).toHaveLength(3);
    // req-1: jabatan nama → 'Staff Administrasi'
    expect(result.data[0].employee?.jabatan).toBe('Staff Administrasi');
    // req-2: jabatan null → null
    expect(result.data[1].employee?.jabatan).toBeNull();
    // req-3: employee null → null
    expect(result.data[2].employee).toBeNull();

    // Paginasi
    expect(result.total).toBe(3);
    expect(result.page).toBe(1);
    expect(result.limit).toBe(10);
    expect(result.totalPages).toBe(1); // Math.ceil(3/10) = 1
  });

  test('paginasi: skip/take dihitung, totalPages = ceil(total/limit)', async () => {
    perjalanan_dinas_requests.findMany.mockResolvedValue([]);
    perjalanan_dinas_requests.count.mockResolvedValue(25);

    const result = await getAllPerjalananDinas({ page: 3, limit: 10 });

    const findManyCall = perjalanan_dinas_requests.findMany.mock.calls[0][0];
    expect(findManyCall.skip).toBe(20); // (3-1)*10
    expect(findManyCall.take).toBe(10);
    expect(result.totalPages).toBe(3); // Math.ceil(25/10) = 3
  });

  test('filter status & employeeId diteruskan ke where', async () => {
    perjalanan_dinas_requests.findMany.mockResolvedValue([]);
    perjalanan_dinas_requests.count.mockResolvedValue(0);

    await getAllPerjalananDinas({ status: 'pending', employeeId: EMPLOYEE_ID, page: 1, limit: 10 });

    const findManyCall = perjalanan_dinas_requests.findMany.mock.calls[0][0];
    expect(findManyCall.where.status).toBe('pending');
    expect(findManyCall.where.employeeId).toBe(EMPLOYEE_ID);
    expect(findManyCall.where.deletedAt).toBeNull();
  });
});
