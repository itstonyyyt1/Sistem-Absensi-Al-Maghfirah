/**
 * Regresi helper zona WIB: `getDayIndexInJakarta`.
 *
 * Bug yang diamankan: hint hari libur rutin di form koreksi admin menghitung
 * weekday dari *instans penyimpanan D-1 (17:00 UTC)* tanpa mengonversi ke WIB,
 * sehingga hasil selisih satu hari (Senin → "Minggu", Minggu → "Sabtu").
 * Setelah perbaikan, fungsi ini dipakai langsung untuk tanggal kalender
 * "YYYY-MM-DD" dan harus menghasilkan weekday hari kalender yang benar.
 *
 * Kalender 2026 yang di-pin (sesuai fixture `attendance-correction.test.ts`):
 *  - 2026-12-07 = Senin  (weekday 1)
 *  - 2026-12-06 = Minggu (weekday 0)
 *  - 2026-12-12 = Sabtu  (weekday 6)
 *  - instans tersimpan 17:00 UTC 2026-12-05 (= 00:00 WIB 2026-12-06) = Minggu
 */
import { getDayIndexInJakarta, getCurrentYearInJakarta, getAvailableReportYears, getHolidayTimeStatus, addDaysToDateString } from "./utils";

describe("addDaysToDateString", () => {
  it("2026-12-17 + 1 hari → 2026-12-18", () => {
    expect(addDaysToDateString("2026-12-17", 1)).toBe("2026-12-18");
  });

  it("akhir tahun: 2026-12-31 + 1 hari → 2027-01-01", () => {
    expect(addDaysToDateString("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("tahun kabisat: 2028-02-28 + 1 hari → 2028-02-29", () => {
    expect(addDaysToDateString("2028-02-28", 1)).toBe("2028-02-29");
  });

  it("tahun biasa: 2026-02-28 + 1 hari → 2026-03-01", () => {
    expect(addDaysToDateString("2026-02-28", 1)).toBe("2026-03-01");
  });

  it("input kosong/invalid → ''", () => {
    expect(addDaysToDateString("", 1)).toBe("");
    expect(addDaysToDateString("bukan-tanggal", 1)).toBe("");
  });
});

describe("getDayIndexInJakarta", () => {
  it("tanggal kalender Senin 2026-12-07 → weekday 1 (Senin)", () => {
    expect(getDayIndexInJakarta("2026-12-07")).toBe(1);
  });

  it("tanggal kalender Minggu 2026-12-06 → weekday 0 (Minggu)", () => {
    expect(getDayIndexInJakarta("2026-12-06")).toBe(0);
  });

  it("tanggal kalender Sabtu 2026-12-12 → weekday 6 (Sabtu)", () => {
    expect(getDayIndexInJakarta("2026-12-12")).toBe(6);
  });

  it("instans tersimpan (17:00 UTC D-1) → weekday hari kalender Jakarta", () => {
    // 00:00 WIB 2026-12-06 (Minggu) tersimpan sebagai 17:00 UTC 2026-12-05.
    const stored = new Date(Date.UTC(2026, 11, 5, 17, 0, 0, 0));
    expect(getDayIndexInJakarta(stored)).toBe(0);
  });

  it("input kosong/invalid → -1", () => {
    expect(getDayIndexInJakarta("")).toBe(-1);
    expect(getDayIndexInJakarta(undefined)).toBe(-1);
    expect(getDayIndexInJakarta(null)).toBe(-1);
    expect(getDayIndexInJakarta("bukan-tanggal")).toBe(-1);
  });
});

describe("getCurrentYearInJakarta (WIB rollover)", () => {
  afterEach(() => vi.useRealTimers());

  it("23:59:00 WIB 31 Des 2026 (= 16:59 UTC) masih 2026", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 31, 16, 59, 0)));
    expect(getCurrentYearInJakarta()).toBe(2026);
  });

  it("00:00:01 WIB 1 Jan 2027 (= 17:00:01 UTC 31 Des) = 2027", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 31, 17, 0, 1)));
    expect(getCurrentYearInJakarta()).toBe(2027);
  });

  it("tanggal eksplisit tanpa fake-timer: 2030 → 2030", () => {
    expect(getCurrentYearInJakarta(new Date(Date.UTC(2030, 5, 15, 0, 0)))).toBe(2030);
  });
});

