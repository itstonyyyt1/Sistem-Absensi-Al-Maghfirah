/**
 * Suite koreksi absensi admin (P1–P4 + S2–S4).
 *
 * Cakupan:
 *  - P1: tanggal tanpa baris absen → baris `attendances` baru dibuat saat
 *        koreksi admin diterapkan; hari libur rutin ditolak dengan
 *        `AttendanceCorrectionError` (statusCode 409) yang menyertakan
 *        daftar tanggal yang memang punya data.
 *  - P2/S1: `koreksi_pulang_lembur` menulis `jamPulangLembur` dan hanya
 *        menulis `jamPulang` reguler bila koreksi mengisinya; `jamPulang`
 *        yang sudah ada di absensi tidak ditimpa (keputusan D-4).
 *  - S4: status re-eksistensi memakai jamMasuk + toleransiTerlambat
 *        (batas 08:00+15m: 08:15 hadir, 08:16 terlambat), dan
 *        `keterangan` tidak ditimpa saat status hadir.
 *  - S3: guard atomik `updateMany` — koreksi yang sudah tidak pending
 *        (approve kedua kali) ditolak; rejection mengisi
 *        `alasanPenolakan` dan `approvedById` tetap null.
 *
 * Clock dibekukan per-test (vi.useFakeTimers + vi.setSystemTime), DB
 * di-mock hoisted (`@/lib/db`), fungsi yang diuji di-import dinamis di
 * beforeAll — mengikuti pola `attendance-lembur.test.ts`.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Hoisted DB mock (vi.mock di-hoist ke puncak file oleh Vitest)
// ─────────────────────────────────────────────────────────────────────────────
const attendances = {
  findFirst:  vi.fn(),
  findUnique:  vi.fn(),
  update:      vi.fn(),
  updateMany:  vi.fn(),
  create:      vi.fn(),
  findMany:    vi.fn(),
  count:       vi.fn(),
  delete:      vi.fn(),
};
const employeesMock = {
  findUnique: vi.fn(),
};
const work_schedules = {
  findFirst: vi.fn(),
};
const attendance_corrections = {
  create:     vi.fn(),
  findUnique: vi.fn(),
  findFirst:  vi.fn(),
  update:     vi.fn(),
  updateMany: vi.fn(),
  findMany:   vi.fn(),
  count:      vi.fn(),
};
const quiz_submissions = {
  count: vi.fn(),
};
const admin_activity_logs = {
  create: vi.fn(),
};
const holidaysMock = {
  findMany:   vi.fn(),
  findFirst:  vi.fn(),
};

const dbMock: Record<string, any> = {
  attendances,
  employees: employeesMock,
  work_schedules,
  attendance_corrections,
  quiz_submissions,
  admin_activity_logs,
  holidays: holidaysMock,
  $transaction: vi.fn(),
};
dbMock.$transaction.mockImplementation((fn: (tx: any) => Promise<any>) =>
  fn(dbMock),
);

vi.mock('@/lib/db', () => ({
  getDb: vi.fn(() => dbMock),
}));

// ─────────────────────────────────────────────────────────────────────────────
// Referensi fungsi (diisi di beforeAll)
// ─────────────────────────────────────────────────────────────────────────────
let createAdminAttendanceCorrection:
  typeof import('./attendance-correction.service').createAdminAttendanceCorrection;
let updateAttendanceCorrectionStatus:
  typeof import('./attendance-correction.service').updateAttendanceCorrectionStatus;
let cancelAttendanceCorrection:
  typeof import('./attendance-correction.service').cancelAttendanceCorrection;
let ensureAttendanceForCorrection:
  typeof import('./attendance-correction.service').ensureAttendanceForCorrection;
let getAttendanceCorrections:
  typeof import('./attendance-correction.service').getAttendanceCorrections;

// ─────────────────────────────────────────────────────────────────────────────
// Konstanta & fixture
// ─────────────────────────────────────────────────────────────────────────────
const EMPLOYEE_ID = 'emp-0001';
const ADMIN_ID = 'admin-0001';
const CORRECTION_ID = 'corr-1';
const ATTENDANCE_ID = 'att-1';

/**
 * Jadwal global default (alur getWorkScheduleByEmployeeId →
 * work_schedules.findFirst): jamMasuk 08:00, toleransi 15 menit
 * → batas terlambat 08:15 WIB.
 */
const DEFAULT_SCHEDULE = {
  id: 'ws-global',
  namaJadwal: 'Jadwal Kerja Global',
  jamMasuk: '08:00',
  jamPulang: '17:00',
  toleransiTerlambat: 15,
  hariKerja: 'Senin - Jumat',
  isDefault: true,
  employeeId: null,
  deletedAt: null,
  employees: null,
};

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
/** 00:00 WIB tanggal D = 17:00 UTC tanggal D-1 (konvensi penyimpanan). */
const MONDAY_DEC_7_2026 = new Date(Date.UTC(2026, 11, 6, 17, 0, 0, 0)); // Sen 7 Des 2026
const SAT_APR_4_2026 = new Date(Date.UTC(2026, 3, 3, 17, 0, 0, 0));   // Sab 4 Apr 2026

/**
 * Jam HH:MM WIB pada hari yang basisnya `baseTanggal` (00:00 WIB) →
 * instans UTC. 08:15 WIB 7 Des = 7 Des 01:15 UTC = basis + 495 menit.
 */
function wibInstant(baseTanggal: Date, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(baseTanggal.getTime() + (h * 60 + m) * 60000);
}

function resetMocks() {
  vi.clearAllMocks();
  // Lookup jadwal: semua findFirst work_schedules (special ATAU default)
  // mengembalikan jadwal global — service hanya membaca jamMasuk/toleransi.
  work_schedules.findFirst.mockResolvedValue(DEFAULT_SCHEDULE);
  // employees.findUnique dipakai getEmployeeById (koreksi) dan lookup admin
  // (updateStatus) dengan bentuk `where` berbeda.
  employeesMock.findUnique.mockImplementation(({ where }: any) =>
    Promise.resolve(
      where.id === ADMIN_ID
        ? { id: ADMIN_ID, name: 'Admin Test', nip: 'ADM-01', role: 'admin' }
        : { id: EMPLOYEE_ID, name: 'Karyawan Test', nip: 'EMP-01', role: 'karyawan' },
    ),
  );
  holidaysMock.findMany.mockResolvedValue([]); // tidak ada libur rutin default
  holidaysMock.findFirst.mockResolvedValue(null); // tidak ada libur spesifik default
  attendances.count.mockResolvedValue(0);
  attendances.findMany.mockResolvedValue([]);
  attendances.findUnique.mockResolvedValue(null);
  attendances.update.mockImplementation(({ data }: any) =>
    Promise.resolve({ ...data }),
  );
  attendance_corrections.findUnique.mockResolvedValue(null);
  attendance_corrections.findFirst.mockResolvedValue(null);
  attendance_corrections.updateMany.mockResolvedValue({ count: 1 });
  attendance_corrections.update.mockImplementation(({ data }: any) =>
    Promise.resolve({ id: CORRECTION_ID, ...data }),
  );
  quiz_submissions.count.mockResolvedValue(0);
  admin_activity_logs.create.mockImplementation(({ data }: any) =>
    Promise.resolve({ id: 'log-1', ...data }),
  );
  attendances.delete.mockResolvedValue({});
}

/** Baris `attendances` baru yang dibuat P1 (status awal hadir, tanpa jam). */
function newAttendanceRow(tanggal: Date, seedKeterangan: string | null = null): Record<string, unknown> {
  return {
    id: 'att-new',
    employeeId: EMPLOYEE_ID,
    tanggal,
    jamMasuk: null,
    jamPulang: null,
    jamMasukLembur: null,
    jamPulangLembur: null,
    status: 'hadir',
    keterangan: seedKeterangan,
    dikoreksi: false,
  };
}

function freezeClockForDec() {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(Date.UTC(2026, 11, 7, 10, 0, 0, 0)));
}

/** Input standar koreksi admin (di-merge dengan extra). */
function makeInput(extra: Record<string, unknown>) {
  return {
    adminId: ADMIN_ID,
    employeeId: EMPLOYEE_ID,
    tanggal: MONDAY_DEC_7_2026,
    ...extra,
  } as any;
}

// ─────────────────────────────────────────────────────────────────────────────
// Setup
// ─────────────────────────────────────────────────────────────────────────────
beforeAll(async () => {
  const corr = await import('./attendance-correction.service');
  createAdminAttendanceCorrection = corr.createAdminAttendanceCorrection;
  updateAttendanceCorrectionStatus = corr.updateAttendanceCorrectionStatus;
  cancelAttendanceCorrection = corr.cancelAttendanceCorrection;
  ensureAttendanceForCorrection = corr.ensureAttendanceForCorrection;
  getAttendanceCorrections = corr.getAttendanceCorrections;
});

