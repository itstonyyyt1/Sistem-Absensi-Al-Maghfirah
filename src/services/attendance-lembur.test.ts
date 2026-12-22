/**
 * Lembur rule suite — "Wajib Memiliki Absensi Reguler"
 *
 * Implements the mandatory §5 test scenarios of the
 * "Revisi Aturan Lembur" document, plus §8 regression guards and the
 * approved D-2 / D-3 / D-4 business decisions:
 *
 *   §5-1  karyawan dengan absensi reguler `hadir` dapat lembur
 *   §5-2  karyawan dengan absensi reguler `terlambat` dapat lembur
 *   §5-3  tanpa absensi masuk reguler → ditolak (pesan eksak §1)
 *   §5-4  lembur tidak dapat membuat catatan lembur tanpa Attendance reguler
 *   §5-5  hadir + lembur tampil "Hadir, Lembur"
 *   §5-6  terlambat + lembur tampil "Terlambat, Lembur"
 *   §5-7  status dasar kehadiran tidak berubah setelah lembur
 *   §5-8  tidak ada regresi pada validasi GPS, transaksi database, dan
 *         pencegahan duplikasi lembur (window boundary, clamp 20:00 WIB,
 *         fast-path + concurrent duplicate, quiz in-transaction)
 *   D-2   lembur di hari libur tanpa absensi reguler → ditolak
 *   D-3   statistik lembur dihitung dari jamPulangLembur, bukan status
 *   D-4   koreksi lembur admin tidak mengubah status dasar kehadiran
 *
 * Clock is frozen per-test via vi.useFakeTimers() + vi.setSystemTime().
 * No explicit vitest imports — globals: true in vitest.config.ts.
 *
 * Date-formation guard:
 *   attendance-correction.service.ts forms the 1970-epoch wall-clock Dates
 *   with `new Date('1970-01-01T<HH>:<MM>:00.000Z')` (valid ISO 8601).
 *   Scenarios 15b/15c assert the actually-formed Dates the service itself
 *   passes to attendance_corrections.create are NOT Invalid Date.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { formatStatusCell } from './pdf-generator.service';

// ─────────────────────────────────────────────────────────────────────────────
// Hoisted DB mock (vi.mock is hoisted to the top of the file by Vitest)
// ─────────────────────────────────────────────────────────────────────────────
const attendances = {
  findFirst:  vi.fn(),
  findUnique:  vi.fn(),
  update:      vi.fn(),
  updateMany:  vi.fn(),
  create:      vi.fn(),
  findMany:    vi.fn(),
};
const quizzes = {
  findUnique: vi.fn(),
  findFirst:  vi.fn(),
};
const quiz_submissions = {
  create: vi.fn(),
};
const gps_locations = {
  findMany: vi.fn(),
};
const employees = {
  findUnique: vi.fn(),
  findMany:   vi.fn(),
};
const attendance_corrections = {
  create:     vi.fn(),
  findUnique: vi.fn(),
  update:     vi.fn(),
};
const holidays = {
  findMany: vi.fn(),
};
const perjalanan_dinas_requests = {
  findFirst: vi.fn(),
};
const perintah_perjalanan_dinas = {
  findFirst: vi.fn(),
};

const dbMock: Record<string, any> = {
  attendances,
  quizzes,
  quiz_submissions,
  gps_locations,
  employees,
  attendance_corrections,
  holidays,
  perjalanan_dinas_requests,
  perintah_perjalanan_dinas,
  // Interactive transaction: the callback receives the same mock db, so
  // writes inside the transaction hit the same vi.fn()s and stay assertable.
  $transaction: vi.fn(),
  // Raw SQL (random active quiz lookup). Defaults to [] in resetMocks().
  $queryRaw: vi.fn(),
};
dbMock.$transaction.mockImplementation((fn: (tx: any) => Promise<any>) =>
  fn(dbMock),
);

vi.mock('@/lib/db', () => ({
  getDb: vi.fn(() => dbMock),
}));

// ─────────────────────────────────────────────────────────────────────────────
// Module-level function references (assigned in beforeAll)
// ─────────────────────────────────────────────────────────────────────────────
let processCheckOutLembur: typeof import('./attendance.service').processCheckOutLembur;
let createAdminAttendanceCorrection: typeof import('./attendance-correction.service').createAdminAttendanceCorrection;
let getAttendanceSummaryByMonth: typeof import('./report.service').getAttendanceSummaryByMonth;

// ─────────────────────────────────────────────────────────────────────────────
// GPS fixture (identical to gps.service.test.ts)
// ─────────────────────────────────────────────────────────────────────────────
const KANTOR = {
  id: 'loc-kantor',
  nama: 'Kantor Al-Maghfirah',
  latitude: -6.225045,
  longitude: 106.81845,
  radius: 100,
  isActive: true,
  deletedAt: null,
};

// Point ~12 m from KANTOR centre — within 100 m radius
const IN_RADIUS = { latitude: -6.22495, longitude: 106.8185, accuracy: 10 };
// Point ~5.6 km from KANTOR centre — well outside 100 m radius
const OUT_OF_RADIUS = { latitude: -6.18, longitude: 106.78, accuracy: 10 };

const EMPLOYEE_ID = 'emp-test-001';

// Exact §1 rejection message (mandatory, verbatim)
const REGULER_MSG =
  'Anda belum melakukan absensi reguler hari ini. Silakan lakukan absensi reguler sebelum melakukan lembur.';

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
function makeInput(overrides: Record<string, unknown> = {}) {
  return {
    latitude: IN_RADIUS.latitude,
    longitude: IN_RADIUS.longitude,
    accuracy: IN_RADIUS.accuracy,
    ...overrides,
  } as any;
}

/**
 * Freeze the system clock at the given UTC hour/minute on 2025-06-15.
 * The date is chosen so that the Jakarta calendar day = 15 June.
 */
