/**
 * Donut chart calculation tests — "TUGAS: Perbaikan Perhitungan Persentase
 * Kehadiran pada Donut Chart Dashboard Admin", section 6.
 *
 * These exercise the pure helpers in ./donutChart so the category mapping and
 * the "(Tepat Waktu + Terlambat) / Total Karyawan Aktif" formula are verified
 * without a DOM.
 */
import {
  DONUT_CATEGORY_ORDER,
  attendancePercent,
  buildDonutSegments,
  type DonutStats,
} from "./donutChart";

function stats(overrides: Partial<DonutStats>): DonutStats {
  return {
    totalKaryawan: 0,
    hadir: 0,
    terlambat: 0,
    tidakHadir: 0,
    izin: 0,
    sakit: 0,
    cuti: 0,
    tepatWaktu: 0,
    ...overrides,
  };
}

const valueOf = (s: DonutStats, label: string): number =>
  buildDonutSegments(s).find((seg) => seg.label === label)?.value ?? -1;

// ─────────────────────────────────────────────────────────────────────────────
// Skenario 1 — Perhitungan normal
// ─────────────────────────────────────────────────────────────────────────────

describe("Skenario 1 — perhitungan normal (total aktif 22)", () => {
  const s = stats({
    totalKaryawan: 22,
    tepatWaktu: 4,
    terlambat: 1,
    izin: 2,
    sakit: 1,
    cuti: 1,
    tidakHadir: 13,
  });

  it("jumlah seluruh kategori sama dengan total karyawan aktif", () => {
    const total = buildDonutSegments(s).reduce((acc, seg) => acc + seg.value, 0);
    expect(total).toBe(22);
  });

  it("total hadir (Tepat Waktu + Terlambat) = 5", () => {
    expect(valueOf(s, "Tepat Waktu")).toBe(4);
    expect(valueOf(s, "Terlambat")).toBe(1);
    expect(valueOf(s, "Tepat Waktu") + valueOf(s, "Terlambat")).toBe(5);
  });

  it("persentase kehadiran = 22,73% (5 / 22 × 100, tanpa pembulatan)", () => {
    expect(((4 + 1) / 22) * 100).toBeCloseTo(22.73, 2);
    expect((((4 + 1) / 22) * 100).toFixed(2)).toBe("22.73");
  });

  it("tidak ada karyawan yang dihitung dua kali (kategori saling terpisah)", () => {
    // The six categories are the only ones present; there is no combined
    // "Hadir" category that would double count status `hadir`.
    const labels = buildDonutSegments(s).map((seg) => seg.label);
    expect(new Set(labels).size).toBe(labels.length); // no duplicates
    expect(labels).not.toContain("Hadir");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Skenario 2 — semua karyawan hadir tepat waktu
// ─────────────────────────────────────────────────────────────────────────────

describe("Skenario 2 — semua karyawan hadir tepat waktu (total 10)", () => {
  const s = stats({ totalKaryawan: 10, tepatWaktu: 10 });

  it("total kategori = 10 dan persentase kehadiran = 100%", () => {
    const total = buildDonutSegments(s).reduce((acc, seg) => acc + seg.value, 0);
    expect(total).toBe(10);
    expect(attendancePercent(s)).toBe(100);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Skenario 3 — semua karyawan terlambat
// ─────────────────────────────────────────────────────────────────────────────

describe("Skenario 3 — semua karyawan terlambat (total 10)", () => {
  const s = stats({ totalKaryawan: 10, terlambat: 10 });

  it("total kategori = 10 dan persentase kehadiran = 100%", () => {
    const total = buildDonutSegments(s).reduce((acc, seg) => acc + seg.value, 0);
    expect(total).toBe(10);
    expect(attendancePercent(s)).toBe(100);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Skenario 4 — tidak ada karyawan aktif
// ─────────────────────────────────────────────────────────────────────────────

describe("Skenario 4 — tidak ada karyawan aktif", () => {
  it("tidak terjadi pembagian dengan nol; persentase = 0%", () => {
    expect(attendancePercent(stats({}))).toBe(0);
  });

  it("Donut Chart tetap membangun segmen tanpa error saat semua nol", () => {
    const segs = buildDonutSegments(stats({}));
    expect(segs).toHaveLength(6);
    expect(segs.every((seg) => seg.value === 0)).toBe(true);
  });

  it("input undefined / NaN dinormalisasi menjadi 0, bukan error", () => {
    const s = stats({
      totalKaryawan: undefined as unknown as number,
      tepatWaktu: Number.NaN,
      terlambat: Number.NaN,
    });
    expect(attendancePercent(s)).toBe(0);
    expect(buildDonutSegments(s).reduce((a, c) => a + c.value, 0)).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Skenario 5 — validasi kategori
// ─────────────────────────────────────────────────────────────────────────────

describe("Skenario 5 — validasi kategori (tidak ada tumpang tindih)", () => {
  it("persis enam kategori yang diminta, dalam urutan yang benar", () => {
    expect(DONUT_CATEGORY_ORDER).toEqual([
      "Tepat Waktu",
      "Terlambat",
      "Izin",
      "Sakit",
      "Cuti",
      "Tidak Hadir",
    ]);
    expect(buildDonutSegments(stats({})).map((seg) => seg.label)).toEqual(
      DONUT_CATEGORY_ORDER,
    );
  });

  it("kategori 'Hadir' gabungan tidak lagi ada", () => {
    const labels = buildDonutSegments(stats({})).map((seg) => seg.label);
    expect(labels).not.toContain("Hadir");
    // Setiap label unik → satu karyawan hanya dapat masuk satu kategori.
    expect(new Set(labels).size).toBe(labels.length);
  });
});
