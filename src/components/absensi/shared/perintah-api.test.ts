import {
  daySerial,
  hitungJangkaWaktuHari,
  urutanTanggalValid,
  formatTanggalIndo,
  rentangTanggalIndo,
  ringkasanPeserta,
  type PesertaPerintah,
} from "./perintah-api";

function pesertaMock(
  n: number,
  prefix = "Karyawan"
): PesertaPerintah[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `p-${i + 1}`,
    employeeId: `e-${i + 1}`,
    perintahId: "cmd-1",
    namaSnapshot: `${prefix} ${i + 1}`,
    jabatanSnapshot: "Staff",
    createdAt: "2026-12-18T00:00:00.000Z",
  }));
}

describe("daySerial", () => {
  it("mengonversi YYYY-MM-DD menjadi serial UTC konsisten (lokal-safe)", () => {
    const a = daySerial("2026-01-15");
    const b = daySerial("2026-01-16");
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect(Number(b!) - Number(a!)).toBe(86_400_000);
  });

  it("toleransi whitespace di sekitar tanggal", () => {
    expect(daySerial("  2026-01-15  ")).toEqual(daySerial("2026-01-15"));
  });

  it("return null untuk format tidak valid", () => {
    expect(daySerial("15-01-2026")).toBeNull();
    expect(daySerial("2026/01/15")).toBeNull();
    expect(daySerial("2026-1-15")).toBeNull();
    expect(daySerial("")).toBeNull();
    expect(daySerial("abc")).toBeNull();
  });

  it("return null untuk tanggal yang tidak eksis (overflow bulan)", () => {
    expect(daySerial("2026-02-31")).toBeNull();
    expect(daySerial("2026-04-31")).toBeNull();
    expect(daySerial("2026-13-01")).toBeNull();
  });

  it("menerima 29 Feb tahun kabisat", () => {
    expect(daySerial("2028-02-29")).not.toBeNull();
    expect(daySerial("2026-02-29")).toBeNull();
  });
});

describe("hitungJangkaWaktuHari", () => {
  it("menghitung jumlah hari INKLUSIF", () => {
    // 15 Jan s/d 15 Jan = 1 hari
    expect(hitungJangkaWaktuHari("2026-01-15", "2026-01-15")).toBe(1);
    // 15 Jan s/d 17 Jan = 3 hari
    expect(hitungJangkaWaktuHari("2026-01-15", "2026-01-17")).toBe(3);
    // 12 Des s/d 31 Des = 20 hari
    expect(hitungJangkaWaktuHari("2026-12-12", "2026-12-31")).toBe(20);
  });

  it("memotong batas bulan dan tahun", () => {
    expect(hitungJangkaWaktuHari("2025-12-30", "2026-01-02")).toBe(4);
    expect(hitungJangkaWaktuHari("2026-01-31", "2026-02-01")).toBe(2);
    expect(hitungJangkaWaktuHari("2026-03-31", "2026-04-02")).toBe(3);
  });

  it("return null bila tanggalMulai > tanggalSelesai", () => {
    expect(hitungJangkaWaktuHari("2026-01-16", "2026-01-15")).toBeNull();
  });

  it("return null untuk input kosong / format tidak valid", () => {
    expect(hitungJangkaWaktuHari("", "2026-01-15")).toBeNull();
    expect(hitungJangkaWaktuHari("2026-01-15", "")).toBeNull();
    expect(hitungJangkaWaktuHari("not-a-date", "2026-01-15")).toBeNull();
  });

  it("return null bila salah satu tanggal tidak eksis", () => {
    expect(hitungJangkaWaktuHari("2026-02-31", "2026-03-01")).toBeNull();
    expect(hitungJangkaWaktuHari("2026-01-01", "2026-02-31")).toBeNull();
  });
});

describe("urutanTanggalValid", () => {
  it("true bila mulai <= selesai dan keduanya valid", () => {
    expect(urutanTanggalValid("2026-01-15", "2026-01-15")).toBe(true);
    expect(urutanTanggalValid("2026-01-15", "2026-01-17")).toBe(true);
  });

  it("false bila mulai > selesai atau format tidak valid", () => {
    expect(urutanTanggalValid("2026-01-17", "2026-01-15")).toBe(false);
    expect(urutanTanggalValid("", "2026-01-15")).toBe(false);
    expect(urutanTanggalValid("2026-02-31", "2026-03-01")).toBe(false);
  });
});

describe("formatTanggalIndo", () => {
  it("memformat ISO date jadi tanggal panjang Indonesia", () => {
    expect(formatTanggalIndo("2026-12-18T00:00:00.000Z")).toBe(
      "18 Desember 2026"
    );
  });

  it("return input mentah bila bukan tanggal valid", () => {
    expect(formatTanggalIndo("bukan-tanggal")).toBe("bukan-tanggal");
  });
});

describe("rentangTanggalIndo", () => {
  it("menggabungkan dua tanggal dengan 's/d'", () => {
    expect(rentangTanggalIndo("2026-12-18T00:00:00.000Z", "2026-12-20T00:00:00.000Z")).toBe(
      "18 Desember 2026 s/d 20 Desember 2026"
    );
  });
});

describe("ringkasanPeserta", () => {
  it("'-' bila kosong", () => {
    expect(ringkasanPeserta([])).toBe("-");
  });

  it("nama saja bila satu peserta", () => {
    expect(ringkasanPeserta(pesertaMock(1, "Andi"))).toBe("Andi 1");
  });

  it("'Nama +N' bila lebih dari satu peserta", () => {
    expect(ringkasanPeserta(pesertaMock(3, "Budi"))).toBe("Budi 1 +2");
    expect(ringkasanPeserta(pesertaMock(5, "Citra"))).toBe("Citra 1 +4");
  });
});