function freezeClockAtUTC(
  hour: number,
  minute: number,
  year = 2025,
  month0 = 5, // June = month 5 zero-indexed
  day = 15,
) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(Date.UTC(year, month0, day, hour, minute, 0, 0)));
}

function resetMocks() {
  vi.clearAllMocks();
  // Defaults that apply to most happy-path tests
  gps_locations.findMany.mockResolvedValue([KANTOR]);
  attendances.updateMany.mockResolvedValue({ count: 1 });
  quizzes.findFirst.mockResolvedValue(null); // no active quiz by default
  quizzes.findUnique.mockResolvedValue(null);
  dbMock.$queryRaw.mockResolvedValue([]); // no random active quiz by default
  holidays.findMany.mockResolvedValue([]);
  // No active business trip by default (travel guard in check-out paths)
  perjalanan_dinas_requests.findFirst.mockResolvedValue(null);
  // No active SPPD (perintah perjalanan dinas) by default
  perintah_perjalanan_dinas.findFirst.mockResolvedValue(null);
}

/**
 * Mock a valid same-day regular attendance record (the precondition the new
 * rule requires): the record exists, has jamMasuk filled (regular check-in
 * was performed), and its base status is `status` ('hadir' or 'terlambat').
 */
function mockRegularRecord(
  status: 'hadir' | 'terlambat',
  id: string,
  extra: Record<string, unknown> = {},
) {
  const record = {
    id,
    employeeId: EMPLOYEE_ID,
    // 15 June 00:00 WIB (17:00-UTC storage convention)
    tanggal: new Date(Date.UTC(2025, 5, 14, 17, 0, 0, 0)),
    // 08:00 WIB regular check-in
    jamMasuk: new Date(Date.UTC(2025, 5, 14, 1, 0, 0, 0)),
    jamPulang: null,
    jamPulangLembur: null,
    status,
    keterangan: status === 'terlambat' ? 'Terlambat' : null,
    ...extra,
  };
  attendances.findFirst.mockResolvedValue(record);
  attendances.updateMany.mockResolvedValue({ count: 1 });
  // Post-update view returned by the final findUnique. Under the frozen
  // clock `new Date()` is the deterministic time the check-out "wrote".
  attendances.findUnique.mockResolvedValue({
    ...record,
    jamPulangLembur: new Date(),
    gps_locations: null,
    quiz_submissions: [],
  });
  return record;
}

// ─────────────────────────────────────────────────────────────────────────────
// Setup
// ─────────────────────────────────────────────────────────────────────────────
beforeAll(async () => {
  const att = await import('./attendance.service');
  processCheckOutLembur = att.processCheckOutLembur;

  const corr = await import('./attendance-correction.service');
  createAdminAttendanceCorrection = corr.createAdminAttendanceCorrection;

  const rpt = await import('./report.service');
  getAttendanceSummaryByMonth = rpt.getAttendanceSummaryByMonth;
});

beforeEach(() => resetMocks());
afterEach(() => vi.useRealTimers());

