// Skenario 14–16: laporan bulanan/tahunan & rekap dihitung ulang dari data
// hari libur TERBARU setiap kali dipanggil (query hidup, tanpa cache),
// sehingga perubahan admin (tambah, edit, hapus soft-delete) langsung
// tercermin; catatan absensi aktual tidak pernah disentuh.
//
// Mock db.holidays.findMany harus membedakan dua bentuk query:
//  - { jenis: 'rutin', deletedAt: null }        → hari libur rutin (pola hari)
//  - { jenis: { not: 'rutin' }, deletedAt: null } → libur admin; hormati
//    soft-delete dengan memfilter fixture ber-flag deletedAt.

const routine = {
  id: 'hol-rutin',
  nama: 'Hari Rutin',
  namaHari: JSON.stringify(['Sabtu', 'Minggu']),
  deletedAt: null,
};

let adminHolidays: any[] = [];
let deletedFlag = false;

const stores = {
  holidays: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(async (args: any) => {
      const w = args?.where ?? {};
      if (w.jenis === 'rutin') {
        // Routine rows always live (they are the pattern, not a dated record)
        return w.deletedAt === null ? [routine] : [];
      }
      if (w.jenis?.not === 'rutin') {
        // Honor the soft-delete flag so a simulated delete changes the next call
        return deletedFlag ? [] : adminHolidays.map(h => ({ ...h }));
      }
      return [];
    }),
  },
};
vi.mock('@/lib/db', () => ({
  getDb: vi.fn(() => ({ holidays: stores.holidays })),
}));

// data.ts adalah modul client; di sini hanya tipenya yang dipakai
vi.mock('@/components/absensi/shared/data', () => ({}));

import * as reportSvc from './report.service';
import * as routineSvc from './routine-holiday.service';

// Helper reset antar skenario
function reset() {
  deletedFlag = false;
  adminHolidays = [];
  stores.holidays.findMany.mockClear();
}

// Hari kerja baseline Desember 2026 (rutin = Sabtu & Minggu):
// 31 hari kalender − 8 akhir pekan (4 Sabtu: 5,12,19,26 + 4 Minggu:
// 6,13,20,27) = 23
describe("skenario 14 — laporan bulanan memakai data hari libur terbaru", () => {
  beforeEach(reset);

  it("baseline: tanpa libur admin → 23 hari kerja", async () => {
    const days = await reportSvc.getWorkingDaysForMonth(12, 2026);
    expect(days).toBe(23);
  });

  it("tambah libur admin 12-08 (Selasa) → 22", async () => {
    adminHolidays.push({
      tanggalMulai: new Date(Date.UTC(2026, 11, 8)),
      tanggalSelesai: new Date(Date.UTC(2026, 11, 8)),
    });
    const days = await reportSvc.getWorkingDaysForMonth(12, 2026);
    expect(days).toBe(22);
  });

  it("edit: perpanjang libur jadi 12-08 s.d. 12-09 (Rabu) → 21", async () => {
    adminHolidays = [
      {
        tanggalMulai: new Date(Date.UTC(2026, 11, 8)),
        tanggalSelesai: new Date(Date.UTC(2026, 11, 9)),
      },
    ];
    const days = await reportSvc.getWorkingDaysForMonth(12, 2026);
    expect(days).toBe(21);
  });

  it("hapus (soft delete) libur → kembali ke baseline 23", async () => {
    adminHolidays = [
      {
        tanggalMulai: new Date(Date.UTC(2026, 11, 8)),
        tanggalSelesai: new Date(Date.UTC(2026, 11, 8)),
      },
    ];
    deletedFlag = true; // baris terhapus lunak: query deletedAt: null tak lagi
    // mengembalikan data
    const days = await reportSvc.getWorkingDaysForMonth(12, 2026);
    expect(days).toBe(23);
  });

  it("libur di bulan lain tidak memengaruhi jumlah bulan ini", async () => {
    adminHolidays.push({
      tanggalMulai: new Date(Date.UTC(2026, 0, 15)),
      tanggalSelesai: new Date(Date.UTC(2026, 0, 16)),
    });
    const days = await reportSvc.getWorkingDaysForMonth(12, 2026);
    expect(days).toBe(23);
  });
});