describe("getHolidayTimeStatus", () => {
  afterEach(() => vi.useRealTimers());

  // Libur tersimpan sebagai instans tengah malam UTC hari kalender D
  // (= 07:00 WIB hari D), sehingga batas status dihitung per hari WIB.
  // Pin "now" di 09:00 WIB 2026-12-06 → hari Jakarta = 12-06,
  // dayStart = 17:00 UTC 12-05, dayEndExclusive = 17:00 UTC 12-06.
  function pinNow() {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 6, 2, 0, 0))); // 09:00 WIB 2026-12-06
  }

  it("hari libur mendatang (12-08) → Mendatang", () => {
    pinNow();
    const stored = new Date(Date.UTC(2026, 11, 8)); // 12-08
    expect(getHolidayTimeStatus(stored, stored)).toBe("Mendatang");
  });

  it("hari libur hari ini (12-06, satu hari) → Berlangsung", () => {
    pinNow();
    const stored = new Date(Date.UTC(2026, 11, 6)); // 12-06
    expect(getHolidayTimeStatus(stored, stored)).toBe("Berlangsung");
  });

  it("hari libur yang sudah lewat (12-05) → Selesai", () => {
    pinNow();
    const stored = new Date(Date.UTC(2026, 11, 5)); // 12-05
    expect(getHolidayTimeStatus(stored, stored)).toBe("Selesai");
  });

  it("multi-hari (12-05 s.d. 12-07) masih Berlangsung pada hari 12-06", () => {
    pinNow();
    const start = new Date(Date.UTC(2026, 11, 5));
    const end = new Date(Date.UTC(2026, 11, 7));
    expect(getHolidayTimeStatus(start, end)).toBe("Berlangsung");
  });

  it("multi-hari (12-05 s.d. 12-07) → Selesai setelah tanggal akhir (12-08)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 8, 2, 0, 0))); // 09:00 WIB 2026-12-08
    const start = new Date(Date.UTC(2026, 11, 5));
    const end = new Date(Date.UTC(2026, 11, 7));
    expect(getHolidayTimeStatus(start, end)).toBe("Selesai");
  });

  it("input string 'YYYY-MM-DD' diperlakukan sebagai tengah malam UTC", () => {
    pinNow(); // hari Jakarta = 12-06
    expect(getHolidayTimeStatus("2026-12-08", "2026-12-08")).toBe("Mendatang");
    expect(getHolidayTimeStatus("2026-12-06", "2026-12-06")).toBe("Berlangsung");
    expect(getHolidayTimeStatus("2026-12-05", "2026-12-05")).toBe("Selesai");
  });

  it("status berubah hanya di batas hari WIB (Asia/Jakarta), bukan tengah malam UTC", () => {
    // Libur satu hari 12-07 (tersimpan 00:00 UTC 12-07).
    const stored = new Date(Date.UTC(2026, 11, 7));

    // 23:59 WIB 12-06 (= 16:59 UTC 12-06): hari Jakarta masih 12-06 → Mendatang.
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 6, 16, 59, 0)));
    expect(getHolidayTimeStatus(stored, stored)).toBe("Mendatang");

    // 00:00 WIB 12-07 (= 17:00 UTC 12-06): hari Jakarta 12-07 → Berlangsung.
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 6, 17, 0, 0)));
    expect(getHolidayTimeStatus(stored, stored)).toBe("Berlangsung");
  });
});

describe("getAvailableReportYears", () => {
  afterEach(() => vi.useRealTimers());

  it("tahun berjalan 2026 → [2026] (terbaru dulu)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 31, 16, 59, 0)));
    expect(getAvailableReportYears()).toEqual([2026]);
  });

  it("tahun berjalan 2027 → [2027, 2026]", () => {
    expect(getAvailableReportYears(new Date(Date.UTC(2027, 0, 1, 0, 0)))).toEqual([2027, 2026]);
  });

  it("tahun berjalan 2028 → [2028, 2027, 2026]", () => {
    expect(getAvailableReportYears(new Date(Date.UTC(2028, 0, 1, 0, 0)))).toEqual([2028, 2027, 2026]);
  });

  it("tahun berjalan 2030 → seluruh tahun dari 2030 sampai 2026", () => {
    expect(getAvailableReportYears(new Date(Date.UTC(2030, 0, 1, 0, 0)))).toEqual([2030, 2029, 2028, 2027, 2026]);
  });

  it("tahun berjalan 2040 → seluruh tahun dari 2040 sampai 2026", () => {
    const years = getAvailableReportYears(new Date(Date.UTC(2040, 0, 1, 0, 0)));
    expect(years.length).toBe(15); // 2040 - 2026 + 1 = 15
    expect(years[0]).toBe(2040);
    expect(years[years.length - 1]).toBe(2026);
    // Verify all years are present in descending order
    for (let i = 0; i < years.length; i++) {
      expect(years[i]).toBe(2040 - i);
    }
  });

  it("urutan tahun selalu terbaru ke terlama", () => {
    const years = getAvailableReportYears(new Date(Date.UTC(2035, 5, 15, 0, 0)));
    for (let i = 0; i < years.length - 1; i++) {
      expect(years[i]).toBeGreaterThan(years[i + 1]);
    }
  });

  it("tahun di bawah 2026 menghasilkan array kosong", () => {
    expect(getAvailableReportYears(new Date(Date.UTC(2025, 11, 31, 16, 59, 0)))).toEqual([]);
    expect(getAvailableReportYears(new Date(Date.UTC(2020, 0, 1, 0, 0)))).toEqual([]);
  });

  it("penentuan tahun tetap mengikuti zona waktu Asia/Jakarta", () => {
    // 23:59:00 WIB 31 Des 2026 (= 16:59 UTC) masih 2026
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 31, 16, 59, 0)));
    expect(getAvailableReportYears()).toEqual([2026]);
  });
});
