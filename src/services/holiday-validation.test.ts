// Vitest globals available via globals: true in vitest.config.ts
// No explicit imports from 'vitest' to avoid Node v24 / vitest 5.x compatibility issues

/**
 * Section-6 scenario tests for the holiday-validation pipeline.
 *
 * One mock point covers every service under test: each service (holiday,
 * routine-holiday, schedule) reaches the database through getDb() from
 * '@/lib/db', so a single mocked holidays model is enough.
 *
 * Storage conventions asserted here:
 * - holiday/leave tanggalMulai & tanggalSelesai = UTC-midnight instants of
 *   calendar days
 * - a Jakarta day D is covered by an overlap window:
 *       tanggalMulai < dayEndExclusive (dayStart + 24h)
 *   AND tanggalSelesai >= dayStart        (17:00 UTC of D-1 = 00:00 WIB of D)
 */

// Hoisted mock store – survives getDb() cache() calls between tests
const holidays = {
  findFirst: vi.fn(),
  findMany: vi.fn(),
};

vi.mock('@/lib/db', () => ({
  getDb: vi.fn(() => ({ holidays })),
}));

let isHolidayObject; // holiday.service.isHoliday -> { isHoliday: boolean; holiday?: any }
let isRoutineHoliday;
let scheduleIsHoliday; // schedule.service.isHoliday -> boolean
let isWeekend;
let isNonWorkingDay;
let utils;

beforeAll(async () => {
  const holidayMod = await import('./holiday.service');
  const routineMod = await import('./routine-holiday.service');
  const scheduleMod = await import('./schedule.service');
  utils = await import('@/lib/utils');

  isHolidayObject = holidayMod.isHoliday;
  isRoutineHoliday = routineMod.isRoutineHoliday;
  scheduleIsHoliday = scheduleMod.isHoliday;
  isWeekend = scheduleMod.isWeekend;
  isNonWorkingDay = scheduleMod.isNonWorkingDay;
});

beforeEach(() => {
  vi.clearAllMocks();
  // Default: no holiday data at all in the database
  holidays.findFirst.mockResolvedValue(null);
  holidays.findMany.mockResolvedValue([]);
});

afterEach(() => {
  vi.clearAllMocks();
});

// ---------------------------------------------------------------------------
// Fixed instants. Week of 2026-12-04 (Jumat) .. 2026-12-07 (Senin).
// 00:00 WIB of Jakarta day D == 17:00 UTC of D-1.
// ---------------------------------------------------------------------------
const DAY_MS = 24 * 60 * 60 * 1000;

/** 00:00 WIB of Saturday 2026-12-05 */
const SAT_0000_WIB = new Date(Date.UTC(2026, 11, 4, 17, 0, 0, 0));
/** 00:00 WIB of Sunday 2026-12-06 */
const SUN_0000_WIB = new Date(Date.UTC(2026, 11, 5, 17, 0, 0, 0));
/** 00:00 WIB of Monday 2026-12-07 = 17:00 UTC of Sunday 12-06 */
/** 09:00 WIB of Monday 2026-12-07 = 02:00 UTC of 12-07 */
const MON_0900_WIB = new Date(Date.UTC(2026, 11, 7, 2, 0, 0, 0));

/** Helper: the where-clause a service passed to holidays.findFirst */
function lastFindFirstWhere() {
  return holidays.findFirst.mock.calls[holidays.findFirst.mock.calls.length - 1][0].where;
}

/** Helper: the where-clause a service passed to holidays.findMany */
function lastFindManyWhere() {
  return holidays.findMany.mock.calls[holidays.findMany.mock.calls.length - 1][0].where;
}