describe("skenario 15 — laporan tahunan memakai data hari libur terbaru", () => {
  beforeEach(reset);

  it("setelah tambah libur 12-08 (Selasa), selisih tahun = selisih bulan (1 hari)", async () => {
    const baseline = await reportSvc.getWorkingDaysForYear(2026);
    adminHolidays.push({
      tanggalMulai: new Date(Date.UTC(2026, 11, 8)),
      tanggalSelesai: new Date(Date.UTC(2026, 11, 8)),
    });
    const after = await reportSvc.getWorkingDaysForYear(2026);
    expect(after).toBe(baseline - 1);
  });

  it("setelah hapus (soft delete) libur, tahun kembali ke nilai sebelum tambah", async () => {
    const baseline = await reportSvc.getWorkingDaysForYear(2026);
    adminHolidays.push({
      tanggalMulai: new Date(Date.UTC(2026, 11, 8)),
      tanggalSelesai: new Date(Date.UTC(2026, 11, 9)),
    });
    const withHoliday = await reportSvc.getWorkingDaysForYear(2026);
    deletedFlag = true;
    const restored = await reportSvc.getWorkingDaysForYear(2026);
    expect(withHoliday).toBe(baseline - 2);
    expect(restored).toBe(baseline);
  });
});

describe("skenario 16 — rekap/ekspor dihitung dari data terbaru (tanpa cache)", () => {
  beforeEach(reset);

  it("setiap pemanggilan meng-query ulang db (hasil tidak dikunci)", async () => {
    adminHolidays = [
      {
        tanggalMulai: new Date(Date.UTC(2026, 11, 8)),
        tanggalSelesai: new Date(Date.UTC(2026, 11, 8)),
      },
    ];
    const first = await reportSvc.getWorkingDaysForMonth(12, 2026);

    // Data berubah di belakang: admin memperpanjang libur s.d. 12-09
    adminHolidays = [
      {
        tanggalMulai: new Date(Date.UTC(2026, 11, 8)),
        tanggalSelesai: new Date(Date.UTC(2026, 11, 9)),
      },
    ];
    const second = await reportSvc.getWorkingDaysForMonth(12, 2026);

    expect(first).toBe(22);
    expect(second).toBe(21); // pemanggilan kedua melihat data terbaru
    // Query live: findMany dipanggil ulang untuk data non-rutin
    const nonRutinCalls = stores.holidays.findMany.mock.calls.filter(
      c => c[0]?.where?.jenis?.not === 'rutin'
    );
    expect(nonRutinCalls.length).toBe(2);
    // Query selalu menyaring soft delete
    expect(nonRutinCalls.every(c => c[0].where.deletedAt === null)).toBe(true);
  });
});

describe("ketahanan (skenario 13 lanjutan — rekap tidak menyentuh absensi)", () => {
  beforeEach(reset);

  it("perhitungan hari kerja hanya membaca tabel holidays", async () => {
    adminHolidays = [
      {
        tanggalMulai: new Date(Date.UTC(2026, 11, 8)),
        tanggalSelesai: new Date(Date.UTC(2026, 11, 8)),
      },
    ];
    await reportSvc.getWorkingDaysForMonth(12, 2026);
    await routineSvc.getRoutineHolidayDays();

    // Tidak ada operasi create/update/delete pada model lain apa pun:
    // mock getDb hanya mengekspos model `holidays`, sehingga call apa pun ke
    // model lain akan melempar — lewatnya test ini membuktikan hanya
    // read-only terhadap holidays terjadi.
    expect(stores.holidays.findUnique).not.toHaveBeenCalled();
    expect(stores.holidays.findFirst).not.toHaveBeenCalled();
  });
});
