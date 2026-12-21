// Pola: globals vitest (describe/it/expect/beforeAll/beforeEach/vi),
// mock DB di-hoist + import dinamis di beforeAll — sama dengan
// perjalanan-dinas.test.ts.
import { getRoutineHolidayDays as getRoutineHolidayDaysImported } from '@/services/routine-holiday.service';
import { isHoliday as isHolidayImported } from '@/services/holiday.service';

// ─────────────────────────────────────────────────────────────────────────────
// Mock — pola sama dengan perjalanan-dinas.test.ts (hoisted vi.mock +
// dynamic import di beforeAll).
// ─────────────────────────────────────────────────────────────────────────────

const NOW_JKT = vi.hoisted(() => new Date(Date.UTC(2026, 11, 12, 2, 0, 0, 0))); // 12 Des 2026 09:00 WIB
const HARI_INI_JKT = vi.hoisted(() => new Date(Date.UTC(2026, 11, 11, 17, 0, 0, 0))); // awal 12 Des WIB

const perintah_perjalanan_dinas = {
  findFirst: vi.fn(),
  findUnique: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
  count: vi.fn(),
};
const perintah_perjalanan_dinas_peserta = { findFirst: vi.fn() };
const perjalanan_dinas_requests = { findFirst: vi.fn() };
const leave_requests = { findFirst: vi.fn() };
const attendances = { upsert: vi.fn(), findFirst: vi.fn(), deleteMany: vi.fn(), updateMany: vi.fn() };
const employees = { findUnique: vi.fn(), findMany: vi.fn() };
const admin_activity_logs = { create: vi.fn() };

const dbMock: Record<string, any> = {
  perintah_perjalanan_dinas,
  perintah_perjalanan_dinas_peserta,
  perjalanan_dinas_requests,
  leave_requests,
  attendances,
  employees,
  admin_activity_logs,
  $transaction: vi.fn(),
};
dbMock.$transaction.mockImplementation((fn: (tx: any) => Promise<any>) => fn(dbMock));

vi.mock('@/lib/db', () => ({ getDb: vi.fn(() => dbMock) }));
vi.mock('@/lib/utils', () => {
  // Implementasi riil (sama dengan src/lib/utils.ts) agar test batas memakai Date nyata:
  // 00:00 WIB hari D = 17:00 UTC hari D-1.
  const jktDayStart = (refDay: Date): Date => {
    const t = new Date(refDay.getTime() + 7 * 60 * 60 * 1000);
    return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() - 1, 17, 0, 0, 0));
  };
  return {
    getCurrentJakartaDateTime: vi.fn(() => NOW_JKT),
    getCurrentYearInJakarta: vi.fn(() => 2026),
    getTodayStartInJakarta: vi.fn(() => HARI_INI_JKT),
    getJakartaDayStart: vi.fn(jktDayStart),
    getJakartaDayBounds: vi.fn((refDay: Date) => {
      const dayStart = jktDayStart(refDay);
      return { dayStart, dayEndExclusive: new Date(dayStart.getTime() + 24 * 60 * 60 * 1000) };
    }),
  };
});
vi.mock('@/services/routine-holiday.service', () => ({
  getRoutineHolidayDays: vi.fn(async () => ['Sabtu']),
  DAY_NAMES_ID: ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"],
}));
vi.mock('@/services/holiday.service', () => ({
  isHoliday: vi.fn(async () => ({ isHoliday: false })),
}));

const getRoutineFn = getRoutineHolidayDaysImported as unknown as ReturnType<typeof vi.fn>;
const isHolidayFn = isHolidayImported as unknown as ReturnType<typeof vi.fn>;

let createPerintahPerjalananDinas: typeof import('./perintah-perjalanan-dinas.service').createPerintahPerjalananDinas;
let cancelPerintahPerjalananDinas: typeof import('./perintah-perjalanan-dinas.service').cancelPerintahPerjalananDinas;
let isPesertaPerintahPerjalananAktif: typeof import('./perintah-perjalanan-dinas.service').isPesertaPerintahPerjalananAktif;
let getPerintahPerjalananDinasAktif: typeof import('./perintah-perjalanan-dinas.service').getPerintahPerjalananDinasAktif;