describe('Jakarta day helpers (utils)', () => {
  describe('getJakartaDayStart / getJakartaDayBounds', () => {
    it('resolves a 00:00 WIB instant to its day start', () => {
      // Sabtu 00:00 WIB = 17:00 UTC Jumat
      expect(utils.getJakartaDayStart(SAT_0000_WIB).getTime()).toBe(
        Date.UTC(2026, 11, 4, 17, 0, 0, 0)
      );
    });

    it('follows the JAKARTA date across the UTC rollover (16:59 -> 17:00 UTC)', () => {
      // Jumat 23:59 WIB = 16:59 UTC 12-04  -> Friday's day window
      const before = utils.getJakartaDayStart(new Date(Date.UTC(2026, 11, 4, 16, 59, 0, 0)));
      expect(before.getTime()).toBe(Date.UTC(2026, 11, 3, 17, 0, 0, 0));

      // Sabtu 00:00 WIB = 17:00 UTC 12-04  -> Saturday's day window
      const after = utils.getJakartaDayStart(new Date(Date.UTC(2026, 11, 4, 17, 0, 0, 0)));
      expect(after.getTime()).toBe(Date.UTC(2026, 11, 4, 17, 0, 0, 0));
      expect(after.getTime() - before.getTime()).toBe(DAY_MS);
    });

    it('returns [dayStart, dayStart + 24h) bounds', () => {
      const { dayStart, dayEndExclusive } = utils.getJakartaDayBounds(MON_0900_WIB);
      expect(dayStart.getTime()).toBe(Date.UTC(2026, 11, 6, 17, 0, 0, 0));
      expect(dayEndExclusive.getTime()).toBe(dayStart.getTime() + DAY_MS);
    });
  });

  describe('getDayIndexInJakarta', () => {
    it('returns the JAKARTA weekday, not the server-local weekday', () => {
      // Jumat 23:59 WIB = 16:59 UTC 12-04 -> Jumat (5)
      expect(utils.getDayIndexInJakarta(new Date(Date.UTC(2026, 11, 4, 16, 59, 0, 0)))).toBe(5);
      // Sabtu 00:00 WIB = 17:00 UTC 12-04 -> Sabtu (6)
      expect(utils.getDayIndexInJakarta(new Date(Date.UTC(2026, 11, 4, 17, 0, 0, 0)))).toBe(6);
    });

    it('treats the whole 00:00-06:59 WIB window as the NEXT Jakarta date', () => {
      // 17:00, 19:00, 23:59 UTC of 12-04 = 00:00, 02:00, 06:59 WIB of Sabtu 12-05
      for (const hours of [17, 19, 23]) {
        const instant = new Date(Date.UTC(2026, 11, 4, hours, hours === 23 ? 59 : 0, 0, 0));
        expect(utils.getDayIndexInJakarta(instant)).toBe(6); // Sabtu
        expect(utils.getJakartaDayStart(instant).getTime()).toBe(
          Date.UTC(2026, 11, 4, 17, 0, 0, 0)
        );
      }
    });

    it('returns -1 for unparseable input', () => {
      expect(utils.getDayIndexInJakarta(null)).toBe(-1);
      expect(utils.getDayIndexInJakarta('not-a-date')).toBe(-1);
    });
  });
});

describe('holiday.service.isHoliday (object variant)', () => {
  it('is never truthy as a decision when there is no holiday data', async () => {
    // The original bug treated the returned OBJECT as the decision.
    // With no data it must be { isHoliday: false, holiday: null }.
    const result = await isHolidayObject(MON_0900_WIB);
    expect(result.isHoliday).toBe(false);
    expect(result.holiday).toBeNull();
  });

  it('detects an active national holiday (single-day, on its own Jakarta day)', async () => {
    // Akar-cause scenario: a single-day holiday is stored as UTC midnight of
    // its calendar day. The holiday on Kamis 2026-12-03 (WIB) is stored at
    // 2026-12-03 00:00 UTC. We query Kamis 2026-12-03 00:00 WIB
    // (= 2026-12-02 17:00 UTC), whose dayStart is 17:00 UTC 12-02; the
    // overlap window must still match even though a naive inclusive
    // comparison would miss the single-day holiday.
    holidays.findFirst.mockResolvedValue({
      id: 'h-1',
      nama: 'Libur Nasional',
      jenis: 'nasional',
      tanggalMulai: new Date(Date.UTC(2026, 11, 3)), // Kamis 12-03 00:00 UTC
      tanggalSelesai: new Date(Date.UTC(2026, 11, 3)),
      deletedAt: null,
    });

    const thursday0000WIB = new Date(Date.UTC(2026, 11, 2, 17, 0, 0, 0)); // Kamis 12-03 00:00 WIB
    const result = await isHolidayObject(thursday0000WIB);
    expect(result.isHoliday).toBe(true);
    expect(result.holiday.id).toBe('h-1');

    const where = lastFindFirstWhere();
    expect(where.deletedAt).toBeNull();
    expect(where.jenis).toEqual({ not: 'rutin' });
    expect(where.OR[0].tanggalMulai.lt.getTime()).toBe(
      new Date(Date.UTC(2026, 11, 2, 17, 0, 0, 0)).getTime() + DAY_MS
    );
    expect(where.OR[0].tanggalSelesai.gte.getTime()).toBe(Date.UTC(2026, 11, 2, 17, 0, 0, 0));
  });

  it('detects an active special (khusus) holiday', async () => {
    holidays.findFirst.mockResolvedValue({
      id: 'h-2',
      nama: 'Kondangan',
      jenis: 'khusus',
      tanggalMulai: new Date(Date.UTC(2026, 11, 4, 0, 0, 0, 0)),
      tanggalSelesai: new Date(Date.UTC(2026, 11, 4, 0, 0, 0, 0)),
      deletedAt: null,
    });
    // Sabtu 09:00 WIB = 02:00 UTC 12-05
    const result = await isHolidayObject(new Date(Date.UTC(2026, 11, 4, 2, 0, 0, 0)));
    expect(result.isHoliday).toBe(true);
  });

  it('never returns a deleted holiday (filter deletedAt: null in the query)', async () => {
    // A deleted row would have deletedAt set, so the DB returns null.
    holidays.findFirst.mockResolvedValue(null);
    const result = await isHolidayObject(SAT_0000_WIB);
    expect(result.isHoliday).toBe(false);
    expect(lastFindFirstWhere().deletedAt).toBeNull();
  });

  it('never returns a routine record (jenis: { not: rutin } in the query)', async () => {
    const result = await isHolidayObject(SAT_0000_WIB);
    expect(result.isHoliday).toBe(false);
    expect(lastFindFirstWhere().jenis).toEqual({ not: 'rutin' });
  });
});