// ═══════════════════════════════════════════════════════════════════════════
// §5-1..§5-4, §5-7, §5-8, D-2 : processCheckOutLembur
// ═══════════════════════════════════════════════════════════════════════════
describe('processCheckOutLembur (aturan wajib absensi reguler)', () => {
  test('§5-1: karyawan dengan absensi reguler hadir dapat lembur', async () => {
    // 18:00 WIB = 11:00 UTC
    freezeClockAtUTC(11, 0);
    mockRegularRecord('hadir', 'att-1');

    const result = await processCheckOutLembur(EMPLOYEE_ID, makeInput());

    expect(result.success).toBe(true);
    expect(result.message).toBe('Absen pulang lembur berhasil');
    expect(attendances.updateMany).toHaveBeenCalledTimes(1);
    expect(attendances.create).not.toHaveBeenCalled();
    expect(dbMock.$transaction).toHaveBeenCalledTimes(1);
  });

  test('§5-2: karyawan dengan absensi reguler terlambat dapat lembur', async () => {
    freezeClockAtUTC(11, 0);
    mockRegularRecord('terlambat', 'att-2');

    const result = await processCheckOutLembur(EMPLOYEE_ID, makeInput());

    expect(result.success).toBe(true);
    expect(attendances.updateMany).toHaveBeenCalledTimes(1);
    // lembur does not "heal" the terlambat base status
    expect(result.attendance!.status).toBe('terlambat');
  });

  test('§5-3a: tanpa record attendance sama sekali → ditolak dengan pesan eksak', async () => {
    freezeClockAtUTC(11, 0);
    attendances.findFirst.mockResolvedValue(null);

    await expect(processCheckOutLembur(EMPLOYEE_ID, makeInput()))
      .rejects.toThrow(REGULER_MSG);

    expect(attendances.create).not.toHaveBeenCalled();
    expect(attendances.updateMany).not.toHaveBeenCalled();
    expect(dbMock.$transaction).not.toHaveBeenCalled();
  });

  test('§5-3b: record berstatus izin / tanpa jamMasuk → ditolak', async () => {
    freezeClockAtUTC(11, 0);
    attendances.findFirst.mockResolvedValue({
      id: 'att-3b',
      employeeId: EMPLOYEE_ID,
      tanggal: new Date(Date.UTC(2025, 5, 14, 17, 0, 0, 0)),
      jamMasuk: null,
      jamPulangLembur: null,
      status: 'izin',
    });

    await expect(processCheckOutLembur(EMPLOYEE_ID, makeInput()))
      .rejects.toThrow(REGULER_MSG);

    expect(attendances.updateMany).not.toHaveBeenCalled();
  });

  test('§5-4: lembur tidak pernah membuat record Attendance baru', async () => {
    // Even on a fresh day with no record at all, the flow must not fall
    // back to a create-branch: no write of any kind reaches the database.
    freezeClockAtUTC(11, 0);
    attendances.findFirst.mockResolvedValue(null);

    await expect(
      processCheckOutLembur(EMPLOYEE_ID, makeInput()),
    ).rejects.toThrow(REGULER_MSG);

    expect(attendances.create).not.toHaveBeenCalled();
    expect(dbMock.$transaction).not.toHaveBeenCalled();
    expect(quiz_submissions.create).not.toHaveBeenCalled();
  });

  test('D-2: hari libur tanpa absensi reguler → ditolak', async () => {
    // 19:00 WIB = 12:00 UTC. The day is a holiday, but no regular
    // check-in exists ⇒ the regular-attendance precondition rejects.
    freezeClockAtUTC(12, 0);
    attendances.findFirst.mockResolvedValue(null);
    holidays.findMany.mockResolvedValue([
      { id: 'hol-1', nama: 'Nawu', tanggal: '2025-06-15' },
    ]);

    await expect(processCheckOutLembur(EMPLOYEE_ID, makeInput()))
      .rejects.toThrow(REGULER_MSG);

    expect(attendances.create).not.toHaveBeenCalled();
    expect(attendances.updateMany).not.toHaveBeenCalled();
  });

  // ── §5-8 window boundary (regression guard) ─────────────────────────────

  test('§5-8w1: 16:59 WIB → rejected (before window start)', async () => {
    // 16:59 WIB = 09:59 UTC
    freezeClockAtUTC(9, 59);

    await expect(processCheckOutLembur(EMPLOYEE_ID, makeInput()))
      .rejects.toThrow('17.00 WIB');

    // The gate fires before any DB access
    expect(attendances.findFirst).not.toHaveBeenCalled();
    expect(attendances.create).not.toHaveBeenCalled();
    expect(attendances.updateMany).not.toHaveBeenCalled();
  });

  test('§5-8w2: 17:00 WIB exact → accepted, stored as 17:00 WIB', async () => {
    // 17:00 WIB = 10:00 UTC
    freezeClockAtUTC(10, 0);
    mockRegularRecord('hadir', 'att-w2');

    const result = await processCheckOutLembur(EMPLOYEE_ID, makeInput());

    expect(result.success).toBe(true);
    expect(result.clampedTime).toBe(false);
    expect(result.storedTime!.getUTCHours()).toBe(10);
    expect(result.storedTime!.getUTCMinutes()).toBe(0);
  });

  test('§5-8w3: 20:00 WIB exact → accepted, not clamped', async () => {
    // 20:00 WIB = 13:00 UTC — exactly the clamp boundary
    freezeClockAtUTC(13, 0);
    mockRegularRecord('hadir', 'att-w3');

    const result = await processCheckOutLembur(EMPLOYEE_ID, makeInput());

    expect(result.success).toBe(true);
    expect(result.clampedTime).toBe(false);
    expect(result.storedTime!.getUTCHours()).toBe(13);
    expect(result.storedTime!.getUTCMinutes()).toBe(0);
  });

  test('§5-8w4: 22:00 WIB → accepted, clamped to 20:00 WIB', async () => {
    // 22:00 WIB = 15:00 UTC
    freezeClockAtUTC(15, 0);
    mockRegularRecord('hadir', 'att-w4');

    const result = await processCheckOutLembur(EMPLOYEE_ID, makeInput());

    expect(result.success).toBe(true);
    expect(result.clampedTime).toBe(true);
    // clamped to 20:00 WIB = 13:00 UTC
    expect(result.storedTime!.getUTCHours()).toBe(13);
    expect(result.storedTime!.getUTCMinutes()).toBe(0);
  });

  // ── §5-8 update path (regression guard) ─────────────────────────────────

  test('§5-8u1: record hadir dengan jamMasuk+jamPulang → update kondisional, data reguler & status dipertahankan', async () => {
    // 18:00 WIB = 11:00 UTC
    freezeClockAtUTC(11, 0);
    mockRegularRecord('hadir', 'att-13', {
      jamPulang: new Date(Date.UTC(2025, 5, 14, 6, 0, 0, 0)), // 13:00 WIB
      latPulang: -6.225,
      longPulang: 106.818,
      gpsLocationId: 'loc-kantor',
    });

    const result = await processCheckOutLembur(EMPLOYEE_ID, makeInput());

    expect(result.success).toBe(true);
    // Only the lembur field is written; the atomic WHERE clause
    // re-checks the regular precondition so a concurrent change that
    // strips the regular check-in makes the loser fail.
    expect(attendances.updateMany).toHaveBeenCalledTimes(1);
    expect(attendances.update).not.toHaveBeenCalled();
    expect(attendances.create).not.toHaveBeenCalled();
    const updArg = attendances.updateMany.mock.calls[0][0];
    expect(updArg.where).toEqual({
      id: 'att-13',
      jamPulangLembur: null,
      jamMasuk: { not: null },
    });
    expect(updArg.data).toEqual({ jamPulangLembur: expect.any(Date) });
    // F-01: the write happens inside a transaction
    expect(dbMock.$transaction).toHaveBeenCalledTimes(1);
  });

  test('§5-8u2: record dengan jamMasuk saja (tanpa jamPulang) → lembur tetap berhasil', async () => {
    // D-1: regular check-out is NOT required — only jamMasuk + a valid
    // base status.
    freezeClockAtUTC(11, 0);
    mockRegularRecord('hadir', 'att-14');

    const result = await processCheckOutLembur(EMPLOYEE_ID, makeInput());

    expect(result.success).toBe(true);
    expect(attendances.updateMany).toHaveBeenCalledTimes(1);
    expect(attendances.update).not.toHaveBeenCalled();
    const updArg = attendances.updateMany.mock.calls[0][0];
    expect(updArg.data.status).toBeUndefined();
  });

  test('§5-7: status dasar terlambat tidak berubah setelah lembur', async () => {
    freezeClockAtUTC(11, 0);
    mockRegularRecord('terlambat', 'att-7');

    const result = await processCheckOutLembur(EMPLOYEE_ID, makeInput());

    expect(result.success).toBe(true);
    const updArg = attendances.updateMany.mock.calls[0][0];
    expect('status' in updArg.data).toBe(false);
    expect(result.attendance!.status).toBe('terlambat');
  });

  // ── §5-8 GPS / atomicity (regression guard) ─────────────────────────────

  test('§5-8g: GPS di luar radius → rejected, tanpa write', async () => {
    freezeClockAtUTC(11, 0);
    mockRegularRecord('hadir', 'att-g');
    const outInput = makeInput({
      latitude: OUT_OF_RADIUS.latitude,
      longitude: OUT_OF_RADIUS.longitude,
    });

    await expect(processCheckOutLembur(EMPLOYEE_ID, outInput))
      .rejects.toThrow('Lokasi Anda tidak valid');

    expect(attendances.updateMany).not.toHaveBeenCalled();
    expect(quiz_submissions.create).not.toHaveBeenCalled();
  });

  test('§5-8t: tepat satu transaksi membungkus seluruh write path', async () => {
    freezeClockAtUTC(11, 0);
    mockRegularRecord('hadir', 'att-t');

    await processCheckOutLembur(EMPLOYEE_ID, makeInput());

    expect(dbMock.$transaction).toHaveBeenCalledTimes(1);
  });

  test('§5-8d1: fast-path duplikat — record sudah memiliki jamPulangLembur', async () => {
    freezeClockAtUTC(11, 0);
    mockRegularRecord('hadir', 'att-d1', {
      jamPulangLembur: new Date(Date.UTC(2025, 5, 14, 13, 0, 0, 0)), // 20:00 WIB
    });

    await expect(processCheckOutLembur(EMPLOYEE_ID, makeInput()))
      .rejects.toThrow('sudah melakukan absen pulang lembur');

    expect(attendances.updateMany).not.toHaveBeenCalled();
    expect(dbMock.$transaction).not.toHaveBeenCalled();
  });

  test('§5-8d2: duplikat konkuren — updateMany count=0 (EvalPlanQual loser)', async () => {
    // A concurrent winner set jamPulangLembur between our findFirst and the
    // in-transaction updateMany. PostgreSQL re-evaluates the WHERE clause
    // after lock acquisition, so count is 0 → controlled rejection.
    freezeClockAtUTC(11, 0);
    mockRegularRecord('hadir', 'att-d2');
    attendances.updateMany.mockResolvedValue({ count: 0 });

    await expect(processCheckOutLembur(EMPLOYEE_ID, makeInput()))
      .rejects.toThrow('Anda sudah melakukan absen pulang lembur hari ini');

    expect(attendances.updateMany).toHaveBeenCalledTimes(1);
    expect(quiz_submissions.create).not.toHaveBeenCalled();
  });

  // ── §5-8 quiz-in-transaction (regression guard, F-03) ───────────────────

  test('§5-8q1: quiz dijawab benar (update path) — isBenar=true', async () => {
    freezeClockAtUTC(11, 0);
    mockRegularRecord('hadir', 'att-12a');
    const quizRecord = { id: 'quiz-1', kunci: 'A', status: 'aktif', deletedAt: null };
    quizzes.findUnique.mockResolvedValue(quizRecord);
    quiz_submissions.create.mockResolvedValue({ id: 'qs-1', isBenar: true });

    const result = await processCheckOutLembur(
      EMPLOYEE_ID,
      makeInput({ quizAnswer: 'A', quizId: 'quiz-1' }),
    );

    expect(result.success).toBe(true);
    expect(quiz_submissions.create).toHaveBeenCalledTimes(1);
    expect(quiz_submissions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          quizId: 'quiz-1',
          attendanceId: 'att-12a',
          jawaban: 'A',
          isBenar: true,
        }),
      }),
    );
  });

  test('§5-8q2: quiz dijawab salah — isBenar=false, check-out tetap berhasil', async () => {
    // A wrong answer is data, not an error: the check-out must succeed and
    // the submission is simply recorded as isBenar: false.
    freezeClockAtUTC(11, 0);
    mockRegularRecord('hadir', 'att-23');
    const quizRecord = { id: 'quiz-1', kunci: 'A', status: 'aktif', deletedAt: null };
    quizzes.findUnique.mockResolvedValue(quizRecord);
    quiz_submissions.create.mockResolvedValue({ id: 'qs-23', isBenar: false });

    const result = await processCheckOutLembur(
      EMPLOYEE_ID,
      makeInput({ quizAnswer: 'B', quizId: 'quiz-1' }),
    );

    expect(result.success).toBe(true);
    expect(quiz_submissions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          attendanceId: 'att-23',
          jawaban: 'B',
          isBenar: false,
        }),
      }),
    );
    expect(dbMock.$transaction).toHaveBeenCalledTimes(1);
  });

  test('§5-8q3: quiz create gagal → seluruh check-out roll-back (satu transaksi)', async () => {
    // quiz_submissions.create fails → the transaction rejects → the
    // attendance write is rolled back (in real Postgres; in the mock the
    // shared transaction boundary proves both writes live together, so a
    // failure of one cannot leave the other committed).
    freezeClockAtUTC(11, 0);
    mockRegularRecord('hadir', 'att-22');
    const quizRecord = { id: 'quiz-1', kunci: 'A', status: 'aktif', deletedAt: null };
    quizzes.findUnique.mockResolvedValue(quizRecord);
    quiz_submissions.create.mockRejectedValue(new Error('db timeout'));

    await expect(
      processCheckOutLembur(EMPLOYEE_ID, makeInput({ quizAnswer: 'A', quizId: 'quiz-1' })),
    ).rejects.toThrow('db timeout');

    expect(dbMock.$transaction).toHaveBeenCalledTimes(1);
    expect(attendances.updateMany).toHaveBeenCalledTimes(1);
    expect(quiz_submissions.create).toHaveBeenCalledTimes(1);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// §5-5, §5-6 : combined status label (PDF / laporan)
// ═══════════════════════════════════════════════════════════════════════════
describe('formatStatusCell (tampilan status gabungan §3/§5)', () => {
  const LEMBUR_TS = '2025-06-15T09:00:00.000Z'; // any non-null lembur time

  test('§5-5: hadir + lembur → "Hadir, Lembur"', () => {
    expect(formatStatusCell('hadir', '', LEMBUR_TS)).toBe('Hadir, Lembur');
    expect(formatStatusCell('hadir', 'Hadir', LEMBUR_TS)).toBe('Hadir, Lembur');
    // A custom keterangan is preserved after the combined label
    expect(formatStatusCell('hadir', 'Kerja khusus', LEMBUR_TS)).toBe(
      'Hadir, Lembur (Kerja khusus)',
    );
  });

  test('§5-6: terlambat + lembur → "Terlambat, Lembur"', () => {
    expect(formatStatusCell('terlambat', 'Terlambat', LEMBUR_TS)).toBe('Terlambat, Lembur');
    expect(formatStatusCell('terlambat', '', LEMBUR_TS)).toBe('Terlambat, Lembur');
  });

  test('tanpa lembur → status dasar saja (tanpa suffix ", Lembur")', () => {
    expect(formatStatusCell('hadir', '')).toBe('Hadir');
    expect(formatStatusCell('terlambat', 'Terlambat')).toBe('Terlambat');
    expect(formatStatusCell('libur', 'Nawu')).toBe('Libur (Nawu)');
  });

  test('historis status lembur tetap tampil "Lembur" (data historis tidak diubah)', () => {
    expect(formatStatusCell('lembur', 'Lembur')).toBe('Lembur');
    expect(formatStatusCell('lembur', '')).toBe('Lembur');
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// D-4 : admin correction must not flip the base status
// ═══════════════════════════════════════════════════════════════════════════
describe('createAdminAttendanceCorrection (D-4)', () => {
  const WIB_TIMES = ['17:00', '19:30', '20:00'];

  /**
   * Seed the mock chain for the correction flow against a VALID regular
   * attendance record (status 'hadir' + jamMasuk). The create/findUnique
   * mocks echo back the data the service itself produced, so assertions
   * inspect the service's own formed Dates instead of a pre-mocked one.
   */
  function seedCorrectionMocks(tanggal: Date) {
    const emp = {
      id: EMPLOYEE_ID,
      name: 'Test User',
      nip: '001',
      role: 'karyawan',
      jabatan: { kode: 'KRY', nama: 'Karyawan' },
    };
    const att = {
      id: 'att-df',
      employeeId: EMPLOYEE_ID,
      tanggal,
      status: 'hadir',
      jamMasuk: new Date(Date.UTC(2025, 5, 14, 1, 0, 0, 0)),
      // Aturan baru: tanpa jamPulangBaru di input, koreksi lembur memakai
      // jamPulang absensi yang sudah ada (16:00 WIB — di bawah seluruh nilai
      // lembur yang diuji) agar validasi "lembur setelah pulang" lulus.
      jamPulang: new Date(Date.UTC(2025, 5, 14, 9, 0, 0, 0)),
      jamPulangLembur: null,
    };
    const corr = {
      id: 'corr-df',
      employeeId: EMPLOYEE_ID,
      attendanceId: 'att-df',
      tanggal,
      status: 'pending',
    };
    employees.findUnique.mockResolvedValue(emp);
    // getAttendanceByEmployeeAndDate → db.attendances.findFirst
    attendances.findFirst.mockResolvedValue(att);
    attendance_corrections.create.mockImplementation(async ({ data }: any) => ({
      ...corr,
      ...data,
    }));
    attendance_corrections.findUnique.mockImplementation(async () => {
      const created = attendance_corrections.create.mock.calls.at(-1)?.[0]?.data;
      return { ...corr, ...created, status: 'pending' };
    });
    attendances.findUnique.mockResolvedValue(att);
    attendances.update.mockImplementation(async ({ data }: any) => ({
      ...att,
      ...data,
      dikoreksi: true,
    }));
    attendance_corrections.update.mockImplementation(async ({ data }: any) => ({
      ...corr,
      ...data,
      status: 'approved',
      approvedAt: new Date(),
    }));
  }

  test('#15: koreksi_pulang_lembur → hanya field lembur ditulis, tanpa status key', async () => {
    const tanggal = new Date(Date.UTC(2025, 5, 14, 17, 0, 0, 0)); // 00:00 WIB 15 June
    seedCorrectionMocks(tanggal);

    const result = await createAdminAttendanceCorrection({
      employeeId: EMPLOYEE_ID,
      tanggal,
      jenisKoreksi: 'koreksi_pulang_lembur',
      deskripsi: 'Koreksi pulang lembur oleh admin',
      jamPulangLemburBaru: '18:30',
      adminId: 'admin-1',
    } as any);

    expect(result.status).toBe('approved');
    expect(attendances.update).toHaveBeenCalledTimes(1);
    const updateData = attendances.update.mock.calls[0][0].data;
    expect(updateData.dikoreksi).toBe(true);
    expect(updateData.jamPulangLembur).toBeInstanceOf(Date);
    expect(Number.isNaN((updateData.jamPulangLembur as Date).getTime())).toBe(false);
    // D-4: a lembur correction never changes the base attendance status
    expect('status' in updateData).toBe(false);
  });

  test.each(WIB_TIMES)('#15b: jamPulangLemburBaru %s → formed Date is valid (1970-epoch WIB wall clock)', async (wib) => {
    const tanggal = new Date(Date.UTC(2025, 5, 14, 17, 0, 0, 0));
    seedCorrectionMocks(tanggal);

    await createAdminAttendanceCorrection({
      employeeId: EMPLOYEE_ID,
      tanggal,
      jenisKoreksi: 'koreksi_pulang_lembur',
      deskripsi: 'Koreksi pulang lembur',
      jamPulangLemburBaru: wib,
      adminId: 'admin-1',
    } as any);

    // The Date the SERVICE itself formed, captured from the create call.
    const created = attendance_corrections.create.mock.calls[0][0].data;
    const formed = created.jamPulangLemburBaru;
    expect(formed).toBeInstanceOf(Date);
    expect(Number.isNaN(formed.getTime())).toBe(false);
    // Wall-clock encoding: HH:MM WIB stored as 1970-01-01T<HH>:<MM>:00.000Z
    const [hh, mm] = wib.split(':').map(Number);
    expect(formed.getUTCHours()).toBe(hh);
    expect(formed.getUTCMinutes()).toBe(mm);
    expect(formed.getUTCFullYear()).toBe(1970);
    expect(formed.getUTCMonth()).toBe(0);
    expect(formed.getUTCDate()).toBe(1);
  });

  test.each(WIB_TIMES)('#15c: koreksi_pulang_lembur → field jamPulangLemburBaru valid; legacy jamMasukLemburBaru disimpan null (D-4)', async (wib) => {
    const tanggal = new Date(Date.UTC(2025, 5, 14, 17, 0, 0, 0));
    seedCorrectionMocks(tanggal);

    await createAdminAttendanceCorrection({
      employeeId: EMPLOYEE_ID,
      tanggal,
      jenisKoreksi: 'koreksi_pulang_lembur',
      deskripsi: 'Koreksi masuk lembur',
      // jamPulang tetap (16:30) di bawah seluruh nilai lembur yang diuji
      // (17:00/19:30/20:00) agar aturan "lembur setelah pulang" terpenuhi.
      jamPulangBaru: '16:30',
      jamPulangLemburBaru: wib,
      adminId: 'admin-1',
    } as any);

    const created = attendance_corrections.create.mock.calls[0][0].data;
    // D-4: koreksi lembur hanya menulis jamPulangLembur; field legacy
    // jamMasukLemburBaru tidak ditulis oleh jenis mana pun → null.
    expect(created.jamMasukLemburBaru).toBeNull();
    const formed = created.jamPulangLemburBaru;
    expect(formed).toBeInstanceOf(Date);
    expect(Number.isNaN(formed.getTime())).toBe(false);
    const [hh, mm] = wib.split(':').map(Number);
    expect(formed.getUTCHours()).toBe(hh);
    expect(formed.getUTCMinutes()).toBe(mm);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// D-3 : lembur stats counted by jamPulangLembur, not by status
// ═══════════════════════════════════════════════════════════════════════════
describe('getAttendanceSummaryByMonth (D-3)', () => {
  function employeeRows() {
    return [
      {
        id: EMPLOYEE_ID,
        name: 'Test User',
        nip: '001',
        jabatan: { kode: 'KRY', nama: 'Karyawan' },
      },
    ];
  }

  test('#16a: hadir + lembur → hadir=1 dan lembur=1', async () => {
    employees.findMany.mockResolvedValue(employeeRows());
    attendances.findMany.mockResolvedValue([
      {
        status: 'hadir',
        employeeId: EMPLOYEE_ID,
        jamPulangLembur: new Date(Date.UTC(2025, 5, 15, 11, 0, 0, 0)),
      },
    ]);

    const rows = await getAttendanceSummaryByMonth(6, 2025);

    expect(rows).toHaveLength(1);
    expect(rows[0].nama).toBe('Test User');
    expect(rows[0].hadir).toBe(1);
    expect(rows[0].lembur).toBe(1);
  });

  test('#16b: terlambat + lembur → terlambat=1, hadir=1 (hari terlambat tetap dihitung hadir), lembur=1', async () => {
    employees.findMany.mockResolvedValue(employeeRows());
    attendances.findMany.mockResolvedValue([
      {
        status: 'terlambat',
        employeeId: EMPLOYEE_ID,
        jamPulangLembur: new Date(Date.UTC(2025, 5, 16, 11, 0, 0, 0)),
      },
    ]);

    const rows = await getAttendanceSummaryByMonth(6, 2025);

    expect(rows[0].hadir).toBe(1);
    expect(rows[0].terlambat).toBe(1);
    expect(rows[0].lembur).toBe(1);
  });

  test('#16c: historis status lembur tanpa jamPulangLembur → TIDAK dihitung lembur', async () => {
    employees.findMany.mockResolvedValue(employeeRows());
    attendances.findMany.mockResolvedValue([
      {
        status: 'lembur',
        employeeId: EMPLOYEE_ID,
        jamPulangLembur: null,
      },
    ]);

    const rows = await getAttendanceSummaryByMonth(6, 2025);

    expect(rows[0].lembur).toBe(0);
    expect(rows[0].hadir).toBe(0);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// §4 : presentation-layer consistency (source-level assertions)
// ═══════════════════════════════════════════════════════════════════════════
describe('konsistensi lapisan tampilan (source-level)', () => {
  test('#17: PDF detail hanya menampilkan kolom Pulang Lembur (jamPulangLembur)', () => {
    const src = readFileSync(
      path.resolve(process.cwd(), 'src/services/pdf-generator.service.ts'),
      'utf8',
    );
    // The Masuk Lembur (M.Lbr / jamMasukLembur) column was removed
    expect(src).not.toContain("'M.Lbr'");
    expect(src).not.toContain('jamMasukLembur');
    // Pulang Lembur (P.Lbr / jamPulangLembur) is kept
    expect(src).toContain('Pulang Lembur');
    expect(src).toContain('jamPulangLembur');
  });

  test('#18: DashboardKaryawan CTA gated on jamPulangLembur, bukan jamMasukLembur', () => {
    const src = readFileSync(
      path.resolve(process.cwd(), 'src/components/absensi/screens/DashboardKaryawan.tsx'),
      'utf8',
    );
    // The CTA condition must use the new field
    expect(src).toContain('hasLemburCheckedOut');
    expect(src).toContain('!!checkInRecord?.jamPulangLembur');
  });

  test('§4: AdminScreens3 menampilkan label gabungan ", Lembur" berbasis jamPulangLembur', () => {
    const src = readFileSync(
      path.resolve(process.cwd(), 'src/components/absensi/screens/AdminScreens3.tsx'),
      'utf8',
    );
    expect(src).toContain(', Lembur');
    expect(src).toContain('jamPulangLembur');
  });

  test('#19: RiwayatKehadiran hanya menampilkan Pulang Lembur', () => {
    const src = readFileSync(
      path.resolve(process.cwd(), 'src/components/absensi/screens/RiwayatScreens.tsx'),
      'utf8',
    );
    expect(src).not.toContain('jamMasukLembur');
    expect(src).not.toContain('Masuk Lembur');
    expect(src).toContain('jamPulangLembur');
  });
});