beforeEach(() => resetMocks());
afterEach(() => vi.useRealTimers());

// ═══════════════════════════════════════════════════════════════════════════
// P1: ensureAttendanceForCorrection
// ═══════════════════════════════════════════════════════════════════════════
describe('P1: ensureAttendanceForCorrection', () => {
  test('tanggal tanpa data (bukan libur rutin) → buat baris baru hadir', async () => {
    attendances.findFirst.mockResolvedValue(null);
    attendances.create.mockImplementation(({ data }: any) =>
      Promise.resolve({ id: 'att-new', ...data }),
    );

    const result = await ensureAttendanceForCorrection(EMPLOYEE_ID, MONDAY_DEC_7_2026);

    expect(attendances.create).toHaveBeenCalledTimes(1);
    const createData = attendances.create.mock.calls[0][0].data;
    expect(createData.employeeId).toBe(EMPLOYEE_ID);
    // 00:00 WIB 7 Des 2026 (konvensi 17:00 UTC 6 Des).
    expect(createData.tanggal).toEqual(MONDAY_DEC_7_2026);
    expect(createData.status).toBe('hadir');
    expect(createData.dikoreksi).toBe(true);
    expect(result).toEqual({ id: 'att-new', tanggal: MONDAY_DEC_7_2026, dibuatBaru: true });
  });

  test('libur rutin → tolak 409 + daftar tanggal yang punya data', async () => {
    attendances.findFirst.mockResolvedValue(null);
    holidaysMock.findMany.mockResolvedValue([
      { id: 'hol-rutin-1', jenis: 'rutin', namaHari: JSON.stringify(['Sabtu']), deletedAt: null },
    ]);
    // Tanggal yang punya data (untuk availableDates).
    attendances.findMany.mockResolvedValue([
      { id: 'a1', tanggal: new Date(Date.UTC(2026, 3, 1, 17, 0, 0, 0)) }, // 2 Apr 2026 WIB
      { id: 'a2', tanggal: new Date(Date.UTC(2026, 3, 2, 17, 0, 0, 0)) }, // 3 Apr 2026 WIB
    ]);
    attendances.count.mockResolvedValue(2);

    await expect(ensureAttendanceForCorrection(EMPLOYEE_ID, SAT_APR_4_2026)).rejects.toMatchObject({
      name: 'AttendanceCorrectionError',
      statusCode: 409,
      message: expect.stringContaining('hari libur rutin (Sabtu)'),
      availableDates: ['2026-04-02', '2026-04-03'],
    });
    expect(attendances.create).not.toHaveBeenCalled();
  });

  test('libur spesifik (jenis non-rutin) yang mencakup tanggal → tolak 409 + daftar tanggal', async () => {
    attendances.findFirst.mockResolvedValue(null);
    // isHoliday → db.holidays.findFirst: satu hari libur spesifik (khusus) yang
    // mencakup hari WIB 7 Des 2026 (rentang tengah-malam UTC 7–8 Des).
    holidaysMock.findFirst.mockResolvedValue({
      id: 'hol-1',
      nama: 'Hari Jadi Yayasan',
      jenis: 'khusus',
      deletedAt: null,
    });
    // Tanggal yang punya data (untuk availableDates).
    attendances.findMany.mockResolvedValue([
      { id: 'a1', tanggal: new Date(Date.UTC(2026, 11, 9, 17, 0, 0, 0)) }, // 10 Des 2026 WIB
    ]);
    attendances.count.mockResolvedValue(1);

    await expect(ensureAttendanceForCorrection(EMPLOYEE_ID, MONDAY_DEC_7_2026)).rejects.toMatchObject({
      name: 'AttendanceCorrectionError',
      statusCode: 409,
      message: expect.stringContaining('Hari Jadi Yayasan'),
      availableDates: ['2026-12-10'],
    });
    // Tidak ada baris absen yang dibuat pada hari libur spesifik.
    expect(attendances.create).not.toHaveBeenCalled();
  });

  test('libur spesifik TIDAK mencakup tanggal terpilih → baris tetap dibuat', async () => {
    attendances.findFirst.mockResolvedValue(null);
    attendances.create.mockImplementation(({ data }: any) =>
      Promise.resolve({ id: 'att-new', ...data }),
    );
    // Libur spesifik yang berakhir sebelum hari WIB 7 Des → tidak match.
    holidaysMock.findFirst.mockResolvedValue(null);

    const result = await ensureAttendanceForCorrection(EMPLOYEE_ID, MONDAY_DEC_7_2026);

    expect(attendances.create).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ id: 'att-new', tanggal: MONDAY_DEC_7_2026, dibuatBaru: true });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// createAdminAttendanceCorrection (P1 + P2/S1 + S2 + S4)
// ═══════════════════════════════════════════════════════════════════════════
describe('createAdminAttendanceCorrection (tanggal tanpa data → P1)', () => {
  /**
   * Seed alur penuh: baris absen tidak ada → dibuat; koreksi dibuat
   * (jam *Baru pseudo-epoch 1970) → diterapkan ke baris → approved.
   */
  function seedFlow(correctionExtra: Record<string, unknown>) {
    const row = newAttendanceRow(MONDAY_DEC_7_2026);
    attendances.findFirst.mockResolvedValue(null);
    attendances.create.mockImplementation(({ data }: any) =>
      Promise.resolve({ ...row, ...data }),
    );
    attendances.findUnique.mockResolvedValue(row);
    attendance_corrections.create.mockImplementation(({ data: d }: any) =>
      Promise.resolve({ id: CORRECTION_ID, ...d, status: 'pending' }),
    );
    // applyCorrectionTimesToAttendance: koreksi yang baru dibuat (jam *Baru
    // masih pseudo-epoch, sesuai apa yang dituliskan create).
    attendance_corrections.findUnique.mockResolvedValue({
      id: CORRECTION_ID,
      employeeId: EMPLOYEE_ID,
      attendanceId: 'att-new',
      tanggal: MONDAY_DEC_7_2026,
      jenisKoreksi: correctionExtra.jenisKoreksi ?? null,
      jamMasukBaru: correctionExtra.jamMasukBaru ?? null,
      jamPulangBaru: correctionExtra.jamPulangBaru ?? null,
      jamMasukLemburBaru: correctionExtra.jamMasukLemburBaru ?? null,
      jamPulangLemburBaru: correctionExtra.jamPulangLemburBaru ?? null,
      status: 'pending',
    });
    return row;
  }

  test('koreksi_masuk tepat di batas toleransi (08:15) → hadir, keterangan tidak ditimpa', async () => {
    freezeClockForDec();
    seedFlow({
      jenisKoreksi: 'koreksi_masuk',
      jamMasukBaru: new Date('1970-01-01T08:15:00.000Z'),
    });

    const result = await createAdminAttendanceCorrection(
      makeInput({ jenisKoreksi: 'koreksi_masuk', jamMasukBaru: '08:15' }),
    );

    // S2: attendanceId terisi dari baris yang dibuat P1.
    const createCall = attendance_corrections.create.mock.calls[0][0].data;
    expect(createCall.attendanceId).toBe('att-new');
    // Jam koreksi disimpan sebagai pseudo-epoch 1970 (konvensi lama).
    expect(createCall.jamMasukBaru).toEqual(new Date('1970-01-01T08:15:00.000Z'));

    // Apply: jamMasuk menjadi instans UTC yang menampilkan 08:15 WIB.
    expect(attendances.update).toHaveBeenCalledTimes(1);
    const updateData = attendances.update.mock.calls[0][0].data;
    expect(updateData.jamMasuk).toEqual(wibInstant(MONDAY_DEC_7_2026, '08:15'));
    // 08:15 = jamMasuk 08:00 + toleransi 15 → masih hadir (batas inklusif).
    expect(updateData.status).toBe('hadir');
    // S4: keterangan tidak ditimpa saat hadir.
    expect(updateData).not.toHaveProperty('keterangan');
    expect(updateData.dikoreksi).toBe(true);

    // Koreksi langsung diterapkan & approved admin.
    expect(result.status).toBe('approved');
    expect(result.approvedById).toBe(ADMIN_ID);
  });

  test('koreksi_masuk melampaui toleransi (08:16) → terlambat + keterangan', async () => {
    freezeClockForDec();
    seedFlow({
      jenisKoreksi: 'koreksi_masuk',
      jamMasukBaru: new Date('1970-01-01T08:16:00.000Z'),
    });

    await createAdminAttendanceCorrection(
      makeInput({ jenisKoreksi: 'koreksi_masuk', jamMasukBaru: '08:16' }),
    );

    const updateData = attendances.update.mock.calls[0][0].data;
    expect(updateData.status).toBe('terlambat');
    expect(updateData.keterangan).toBe('Terlambat');
  });

  test('koreksi_pulang (jamMasuk sudah ada) → hanya jamPulang, status dasar tidak disentuh', async () => {
    freezeClockForDec();
    seedFlow({
      jenisKoreksi: 'koreksi_pulang',
      jamPulangBaru: new Date('1970-01-01T17:00:00.000Z'),
    });
    // Aturan baru: koreksi_pulang ditolak bila jamMasuk belum ada — baris
    // harus sudah punya jamMasuk.
    attendances.findFirst.mockResolvedValue({
      jamMasuk: wibInstant(MONDAY_DEC_7_2026, '08:15'),
    });

    await createAdminAttendanceCorrection(
      makeInput({ jenisKoreksi: 'koreksi_pulang', jamPulangBaru: '17:00' }),
    );

    const updateData = attendances.update.mock.calls[0][0].data;
    expect(updateData.jamPulang).toEqual(wibInstant(MONDAY_DEC_7_2026, '17:00'));
    expect(updateData).not.toHaveProperty('jamMasuk');
    expect(updateData).not.toHaveProperty('status');
    expect(updateData.dikoreksi).toBe(true);
  });

  test('koreksi_pulang_lembur → jamPulang reguler + jamPulangLembur, status dasar tetap (D-4)', async () => {
    freezeClockForDec();
    seedFlow({
      jenisKoreksi: 'koreksi_pulang_lembur',
      jamPulangBaru: new Date('1970-01-01T17:00:00.000Z'),
      jamPulangLemburBaru: new Date('1970-01-01T19:30:00.000Z'),
    });
    // Aturan baru: koreksi_pulang_lembur ditolak bila jamMasuk belum ada.
    attendances.findFirst.mockResolvedValue({
      jamMasuk: wibInstant(MONDAY_DEC_7_2026, '08:15'),
    });

    await createAdminAttendanceCorrection(
      makeInput({
        jenisKoreksi: 'koreksi_pulang_lembur',
        jamPulangBaru: '17:00',
        jamPulangLemburBaru: '19:30',
      }),
    );

    const updateData = attendances.update.mock.calls[0][0].data;
    // P2/S1: jamPulang reguler ikut tertulis.
    expect(updateData.jamPulang).toEqual(wibInstant(MONDAY_DEC_7_2026, '17:00'));
    expect(updateData.jamPulangLembur).toEqual(wibInstant(MONDAY_DEC_7_2026, '19:30'));
    // D-4: koreksi lembur tidak mengubah status dasar.
    expect(updateData).not.toHaveProperty('status');
    expect(updateData).not.toHaveProperty('keterangan');
    expect(updateData.dikoreksi).toBe(true);
  });

  test('rollback: attendances.update gagal di transaksi → create ditolak, koreksi tidak ditandai approved', async () => {
    freezeClockForDec();
    seedFlow({
      jenisKoreksi: 'koreksi_masuk',
      jamMasukBaru: new Date('1970-01-01T08:15:00.000Z'),
    });
    // Gagal saat apply koreksi ke baris (bukan P2002 → tidak memicu retry).
    attendances.update.mockRejectedValueOnce(new Error('DB: gagal update attendances'));

    await expect(
      createAdminAttendanceCorrection(
        makeInput({ jenisKoreksi: 'koreksi_masuk', jamMasukBaru: '08:15' }),
      ),
    ).rejects.toThrow('DB: gagal update attendances');

    // Koreksi sempat dibuat, tetapi penanda approved (update setelah apply)
    // tidak pernah dijalankan karena transaksi dibatalkan.
    expect(attendance_corrections.create).toHaveBeenCalledTimes(1);
    expect(attendance_corrections.update).not.toHaveBeenCalled();
  });

  test('snapshot pembatalan tersimpan: dataSebelum (marker barisDibuatOlehKoreksi: true) + dataSesudah', async () => {
    freezeClockForDec();
    seedFlow({
      jenisKoreksi: 'koreksi_masuk',
      jamMasukBaru: new Date('1970-01-01T08:15:00.000Z'),
    });

    await createAdminAttendanceCorrection(
      makeInput({ jenisKoreksi: 'koreksi_masuk', jamMasukBaru: '08:15' }),
    );

    // Penulisan terakhir (update setelah apply) menyimpan snapshot:
    // dataSebelum = nilai absen sebelum koreksi + marker bahwa barisnya
    // dibuat oleh koreksi ini; dataSesudah = nilai setelah apply.
    const updateData = attendance_corrections.update.mock.calls[0][0].data;
    expect(updateData.dataSebelum).toMatchObject({
      jamMasuk: null,
      status: 'hadir',
      dikoreksi: false,
      barisDibuatOlehKoreksi: true,
    });
    expect(updateData.dataSesudah).toMatchObject({
      jamMasuk: wibInstant(MONDAY_DEC_7_2026, '08:15').toISOString(),
      status: 'hadir',
      dikoreksi: true,
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Aturan validasi waktu koreksi (service) — penolakan SEBELUM menulis apa pun
// ═══════════════════════════════════════════════════════════════════════════
describe('Aturan validasi waktu koreksi (admin)', () => {
  function seedFlowWithJamMasuk(correctionExtra: Record<string, unknown>) {
    const row = newAttendanceRow(MONDAY_DEC_7_2026);
    attendances.findFirst.mockResolvedValue({ ...row, jamMasuk: wibInstant(MONDAY_DEC_7_2026, '08:15') });
    attendances.create.mockImplementation(({ data }: any) =>
      Promise.resolve({ ...row, ...data }),
    );
    attendances.findUnique.mockResolvedValue(row);
    attendance_corrections.create.mockImplementation(({ data: d }: any) =>
      Promise.resolve({ id: CORRECTION_ID, ...d, status: 'pending' }),
    );
    attendance_corrections.findUnique.mockResolvedValue({
      id: CORRECTION_ID,
      employeeId: EMPLOYEE_ID,
      attendanceId: 'att-new',
      tanggal: MONDAY_DEC_7_2026,
      jenisKoreksi: correctionExtra.jenisKoreksi ?? null,
      jamMasukBaru: correctionExtra.jamMasukBaru ?? null,
      jamPulangBaru: correctionExtra.jamPulangBaru ?? null,
      jamMasukLemburBaru: correctionExtra.jamMasukLemburBaru ?? null,
      jamPulangLemburBaru: correctionExtra.jamPulangLemburBaru ?? null,
      status: 'pending',
    });
    return row;
  }

  test('tanggal masa depan (zona WIB; hari ini dibekukan ke 7 Des 2026) → ditolak, tanpa baris baru', async () => {
    freezeClockForDec();
    seedFlowWithJamMasuk({
      jenisKoreksi: 'koreksi_masuk',
      jamMasukBaru: new Date('1970-01-01T08:15:00.000Z'),
    });

    await expect(
      createAdminAttendanceCorrection(
        makeInput({
          jenisKoreksi: 'koreksi_masuk',
          jamMasukBaru: '08:15',
          // 00:00 WIB 8 Des 2026 = sehari setelah "hari ini" WIB.
          tanggal: new Date(Date.UTC(2026, 11, 7, 17, 0, 0, 0)),
        }),
      ),
    ).rejects.toThrow('Tanggal tidak boleh berada di masa depan.');
    expect(attendances.create).not.toHaveBeenCalled();
    expect(attendance_corrections.create).not.toHaveBeenCalled();
  });

  test('koreksi_pulang tanpa jamMasuk → ditolak sebelum P1 (tidak meninggalkan baris baru)', async () => {
    freezeClockForDec();
    seedFlowWithJamMasuk({
      jenisKoreksi: 'koreksi_pulang',
      jamPulangBaru: new Date('1970-01-01T17:00:00.000Z'),
    });
    attendances.findFirst.mockResolvedValue(null);

    await expect(
      createAdminAttendanceCorrection(
        makeInput({ jenisKoreksi: 'koreksi_pulang', jamPulangBaru: '17:00' }),
      ),
    ).rejects.toThrow('Jam masuk belum ada. Gunakan Koreksi Absen Keduanya.');
    expect(attendances.create).not.toHaveBeenCalled();
    expect(attendance_corrections.create).not.toHaveBeenCalled();
  });

  test('koreksi_pulang_lembur tanpa jamMasuk → ditolak sebelum P1', async () => {
    freezeClockForDec();
    seedFlowWithJamMasuk({
      jenisKoreksi: 'koreksi_pulang_lembur',
      jamPulangBaru: new Date('1970-01-01T17:00:00.000Z'),
      jamPulangLemburBaru: new Date('1970-01-01T19:30:00.000Z'),
    });
    attendances.findFirst.mockResolvedValue(null);

    await expect(
      createAdminAttendanceCorrection(
        makeInput({
          jenisKoreksi: 'koreksi_pulang_lembur',
          jamPulangBaru: '17:00',
          jamPulangLemburBaru: '19:30',
        }),
      ),
    ).rejects.toThrow('Jam masuk belum ada. Gunakan Koreksi Absen Keduanya.');
    expect(attendances.create).not.toHaveBeenCalled();
    expect(attendance_corrections.create).not.toHaveBeenCalled();
  });

  test('jam pulang ≤ jam masuk (koreksi_keduanya) → ditolak', async () => {
    freezeClockForDec();
    seedFlowWithJamMasuk({
      jenisKoreksi: 'koreksi_keduanya',
      jamMasukBaru: new Date('1970-01-01T09:00:00.000Z'),
      jamPulangBaru: new Date('1970-01-01T08:30:00.000Z'),
    });

    await expect(
      createAdminAttendanceCorrection(
        makeInput({
          jenisKoreksi: 'koreksi_keduanya',
          jamMasukBaru: '09:00',
          jamPulangBaru: '08:30',
        }),
      ),
    ).rejects.toThrow('Jam pulang harus setelah jam masuk.');
    expect(attendance_corrections.create).not.toHaveBeenCalled();
  });

  test('jam pulang lembur ≤ jam pulang → ditolak', async () => {
    freezeClockForDec();
    seedFlowWithJamMasuk({
      jenisKoreksi: 'koreksi_pulang_lembur',
      jamPulangBaru: new Date('1970-01-01T19:30:00.000Z'),
      jamPulangLemburBaru: new Date('1970-01-01T19:00:00.000Z'),
    });

    await expect(
      createAdminAttendanceCorrection(
        makeInput({
          jenisKoreksi: 'koreksi_pulang_lembur',
          jamPulangBaru: '19:30',
          jamPulangLemburBaru: '19:00',
        }),
      ),
    ).rejects.toThrow('Jam pulang lembur harus setelah jam pulang.');
    expect(attendance_corrections.create).not.toHaveBeenCalled();
  });

  test('jam pulang lembur 20:01 → ditolak; tepat 20:00 masih boleh', async () => {
    freezeClockForDec();
    seedFlowWithJamMasuk({
      jenisKoreksi: 'koreksi_pulang_lembur',
      jamPulangBaru: new Date('1970-01-01T17:00:00.000Z'),
      jamPulangLemburBaru: new Date('1970-01-01T20:01:00.000Z'),
    });

    await expect(
      createAdminAttendanceCorrection(
        makeInput({
          jenisKoreksi: 'koreksi_pulang_lembur',
          jamPulangBaru: '17:00',
          jamPulangLemburBaru: '20:01',
        }),
      ),
    ).rejects.toThrow('Jam pulang lembur maksimal 20:00 WIB.');
    expect(attendance_corrections.create).not.toHaveBeenCalled();

    // Batas inklusif: 20:00 lulus.
    seedFlowWithJamMasuk({
      jenisKoreksi: 'koreksi_pulang_lembur',
      jamPulangBaru: new Date('1970-01-01T17:00:00.000Z'),
      jamPulangLemburBaru: new Date('1970-01-01T20:00:00.000Z'),
    });
    const ok = await createAdminAttendanceCorrection(
      makeInput({
        jenisKoreksi: 'koreksi_pulang_lembur',
        jamPulangBaru: '17:00',
        jamPulangLemburBaru: '20:00',
      }),
    );
    expect(ok.status).toBe('approved');
  });

  test('koreksi_pulang_lembur tanpa jamPulangBaru, absensi tanpa jamPulang → ditolak 400 (jamPulangBaru wajib)', async () => {
    freezeClockForDec();
    // findFirst: baris absen sudah ada (jamMasuk 08:15) tetapi jamPulang null.
    seedFlowWithJamMasuk({
      jenisKoreksi: 'koreksi_pulang_lembur',
      jamPulangLemburBaru: new Date('1970-01-01T19:30:00.000Z'),
    });

    await expect(
      createAdminAttendanceCorrection(
        makeInput({
          jenisKoreksi: 'koreksi_pulang_lembur',
          jamPulangLemburBaru: '19:30',
        }),
      ),
    ).rejects.toThrow('Jam pulang baru wajib diisi karena absensi belum memiliki jam pulang.');
    expect(attendances.create).not.toHaveBeenCalled();
    expect(attendance_corrections.create).not.toHaveBeenCalled();
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Aturan baru: koreksi_pulang_lembur — jamPulangBaru opsional; jamPulang
// yang sudah ada di absensi dipakai dan tidak ditimpa.
// ═══════════════════════════════════════════════════════════════════════════
describe('koreksi_pulang_lembur: jamPulangBaru opsional', () => {
  /** Baris absen yang sudah punya jamMasuk + jamPulang (nilai WIB bebas). */
  function seedFlowDenganJamPulang(jamPulangWib: string, correctionExtra: Record<string, unknown>) {
    const row = newAttendanceRow(MONDAY_DEC_7_2026);
    attendances.findFirst.mockResolvedValue({
      ...row,
      jamMasuk: wibInstant(MONDAY_DEC_7_2026, '08:15'),
      jamPulang: wibInstant(MONDAY_DEC_7_2026, jamPulangWib),
    });
    attendances.create.mockImplementation(({ data }: any) =>
      Promise.resolve({ ...row, ...data }),
    );
    attendances.findUnique.mockResolvedValue(row);
    attendance_corrections.create.mockImplementation(({ data: d }: any) =>
      Promise.resolve({ id: CORRECTION_ID, ...d, status: 'pending' }),
    );
    attendance_corrections.findUnique.mockResolvedValue({
      id: CORRECTION_ID,
      employeeId: EMPLOYEE_ID,
      attendanceId: 'att-new',
      tanggal: MONDAY_DEC_7_2026,
      jenisKoreksi: correctionExtra.jenisKoreksi ?? null,
      jamMasukBaru: correctionExtra.jamMasukBaru ?? null,
      jamPulangBaru: correctionExtra.jamPulangBaru ?? null,
      jamMasukLemburBaru: correctionExtra.jamMasukLemburBaru ?? null,
      jamPulangLemburBaru: correctionExtra.jamPulangLemburBaru ?? null,
      status: 'pending',
    });
    return row;
  }

  test('tanpa jamPulangBaru → jamPulang yang ada dipakai, tidak ditimpa, jamPulangLembur diterapkan', async () => {
    freezeClockForDec();
    seedFlowDenganJamPulang('17:00', {
      jenisKoreksi: 'koreksi_pulang_lembur',
      jamPulangLemburBaru: new Date('1970-01-01T19:30:00.000Z'),
    });

    const result = await createAdminAttendanceCorrection(
      makeInput({
        jenisKoreksi: 'koreksi_pulang_lembur',
        jamPulangLemburBaru: '19:30',
      }),
    );

    expect(result.status).toBe('approved');
    // Koreksi menyimpan jamPulangBaru null (opsional → tidak diisi).
    const createCall = attendance_corrections.create.mock.calls[0][0].data;
    expect(createCall.jamPulangBaru).toBeNull();
    expect(createCall.jamPulangLemburBaru).toEqual(new Date('1970-01-01T19:30:00.000Z'));
    // Apply: hanya jamPulangLembur yang ditulis; jamPulang yang ada
    // dipertahankan (tidak ada kunci jamPulang di data update).
    const updateData = attendances.update.mock.calls[0][0].data;
    expect(updateData.jamPulangLembur).toEqual(wibInstant(MONDAY_DEC_7_2026, '19:30'));
    expect(updateData).not.toHaveProperty('jamPulang');
    expect(updateData.dikoreksi).toBe(true);
  });

  test('lembur ≤ jamPulang yang sudah ada (tanpa jamPulangBaru) → ditolak', async () => {
    freezeClockForDec();
    seedFlowDenganJamPulang('19:30', {
      jenisKoreksi: 'koreksi_pulang_lembur',
      jamPulangLemburBaru: new Date('1970-01-01T19:00:00.000Z'),
    });

    await expect(
      createAdminAttendanceCorrection(
        makeInput({
          jenisKoreksi: 'koreksi_pulang_lembur',
          jamPulangLemburBaru: '19:00',
        }),
      ),
    ).rejects.toThrow('Jam pulang lembur harus setelah jam pulang.');
    expect(attendance_corrections.create).not.toHaveBeenCalled();
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// S3: updateAttendanceCorrectionStatus (guard atomik + rejection)
// ═══════════════════════════════════════════════════════════════════════════
describe('S3: updateAttendanceCorrectionStatus', () => {
  /**
   * Seed alur karyawan: koreksi pending dengan baris attendance (jamMasuk
   * belum ada) + jamMasukBaru 09:00.
   */
  function seedStatusFlow() {
    let currentStatus: string = 'pending';
    const att = {
      id: ATTENDANCE_ID,
      employeeId: EMPLOYEE_ID,
      tanggal: MONDAY_DEC_7_2026,
      jamMasuk: null,
      jamPulang: null,
      jamMasukLembur: null,
      jamPulangLembur: null,
      status: 'hadir',
      keterangan: null,
      dikoreksi: false,
    };
    attendance_corrections.findUnique.mockResolvedValue({
      id: CORRECTION_ID,
      employeeId: EMPLOYEE_ID,
      attendanceId: ATTENDANCE_ID,
      tanggal: MONDAY_DEC_7_2026,
      jenisKoreksi: 'koreksi_masuk',
      jamMasukBaru: new Date('1970-01-01T09:00:00.000Z'),
      jamPulangBaru: null,
      jamMasukLemburBaru: null,
      jamPulangLemburBaru: null,
      status: 'pending',
      attendances: att,
    });
    attendance_corrections.updateMany.mockImplementation(({ data }: any) => {
      currentStatus = data.status;
      return Promise.resolve({ count: 1 });
    });
    attendance_corrections.update.mockImplementation(({ data }: any) =>
      Promise.resolve({
        id: CORRECTION_ID,
        employeeId: EMPLOYEE_ID,
        attendanceId: ATTENDANCE_ID,
        status: currentStatus,
        ...data,
      }),
    );
    attendances.findUnique.mockResolvedValue(att);
    attendances.update.mockImplementation(({ data }: any) =>
      Promise.resolve({ ...att, ...data }),
    );
  }

  test('approve → jamMasuk diterapkan (status re-eksistensi); approve kedua kali → ditolak', async () => {
    freezeClockForDec();
    seedStatusFlow();

    const first = await updateAttendanceCorrectionStatus(CORRECTION_ID, ADMIN_ID, {
      status: 'approved',
      catatanAdmin: 'Disetujui',
    } as any);

    expect(first.status).toBe('approved');
    expect(first.approvedById).toBe(ADMIN_ID);
    // 09:00 WIB > 08:15 (jamMasuk 08:00 + toleransi 15) → terlambat.
    expect(attendances.update).toHaveBeenCalledTimes(1);
    const updateData = attendances.update.mock.calls[0][0].data;
    expect(updateData.jamMasuk).toEqual(wibInstant(MONDAY_DEC_7_2026, '09:00'));
    expect(updateData.status).toBe('terlambat');
    expect(updateData.keterangan).toBe('Terlambat');

    // Snapshot pembatalan tersimpan di baris koreksi (jalur approval):
    // dataSebelum (nilai absen sebelum koreksi) + dataSesudah (setelah).
    // Jalur approval tidak menambah marker barisDibuatOlehKoreksi.
    const corrUpdateData =
      attendance_corrections.update.mock.calls[0][0].data;
    expect(corrUpdateData.dataSebelum).toMatchObject({
      jamMasuk: null,
      status: 'hadir',
      dikoreksi: false,
    });
    expect(corrUpdateData.dataSesudah).toMatchObject({
      jamMasuk: wibInstant(MONDAY_DEC_7_2026, '09:00').toISOString(),
      status: 'terlambat',
      keterangan: 'Terlambat',
      dikoreksi: true,
    });

    // Guard atomik: baris sudah tidak pending → updateMany count=0.
    attendance_corrections.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      updateAttendanceCorrectionStatus(CORRECTION_ID, ADMIN_ID, {
        status: 'approved',
      } as any),
    ).rejects.toThrow('Permintaan koreksi sudah tidak dalam status pending');
    // Tidak ada apply kedua.
    expect(attendances.update).toHaveBeenCalledTimes(1);
  });

  test('rejection → alasanPenolakan terisi, approvedById/approvedAt null, attendance tidak disentuh', async () => {
    freezeClockForDec();
    seedStatusFlow();

    const result = await updateAttendanceCorrectionStatus(CORRECTION_ID, ADMIN_ID, {
      status: 'rejected',
      alasanPenolakan: 'Waktu tidak sesuai catatan',
      catatanAdmin: 'Ditolak',
    } as any);

    expect(result.status).toBe('rejected');
    expect(result.alasanPenolakan).toBe('Waktu tidak sesuai catatan');
    expect(result.approvedById).toBeNull();
    expect(result.approvedAt).toBeNull();
    expect(attendances.update).not.toHaveBeenCalled();
  });

  test('approve koreksi_pulang dengan jamMasuk belum ada → ditolak, status tetap pending, attendance tidak disentuh', async () => {
    freezeClockForDec();
    seedStatusFlow();
    attendance_corrections.findUnique.mockResolvedValue({
      id: CORRECTION_ID,
      employeeId: EMPLOYEE_ID,
      attendanceId: ATTENDANCE_ID,
      tanggal: MONDAY_DEC_7_2026,
      jenisKoreksi: 'koreksi_pulang',
      jamMasukBaru: null,
      jamPulangBaru: new Date('1970-01-01T17:00:00.000Z'),
      jamMasukLemburBaru: null,
      jamPulangLemburBaru: null,
      status: 'pending',
      attendances: {
        id: ATTENDANCE_ID,
        jamMasuk: null,
        jamPulang: null,
        jamMasukLembur: null,
        jamPulangLembur: null,
      },
    });

    await expect(
      updateAttendanceCorrectionStatus(CORRECTION_ID, ADMIN_ID, {
        status: 'approved',
      } as any),
    ).rejects.toThrow('Jam masuk belum ada. Gunakan Koreksi Absen Keduanya.');
    // Penolakan aturan waktu terjadi SEBELUM transisi: baris tetap pending.
    expect(attendance_corrections.updateMany).not.toHaveBeenCalled();
    expect(attendances.update).not.toHaveBeenCalled();
  });

  test('approve koreksi_pulang_lembur dengan lembur > 20:00 (tersimpan) → ditolak, status tetap pending', async () => {
    freezeClockForDec();
    seedStatusFlow();
    attendance_corrections.findUnique.mockResolvedValue({
      id: CORRECTION_ID,
      employeeId: EMPLOYEE_ID,
      attendanceId: ATTENDANCE_ID,
      tanggal: MONDAY_DEC_7_2026,
      jenisKoreksi: 'koreksi_pulang_lembur',
      jamMasukBaru: null,
      jamPulangBaru: new Date('1970-01-01T17:00:00.000Z'),
      jamMasukLemburBaru: null,
      jamPulangLemburBaru: new Date('1970-01-01T21:00:00.000Z'),
      status: 'pending',
      attendances: {
        id: ATTENDANCE_ID,
        jamMasuk: wibInstant(MONDAY_DEC_7_2026, '08:15'),
        jamPulang: null,
        jamMasukLembur: null,
        jamPulangLembur: null,
      },
    });

    await expect(
      updateAttendanceCorrectionStatus(CORRECTION_ID, ADMIN_ID, {
        status: 'approved',
      } as any),
    ).rejects.toThrow('Jam pulang lembur maksimal 20:00 WIB.');
    expect(attendance_corrections.updateMany).not.toHaveBeenCalled();
    expect(attendances.update).not.toHaveBeenCalled();
  });

  test('koreksi lembur jamPulangBaru null + absensi tanpa jamPulang → ditolak 400, status tetap pending', async () => {
    freezeClockForDec();
    seedStatusFlow();
    attendance_corrections.findUnique.mockResolvedValue({
      id: CORRECTION_ID,
      employeeId: EMPLOYEE_ID,
      attendanceId: ATTENDANCE_ID,
      tanggal: MONDAY_DEC_7_2026,
      jenisKoreksi: 'koreksi_pulang_lembur',
      jamMasukBaru: null,
      jamPulangBaru: null,
      jamMasukLemburBaru: null,
      jamPulangLemburBaru: new Date('1970-01-01T19:30:00.000Z'),
      status: 'pending',
      attendances: {
        id: ATTENDANCE_ID,
        jamMasuk: wibInstant(MONDAY_DEC_7_2026, '08:15'),
        jamPulang: null,
        jamMasukLembur: null,
        jamPulangLembur: null,
      },
    });

    await expect(
      updateAttendanceCorrectionStatus(CORRECTION_ID, ADMIN_ID, {
        status: 'approved',
      } as any),
    ).rejects.toThrow('Jam pulang baru wajib diisi karena absensi belum memiliki jam pulang.');
    expect(attendance_corrections.updateMany).not.toHaveBeenCalled();
    expect(attendances.update).not.toHaveBeenCalled();
  });

  test('koreksi lembur jamPulangBaru null + absensi sudah punya jamPulang → approved, jamPulang dipertahankan', async () => {
    freezeClockForDec();
    seedStatusFlow();
    attendance_corrections.findUnique.mockResolvedValue({
      id: CORRECTION_ID,
      employeeId: EMPLOYEE_ID,
      attendanceId: ATTENDANCE_ID,
      tanggal: MONDAY_DEC_7_2026,
      jenisKoreksi: 'koreksi_pulang_lembur',
      jamMasukBaru: null,
      jamPulangBaru: null,
      jamMasukLemburBaru: null,
      jamPulangLemburBaru: new Date('1970-01-01T19:30:00.000Z'),
      status: 'pending',
      attendances: {
        id: ATTENDANCE_ID,
        tanggal: MONDAY_DEC_7_2026,
        jamMasuk: wibInstant(MONDAY_DEC_7_2026, '08:15'),
        jamPulang: wibInstant(MONDAY_DEC_7_2026, '17:00'),
        jamMasukLembur: null,
        jamPulangLembur: null,
      },
    });

    const result = await updateAttendanceCorrectionStatus(CORRECTION_ID, ADMIN_ID, {
      status: 'approved',
    } as any);

    expect(result.status).toBe('approved');
    expect(attendances.update).toHaveBeenCalledTimes(1);
    const updateData = attendances.update.mock.calls[0][0].data;
    expect(updateData.jamPulangLembur).toEqual(wibInstant(MONDAY_DEC_7_2026, '19:30'));
    // jamPulang reguler tidak ditimpa (tidak ada kuncinya di data update).
    expect(updateData).not.toHaveProperty('jamPulang');
  });

  test('rollback: attendances.update gagal di transaksi → approve ditolak, koreksi tetap pending', async () => {
    freezeClockForDec();
    seedStatusFlow();
    attendances.update.mockRejectedValueOnce(new Error('DB: gagal update attendances'));

    await expect(
      updateAttendanceCorrectionStatus(CORRECTION_ID, ADMIN_ID, {
        status: 'approved',
      } as any),
    ).rejects.toThrow('DB: gagal update attendances');

    // Guard pending sempat dijalankan di dalam transaksi; tulis terakhir
    // (penetapan approved) tidak pernah mencapai karena transaksi gagal.
    expect(attendance_corrections.updateMany).toHaveBeenCalledTimes(1);
    expect(attendance_corrections.update).not.toHaveBeenCalled();
  });

  test("status 'dibatalkan' tidak bisa dikirim lewat endpoint [id]/status → ditolak", async () => {
    freezeClockForDec();
    seedStatusFlow();

    await expect(
      updateAttendanceCorrectionStatus(CORRECTION_ID, ADMIN_ID, {
        status: 'dibatalkan',
      } as any),
    ).rejects.toThrow(
      "Status 'dibatalkan' tidak dapat disetel lewat endpoint ini. " +
        'Gunakan endpoint pembatalan koreksi untuk membatalkan koreksi yang sudah disetujui.'
    );
    // Tidak ada transisi apa pun yang berjalan.
    expect(attendance_corrections.updateMany).not.toHaveBeenCalled();
    expect(attendances.update).not.toHaveBeenCalled();
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// CANCEL: pembatalan koreksi yang sudah approved (cancelAttendanceCorrection)
// ═══════════════════════════════════════════════════════════════════════════
describe('CANCEL: cancelAttendanceCorrection', () => {
  /**
   * Seed koreksi approved dengan snapshot.
   * - `correctionExtra`: patch baris koreksi (mis. status, createdAt,
   *   dataSebelum: null).
   * - `attendanceOverride`: patch baris absen live (default: sesuai
   *   dataSesudah → snapshotsEqual lolos).
   * - `dataSebelumExtra`: tambah field di snapshot dataSebelum
   *   (mis. marker barisDibuatOlehKoreksi: true).
   * dataSesudah = koreksi_masuk 08:15 (batas toleransi) → status hadir.
   */
  function seedCancelFlow(
    correctionExtra: Record<string, unknown> = {},
    attendanceOverride?: Record<string, unknown>,
    dataSebelumExtra?: Record<string, unknown>
  ) {
    const createdAt = new Date('2026-12-07T09:00:00.000Z');
    const dataSebelum: Record<string, unknown> = {
      jamMasuk: null,
      jamPulang: null,
      jamMasukLembur: null,
      jamPulangLembur: null,
      status: 'hadir',
      keterangan: null,
      dikoreksi: false,
      barisDibuatOlehKoreksi: false,
      ...dataSebelumExtra,
    };
    const dataSesudah: Record<string, unknown> = {
      jamMasuk: wibInstant(MONDAY_DEC_7_2026, '08:15').toISOString(),
      jamPulang: null,
      jamMasukLembur: null,
      jamPulangLembur: null,
      status: 'hadir',
      keterangan: null,
      dikoreksi: true,
    };
    attendance_corrections.findUnique.mockResolvedValue({
      id: CORRECTION_ID,
      employeeId: EMPLOYEE_ID,
      attendanceId: ATTENDANCE_ID,
      jenisKoreksi: 'koreksi_masuk',
      status: 'approved',
      createdAt,
      dataSebelum,
      dataSesudah,
      ...correctionExtra,
    });
    attendances.findUnique.mockResolvedValue({
      id: ATTENDANCE_ID,
      jamMasuk: wibInstant(MONDAY_DEC_7_2026, '08:15'),
      jamPulang: null,
      jamMasukLembur: null,
      jamPulangLembur: null,
      status: 'hadir',
      keterangan: null,
      dikoreksi: true,
      ...attendanceOverride,
    });
    return { dataSebelum, dataSesudah, createdAt };
  }

  test('sukses: restore dataSebelum, guard approved→dibatalkan, log admin_activity_logs', async () => {
    freezeClockForDec();
    const { dataSebelum } = seedCancelFlow();

    const result = await cancelAttendanceCorrection(CORRECTION_ID, ADMIN_ID, 'Koreksi salah hari');

    expect(result.status).toBe('dibatalkan');
    expect(result.id).toBe(CORRECTION_ID);
    expect(result.dibatalkanOlehId).toBe(ADMIN_ID);
    expect(result.alasanPembatalan).toBe('Koreksi salah hari');
    expect(result.dibatalkanPada).toEqual(new Date());

    // 7. Restore absensi ke dataSebelum (null tetap null; dikoreksi → false).
    const restoreCall = attendances.update.mock.calls[0][0];
    expect(restoreCall.where).toEqual({ id: ATTENDANCE_ID });
    expect(restoreCall.data).toMatchObject({
      jamMasuk: null,
      jamPulang: null,
      jamMasukLembur: null,
      jamPulangLembur: null,
      status: 'hadir',
      keterangan: null,
      dikoreksi: false,
    });

    // 8. Baris tidak dibuat koreksi → tidak ada null-kan / hapus baris.
    expect(attendances.delete).not.toHaveBeenCalled();
    const updateManyCalls = attendance_corrections.updateMany.mock.calls;
    expect(updateManyCalls).toHaveLength(1);
    const guardCall = updateManyCalls[0][0];
    // 9. Guard: status 'approved' → 'dibatalkan' + metadata pembatalan.
    expect(guardCall.where).toEqual({ id: CORRECTION_ID, status: 'approved' });
    expect(guardCall.data).toMatchObject({
      status: 'dibatalkan',
      dibatalkanOlehId: ADMIN_ID,
      alasanPembatalan: 'Koreksi salah hari',
    });
    expect(guardCall.data.dibatalkanPada).toEqual(new Date());

    // 10. Log di admin_activity_logs (dalam transaksi yang sama).
    const logCall = admin_activity_logs.create.mock.calls[0][0].data;
    expect(logCall).toMatchObject({
      adminId: ADMIN_ID,
      actionType: 'attendance_correction_cancellation',
      entityId: CORRECTION_ID,
      entityType: 'attendance_corrections',
      action: 'Koreksi absensi dibatalkan',
      reason: 'Koreksi salah hari',
    });
    const metadata = JSON.parse(logCall.metadata as string);
    expect(metadata.attendanceId).toBe(ATTENDANCE_ID);
    expect(metadata.barisDibuatOlehKoreksi).toBe(false);
    expect(metadata.dataSebelum).toEqual(dataSebelum);
  });

  test('koreksi tidak ditemukan → ditolak, tidak ada tulis apa pun', async () => {
    freezeClockForDec();
    attendance_corrections.findUnique.mockResolvedValue(null);

    await expect(
      cancelAttendanceCorrection('corr-tidak-ada', ADMIN_ID, 'Alasan'),
    ).rejects.toThrow('Permintaan koreksi tidak ditemukan');
    expect(attendances.update).not.toHaveBeenCalled();
    expect(admin_activity_logs.create).not.toHaveBeenCalled();
  });

  test('status bukan approved (mis. pending) → ditolak', async () => {
    freezeClockForDec();
    seedCancelFlow({ status: 'pending' });

    await expect(
      cancelAttendanceCorrection(CORRECTION_ID, ADMIN_ID, 'Alasan'),
    ).rejects.toThrow(
      'Koreksi hanya dapat dibatalkan bila statusnya "disetujui" (approved). Status saat ini: pending.'
    );
    expect(attendances.update).not.toHaveBeenCalled();
  });

  test('koreksi lama tanpa dataSebelum → ditolak dengan pesan jelas', async () => {
    freezeClockForDec();
    seedCancelFlow({ dataSebelum: null });

    await expect(
      cancelAttendanceCorrection(CORRECTION_ID, ADMIN_ID, 'Alasan'),
    ).rejects.toThrow(
      'Koreksi ini tidak memiliki data sebelum koreksi sehingga tidak dapat dibatalkan.'
    );
    expect(attendances.update).not.toHaveBeenCalled();
  });

  test('koreksi tidak terkait baris absensi (attendanceId null) → ditolak', async () => {
    freezeClockForDec();
    seedCancelFlow({ attendanceId: null });

    await expect(
      cancelAttendanceCorrection(CORRECTION_ID, ADMIN_ID, 'Alasan'),
    ).rejects.toThrow(
      'Koreksi ini tidak terkait baris absensi, sehingga tidak dapat dibatalkan.'
    );
    expect(attendances.update).not.toHaveBeenCalled();
  });

  test('ada koreksi approved yang lebih baru untuk absen sama → ditolak', async () => {
    freezeClockForDec();
    seedCancelFlow();
    attendance_corrections.findFirst.mockResolvedValue({ id: 'corr-baru' });

    await expect(
      cancelAttendanceCorrection(CORRECTION_ID, ADMIN_ID, 'Alasan'),
    ).rejects.toThrow(
      'Ada koreksi lain yang lebih baru dan sudah disetujui untuk data absensi yang sama.'
    );
    expect(attendances.update).not.toHaveBeenCalled();
  });

  test('nilai absensi saat ini berbeda dari dataSesudah → ditolak', async () => {
    freezeClockForDec();
    seedCancelFlow({}, { jamMasuk: wibInstant(MONDAY_DEC_7_2026, '10:00') });

    await expect(
      cancelAttendanceCorrection(CORRECTION_ID, ADMIN_ID, 'Alasan'),
    ).rejects.toThrow(
      'Data absensi saat ini tidak sama dengan data yang tercatat setelah koreksi diterapkan, sehingga koreksi tidak dapat dibatalkan.'
    );
    expect(attendances.update).not.toHaveBeenCalled();
  });

  test('baris dibuat koreksi + sudah ada quiz_submissions → ditolak', async () => {
    freezeClockForDec();
    seedCancelFlow(undefined, undefined, { barisDibuatOlehKoreksi: true });
    quiz_submissions.count.mockResolvedValue(2);

    await expect(
      cancelAttendanceCorrection(CORRECTION_ID, ADMIN_ID, 'Alasan'),
    ).rejects.toThrow('sudah memiliki jawaban kuis yang terikat');
    // Tolak sebelum menulis apa pun: tidak ada restore, tidak ada hapus.
    expect(attendances.update).not.toHaveBeenCalled();
    expect(attendances.delete).not.toHaveBeenCalled();
  });

  test('baris dibuat koreksi (tanpa quiz) → null-kan semua koreksi terkait, hapus baris, lalu guard', async () => {
    freezeClockForDec();
    seedCancelFlow(undefined, undefined, { barisDibuatOlehKoreksi: true });

    const result = await cancelAttendanceCorrection(CORRECTION_ID, ADMIN_ID, 'Alasan');
    expect(result.status).toBe('dibatalkan');

    // Urutan tulis: (1) restore, (2) null-kan attendanceId semua koreksi
    // terkait, (3) hapus baris, (4) guard status.
    const restoreCall = attendances.update.mock.calls[0][0];
    expect(restoreCall.where).toEqual({ id: ATTENDANCE_ID });

    const updateManyCalls = attendance_corrections.updateMany.mock.calls;
    expect(updateManyCalls).toHaveLength(2);
    expect(updateManyCalls[0][0]).toEqual({
      where: { attendanceId: ATTENDANCE_ID },
      data: { attendanceId: null },
    });
    expect(attendances.delete).toHaveBeenCalledTimes(1);
    expect(attendances.delete.mock.calls[0][0]).toEqual({ where: { id: ATTENDANCE_ID } });
    expect(updateManyCalls[1][0].where).toEqual({ id: CORRECTION_ID, status: 'approved' });

    // Guard log mencatat marker dibuatBaru.
    const metadata = JSON.parse(
      admin_activity_logs.create.mock.calls[0][0].data.metadata as string
    );
    expect(metadata.barisDibuatOlehKoreksi).toBe(true);
  });

  test('guard updateMany count=0 (sudah tidak approved) → ditolak', async () => {
    freezeClockForDec();
    seedCancelFlow();
    attendance_corrections.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      cancelAttendanceCorrection(CORRECTION_ID, ADMIN_ID, 'Alasan'),
    ).rejects.toThrow('Koreksi sudah tidak dalam status approved; pembatalan gagal');
    // Log tidak tercatat karena transaksi gagal.
    expect(admin_activity_logs.create).not.toHaveBeenCalled();
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// REGRESSION: Bug fix for stale "Tidak Hadir" keterangan on hadir status
// ═══════════════════════════════════════════════════════════════════════════
describe('Regression: stale keterangan "Tidak Hadir" cleared on koreksi_masuk → hadir', () => {
  /**
   * Seed helper for regression tests: returns a row with optional seeded keterangan.
   */
  function seedRegressionFlow(correctionExtra: Record<string, unknown>, seedKeterangan: string | null = null) {
    const row = newAttendanceRow(MONDAY_DEC_7_2026, seedKeterangan);
    attendances.findFirst.mockResolvedValue(null);
    attendances.create.mockImplementation(({ data }: any) =>
      Promise.resolve({ ...row, ...data }),
    );
    attendances.findUnique.mockResolvedValue(row);
    attendance_corrections.create.mockImplementation(({ data: d }: any) =>
      Promise.resolve({ id: CORRECTION_ID, ...d, status: 'pending' }),
    );
    attendance_corrections.findUnique.mockResolvedValue({
      id: CORRECTION_ID,
      employeeId: EMPLOYEE_ID,
      attendanceId: 'att-new',
      tanggal: MONDAY_DEC_7_2026,
      jenisKoreksi: correctionExtra.jenisKoreksi ?? null,
      jamMasukBaru: correctionExtra.jamMasukBaru ?? null,
      jamPulangBaru: correctionExtra.jamPulangBaru ?? null,
      jamMasukLemburBaru: correctionExtra.jamMasukLemburBaru ?? null,
      jamPulangLemburBaru: correctionExtra.jamPulangLemburBaru ?? null,
      status: 'pending',
    });
    return row;
  }

  test('(a) row seeded with keterangan "Tidak Hadir" + koreksi_masuk within tolerance → status hadir AND keterangan cleared to null', async () => {
    freezeClockForDec();
    seedRegressionFlow(
      {
        jenisKoreksi: 'koreksi_masuk',
        jamMasukBaru: new Date('1970-01-01T08:15:00.000Z'),
      },
      'Tidak Hadir'
    );

    await createAdminAttendanceCorrection(
      makeInput({ jenisKoreksi: 'koreksi_masuk', jamMasukBaru: '08:15' }),
    );

    const updateData = attendances.update.mock.calls[0][0].data;
    expect(updateData.status).toBe('hadir');
    // Stale marker cleared to null
    expect(updateData.keterangan).toBeNull();
    expect(updateData.dikoreksi).toBe(true);
  });

  test('(b) same seed + koreksi_masuk past tolerance → status terlambat, keterangan "Terlambat"', async () => {
    freezeClockForDec();
    seedRegressionFlow(
      {
        jenisKoreksi: 'koreksi_masuk',
        jamMasukBaru: new Date('1970-01-01T08:16:00.000Z'),
      },
      'Tidak Hadir'
    );

    await createAdminAttendanceCorrection(
      makeInput({ jenisKoreksi: 'koreksi_masuk', jamMasukBaru: '08:16' }),
    );

    const updateData = attendances.update.mock.calls[0][0].data;
    expect(updateData.status).toBe('terlambat');
    expect(updateData.keterangan).toBe('Terlambat');
  });

  test('(c) full two-correction sequence: koreksi_pulang first (row sudah punya jamMasuk; no status/keterangan), then koreksi_masuk on "Tidak Hadir" row → final update writes hadir and clears keterangan', async () => {
    freezeClockForDec();
    // First correction: koreksi_pulang — aturan baru: baris harus sudah
    // punya jamMasuk, jadi row di-seed via findFirst (bukan P1 create).
    const row = newAttendanceRow(MONDAY_DEC_7_2026, 'Tidak Hadir');
    attendances.findFirst.mockResolvedValue({
      ...row,
      jamMasuk: wibInstant(MONDAY_DEC_7_2026, '08:15'),
    });
    attendances.findUnique.mockResolvedValue(row);

    // koreksi_pulang correction
    attendance_corrections.create.mockImplementation(({ data: d }: any) =>
      Promise.resolve({ id: 'corr-pulang', ...d, status: 'pending' }),
    );
    attendance_corrections.findUnique.mockResolvedValue({
      id: 'corr-pulang',
      employeeId: EMPLOYEE_ID,
      attendanceId: 'att-new',
      tanggal: MONDAY_DEC_7_2026,
      jenisKoreksi: 'koreksi_pulang',
      jamMasukBaru: null,
      jamPulangBaru: new Date('1970-01-01T17:00:00.000Z'),
      jamMasukLemburBaru: null,
      jamPulangLemburBaru: null,
      status: 'pending',
    });

    await createAdminAttendanceCorrection(
      makeInput({ jenisKoreksi: 'koreksi_pulang', jamPulangBaru: '17:00' }),
    );

    // koreksi_pulang should NOT touch status or keterangan
    const firstUpdate = attendances.update.mock.calls[0][0].data;
    expect(firstUpdate.jamPulang).toEqual(wibInstant(MONDAY_DEC_7_2026, '17:00'));
    expect(firstUpdate).not.toHaveProperty('status');
    expect(firstUpdate).not.toHaveProperty('keterangan');
    expect(firstUpdate.dikoreksi).toBe(true);

    // Reset mocks for second correction (koreksi_masuk)
    attendances.findUnique.mockResolvedValue({
      ...row,
      jamPulang: wibInstant(MONDAY_DEC_7_2026, '17:00'),
      keterangan: 'Tidak Hadir', // stale keterangan still present
      dikoreksi: true,
    });
    attendance_corrections.create.mockImplementation(({ data: d }: any) =>
      Promise.resolve({ id: 'corr-masuk', ...d, status: 'pending' }),
    );
    attendance_corrections.findUnique.mockResolvedValue({
      id: 'corr-masuk',
      employeeId: EMPLOYEE_ID,
      attendanceId: 'att-new',
      tanggal: MONDAY_DEC_7_2026,
      jenisKoreksi: 'koreksi_masuk',
      jamMasukBaru: new Date('1970-01-01T08:15:00.000Z'),
      jamPulangBaru: null,
      jamMasukLemburBaru: null,
      jamPulangLemburBaru: null,
      status: 'pending',
    });

    await createAdminAttendanceCorrection(
      makeInput({ jenisKoreksi: 'koreksi_masuk', jamMasukBaru: '08:15' }),
    );

    // Second update: should write status=hadir AND clear keterangan
    const secondUpdate = attendances.update.mock.calls[1][0].data;
    expect(secondUpdate.jamMasuk).toEqual(wibInstant(MONDAY_DEC_7_2026, '08:15'));
    expect(secondUpdate.status).toBe('hadir');
    expect(secondUpdate.keterangan).toBeNull();
    expect(secondUpdate.dikoreksi).toBe(true);
  });

  test('(d) row with meaningful keterangan (e.g., "Izin - sakit") + koreksi_masuk hadir → keterangan NOT touched', async () => {
    freezeClockForDec();
    seedRegressionFlow(
      {
        jenisKoreksi: 'koreksi_masuk',
        jamMasukBaru: new Date('1970-01-01T08:15:00.000Z'),
      },
      'Izin - sakit demam'
    );

    await createAdminAttendanceCorrection(
      makeInput({ jenisKoreksi: 'koreksi_masuk', jamMasukBaru: '08:15' }),
    );

    const updateData = attendances.update.mock.calls[0][0].data;
    expect(updateData.status).toBe('hadir');
    // Meaningful keterangan preserved (no keterangan property in update = not overwritten)
    expect(updateData).not.toHaveProperty('keterangan');
    expect(updateData.dikoreksi).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// getAttendanceCorrections (server-side filtering: employeeId, tanggal)
// ═══════════════════════════════════════════════════════════════════════════
describe('getAttendanceCorrections - server-side filter', () => {
  const EMPLOYEE_ID = 'emp-0001';
  const OTHER_EMPLOYEE_ID = 'emp-0002';
  const CORRECTION_ID = 'corr-1';
  const MONDAY_DEC_7_2026 = new Date(Date.UTC(2026, 11, 6, 17, 0, 0, 0)); // Sen 7 Des 2026 WIB

  function makeMockData(count: number, employeeId?: string, tanggal?: Date) {
    return Array.from({ length: count }, (_, i) => ({
      id: `corr-${i + 1}`,
      employeeId: employeeId ?? EMPLOYEE_ID,
      tanggal: tanggal ?? MONDAY_DEC_7_2026,
      jenisKoreksi: 'koreksi_masuk',
      status: 'approved',
      deskripsi: `Koreksi ${i + 1}`,
      createdAt: new Date(),
      updatedAt: new Date(),
      attendances: {
        id: `att-${i + 1}`,
        employeeId: employeeId ?? EMPLOYEE_ID,
        tanggal: tanggal ?? MONDAY_DEC_7_2026,
        jamMasuk: new Date('1970-01-01T08:00:00Z'),
        jamPulang: new Date('1970-01-01T17:00:00Z'),
        status: 'hadir',
        dikoreksi: true,
      },
      employee: {
        id: employeeId ?? EMPLOYEE_ID,
        name: employeeId ? 'Budi' : 'Andi',
        nip: employeeId ? 'NIP001' : 'NIP002',
        jabatan: { kode: 'MAN', nama: 'Manager' },
      },
    }));
  }

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 7, 10, 0, 0, 0))); // 7 Des 2026 10:00 UTC
    resetMocks();
  });

  test('tanpa filter → mengembalikan semua data', async () => {
    const mockData = makeMockData(3);
    attendance_corrections.findMany.mockResolvedValue(mockData);
    attendance_corrections.count.mockResolvedValue(3);

    const result = await getAttendanceCorrections({ page: 1, limit: 10 });

    expect(attendance_corrections.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {},
      })
    );
    expect(attendance_corrections.count).toHaveBeenCalled();
    expect(result.total).toBe(3);
  });

  test('dengan employeeId → filter where.employeeId', async () => {
    const mockData = [
      ...makeMockData(2, EMPLOYEE_ID),
      ...makeMockData(1, OTHER_EMPLOYEE_ID),
    ];
    attendance_corrections.findMany.mockResolvedValue(mockData);
    attendance_corrections.count.mockResolvedValue(3);

    const result = await getAttendanceCorrections({ employeeId: EMPLOYEE_ID, page: 1, limit: 10 });

    expect(attendance_corrections.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { employeeId: EMPLOYEE_ID },
      })
    );
    // findMany returns all because count is separate
    expect(result.data.length).toBe(3);
  });

  test('dengan tanggal → filter tanggal sebagai rentang Jakarta (00:00 WIB - 24:00 WIB)', async () => {
    const mockData = makeMockData(3);
    attendance_corrections.findMany.mockResolvedValue(mockData);
    attendance_corrections.count.mockResolvedValue(3);

    // 7 Des 2026 WIB = 17:00 UTC 6 Des - 17:00 UTC 7 Des
    // Tanggal yang diberikan: 2026-12-07
    const result = await getAttendanceCorrections({ tanggal: '2026-12-07', page: 1, limit: 10 });

    const whereArg = attendance_corrections.findMany.mock.calls[0][0].where;
    // Tanggal 2026-12-07 (YYYY-MM-DD) dipetakan ke Date nolamanya
    const dayDate = new Date('2026-12-07T00:00:00Z');
    // getJakartaDayBounds(dayDate) = { dayStart: 17:00 UTC 6 Des, dayEndExclusive: 17:00 UTC 7 Des }
    expect(whereArg.tanggal.gte).toEqual(new Date(Date.UTC(2026, 11, 6, 17, 0, 0, 0)));
    expect(whereArg.tanggal.lt).toEqual(new Date(Date.UTC(2026, 11, 7, 17, 0, 0, 0)));
  });

  test('dengan both employeeId dan tanggal → filter gabungan', async () => {
    const mockData = makeMockData(1, EMPLOYEE_ID);
    attendance_corrections.findMany.mockResolvedValue(mockData);
    attendance_corrections.count.mockResolvedValue(1);

    await getAttendanceCorrections({
      employeeId: EMPLOYEE_ID,
      tanggal: '2026-12-07',
      page: 1,
      limit: 10,
    });

    const whereArg = attendance_corrections.findMany.mock.calls[0][0].where;
    expect(whereArg.employeeId).toBe(EMPLOYEE_ID);
    expect(whereArg.tanggal.gte).toBeDefined();
    expect(whereArg.tanggal.lt).toBeDefined();
  });

  test('status dan jenisKoreksi tetap dikirim ke server', async () => {
    const mockData = makeMockData(3);
    attendance_corrections.findMany.mockResolvedValue(mockData);
    attendance_corrections.count.mockResolvedValue(3);

    const result = await getAttendanceCorrections({
      status: 'approved',
      jenisKoreksi: 'koreksi_masuk',
      page: 1,
      limit: 10,
    });

    const whereArg = attendance_corrections.findMany.mock.calls[0][0].where;
    expect(whereArg.status).toBe('approved');
    expect(whereArg.jenisKoreksi).toBe('koreksi_masuk');
  });
});