describe('routine-holiday.service.isRoutineHoliday', () => {
  const rutinRow = (namaHari: string | string[], id = 'r-1') => ({
    id,
    jenis: 'rutin',
    namaHari: typeof namaHari === 'string' ? namaHari : JSON.stringify(namaHari),
    tanggalMulai: new Date('1970-01-01T00:00:00Z'),
    tanggalSelesai: new Date('2100-01-01T00:00:00Z'),
    deletedAt: null,
  });

  it('blocks Saturday when admin configured Sabtu', async () => {
    holidays.findMany.mockResolvedValue([rutinRow(['Sabtu'])]);
    expect(await isRoutineHoliday(SAT_0000_WIB)).toBe(true);
  });

  it('does NOT block Saturday when only Minggu is configured', async () => {
    // Do NOT assume Sat/Sun are automatically holidays — config-driven only.
    holidays.findMany.mockResolvedValue([rutinRow(['Minggu'])]);
    expect(await isRoutineHoliday(SAT_0000_WIB)).toBe(false);
  });

  it('blocks Sunday when admin configured Minggu', async () => {
    holidays.findMany.mockResolvedValue([rutinRow(['Minggu'])]);
    expect(await isRoutineHoliday(SUN_0000_WIB)).toBe(true);
  });

  it('allows Monday through Friday when only weekend days are configured', async () => {
    holidays.findMany.mockResolvedValue([rutinRow(['Sabtu', 'Minggu'])]);
    expect(await isRoutineHoliday(MON_0900_WIB)).toBe(false);
  });

  it('never blocks when no routine records exist', async () => {
    expect(await isRoutineHoliday(SAT_0000_WIB)).toBe(false);
  });

  it('applies an admin configuration change immediately (no cache)', async () => {
    // Call 1: admin configured Sabtu + Minggu
    holidays.findMany.mockResolvedValue([rutinRow(['Sabtu', 'Minggu'])]);
    expect(await isRoutineHoliday(SAT_0000_WIB)).toBe(true);

    // Call 2: admin removed Sabtu (now only Minggu) — same Saturday instant
    holidays.findMany.mockResolvedValue([rutinRow(['Minggu'])]);
    expect(await isRoutineHoliday(SAT_0000_WIB)).toBe(false);
  });

  it('queries active records only, scoped to the Jakarta day window', async () => {
    holidays.findMany.mockResolvedValue([]);
    await isRoutineHoliday(SAT_0000_WIB);

    const where = lastFindManyWhere();
    expect(where.jenis).toBe('rutin');
    expect(where.deletedAt).toBeNull();
    // Overlap window of Saturday 2026-12-05 (17:00 UTC 12-04 .. 17:00 UTC 12-05)
    expect(where.tanggalMulai.lt.getTime()).toBe(Date.UTC(2026, 11, 5, 17, 0, 0, 0));
    expect(where.tanggalSelesai.gte.getTime()).toBe(Date.UTC(2026, 11, 4, 17, 0, 0, 0));
  });

  it('is safe against malformed namaHari JSON', async () => {
    holidays.findMany.mockResolvedValue([rutinRow('{bad json')]);
    expect(await isRoutineHoliday(SAT_0000_WIB)).toBe(false);
  });

  it('treats the 00:00-06:59 WIB window as the NEXT Jakarta day', async () => {
    // 02:00 WIB Sabtu 12-05 = 19:00 UTC 12-04; weekday must resolve to Sabtu.
    holidays.findMany.mockResolvedValue([rutinRow(['Sabtu'])]);
    expect(await isRoutineHoliday(new Date(Date.UTC(2026, 11, 4, 19, 0, 0, 0)))).toBe(true);
  });
});

