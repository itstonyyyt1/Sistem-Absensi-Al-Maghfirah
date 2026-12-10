/*
 * Pure calculation helpers for the Admin Dashboard donut chart.
 *
 * Kept out of the component so the percentage math can be unit tested
 * without a DOM. These functions own the category mapping and the
 * "Tepat Waktu + Terlambat" attendance formula.
 */

export interface DonutStats {
  totalKaryawan: number;
  hadir: number;
  terlambat: number;
  tidakHadir: number;
  izin: number;
  sakit: number;
  cuti: number;
  tepatWaktu: number;
}

export interface DonutSegment {
  label: string;
  value: number;
  color: string;
}

const num = (v: number): number => (Number.isFinite(v) ? v : 0);

// Six mutually-exclusive categories. `tepatWaktu` counts status `hadir`
// and `terlambat` counts status `terlambat`, so no employee is counted in
// two categories. The combined "Hadir" category is intentionally absent.
export const DONUT_CATEGORY_ORDER: readonly string[] = [
  "Tepat Waktu",
  "Terlambat",
  "Izin",
  "Sakit",
  "Cuti",
  "Tidak Hadir",
];

const CATEGORY_COLORS: Record<string, string> = {
  "Tepat Waktu": "#10b981",
  "Terlambat": "#06b6d4",
  "Izin": "#f59e0b",
  "Sakit": "#6366f1",
  "Cuti": "#a855f7",
  "Tidak Hadir": "#94a3b8",
};

const CATEGORY_VALUES: Record<string, (s: DonutStats) => number> = {
  "Tepat Waktu": (s) => num(s.tepatWaktu),
  Terlambat: (s) => num(s.terlambat),
  Izin: (s) => num(s.izin),
  Sakit: (s) => num(s.sakit),
  Cuti: (s) => num(s.cuti),
  "Tidak Hadir": (s) => num(s.tidakHadir),
};

export function buildDonutSegments(stats: DonutStats): DonutSegment[] {
  return DONUT_CATEGORY_ORDER.map((label) => ({
    label,
    value: CATEGORY_VALUES[label](stats),
    color: CATEGORY_COLORS[label],
  }));
}

/**
 * Persentase Kehadiran = (Tepat Waktu + Terlambat) / Total Karyawan Aktif * 100.
 * Returns 0 when there are no active employees to avoid division by zero.
 */
export function attendancePercent(stats: DonutStats): number {
  const total = num(stats.totalKaryawan);
  if (total <= 0) return 0;
  const present = num(stats.tepatWaktu) + num(stats.terlambat);
  return Math.round((present / total) * 100);
}