beforeAll(async () => {
  const svc = await import('./perintah-perjalanan-dinas.service');
  createPerintahPerjalananDinas = svc.createPerintahPerjalananDinas;
  cancelPerintahPerjalananDinas = svc.cancelPerintahPerjalananDinas;
  isPesertaPerintahPerjalananAktif = svc.isPesertaPerintahPerjalananAktif;
  getPerintahPerjalananDinasAktif = svc.getPerintahPerjalananDinasAktif;
});

// ─────────────────────────────────────────────────────────────────────────────
// Fixture
// ─────────────────────────────────────────────────────────────────────────────

const ADMIN_ID = 'admin-1';
const E1_ID = 'emp-1';
const E2_ID = 'emp-2';
const PERINTAH_ID = 'per-1';

const ADMIN = { id: ADMIN_ID, name: 'Admin Yayasan', nip: 'A001' };
const E1 = { id: E1_ID, name: 'Budi Santoso', nip: '001', isActive: true, jabatan: { nama: 'Ustaz' } };
const E2 = { id: E2_ID, name: 'Siti Aminah', nip: '002', isActive: true, jabatan: { nama: 'Takmir' } };

// 12 Des 2026 = Sabtu (kawasan Jakarta). Rentang default: 14–18 Des 2026
// (Sen–Jum, UTC midnight) → durasi 5 hari, tanpa hari libur rutin di dalam.
const MULAI = new Date(Date.UTC(2026, 11, 14));
const SELESAI = new Date(Date.UTC(2026, 11, 18));

/** jktDayStartUTC: 00:00 WIB hari D = 17:00 UTC hari D-1 */
const jktStart = (dayUTC: Date) =>
  new Date(Date.UTC(dayUTC.getUTCFullYear(), dayUTC.getUTCMonth(), dayUTC.getUTCDate() - 1, 17, 0, 0, 0));

const PERINTAH: any = {
  id: PERINTAH_ID,
  tahun: 2026,
  nomorUrut: 1,
  nomorSurat: 'B/SPPD/001/ALM/122026',
  keperluan: 'Bimbingan teknis pengurus',
  angkutan: 'darat',
  tempatBerangkat: 'Grha BPJS, Jakarta',
  tujuan: 'Bekasi',
  tanggalMulai: MULAI,
  tanggalSelesai: SELESAI,
  durasiHari: 5,
  pembebananAnggaran: 'APBD Yayasan 2026',
  keteranganLain: null,
  status: 'aktif',
  pembuatId: ADMIN_ID,
  peserta: [{ id: 'pes-1', employeeId: E1_ID, namaSnapshot: E1.name, jabatanSnapshot: E1.jabatan.nama }],
};

function input(params: Record<string, any> = {}): any {
  return {
    keperluan: 'Bimbingan teknis pengurus',
    angkutan: 'darat',
    tempatBerangkat: 'Grha BPJS, Jakarta',
    tujuan: 'Bekasi',
    tanggalMulai: MULAI,
    tanggalSelesai: SELESAI,
    pembebananAnggaran: 'APBD Yayasan 2026',
    peserta: [E1_ID],
    ...params,
  };
}

function resetMocks() {
  vi.clearAllMocks();

  perintah_perjalanan_dinas.findFirst.mockResolvedValue(null);
  perintah_perjalanan_dinas.findUnique.mockResolvedValue(null);
  perintah_perjalanan_dinas.findMany.mockResolvedValue([]);
  perintah_perjalanan_dinas.create.mockImplementation(({ data }: any) =>
    Promise.resolve({ ...data, id: PERINTAH_ID, status: 'aktif', peserta: data.peserta?.create ?? [] })
  );
  perintah_perjalanan_dinas.update.mockImplementation(({ data }: any) =>
    Promise.resolve({ ...PERINTAH, ...data })
  );
  perintah_perjalanan_dinas.updateMany.mockImplementation(({ data }: any) =>
    Promise.resolve({ count: 1 })
  );
  perintah_perjalanan_dinas.count.mockResolvedValue(0);

  perintah_perjalanan_dinas_peserta.findFirst.mockResolvedValue(null);
  perjalanan_dinas_requests.findFirst.mockResolvedValue(null);
  leave_requests.findFirst.mockResolvedValue(null);

  employees.findUnique.mockResolvedValue(ADMIN);
  employees.findMany.mockImplementation(({ where }: any) =>
    Promise.resolve([E1, E2].filter((e) => where?.id?.in?.includes(e.id)))
  );

  attendances.findFirst.mockResolvedValue(null);
  attendances.upsert.mockResolvedValue({});
  attendances.deleteMany.mockResolvedValue({ count: 1 });
  attendances.updateMany.mockResolvedValue({ count: 0 });

  admin_activity_logs.create.mockResolvedValue({ id: 'log-1' });

  getRoutineFn.mockResolvedValue(['Sabtu']);
  vi.mocked(isHolidayFn).mockResolvedValue({ isHoliday: false });

  // Reset $transaction to default (pass-through)
  dbMock.$transaction.mockImplementation((fn: (tx: any) => Promise<any>) => fn(dbMock));
}