describe('schedule.service (boolean variant)', () => {
  it('isHoliday returns a plain boolean', async () => {
    holidays.findFirst.mockResolvedValue(null);
    expect(await scheduleIsHoliday(SAT_0000_WIB)).toBe(false);

    holidays.findFirst.mockResolvedValue({ id: 'h-1', jenis: 'nasional' });
    expect(await scheduleIsHoliday(SAT_0000_WIB)).toBe(true);
  });

  it('isWeekend uses the Jakarta weekday across the UTC rollover', () => {
    // Jumat 23:59 WIB = 16:59 UTC 12-04 -> still Jumat
    expect(isWeekend(new Date(Date.UTC(2026, 11, 4, 16, 59, 0, 0)))).toBe(false);
    // Sabtu 00:00 WIB = 17:00 UTC 12-04 -> Sabtu
    expect(isWeekend(new Date(Date.UTC(2026, 11, 4, 17, 0, 0, 0)))).toBe(true);
    // Senin 09:00 WIB
    expect(isWeekend(MON_0900_WIB)).toBe(false);
  });

  describe('isNonWorkingDay — section-6 scenario table', () => {
    it('Mon-Fri with no holiday data -> allowed (false)', async () => {
      expect(await isNonWorkingDay(MON_0900_WIB)).toBe(false);
    });

    it('Saturday configured as routine holiday -> blocked (true)', async () => {
      holidays.findMany.mockResolvedValue([
        { id: 'r-1', jenis: 'rutin', namaHari: JSON.stringify(['Sabtu']), deletedAt: null },
      ]);
      expect(await isNonWorkingDay(SAT_0000_WIB)).toBe(true);
    });

    it('Saturday NOT configured -> not blocked (false)', async () => {
      holidays.findMany.mockResolvedValue([
        { id: 'r-1', jenis: 'rutin', namaHari: JSON.stringify(['Minggu']), deletedAt: null },
      ]);
      expect(await isNonWorkingDay(SAT_0000_WIB)).toBe(false);
    });

    it('Sunday configured as routine holiday -> blocked (true)', async () => {
      holidays.findMany.mockResolvedValue([
        { id: 'r-1', jenis: 'rutin', namaHari: JSON.stringify(['Minggu']), deletedAt: null },
      ]);
      expect(await isNonWorkingDay(SUN_0000_WIB)).toBe(true);
    });

    it('active national holiday -> blocked (true)', async () => {
      holidays.findFirst.mockResolvedValue({ id: 'h-1', jenis: 'nasional', deletedAt: null });
      expect(await isNonWorkingDay(MON_0900_WIB)).toBe(true);
    });

    it('DELETED national holiday -> allowed (false)', async () => {
      // The query filters deletedAt: null, so the DB returns no row.
      holidays.findFirst.mockResolvedValue(null);
      expect(await isNonWorkingDay(MON_0900_WIB)).toBe(false);
      expect(lastFindFirstWhere().deletedAt).toBeNull();
    });

    it('active special (khusus) holiday -> blocked (true)', async () => {
      holidays.findFirst.mockResolvedValue({ id: 'h-2', jenis: 'khusus', deletedAt: null });
      expect(await isNonWorkingDay(MON_0900_WIB)).toBe(true);
    });

    it('deleted special holiday -> not blocked (false)', async () => {
      holidays.findFirst.mockResolvedValue(null);
      expect(await isNonWorkingDay(MON_0900_WIB)).toBe(false);
    });

    it('a working day near the UTC rollover follows the Jakarta date', async () => {
      // 06:30 WIB Sabtu 12-05 = 23:30 UTC 12-04. If admin configured only
      // Sabtu, this instant must be blocked; Monday-equivalent Friday 23:30
      // WIB (16:30 UTC 12-04) must not be.
      holidays.findMany.mockResolvedValue([
        { id: 'r-1', jenis: 'rutin', namaHari: JSON.stringify(['Sabtu']), deletedAt: null },
      ]);
      expect(await isNonWorkingDay(new Date(Date.UTC(2026, 11, 4, 23, 30, 0, 0)))).toBe(true);

      holidays.findMany.mockResolvedValue([
        { id: 'r-1', jenis: 'rutin', namaHari: JSON.stringify(['Sabtu']), deletedAt: null },
      ]);
      expect(await isNonWorkingDay(new Date(Date.UTC(2026, 11, 4, 16, 30, 0, 0)))).toBe(false);
    });
  });
});