beforeEach(() => {
  resetMocks();
});

// ─────────────────────────────────────────────────────────────────────────────
// createPerintahPerjalananDinas
// ─────────────────────────────────────────────────────────────────────────────

describe('createPerintahPerjalananDinas', () => {
  it('membuat perintah dengan nomor surat pertama tahun (NNN 3 digit + MMYYYY Jakarta)', async () => {
    const res = await createPerintahPerjalananDinas(ADMIN_ID, input());

    expect(perintah_perjalanan_dinas.create).toHaveBeenCalledTimes(1);
    const call = vi.mocked(perintah_perjalanan_dinas.create).mock.calls[0][0] as any;
    expect(call.data).toMatchObject({
      tahun: 2026,
      nomorUrut: 1,
      nomorSurat: 'B/SPPD/001/ALM/122026',
      keperluan: 'Bimbingan teknis pengurus',
      angkutan: 'darat',
      tempatBerangkat: 'Grha BPJS, Jakarta',
      tujuan: 'Bekasi',
      pembebananAnggaran: 'APBD Yayasan 2026',
      keteranganLain: null,
      status: 'aktif',
      pembuatId: ADMIN_ID,
      durasiHari: 5,
    });
    expect(call.data.tanggalMulai).toEqual(MULAI);
    expect(call.data.tanggalSelesai).toEqual(SELESAI);
    // Snapshot nama & jabatan peserta
    expect(call.data.peserta).toEqual({
      create: [{ employeeId: E1_ID, namaSnapshot: E1.name, jabatanSnapshot: E1.jabatan.nama }],
    });
    expect(res.nomorSurat).toBe('B/SPPD/001/ALM/122026');
  });

  it('melanjutkan nomor urut yang sudah ada di tahun berjalan', async () => {
    perintah_perjalanan_dinas.findFirst.mockResolvedValue({ nomorUrut: 30 });

    await createPerintahPerjalananDinas(ADMIN_ID, input());

    const call = vi.mocked(perintah_perjalanan_dinas.create).mock.calls[0][0] as any;
    expect(call.data.nomorUrut).toBe(31);
    expect(call.data.nomorSurat).toBe('B/SPPD/031/ALM/122026');
  });

  it('retry saat bentrok unique (P2002) — nomor dibatalkan tidak dipakai ulang', async () => {
    perintah_perjalanan_dinas.findFirst
      .mockResolvedValueOnce({ nomorUrut: 31 })
      .mockResolvedValueOnce({ nomorUrut: 32 });
    perintah_perjalanan_dinas.create.mockRejectedValueOnce(
      Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })
    );

    const res = await createPerintahPerjalananDinas(ADMIN_ID, input());

    expect(perintah_perjalanan_dinas.create).toHaveBeenCalledTimes(2);
    const call = vi.mocked(perintah_perjalanan_dinas.create).mock.calls[1][0] as any;
    expect(call.data.nomorUrut).toBe(33);
    expect(res.nomorSurat).toBe('B/SPPD/033/ALM/122026');
  });

  it('retry P2002 dari dalam transaksi: transaction aborted, outer loop retries', async () => {
    // Simulate P2002 thrown from dentro transaksi (seperti yang terjadi di kode)
    const p2002Error = Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });

    perintah_perjalanan_dinas.findFirst.mockResolvedValue({ nomorUrut: 31 });
    perintah_perjalanan_dinas.create.mockRejectedValue(p2002Error);

    // 5× P2002 berturut-turut → retry loop luar kehabisan, lempar error P2002
    await expect(createPerintahPerjalananDinas(ADMIN_ID, input())).rejects.toThrow(
      'Unique constraint failed'
    );
    // 5 transaksi (satu per retry) + 5 create di dalamnya
    expect(dbMock.$transaction).toHaveBeenCalledTimes(5);
    expect(perintah_perjalanan_dinas.create).toHaveBeenCalledTimes(5);
  });

  it('membuat baris absensi per hari kerja (14–18 Des = 5 hari, timestamp jktDayStart)', async () => {
    await createPerintahPerjalananDinas(ADMIN_ID, input());

    const upsertCalls = vi.mocked(attendances.upsert).mock.calls;
    expect(upsertCalls).toHaveLength(5);
    const expected = [14, 15, 16, 17, 18].map((d) => jktStart(new Date(Date.UTC(2026, 11, d))));
    upsertCalls.forEach((c, i) => {
      const arg = c[0] as any;
      expect(arg.where.employeeId_tanggal).toEqual({ employeeId: E1_ID, tanggal: expected[i] });
      expect(arg.update).toEqual({ status: 'perjalanan-dinas', keterangan: 'Perjalanan Dinas' });
      expect(arg.create.status).toBe('perjalanan-dinas');
    });
  });

  it('membuat absensi untuk semua peserta (per peserta per hari)', async () => {
    await createPerintahPerjalananDinas(ADMIN_ID, input({ peserta: [E1_ID, E2_ID] }));

    const upsertCalls = vi.mocked(attendances.upsert).mock.calls;
    expect(upsertCalls).toHaveLength(10);
  });

  it('melompati hari libur rutin (Minggu) saat membuat absensi', async () => {
    getRoutineFn.mockResolvedValue(['Minggu']);

    // Rentang 13–17 Des (Mgg–Kam) → Mgg dilewati, 4 hari dibuat
    await createPerintahPerjalananDinas(
      ADMIN_ID,
      input({
        tanggalMulai: new Date(Date.UTC(2026, 11, 13)),
        tanggalSelesai: new Date(Date.UTC(2026, 11, 17)),
      })
    );

    const upsertCalls = vi.mocked(attendances.upsert).mock.calls;
    expect(upsertCalls).toHaveLength(4);
    const expected = [14, 15, 16, 17].map((d) => jktStart(new Date(Date.UTC(2026, 11, d))));
    upsertCalls.forEach((c, i) => {
      expect((c[0] as any).where.employeeId_tanggal.tanggal).toEqual(expected[i]);
    });
  });

  it('melompati hari libur spesifik saat membuat absensi', async () => {
    vi.mocked(isHolidayFn).mockImplementation((d: Date) =>
      Promise.resolve({ isHoliday: d.getUTCDate() === 16 && d.getUTCMonth() === 11 })
    );

    await createPerintahPerjalananDinas(ADMIN_ID, input());

    // 14, 15, 17, 18 dibuat; 16 dilewati
    const upsertCalls = vi.mocked(attendances.upsert).mock.calls;
    expect(upsertCalls).toHaveLength(4);
    const dates = upsertCalls.map((c) => (c[0] as any).where.employeeId_tanggal.tanggal);
    expect(dates).toEqual(
      [14, 15, 17, 18].map((d) => jktStart(new Date(Date.UTC(2026, 11, d))))
    );
  });

  it('ensurePerintahAttendance memanggil isHoliday sekali per tanggal kerja', async () => {
    // Rentang 13–19 Des (bukan hari libur rutin) → 14, 15, 16, 17, 18, 19 (6 hari kerja)
    await createPerintahPerjalananDinas(
      ADMIN_ID,
      input({
        tanggalMulai: new Date(Date.UTC(2026, 11, 13)),
        tanggalSelesai: new Date(Date.UTC(2026, 11, 19)),
      })
    );

    // isHoliday dipanggil untuk setiap tanggal (6 hari kerja)
    expect(isHolidayFn).toHaveBeenCalledTimes(6);
  });

  it('tidak menimpa baris absensi yang sudah punya jamMasuk', async () => {
    attendances.findFirst.mockImplementation(({ where }: any) =>
      Promise.resolve(
        where.tanggal.getTime() === jktStart(new Date(Date.UTC(2026, 11, 15))).getTime()
          ? { jamMasuk: new Date(), dikoreksi: false }
          : null
      )
    );

    await createPerintahPerjalananDinas(ADMIN_ID, input());

    const upsertCalls = vi.mocked(attendances.upsert).mock.calls;
    // 15 Des dilewati (sudah jamMasuk) → 4 upsert
    expect(upsertCalls).toHaveLength(4);
  });

  it('menolak bila peserta tumpang tindih perintah lain yang aktif (sebut nama karyawan)', async () => {
    perintah_perjalanan_dinas_peserta.findFirst.mockResolvedValue({ id: 'pes-x' });

    await expect(createPerintahPerjalananDinas(ADMIN_ID, input())).rejects.toThrow(/Budi Santoso/);
    expect(perintah_perjalanan_dinas.create).not.toHaveBeenCalled();
  });

  it('menolak bila ada pengajuan perjalanan dinas lama yang belum selesai', async () => {
    perjalanan_dinas_requests.findFirst.mockResolvedValue({ id: 'req-1' });

    await expect(createPerintahPerjalananDinas(ADMIN_ID, input())).rejects.toThrow(/Budi Santoso/);
    expect(perintah_perjalanan_dinas.create).not.toHaveBeenCalled();
  });

  it('menolak bila ada pengajuan cuti/izin yang belum selesai', async () => {
    leave_requests.findFirst.mockResolvedValue({ id: 'lz-1' });

    await expect(createPerintahPerjalananDinas(ADMIN_ID, input())).rejects.toThrow(/Budi Santoso/);
    expect(perintah_perjalanan_dinas.create).not.toHaveBeenCalled();
  });

  it('menolak bila ada peserta yang tidak ditemukan / bukan karyawan aktif', async () => {
    await expect(createPerintahPerjalananDinas(ADMIN_ID, input({ peserta: [E1_ID, 'emp-x'] })))
      .rejects.toThrow(/tidak ditemukan/);

    employees.findMany.mockResolvedValue([E1]);
    await expect(createPerintahPerjalananDinas(ADMIN_ID, input({ peserta: [E1_ID, 'emp-nonaktif'] })))
      .rejects.toThrow(/tidak ditemukan/);

    expect(perintah_perjalanan_dinas.create).not.toHaveBeenCalled();
  });

  it('catat ke admin_activity_logs saat pembuatan', async () => {
    await createPerintahPerjalananDinas(ADMIN_ID, input());

    const logCall = vi.mocked(admin_activity_logs.create).mock.calls[0][0] as any;
    expect(logCall.data).toMatchObject({
      adminId: ADMIN_ID,
      actionType: 'perintah_dinas_creation',
      entityType: 'PerintahPerjalananDinas',
      action: 'dibuat',
    });
    expect(logCall.data.metadata).toContain(E1.name);
  });

  it('membuang duplikat id peserta', async () => {
    await createPerintahPerjalananDinas(ADMIN_ID, input({ peserta: [E1_ID, E1_ID] }));

    const createCall = vi.mocked(perintah_perjalanan_dinas.create).mock.calls[0][0] as any;
    expect(createCall.data.peserta.create).toHaveLength(1);
    expect(attendances.upsert).toHaveBeenCalledTimes(5);
  });

  it('menolak bila peserta tidak aktif (isActive = false)', async () => {
    const pesertaNonaktif = { id: E1_ID, name: 'Budi Santoso', nip: '001', isActive: false, jabatan: { nama: 'Manager' } };
    employees.findMany.mockResolvedValue([pesertaNonaktif]);

    await expect(createPerintahPerjalananDinas(ADMIN_ID, input({ peserta: [E1_ID] })))
      .rejects.toThrow(/Karyawan tidak aktif: Budi Santoso/);

    expect(perintah_perjalanan_dinas.create).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// cancelPerintahPerjalananDinas
// ─────────────────────────────────────────────────────────────────────────────

describe('cancelPerintahPerjalananDinas', () => {
  it('membatalkan perintah aktif & membersihkan absensi mulai HARI INI (Jakarta) ke depan', async () => {
    // Rentang 10–20 Des: sudah lewat sebagian. Hari ini = 12 Des.
    const perintahkan: any = {
      ...PERINTAH,
      tanggalMulai: new Date(Date.UTC(2026, 11, 10)),
      tanggalSelesai: new Date(Date.UTC(2026, 11, 20)),
      durasiHari: 11,
    };
    perintah_perjalanan_dinas.findUnique.mockResolvedValue(perintahkan);

    const res = await cancelPerintahPerjalananDinas(PERINTAH_ID, ADMIN_ID, {
      alasanPembatalan: 'Kegiatan dibatalkan',
    });

    expect(res.status).toBe('dibatalkan');
    expect(res.dibatalkanOlehId).toBe(ADMIN_ID);
    expect(res.dibatalkanPada).toEqual(NOW_JKT);
    expect(res.alasanPembatalan).toBe('Kegiatan dibatalkan');

    // Bersih dari hari ini (awal 12 Des WIB = 11 Des 17:00 UTC) s.d. selesai
    const delCall = vi.mocked(attendances.deleteMany).mock.calls[0][0] as any;
    expect(delCall.where).toEqual({
      employeeId: E1_ID,
      status: 'perjalanan-dinas',
      tanggal: {
        gte: HARI_INI_JKT, // 11 Des 17:00 UTC
        lt: new Date(Date.UTC(2026, 11, 20, 17, 0, 0, 0)),
      },
      jamMasuk: null,
      dikoreksi: false,
      deletedAt: null,
    });
    const updCall = vi.mocked(attendances.updateMany).mock.calls[0][0] as any;
    expect(updCall.data).toEqual({ status: 'tidak-hadir', keterangan: 'Tidak Hadir' });
    expect(updCall.where.tanggal).toEqual(delCall.where.tanggal);
  });

  it('membersihkan SELURUH rentang bila tanggal mulai masih di masa depan', async () => {
    const perintahkan: any = {
      ...PERINTAH,
      tanggalMulai: new Date(Date.UTC(2026, 11, 20)),
      tanggalSelesai: new Date(Date.UTC(2026, 11, 25)),
      durasiHari: 6,
    };
    perintah_perjalanan_dinas.findUnique.mockResolvedValue(perintahkan);

    await cancelPerintahPerjalananDinas(PERINTAH_ID, ADMIN_ID, {
      alasanPembatalan: 'Jadwal berubah',
    });

    // Mulai dari awal 20 Des WIB = 19 Des 17:00 UTC (bukan hari ini)
    const delCall = vi.mocked(attendances.deleteMany).mock.calls[0][0] as any;
    expect(delCall.where.tanggal).toEqual({
      gte: new Date(Date.UTC(2026, 11, 19, 17, 0, 0, 0)),
      lt: new Date(Date.UTC(2026, 11, 25, 17, 0, 0, 0)),
    });
  });

  it('hanya perintah berstatus aktif yang dapat dibatalkan', async () => {
    perintah_perjalanan_dinas.findUnique.mockResolvedValue({ ...PERINTAH, status: 'dibatalkan' });

    await expect(
      cancelPerintahPerjalananDinas(PERINTAH_ID, ADMIN_ID, { alasanPembatalan: 'x' })
    ).rejects.toThrow(/Hanya perintah berstatus aktif/);
    expect(perintah_perjalanan_dinas.update).not.toHaveBeenCalled();
  });

  it('menolak bila perintah sudah dibatalkan dalam race condition (updateMany count 0)', async () => {
    // Race: perintah masih 'aktif' ketika findUnique, tapi sudah 'dibatalkan' saat updateMany
    perintah_perjalanan_dinas.findUnique.mockResolvedValue(PERINTAH);
    perintah_perjalanan_dinas.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      cancelPerintahPerjalananDinas(PERINTAH_ID, ADMIN_ID, { alasanPembatalan: 'x' })
    ).rejects.toThrow(/Sudah dibatalkan atau tidak ditemukan/);
  });

  it('menolak bila perintah tidak ditemukan', async () => {
    await expect(
      cancelPerintahPerjalananDinas('tidak-ada', ADMIN_ID, { alasanPembatalan: 'x' })
    ).rejects.toThrow(/tidak ditemukan/);
  });

  it('catat ke admin_activity_logs saat pembatalan', async () => {
    perintah_perjalanan_dinas.findUnique.mockResolvedValue(PERINTAH);

    await cancelPerintahPerjalananDinas(PERINTAH_ID, ADMIN_ID, {
      alasanPembatalan: 'Kegiatan dibatalkan',
    });

    const logCall = vi.mocked(admin_activity_logs.create).mock.calls[0][0] as any;
    expect(logCall.data).toMatchObject({
      adminId: ADMIN_ID,
      actionType: 'perintah_dinas_cancellation',
      entityId: PERINTAH_ID,
      entityType: 'PerintahPerjalananDinas',
      action: 'dibatalkan',
      reason: 'Kegiatan dibatalkan',
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Guard absen (untuk integrasi 3 guard attendance.service.ts)
// ─────────────────────────────────────────────────────────────────────────────

describe('isPesertaPerintahPerjalananAktif (guard absen)', () => {
  it('peserta perintah aktif yang rentangnya mencakup hari ini → bebas absen', async () => {
    // Rentang 10–15 Des mencakup hari ini (12 Des)
    perintah_perjalanan_dinas.findFirst.mockResolvedValue({
      ...PERINTAH,
      tanggalMulai: new Date(Date.UTC(2026, 11, 10)),
      tanggalSelesai: new Date(Date.UTC(2026, 11, 15)),
      peserta: [{ employeeId: E1_ID }],
    });

    const res = await isPesertaPerintahPerjalananAktif(E1_ID, NOW_JKT);

    expect(res.terlibat).toBe(true);
    expect(res.perintah.id).toBe(PERINTAH_ID);
  });

  it('peserta di luar rentang aktif → wajib absen', async () => {
    // Rentang 16–20 Des, hari ini = 12 Des → di luar
    perintah_perjalanan_dinas.findFirst.mockResolvedValue(null);

    const res = await isPesertaPerintahPerjalananAktif(E1_ID, NOW_JKT);

    expect(res.terlibat).toBe(false);
    expect(res.perintah).toBeNull();
  });

  it('perintah dibatalkan tidak dikembalikan DB (status != aktif) → wajib absen', async () => {
    // DB memfilter status 'aktif' di where → hasil kosong
    perintah_perjalanan_dinas.findFirst.mockResolvedValue(null);

    const res = await isPesertaPerintahPerjalananAktif(E1_ID, NOW_JKT);

    expect(res.terlibat).toBe(false);
    expect(vi.mocked(perintah_perjalanan_dinas.findFirst).mock.calls[0][0]).toMatchObject({
      where: { status: 'aktif', deletedAt: null },
    });
  });

  // ── Tes batas (rumus tumpang-tindih legacy: tanggalMulai < akhirHari
  //    (eksklusif) DAN tanggalSelesai >= awalHari) ──────────────────────
  //
  // DB disimulasikan dengan baris nyata (MULAI=14 Des, SELESAI=18 Des,
  // UTC-midnight), hasil query tergantung benar tidaknya batas di where.
  const simulateDb = () => {
    perintah_perjalanan_dinas.findFirst.mockImplementation(({ where }: any) =>
      Promise.resolve(
        MULAI.getTime() < where.tanggalMulai.lt.getTime() &&
        SELESAI.getTime() >= where.tanggalSelesai.gte.getTime()
          ? { ...PERINTAH }
          : null
      )
    );
  };

  it('hari PERTAMA rentang (14 Des, 09:00 WIB) → terdeteksi, batas where tepat', async () => {
    simulateDb();
    const refHariPertama = new Date(Date.UTC(2026, 11, 14, 2, 0, 0, 0)); // 14 Des 09:00 WIB

    const res = await isPesertaPerintahPerjalananAktif(E1_ID, refHariPertama);

    const call = vi.mocked(perintah_perjalanan_dinas.findFirst).mock.calls[0][0] as any;
    // 00:00 WIB 14 Des = 13 Des 17:00 UTC; akhir (eksklusif) = 14 Des 17:00 UTC
    expect(call.where.tanggalMulai.lt).toEqual(new Date(Date.UTC(2026, 11, 14, 17, 0, 0, 0)));
    expect(call.where.tanggalSelesai.gte).toEqual(new Date(Date.UTC(2026, 11, 13, 17, 0, 0, 0)));
    expect(res.terlibat).toBe(true);
    expect(res.perintah.id).toBe(PERINTAH_ID);
  });

  it('hari TERAKHIR rentang (18 Des, 09:00 WIB) → terdeteksi, batas where tepat', async () => {
    simulateDb();
    const refHariTerakhir = new Date(Date.UTC(2026, 11, 18, 2, 0, 0, 0)); // 18 Des 09:00 WIB

    const res = await isPesertaPerintahPerjalananAktif(E1_ID, refHariTerakhir);

    const call = vi.mocked(perintah_perjalanan_dinas.findFirst).mock.calls[0][0] as any;
    // 00:00 WIB 18 Des = 17 Des 17:00 UTC; akhir (eksklusif) = 18 Des 17:00 UTC
    expect(call.where.tanggalMulai.lt).toEqual(new Date(Date.UTC(2026, 11, 18, 17, 0, 0, 0)));
    expect(call.where.tanggalSelesai.gte).toEqual(new Date(Date.UTC(2026, 11, 17, 17, 0, 0, 0)));
    // SELESAI (18 Des 00:00 UTC) >= 17 Des 17:00 UTC → masih hari terakhir
    expect(res.terlibat).toBe(true);
  });

  it('SEHARI SETELAH selesai (19 Des, 09:00 WIB) → tidak terdeteksi', async () => {
    simulateDb();
    const refHariSesudah = new Date(Date.UTC(2026, 11, 19, 2, 0, 0, 0)); // 19 Des 09:00 WIB

    const res = await isPesertaPerintahPerjalananAktif(E1_ID, refHariSesudah);

    const call = vi.mocked(perintah_perjalanan_dinas.findFirst).mock.calls[0][0] as any;
    expect(call.where.tanggalMulai.lt).toEqual(new Date(Date.UTC(2026, 11, 19, 17, 0, 0, 0)));
    expect(call.where.tanggalSelesai.gte).toEqual(new Date(Date.UTC(2026, 11, 18, 17, 0, 0, 0)));
    // SELESAI (18 Des 00:00 UTC) < 18 Des 17:00 UTC → di luar rentang
    expect(res.terlibat).toBe(false);
    expect(res.perintah).toBeNull();
  });

  it('pukul 00:30 WIB hari pertama (14 Des) → masih terdeteksi (bukan UTC-day lama)', async () => {
    // 00:30 WIB 14 Des = 13 Des 17:30 UTC (kalender UTC masih 13 Des!).
    // Batas Jakarta harus tetap memetakan ke hari 14 Des, bukan 13 Des.
    simulateDb();
    const refTengahMalamWIB = new Date(Date.UTC(2026, 11, 13, 17, 30, 0, 0)); // 14 Des 00:30 WIB

    const res = await isPesertaPerintahPerjalananAktif(E1_ID, refTengahMalamWIB);

    const call = vi.mocked(perintah_perjalanan_dinas.findFirst).mock.calls[0][0] as any;
    // Sama dengan hari pertama: 00:00 WIB 14 Des = 13 Des 17:00 UTC
    expect(call.where.tanggalMulai.lt).toEqual(new Date(Date.UTC(2026, 11, 14, 17, 0, 0, 0)));
    expect(call.where.tanggalSelesai.gte).toEqual(new Date(Date.UTC(2026, 11, 13, 17, 0, 0, 0)));
    expect(res.terlibat).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Helper untuk /api/me/holiday-today
// ─────────────────────────────────────────────────────────────────────────────

describe('getPerintahPerjalananDinasAktif', () => {
  it('mengembalikan perintah aktif milik karyawan pada hari acuan (bentuk field approvedTravels)', async () => {
    const rows = [
      { id: PERINTAH_ID, tujuan: 'Bekasi', tanggalMulai: MULAI, tanggalSelesai: SELESAI },
    ];
    perintah_perjalanan_dinas.findMany.mockResolvedValue(rows);

    const res = await getPerintahPerjalananDinasAktif(E1_ID, NOW_JKT);

    expect(res).toEqual(rows);
    const call = vi.mocked(perintah_perjalanan_dinas.findMany).mock.calls[0][0] as any;
    expect(call).toMatchObject({
      where: { status: 'aktif', deletedAt: null, peserta: { some: { employeeId: E1_ID } } },
    });
    // Batas rumus tumpang-tindih: hari acuan 12 Des 09:00 WIB →
    // 00:00 WIB 12 Des = 11 Des 17:00 UTC; akhir (eksklusif) = 12 Des 17:00 UTC
    expect(call.where.tanggalMulai).toEqual({ lt: new Date(Date.UTC(2026, 11, 12, 17, 0, 0, 0)) });
    expect(call.where.tanggalSelesai).toEqual({ gte: new Date(Date.UTC(2026, 11, 11, 17, 0, 0, 0)) });
  });

  it('hari pertama rentang (14 Des) → filter peserta + rentang memakai batas Jakarta', async () => {
    perintah_perjalanan_dinas.findMany.mockResolvedValue([]);

    await getPerintahPerjalananDinasAktif(E2_ID, new Date(Date.UTC(2026, 11, 14, 2, 0, 0, 0))); // 14 Des 09:00 WIB

    const call = vi.mocked(perintah_perjalanan_dinas.findMany).mock.calls[0][0] as any;
    expect(call.where.peserta).toEqual({ some: { employeeId: E2_ID } });
    expect(call.where.tanggalMulai).toEqual({ lt: new Date(Date.UTC(2026, 11, 14, 17, 0, 0, 0)) });
    expect(call.where.tanggalSelesai).toEqual({ gte: new Date(Date.UTC(2026, 11, 13, 17, 0, 0, 0)) });
  });
});
