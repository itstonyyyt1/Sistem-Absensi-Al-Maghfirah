// Pengujian manajemen hari libur oleh admin: edit/hapus aman (soft delete),
// audit log sebelum/sesudah, cek dampak absensi, dan invarian catatan absensi.
//
// Konvensi penyimpanan: tanggalMulai/tanggalSelesai hari libur adalah instans
// tengah malam UTC dari hari kalender (00:00 WIB hari D = 00:00 UTC hari D).
// Catatan absensi HANYA dibaca (findMany) — tidak ada create/update/delete
// terhadap tabel attendances di path edit/hapus hari libur.

// Vitest globals available via globals: true in vitest.config.ts
// No explicit imports from 'vitest' to avoid Node v24 / vitest 5.x compatibility issues
const stores = {
  holidays: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    create: vi.fn(),
    delete: vi.fn(),
    count: vi.fn(),
  },
  attendances: {
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
  },
  admin_activity_logs: {
    create: vi.fn(),
  },
};

// ===== Lapisan state in-memory (untuk membuktikan rollback secara perilaku) =====
// holidayRows meniru tabel Holidays; logRows meniru tabel admin_activity_logs.
// Store update/create memodifikasi holidayRows secara nyata, dan create log
// push ke logRows. Mock $transaction mengambil snapshot keduanya sebelum
// callback; bila callback reject, snapshot di-restore (semantik rollback Prisma).
const holidayRows: Record<string, any> = {};
const logRows: any[] = [];
let logSeq = 0;
const $transactionMock = vi.fn();

vi.mock('@/lib/db', () => ({
  getDb: vi.fn(() => ({
    holidays: stores.holidays,
    attendances: stores.attendances,
    admin_activity_logs: stores.admin_activity_logs,
    $transaction: $transactionMock,
  })),
}));

import * as svc from './holiday.service';

// Clone mendalam yang mempertahankan objek Date. Rollback transaksi memakai
// snapshot state in-memory; JSON round-trip akan mengubah Date menjadi string
// ISO (memecahkan asersi `.getTime()` setelah rollback), jadi gunakan
// deep-clone yang memugar instance Date apa adanya.
function deepClone(value: any): any {
  if (value instanceof Date) return new Date(value.getTime());
  if (Array.isArray(value)) return value.map(deepClone);
  if (value && typeof value === 'object') {
    const out: any = {};
    for (const [k, v] of Object.entries(value)) out[k] = deepClone(v);
    return out;
  }
  return value;
}

// Helper: dua rentang [rowMulai, rowSelesai] dan [gte, lte] "overlap" menurut
// formula interval standar: row.tanggalMulai <= lte DAN row.tanggalSelesai >= gte.
function matchInterval(r: any, lte: number, gte: number): boolean {
  return r.tanggalMulai.getTime() <= lte && r.tanggalSelesai.getTime() >= gte;
}

beforeEach(() => {
  vi.clearAllMocks();
  logSeq = 0;
  // Bersihkan kunci lama antar-test agar state in-memory tidak terkontaminasi
  Object.keys(holidayRows).forEach(k => delete holidayRows[k]);
  // Seeding baris dasar untuk skenario lama (hol-1) & invarian state
  holidayRows['hol-1'] = {
    id: 'hol-1',
    nama: 'Libur Ulang Tahun Kantor',
    tanggalMulai: new Date(Date.UTC(2026, 11, 8)),
    tanggalSelesai: new Date(Date.UTC(2026, 11, 9)),
    jenis: 'nasional',
    keterangan: 'Peringatan ulang tahun kantor',
    namaHari: JSON.stringify([]),
    createdAt: new Date(Date.UTC(2026, 10, 1)),
    updatedAt: new Date(Date.UTC(2026, 10, 1)),
    deletedAt: null,
  };
  logRows.length = 0;

  // findUnique hormati filter soft delete: bila `where.deletedAt` eksplisit
  // `null`, baris hanya dikembalikan bila masih aktif. Query audit
  // (mis. checkHolidayAttendanceImpact) tidak membawa kunci tersebut → baris
  // apa pun (termasuk soft-deleted) tetap dikembalikan, sesuai desain audit.
  stores.holidays.findUnique.mockImplementation(async ({ where }: any) => {
    const row = holidayRows[where.id];
    if (!row) return null;
    if (where.deletedAt === null && row.deletedAt != null) return null;
    return { ...row };
  });
  // findFirst dengan filter in-memory nyata: cek duplikat nama hanya pada
  // data aktif (nama + deletedAt: null) — baris soft-deleted TIDAK boleh
  // memblokir penggunaan ulang nama.
  stores.holidays.findFirst.mockImplementation(async ({ where }: any) => {
    const row = Object.values(holidayRows).find((r: any) =>
      (where.nama === undefined || r.nama === where.nama) &&
      (where.deletedAt === null ? r.deletedAt == null : true) &&
      (where.jenis === undefined ||
        (typeof where.jenis === 'object' && where.jenis !== null
          ? where.jenis.not === undefined || r.jenis !== where.jenis.not
          : r.jenis === where.jenis)));
    return row ? { ...row } : null;
  });
  // findMany dengan filter in-memory nyata. checkHolidayOverlap memakai dua
  // bentuk predikat overlap:
  //  (a) bentuk lama OR[0].tanggalMulai = { gte: A, lte: B }
  //  (b) bentuk standar interval:
  //       where.tanggalMulai = { lte: newEnd }   => row.tanggalMulai <= newEnd
  //       where.tanggalSelesai = { gte: newStart } => row.tanggalSelesai >= newStart
  // Kedua bentuk sama-sama "overlap bila row.tanggalMulai <= lte DAN
  // row.tanggalSelesai >= gte". Filter aktif (deletedAt: null), jenis, dan
  // id-not diterapkan di kedua cabang.
  stores.holidays.findMany.mockImplementation(async ({ where }: any) => {
    const matchJenis = (r: any) =>
      where.jenis === undefined ||
      (typeof where.jenis === 'object' && where.jenis !== null
        ? where.jenis.not === undefined || r.jenis !== where.jenis.not
        : r.jenis === where.jenis);
    const matchActive = (r: any) => (where.deletedAt === null ? r.deletedAt == null : true);
    const matchIdNot = (r: any) => where.id?.not === undefined || r.id !== where.id.not;
    // Tentukan batasan interval [gte, lte] sesuai bentuk predikat yang masuk.
    let gte = -Infinity;
    let lte = Infinity;
    let hasDateFilter = false;
    if (Array.isArray(where.OR)) {
      const a = where.OR[0]?.tanggalMulai;
      gte = a?.gte ? a.gte.getTime() : -Infinity;
      lte = a?.lte ? a.lte.getTime() : Infinity;
      hasDateFilter = true;
    } else if (
      where.tanggalMulai?.lte !== undefined ||
      where.tanggalSelesai?.gte !== undefined
    ) {
      lte = where.tanggalMulai?.lte ? where.tanggalMulai.lte.getTime() : Infinity;
      gte = where.tanggalSelesai?.gte ? where.tanggalSelesai.gte.getTime() : -Infinity;
      hasDateFilter = true;
    }
    return Object.values(holidayRows)
      .filter((r: any) =>
        matchActive(r) &&
        matchJenis(r) &&
        matchIdNot(r) &&
        (!hasDateFilter || matchInterval(r, lte, gte)))
      .map((r: any) => ({ ...r }));
  });
  stores.holidays.update.mockImplementation(async ({ where, data }: any) => {
    const row = holidayRows[where.id] ?? (holidayRows[where.id] = { id: where.id });
    Object.assign(row, data);
    return { ...row };
  });
  stores.holidays.create.mockImplementation(async ({ data }: any) => {
    const id = `hol-new-${logSeq + 1}`;
    holidayRows[id] = {
      id,
      ...data,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    };
    return { ...holidayRows[id] };
  });
  stores.attendances.findMany.mockResolvedValue([]);
  stores.admin_activity_logs.create.mockImplementation(async ({ data }: any) => {
    const entry = {
      id: `log-${++logSeq}`,
      ...data,
      createdAt: new Date(),
    };
    logRows.push(entry);
    return entry;
  });

  // Semantik Prisma interactive transaction: snapshot state sebelum callback;
  // bila callback reject → restore snapshot (rollback) lalu re-throw.
  // Parameter `options` dipertahankan apa adanya sehingga test dapat
  // memverifikasi isolation level lewat $transactionMock.mock.calls[i][1].
  $transactionMock.mockImplementation(async (cb: any, options?: any) => {
    const snapshotHolidays = deepClone(holidayRows);
    const snapshotLogs = deepClone(logRows);
    try {
      const result = await cb({
        holidays: stores.holidays,
        attendances: stores.attendances,
        admin_activity_logs: stores.admin_activity_logs,
      });
      return result;
    } catch (err) {
      // Rollback: kembalikan state in-memory ke snapshot (deep clone,
      // memugar instance Date apa adanya).
      Object.keys(holidayRows).forEach(k => delete holidayRows[k]);
      Object.assign(holidayRows, snapshotHolidays);
      logRows.length = 0;
      for (const entry of snapshotLogs) logRows.push(entry);
      throw err;
    }
  });
});

const H_2026_12_08 = new Date(Date.UTC(2026, 11, 8)); // 12-08 (tengah malam UTC)
const H_2026_12_09 = new Date(Date.UTC(2026, 11, 9)); // 12-09
const H_2026_12_05 = new Date(Date.UTC(2026, 11, 5)); // 12-05

function holidayRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'hol-1',
    nama: 'Libur Ulang Tahun Kantor',
    tanggalMulai: H_2026_12_08,
    tanggalSelesai: H_2026_12_09,
    jenis: 'nasional',
    keterangan: 'Peringatan ulang tahun kantor',
    namaHari: JSON.stringify([]),
    createdAt: new Date(Date.UTC(2026, 10, 1)),
    updatedAt: new Date(Date.UTC(2026, 10, 1)),
    deletedAt: null,
    ...overrides,
  } as any;
}

function lastLogMeta() {
  const call = stores.admin_activity_logs.create.mock.calls.at(-1)!;
  return JSON.parse(call[0].data.metadata as string);
}

describe("skenario 6 — edit hari libur mendatang", () => {
  it("perbarui tanggal dan menulis audit log UPDATE", async () => {
    stores.holidays.findUnique.mockResolvedValue(holidayRow());
    stores.holidays.update.mockResolvedValue(holidayRow());
    const updated = svc.updateHoliday(
      'hol-1',
      { tanggalMulai: H_2026_12_08, tanggalSelesai: H_2026_12_09 } as any,
      'admin-1'
    );

    const row: any = await updated;
    expect(stores.holidays.update).toHaveBeenCalledTimes(1);
    const arg = stores.holidays.update.mock.calls[0][0] as any;
    expect(arg.where).toEqual({ id: 'hol-1' });
    expect(arg.data.tanggalMulai).toBe(H_2026_12_08);
    expect(row.id).toBe('hol-1');

    // Audit log: actionType UPDATE, entityType holiday, adminId tercatat
    expect(stores.admin_activity_logs.create).toHaveBeenCalledTimes(1);
    const log = stores.admin_activity_logs.create.mock.calls[0][0].data;
    expect(log.adminId).toBe('admin-1');
    expect(log.actionType).toBe('UPDATE');
    expect(log.entityType).toBe('holiday');
    expect(log.entityId).toBe('hol-1');
  });
});

describe("skenario 7 — edit hari libur yang sudah lewat (tanpa catatan absensi)", () => {
  it("perbarui tanpa query atau modifikasi tabel attendances", async () => {
    stores.holidays.findUnique.mockResolvedValue(
      holidayRow({ tanggalMulai: H_2026_12_05, tanggalSelesai: H_2026_12_05 })
    );

    await svc.updateHoliday('hol-1', { keterangan: 'diperbarui' } as any, 'admin-1');

    expect(stores.holidays.update).toHaveBeenCalledTimes(1);
    expect(stores.attendances.findMany).not.toHaveBeenCalled();
    expect(stores.attendances.create).not.toHaveBeenCalled();
    expect(stores.attendances.update).not.toHaveBeenCalled();
    expect(stores.attendances.updateMany).not.toHaveBeenCalled();
    expect(stores.attendances.delete).not.toHaveBeenCalled();
    expect(stores.attendances.deleteMany).not.toHaveBeenCalled();
  });
});

describe("skenario 8 — edit hari libur historis dengan catatan absensi terkait", () => {
  it("tetap berhasil; catatan absensi tidak diubah", async () => {
    const past = holidayRow({ tanggalMulai: H_2026_12_05, tanggalSelesai: H_2026_12_05 });
    stores.holidays.findUnique.mockResolvedValue(past);
    // Ada absensi pada tanggal itu, tetapi path edit TIDAK membaca/menulis absensi
    stores.attendances.findMany.mockResolvedValue([
      {
        id: 'att-1',
        employeeId: 'emp-1',
        tanggal: new Date(Date.UTC(2026, 11, 4, 17, 0, 0)), // 00:00 WIB 12-05
        status: 'Hadir',
        employees: { name: 'Budi', nip: '111' },
      },
    ]);

    await svc.updateHoliday('hol-1', { keterangan: 'sejarahnya direvisi' } as any, 'admin-1');

    // Perubahan hanya menyentuh baris hari libur itu sendiri (soft field biasa)
    expect(stores.holidays.update.mock.calls[0][0].where).toEqual({ id: 'hol-1' });
    expect(stores.attendances.findMany).not.toHaveBeenCalled();
    expect(stores.attendances.create).not.toHaveBeenCalled();
    expect(stores.attendances.update).not.toHaveBeenCalled();
    expect(stores.attendances.updateMany).not.toHaveBeenCalled();
    expect(stores.attendances.delete).not.toHaveBeenCalled();
    expect(stores.attendances.deleteMany).not.toHaveBeenCalled();
  });
});

describe("skenario 9 — penghapusan hari libur tanpa catatan absensi terkait", () => {
  it("soft delete (deletedAt terisi), audit log mencatat impact 0", async () => {
    stores.holidays.findUnique.mockResolvedValue(holidayRow());
    stores.attendances.findMany.mockResolvedValue([]);
    stores.holidays.update.mockImplementation(async ({ data }: any) =>
      holidayRow({ ...data, id: 'hol-1' })
    );

    const deleted: any = await svc.deleteHoliday('hol-1', 'admin-2');

    expect(deleted.deletedAt).toBeInstanceOf(Date);
    const arg = stores.holidays.update.mock.calls[0][0] as any;
    expect(arg.data.deletedAt).toBeInstanceOf(Date);
    // Tidak ada hard delete
    expect(stores.holidays.delete).not.toHaveBeenCalled();

    // Query dampak memakai rentang hari libur + sisa 1 hari (akhir hari)
    const impactQuery = stores.attendances.findMany.mock.calls[0][0] as any;
    expect(impactQuery.where.tanggal.gte.getTime()).toBe(H_2026_12_08.getTime());
    expect(impactQuery.where.tanggal.lte.getTime()).toBe(
      H_2026_12_09.getTime() + 86_399_999
    );

    const meta = lastLogMeta();
    expect(meta.deletedHoliday.nama).toBe('Libur Ulang Tahun Kantor');
    expect(meta.attendanceImpact.count).toBe(0);
    expect(meta.attendanceImpact.details).toEqual([]);
  });
});

describe("skenario 10 — penghapusan hari libur dengan catatan absensi terkait", () => {
  it("tetap soft delete, tetapi audit log membawa detail dampak", async () => {
    const inRange = new Date(Date.UTC(2026, 11, 8)); // 00:00 WIB 12-09
    stores.holidays.findUnique.mockResolvedValue(holidayRow());
    stores.attendances.findMany.mockResolvedValue([
      {
        id: 'att-1',
        employeeId: 'emp-1',
        tanggal: inRange,
        status: 'Izin',
        employees: { name: 'Budi', nip: '111' },
      },
      {
        id: 'att-2',
        employeeId: 'emp-2',
        tanggal: inRange,
        status: 'Cuti',
        employees: { name: 'Sari', nip: '222' },
      },
    ]);
    stores.holidays.update.mockImplementation(async ({ data }: any) =>
      holidayRow({ ...data, id: 'hol-1' })
    );

    await svc.deleteHoliday('hol-1', 'admin-2');

    // Catatan absensi HANYA dibaca — tidak ada mutasi apa pun
    expect(stores.attendances.create).not.toHaveBeenCalled();
    expect(stores.attendances.update).not.toHaveBeenCalled();
    expect(stores.attendances.updateMany).not.toHaveBeenCalled();
    expect(stores.attendances.delete).not.toHaveBeenCalled();
    expect(stores.attendances.deleteMany).not.toHaveBeenCalled();
    expect(stores.holidays.delete).not.toHaveBeenCalled();

    const meta = lastLogMeta();
    expect(meta.attendanceImpact.count).toBe(2);
    expect(meta.attendanceImpact.details).toEqual([
      expect.objectContaining({ id: 'att-1', userName: 'Budi', userNip: '111' }),
      expect.objectContaining({ id: 'att-2', userName: 'Sari', userNip: '222' }),
    ]);
  });
});

describe("skenario 11 — audit log menyimpan nilai sebelum dan sesudah perubahan", () => {
  it("metadata UPDATE memuat { before, after } lengkap", async () => {
    stores.holidays.findUnique.mockResolvedValue(holidayRow());
    const updatedRow = holidayRow({
      nama: 'Libur Ulang Tahun Kantor (Revisi)',
      tanggalMulai: H_2026_12_09,
      keterangan: 'direvisi',
    });
    stores.holidays.update.mockResolvedValue(updatedRow);

    await svc.updateHoliday(
      'hol-1',
      {
        nama: 'Libur Ulang Tahun Kantor (Revisi)',
        tanggalMulai: H_2026_12_09,
        tanggalSelesai: H_2026_12_09,
        keterangan: 'direvisi',
      } as any,
      'admin-1'
    );

    const meta = lastLogMeta();
    // Nilai tersimpan lewat JSON.stringify: Date → ISO string
    expect(meta.before.nama).toBe('Libur Ulang Tahun Kantor');
    expect(new Date(meta.before.tanggalMulai).getTime()).toBe(H_2026_12_08.getTime());
    expect(meta.after.nama).toBe('Libur Ulang Tahun Kantor (Revisi)');
    expect(new Date(meta.after.tanggalMulai).getTime()).toBe(H_2026_12_09.getTime());
    expect(meta.after.keterangan).toBe('direvisi');
  });
});

describe("skenario 12 — audit log mencatat Admin dan waktu perubahan", () => {
  it("baris log membawa adminId dan action; createdAt di-set oleh database", async () => {
    stores.holidays.findUnique.mockResolvedValue(holidayRow());

    await svc.deleteHoliday('hol-1', 'admin-9');

    const log = stores.admin_activity_logs.create.mock.calls[0][0].data;
    expect(log.adminId).toBe('admin-9');
    expect(log.actionType).toBe('DELETE');
    expect(log.action).toBe('Deleted holiday');
    // Waktu perubahan dicatat oleh DB (createdAt @default(now()) di Prisma),
    // jadi klien tidak mengirim stamp waktu — memastikan keakuratan server-side.
    expect(Object.keys(log)).not.toContain('createdAt');
  });
});

describe("skenario 13 — catatan absensi aktual tidak berubah akibat edit/hapus", () => {
  it("relasi database tetap utuh: hanya baris holiday yang di-soft-delete", async () => {
    stores.holidays.findUnique.mockResolvedValue(holidayRow());

    await svc.deleteHoliday('hol-1', 'admin-1');

    // Satu-satunya mutasi: set deletedAt pada baris holiday
    const updates = stores.holidays.update.mock.calls.map(c => c[0]) as any[];
    expect(updates).toHaveLength(1);
    expect(Object.keys(updates[0].data)).toEqual(['deletedAt']);
    // Tidak ada hard delete pada holiday atau attendances
    expect(stores.holidays.delete).not.toHaveBeenCalled();
    expect(stores.attendances.delete).not.toHaveBeenCalled();
    expect(stores.attendances.deleteMany).not.toHaveBeenCalled();
  });
});

// ===== Skenario transaksi: mutasi + audit log atomik (rollback terbukti secara perilaku) =====

describe("skenario 14 — UPDATE & DELETE berjalan dalam transaksi bersama audit log", () => {
  it("UPDATE sukses: baris holiday ter-update DAN log UPDATE tercatat (data+log konsisten)", async () => {
    await svc.updateHoliday('hol-1', { keterangan: 'revisi final' } as any, 'admin-1');

    expect(holidayRows['hol-1'].keterangan).toBe('revisi final');
    expect($transactionMock).toHaveBeenCalledTimes(1);
    expect(logRows).toHaveLength(1);
    expect(logRows[0].adminId).toBe('admin-1');
    expect(logRows[0].actionType).toBe('UPDATE');
    const meta = JSON.parse(logRows[0].metadata);
    expect(meta.before.keterangan).toBe('Peringatan ulang tahun kantor');
    expect(meta.after.keterangan).toBe('revisi final');
  });

  it("UPDATE dibatalkan saat audit log gagal: mutasi holiday di-rollback, log tidak tercatat", async () => {
    stores.admin_activity_logs.create.mockRejectedValueOnce(new Error('log write failed'));

    await expect(
      svc.updateHoliday('hol-1', { keterangan: 'revisi final' } as any, 'admin-1')
    ).rejects.toThrow('log write failed');

    // Bukti rollback: state in-memory kembali persis seperti sebelum mutasi
    expect(holidayRows['hol-1'].keterangan).toBe('Peringatan ulang tahun kantor');
    expect(logRows).toHaveLength(0);
    // Mutasi memang dicoba di dalam tx, lalu di-rollback bersama
    expect(stores.holidays.update).toHaveBeenCalledTimes(1);
  });

  it("DELETE sukses: deletedAt terisi DAN log DELETE membawa deletedHoliday + attendanceImpact", async () => {
    const deleted: any = await svc.deleteHoliday('hol-1', 'admin-2');

    expect(deleted.deletedAt).toBeInstanceOf(Date);
    expect(holidayRows['hol-1'].deletedAt).toBeInstanceOf(Date);
    expect(logRows).toHaveLength(1);
    expect(logRows[0].actionType).toBe('DELETE');
    const meta = JSON.parse(logRows[0].metadata);
    expect(meta.deletedHoliday.nama).toBe('Libur Ulang Tahun Kantor');
    expect(meta.attendanceImpact.count).toBe(0);
    expect(meta.attendanceImpact.details).toEqual([]);
  });

  it("DELETE dibatalkan saat audit log gagal: soft delete di-rollback (deletedAt kembali null), log tidak tercatat", async () => {
    stores.admin_activity_logs.create.mockRejectedValueOnce(new Error('log write failed'));

    await expect(svc.deleteHoliday('hol-1', 'admin-2')).rejects.toThrow('log write failed');

    // Bukti rollback: deletedAt terisi di dalam tx, lalu di-restore ke null
    expect(holidayRows['hol-1'].deletedAt).toBeNull();
    expect(logRows).toHaveLength(0);
    expect(stores.holidays.update).toHaveBeenCalledTimes(1);
  });
});

describe("skenario 15 — CREATE & DELETE berjalan dalam transaksi bersama audit log", () => {
  const newHolidayInput = {
    nama: 'Libur Imtihan',
    tanggalMulai: new Date(Date.UTC(2026, 11, 20)),
    tanggalSelesai: new Date(Date.UTC(2026, 11, 20)),
    jenis: 'khusus',
    keterangan: 'imamatan kantor',
  } as any;

  it("CREATE sukses: baris baru ada DAN log CREATE memuat createdHoliday 5 field", async () => {
    const created: any = await svc.createHolidayWithAudit(newHolidayInput, 'admin-7');

    // Baris baru benar-benar tersimpan di state
    expect(holidayRows[created.id]).toBeDefined();
    expect(holidayRows[created.id].nama).toBe('Libur Imtihan');
    expect(logRows).toHaveLength(1);
    expect(logRows[0].adminId).toBe('admin-7');
    expect(logRows[0].actionType).toBe('CREATE');
    expect(logRows[0].entityId).toBe(created.id);
    const meta = JSON.parse(logRows[0].metadata);
    expect(Object.keys(meta.createdHoliday).sort()).toEqual(
      ['jenis', 'keterangan', 'nama', 'tanggalMulai', 'tanggalSelesai'].sort()
    );
    expect(meta.createdHoliday.nama).toBe('Libur Imtihan');
  });

  it("CREATE dibatalkan saat audit log gagal: baris baru di-rollback, log tidak tercatat", async () => {
    stores.admin_activity_logs.create.mockRejectedValueOnce(new Error('log write failed'));

    await expect(
      svc.createHolidayWithAudit(newHolidayInput, 'admin-7')
    ).rejects.toThrow('log write failed');

    // Bukti rollback: hanya seed hol-1 yang tersisa, tidak ada baris baru
    expect(Object.keys(holidayRows)).toEqual(['hol-1']);
    expect(logRows).toHaveLength(0);
  });
});

describe("skenario 16 — invarian: mutasi selalu lewat transaksi; attendances tetap read-only", () => {
  it("UPDATE/DELETE/CREATE memanggil db.$transaction tepat satu kali per operasi; tabel attendances tidak pernah dimutasi", async () => {
    await svc.updateHoliday('hol-1', { keterangan: 'x' } as any, 'admin-1');
    await svc.deleteHoliday('hol-1', 'admin-1');
    await svc.createHolidayWithAudit(
      {
        nama: 'Libur Akhir',
        tanggalMulai: new Date(Date.UTC(2026, 11, 21)),
        tanggalSelesai: new Date(Date.UTC(2026, 11, 21)),
        jenis: 'nasional',
      } as any,
      'admin-1'
    );

    // Tiga operasi mutasi → tiga transaksi (mutasi + audit log atomik)
    expect($transactionMock).toHaveBeenCalledTimes(3);
    // Catatan absensi hanya dibaca (impact check), tidak pernah dimutasi
    expect(stores.attendances.create).not.toHaveBeenCalled();
    expect(stores.attendances.update).not.toHaveBeenCalled();
    expect(stores.attendances.updateMany).not.toHaveBeenCalled();
    expect(stores.attendances.delete).not.toHaveBeenCalled();
    expect(stores.attendances.deleteMany).not.toHaveBeenCalled();
    // Setiap operasi meninggalkan satu baris log (data + log konsisten)
    expect(logRows).toHaveLength(3);
    expect(logRows.map(l => l.actionType)).toEqual(['UPDATE', 'DELETE', 'CREATE']);
  });
});

// ===== Skenario perbaikan audit: filter soft delete, cek in-tx, retry serializable =====

describe("skenario 17 — data soft-deleted tidak lagi diperlakukan sebagai data aktif", () => {
  it("GET: baris aktif ditemukan; baris soft-deleted tidak ditemukan (filter deletedAt: null)", async () => {
    const active: any = await svc.getHolidayById('hol-1');
    expect(active.nama).toBe('Libur Ulang Tahun Kantor');
    expect(stores.holidays.findUnique.mock.calls[0][0].where).toEqual({
      id: 'hol-1',
      deletedAt: null,
    });

    holidayRows['hol-1'].deletedAt = new Date();
    const missing: any = await svc.getHolidayById('hol-1');
    expect(missing).toBeNull();
  });

  it("UPDATE terhadap hari libur soft-deleted ditolak Not Found; tanpa mutasi, tanpa transaksi, tanpa log", async () => {
    holidayRows['hol-1'].deletedAt = new Date();

    await expect(
      svc.updateHoliday('hol-1', { keterangan: 'x' } as any, 'admin-1')
    ).rejects.toThrow('Hari libur tidak ditemukan');

    expect(stores.holidays.update).not.toHaveBeenCalled();
    expect($transactionMock).not.toHaveBeenCalled();
    expect(logRows).toHaveLength(0);
  });

  it("DELETE terhadap hari libur soft-deleted ditolak Not Found; tanpa mutasi, tanpa transaksi, tanpa log", async () => {
    holidayRows['hol-1'].deletedAt = new Date();

    await expect(svc.deleteHoliday('hol-1', 'admin-2')).rejects.toThrow(
      'Hari libur tidak ditemukan'
    );

    expect(stores.holidays.update).not.toHaveBeenCalled();
    expect(stores.holidays.delete).not.toHaveBeenCalled();
    expect($transactionMock).not.toHaveBeenCalled();
    expect(logRows).toHaveLength(0);
  });

  it("nama yang sama dengan baris soft-deleted boleh dipakai ulang saat CREATE", async () => {
    holidayRows['hol-1'].deletedAt = new Date();

    const created: any = await svc.createHolidayWithAudit(
      {
        nama: 'Libur Ulang Tahun Kantor',
        tanggalMulai: new Date(Date.UTC(2026, 11, 25)),
        tanggalSelesai: new Date(Date.UTC(2026, 11, 25)),
        jenis: 'khusus',
      } as any,
      'admin-1'
    );

    expect(created.nama).toBe('Libur Ulang Tahun Kantor');
    expect(holidayRows[created.id].deletedAt).toBeNull();
    expect(logRows).toHaveLength(1);
    expect(logRows[0].actionType).toBe('CREATE');
  });
});

describe("skenario 18 — cek bentrok & duplikat nama berjalan di dalam transaksi", () => {
  it("CREATE: overlap dengan baris aktif ditolak di dalam tx; tepat satu transaksi, tanpa tulis parsial", async () => {
    holidayRows['hol-2'] = {
      id: 'hol-2',
      nama: 'Libur Imtihan 2',
      tanggalMulai: new Date(Date.UTC(2026, 11, 15)),
      tanggalSelesai: new Date(Date.UTC(2026, 11, 16)),
      jenis: 'khusus',
      keterangan: 'imamatan',
      namaHari: '[]',
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    };

    await expect(
      svc.createHolidayWithAudit(
        {
          nama: 'Libur Imtihan 3',
          tanggalMulai: new Date(Date.UTC(2026, 11, 15)),
          tanggalSelesai: new Date(Date.UTC(2026, 11, 16)),
          jenis: 'khusus',
        } as any,
        'admin-1'
      )
    ).rejects.toThrow('Tanggal bertabrakan dengan hari libur');

    // Error bisnis tidak di-retry: tepat satu transaksi; tidak ada baris baru
    expect($transactionMock).toHaveBeenCalledTimes(1);
    expect(stores.holidays.create).not.toHaveBeenCalled();
    expect(logRows).toHaveLength(0);
    expect(Object.keys(holidayRows)).toEqual(['hol-1', 'hol-2']);
  });

  it("UPDATE: perubahan tanggal yang overlap ditolak di dalam tx; baris lama tetap utuh", async () => {
    holidayRows['hol-2'] = {
      id: 'hol-2',
      nama: 'Libur Imtihan 4',
      tanggalMulai: new Date(Date.UTC(2026, 11, 20)),
      tanggalSelesai: new Date(Date.UTC(2026, 11, 21)),
      jenis: 'khusus',
      keterangan: 'imamatan',
      namaHari: '[]',
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    };

    await expect(
      svc.updateHoliday(
        'hol-1',
        {
          tanggalMulai: new Date(Date.UTC(2026, 11, 20)),
          tanggalSelesai: new Date(Date.UTC(2026, 11, 21)),
        } as any,
        'admin-1'
      )
    ).rejects.toThrow('Tanggal bertabrakan dengan hari libur');

    expect($transactionMock).toHaveBeenCalledTimes(1);
    expect(stores.holidays.update).not.toHaveBeenCalled();
    expect(logRows).toHaveLength(0);
    expect(holidayRows['hol-1'].keterangan).toBe('Peringatan ulang tahun kantor');
  });

  it("CREATE: nama duplikat pada data aktif ditolak di dalam tx", async () => {
    await expect(
      svc.createHolidayWithAudit(
        {
          nama: 'Libur Ulang Tahun Kantor', // sama dengan baris aktif hol-1
          tanggalMulai: new Date(Date.UTC(2026, 11, 25)),
          tanggalSelesai: new Date(Date.UTC(2026, 11, 25)),
          jenis: 'khusus',
        } as any,
        'admin-1'
      )
    ).rejects.toThrow('Nama hari libur sudah ada');

    expect($transactionMock).toHaveBeenCalledTimes(1);
    expect(stores.holidays.create).not.toHaveBeenCalled();
    expect(logRows).toHaveLength(0);
  });
});

describe("skenario 19 — konflik serialisasi P2034: retry terbatas + isolation level", () => {
  it("P2034 pada percobaan pertama → di-retry; percobaan kedua sukses (satu data valid + satu log)", async () => {
    const baseTx = $transactionMock.getMockImplementation()!;
    let attempts = 0;
    $transactionMock.mockImplementation(async (cb: any, options?: any) => {
      attempts += 1;
      if (attempts === 1) {
        // P2034 artinya server membatalkan seluruh transaksi — tidak ada
        // tulis parsial yang bertahan, jadi cukup reject sebelum callback.
        throw Object.assign(
          new Error('simulated serialization failure (P2034)'),
          { code: 'P2034' }
        );
      }
      return baseTx(cb, options);
    });

    const created: any = await svc.createHolidayWithAudit(
      {
        nama: 'Libur Imtihan',
        tanggalMulai: new Date(Date.UTC(2026, 11, 20)),
        tanggalSelesai: new Date(Date.UTC(2026, 11, 20)),
        jenis: 'khusus',
      } as any,
      'admin-7'
    );

    expect(attempts).toBe(2);
    expect($transactionMock).toHaveBeenCalledTimes(2);
    expect(holidayRows[created.id]).toBeDefined();
    expect(logRows).toHaveLength(1);
    expect(logRows[0].actionType).toBe('CREATE');
    expect(logRows[0].entityId).toBe(created.id);
  });

  it("P2034 berulang → retry berhenti di HOLIDAY_TX_MAX_ATTEMPTS; tidak ada perubahan parsial", async () => {
    $transactionMock.mockImplementation(async () => {
      throw Object.assign(
        new Error('simulated serialization failure (P2034)'),
        { code: 'P2034' }
      );
    });

    await expect(
      svc.updateHoliday('hol-1', { keterangan: 'x' } as any, 'admin-1')
    ).rejects.toThrow('simulated serialization failure');

    expect($transactionMock).toHaveBeenCalledTimes(svc.HOLIDAY_TX_MAX_ATTEMPTS);
    expect(holidayRows['hol-1'].keterangan).toBe('Peringatan ulang tahun kantor');
    expect(logRows).toHaveLength(0);
  });

  it("error non-serialisasi (audit log gagal) tidak di-retry; transaksi tepat satu kali", async () => {
    stores.admin_activity_logs.create.mockRejectedValueOnce(new Error('log write failed'));

    await expect(
      svc.updateHoliday('hol-1', { keterangan: 'x' } as any, 'admin-1')
    ).rejects.toThrow('log write failed');

    expect($transactionMock).toHaveBeenCalledTimes(1);
    expect(holidayRows['hol-1'].keterangan).toBe('Peringatan ulang tahun kantor');
    expect(logRows).toHaveLength(0);
  });

  it("setiap transaksi mutasi memakai isolation level Serializable", async () => {
    await svc.updateHoliday('hol-1', { keterangan: 'x' } as any, 'admin-1');
    await svc.deleteHoliday('hol-1', 'admin-1');
    await svc.createHolidayWithAudit(
      {
        nama: 'Libur Akhir',
        tanggalMulai: new Date(Date.UTC(2026, 11, 21)),
        tanggalSelesai: new Date(Date.UTC(2026, 11, 21)),
        jenis: 'nasional',
      } as any,
      'admin-1'
    );

    expect($transactionMock).toHaveBeenCalledTimes(3);
    for (const call of $transactionMock.mock.calls) {
      expect(call[1]).toEqual({ isolationLevel: 'Serializable' });
    }
  });
});

describe("skenario 20 — attendance impact dihitung di dalam transaksi DELETE", () => {
  it("urutan eksekusi: start tx → query impact → akhir tx; metadata membawa detail impact", async () => {
    const events: string[] = [];
    const baseTx = $transactionMock.getMockImplementation()!;
    $transactionMock.mockImplementation(async (cb: any, options?: any) => {
      events.push('tx-start');
      try {
        return await baseTx(cb, options);
      } finally {
        events.push('tx-end');
      }
    });
    // Satu catatan absensi di dalam rentang hol-1 (12-08 s.d. 12-09)
    stores.attendances.findMany.mockImplementation(async () => {
      events.push('impact-query');
      return [
        {
          id: 'att-1',
          employeeId: 'emp-1',
          tanggal: new Date(Date.UTC(2026, 11, 8)),
          status: 'Izin',
          employees: { name: 'Budi', nip: '111' },
        },
      ];
    });

    await svc.deleteHoliday('hol-1', 'admin-2');

    expect(events).toEqual(['tx-start', 'impact-query', 'tx-end']);
    expect(holidayRows['hol-1'].deletedAt).toBeInstanceOf(Date);
    expect(logRows).toHaveLength(1);
    const meta = JSON.parse(logRows[0].metadata);
    expect(meta.attendanceImpact.count).toBe(1);
    expect(meta.attendanceImpact.details).toEqual([
      expect.objectContaining({
        id: 'att-1',
        userName: 'Budi',
        userNip: '111',
        status: 'Izin',
      }),
    ]);
    // Data absensi hanya dibaca, tidak pernah dimutasi
    expect(stores.attendances.create).not.toHaveBeenCalled();
    expect(stores.attendances.update).not.toHaveBeenCalled();
    expect(stores.attendances.updateMany).not.toHaveBeenCalled();
    expect(stores.attendances.delete).not.toHaveBeenCalled();
    expect(stores.attendances.deleteMany).not.toHaveBeenCalled();
  });

  it("bila transaksi gagal, soft delete dan audit log DELETE sama-sama batal", async () => {
    stores.attendances.findMany.mockResolvedValue([
      {
        id: 'att-1',
        employeeId: 'emp-1',
        tanggal: new Date(Date.UTC(2026, 11, 8)),
        status: 'Izin',
        employees: { name: 'Budi', nip: '111' },
      },
    ]);
    stores.admin_activity_logs.create.mockRejectedValueOnce(new Error('log write failed'));

    await expect(svc.deleteHoliday('hol-1', 'admin-2')).rejects.toThrow(
      'log write failed'
    );

    expect(holidayRows['hol-1'].deletedAt).toBeNull();
    expect(logRows).toHaveLength(0);
  });
});

describe("skenario 21 — atomisitas audit log pada ketiga operasi (invarian final)", () => {
  it("CREATE → UPDATE → DELETE berurutan: state akhir & log konsisten, tanpa perubahan parsial", async () => {
    const created: any = await svc.createHolidayWithAudit(
      {
        nama: 'Libur Imtihan',
        tanggalMulai: new Date(Date.UTC(2026, 11, 20)),
        tanggalSelesai: new Date(Date.UTC(2026, 11, 20)),
        jenis: 'khusus',
      } as any,
      'admin-1'
    );
    await svc.updateHoliday(created.id, { keterangan: 'direvisi' } as any, 'admin-1');
    await svc.deleteHoliday(created.id, 'admin-1');

    // Baris seed tidak terpengaruh; baris baru sudah soft-deleted + direvisi
    expect(holidayRows['hol-1'].deletedAt).toBeNull();
    expect(holidayRows[created.id].keterangan).toBe('direvisi');
    expect(holidayRows[created.id].deletedAt).toBeInstanceOf(Date);

    // Satu log per operasi, urutannya sesuai
    expect(logRows.map(l => l.actionType)).toEqual(['CREATE', 'UPDATE', 'DELETE']);
    const [mCreate, mUpdate, mDelete] = logRows.map(l => JSON.parse(l.metadata));
    expect(mCreate.createdHoliday.nama).toBe('Libur Imtihan');
    expect(mUpdate.after.keterangan).toBe('direvisi');
    expect(mDelete.deletedHoliday.nama).toBe('Libur Imtihan');
    expect(mDelete.attendanceImpact.count).toBe(0);
  });
});

// ===== Skenario regresi untuk perbaikan temuan MAJOR =====

describe("skenario 22 — overlap validation: routine holidays tidak menyebabkan false positive", () => {
  it("routine holiday dengan sentinel range 1970-2100 tidak memblokir CREATE non-rutin pada tanggal apa pun", async () => {
    // Seeding: hari libur rutin aktif (Sabtu & Minggu) dengan rentang 1970-2100
    const routineStart = new Date(Date.UTC(1970, 0, 1));
    const routineEnd = new Date(Date.UTC(2100, 11, 31));
    holidayRows['hol-routine'] = {
      id: 'hol-routine',
      nama: 'Sabtu Minggu',
      tanggalMulai: routineStart,
      tanggalSelesai: routineEnd,
      jenis: 'rutin',
      keterangan: 'Hari libur rutin: Sabtu, Minggu',
      namaHari: JSON.stringify(['Sabtu', 'Minggu']),
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    };

    // Create non-routine holiday pada tanggal yang jatuh di dalam sentinel range
    // (mis. hari Senin 14 Des 2026) — SEHARUSNYA BERHASIL, bukan overlap
    const created: any = await svc.createHolidayWithAudit(
      {
        nama: 'Libur Nasional Baru',
        tanggalMulai: new Date(Date.UTC(2026, 11, 14)),
        tanggalSelesai: new Date(Date.UTC(2026, 11, 14)),
        jenis: 'nasional',
        keterangan: 'Hari libur nasional tambahan',
      } as any,
      'admin-1'
    );

    expect(created.nama).toBe('Libur Nasional Baru');
    expect(logRows).toHaveLength(1);
    expect(logRows[0].actionType).toBe('CREATE');
    // Verifikasi routine holiday tetap ada dan tidak terpengaruh
    expect(holidayRows['hol-routine'].deletedAt).toBeNull();
  });

  it("dua hari libur non-rutin dengan tanggal overlap tetap ditolak", async () => {
    // Seeding: non-routine holiday existing
    const existingStart = new Date(Date.UTC(2026, 11, 10));
    const existingEnd = new Date(Date.UTC(2026, 11, 15));
    holidayRows['hol-existing'] = {
      id: 'hol-existing',
      nama: 'Libur Tahun Baru',
      tanggalMulai: existingStart,
      tanggalSelesai: existingEnd,
      jenis: 'nasional',
      keterangan: 'Libur panjang',
      namaHari: '[]',
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    };

    // Create non-routine holiday yang overlap (12-12 to 12-18 overlaps 12-10 to 12-15)
    await expect(
      svc.createHolidayWithAudit(
        {
          nama: 'Libur Cuti Bersama',
          tanggalMulai: new Date(Date.UTC(2026, 11, 12)),
          tanggalSelesai: new Date(Date.UTC(2026, 11, 18)),
          jenis: 'collective_leave',
        } as any,
        'admin-1'
      )
    ).rejects.toThrow('Tanggal bertabrakan dengan hari libur');

    expect($transactionMock).toHaveBeenCalledTimes(1);
    expect(stores.holidays.create).not.toHaveBeenCalled();
    expect(logRows).toHaveLength(0);
  });

  it("non-rutin dengan tanggal tidak overlap dapat dibuat berdampingan", async () => {
    // Seeding: non-routine holiday existing 12-10 to 12-12
    holidayRows['hol-a'] = {
      id: 'hol-a',
      nama: 'Libur A',
      tanggalMulai: new Date(Date.UTC(2026, 11, 10)),
      tanggalSelesai: new Date(Date.UTC(2026, 11, 12)),
      jenis: 'khusus',
      keterangan: 'Acara A',
      namaHari: '[]',
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    };

    // Create non-routine holiday 12-15 to 12-17 (tidak overlap dengan 12-10 to 12-12)
    const created: any = await svc.createHolidayWithAudit(
      {
        nama: 'Libur B',
        tanggalMulai: new Date(Date.UTC(2026, 11, 15)),
        tanggalSelesai: new Date(Date.UTC(2026, 11, 17)),
        jenis: 'khusus',
        keterangan: 'Acara B',
      } as any,
      'admin-1'
    );

    expect(created.nama).toBe('Libur B');
    expect(logRows).toHaveLength(1);
    expect(holidayRows['hol-a'].deletedAt).toBeNull();
  });
});

describe("skenario 23 — partial update overlap validation (bypass fix)", () => {
  // Setiap skenario memutar ulang: target [12-10, 12-15] selalu valid
  // (start < end). Overlap hanya terjadi bila hasil perpaduan update
  // parsial (rentang efektif) benar-benar berpotongan dengan hari libur
  // penganan, tanpa menghasilkan rentang terbalik (start > end).
  function seedTarget() {
    holidayRows['hol-target'] = {
      id: 'hol-target',
      nama: 'Libur Target',
      tanggalMulai: new Date(Date.UTC(2026, 11, 10)), // 12-10
      tanggalSelesai: new Date(Date.UTC(2026, 11, 15)), // 12-15
      jenis: 'nasional',
      keterangan: 'Libur yang akan di-update',
      namaHari: '[]',
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    };
  }
  function seedBlock(id: string, start: Date, end: Date) {
    holidayRows[id] = {
      id,
      nama: 'Libur Penganan',
      tanggalMulai: start,
      tanggalSelesai: end,
      jenis: 'khusus',
      keterangan: 'Libur lain',
      namaHari: '[]',
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    };
  }

  beforeEach(() => {
    seedTarget();
    logRows.length = 0;
    $transactionMock.mockClear();
    stores.holidays.update.mockClear();
    stores.admin_activity_logs.create.mockClear();
    stores.holidays.findUnique.mockImplementation(async ({ where }: any) => {
      const row = holidayRows[where.id];
      if (!row) return null;
      if (where.deletedAt === null && row.deletedAt != null) return null;
      return { ...row };
    });
  });

  it("UPDATE hanya tanggalMulai yang menghasilkan overlap → ditolak", async () => {
    // block [12-05, 12-09]; update tanggalMulai → 12-07, rentang efektif
    // [12-07, 12-15] berpotongan dengan block → harus ditolak.
    seedBlock('hol-block', new Date(Date.UTC(2026, 11, 5)), new Date(Date.UTC(2026, 11, 9)));
    await expect(
      svc.updateHoliday(
        'hol-target',
        {
          tanggalMulai: new Date(Date.UTC(2026, 11, 7)),
        } as any,
        'admin-1'
      )
    ).rejects.toThrow('Tanggal bertabrakan dengan hari libur');

    // Rollback terbukti: data tidak berubah, tidak ada log
    expect($transactionMock).toHaveBeenCalledTimes(1);
    expect(stores.holidays.update).not.toHaveBeenCalled();
    expect(logRows).toHaveLength(0);
    expect(holidayRows['hol-target'].tanggalMulai.getTime()).toBe(new Date(Date.UTC(2026, 11, 10)).getTime());
  });

  it("UPDATE hanya tanggalSelesai yang menghasilkan overlap → ditolak", async () => {
    // block [12-16, 12-20]; update tanggalSelesai → 12-18, rentang efektif
    // [12-10, 12-18] berpotongan dengan block → harus ditolak.
    seedBlock('hol-block', new Date(Date.UTC(2026, 11, 16)), new Date(Date.UTC(2026, 11, 20)));
    await expect(
      svc.updateHoliday(
        'hol-target',
        {
          tanggalSelesai: new Date(Date.UTC(2026, 11, 18)),
        } as any,
        'admin-1'
      )
    ).rejects.toThrow('Tanggal bertabrakan dengan hari libur');

    expect($transactionMock).toHaveBeenCalledTimes(1);
    expect(stores.holidays.update).not.toHaveBeenCalled();
    expect(logRows).toHaveLength(0);
    expect(holidayRows['hol-target'].tanggalSelesai.getTime()).toBe(new Date(Date.UTC(2026, 11, 15)).getTime());
  });

  it("UPDATE kedua tanggal sekaligus yang menghasilkan overlap → ditolak", async () => {
    // block [12-20, 12-25]; update kedua → [12-20, 12-24] berpotongan
    // dengan block → harus ditolak.
    seedBlock('hol-block', new Date(Date.UTC(2026, 11, 20)), new Date(Date.UTC(2026, 11, 25)));
    await expect(
      svc.updateHoliday(
        'hol-target',
        {
          tanggalMulai: new Date(Date.UTC(2026, 11, 20)),
          tanggalSelesai: new Date(Date.UTC(2026, 11, 24)),
        } as any,
        'admin-1'
      )
    ).rejects.toThrow('Tanggal bertabrakan dengan hari libur');

    expect($transactionMock).toHaveBeenCalledTimes(1);
    expect(stores.holidays.update).not.toHaveBeenCalled();
    expect(logRows).toHaveLength(0);
  });

  it("UPDATE parsial yang TIDAK menghasilkan overlap → berhasil", async () => {
    // block [12-20, 12-25]; update hanya tanggalMulai → 12-12, rentang
    // efektif [12-12, 12-15] TIDAK berpotongan dengan block maupun hol-1
    // (12-08 to 12-09) → berhasil.
    seedBlock('hol-block', new Date(Date.UTC(2026, 11, 20)), new Date(Date.UTC(2026, 11, 25)));
    const updated: any = await svc.updateHoliday(
      'hol-target',
      {
        tanggalMulai: new Date(Date.UTC(2026, 11, 12)),
      } as any,
      'admin-1'
    );

    expect(updated.tanggalMulai.getTime()).toBe(new Date(Date.UTC(2026, 11, 12)).getTime());
    expect(updated.tanggalSelesai.getTime()).toBe(new Date(Date.UTC(2026, 11, 15)).getTime());
    expect($transactionMock).toHaveBeenCalledTimes(1);
    expect(logRows).toHaveLength(1);
    expect(logRows[0].actionType).toBe('UPDATE');
  });

  it("UPDATE parsial hanya tanggalSelesai yang TIDAK overlap → berhasil", async () => {
    // block [12-01, 12-05]; update hanya tanggalSelesai → 12-18, rentang
    // efektif [12-10, 12-18] TIDAK berpotongan dengan block → berhasil.
    seedBlock('hol-block', new Date(Date.UTC(2026, 11, 1)), new Date(Date.UTC(2026, 11, 5)));
    const updated: any = await svc.updateHoliday(
      'hol-target',
      {
        tanggalSelesai: new Date(Date.UTC(2026, 11, 18)),
      } as any,
      'admin-1'
    );

    expect(updated.tanggalSelesai.getTime()).toBe(new Date(Date.UTC(2026, 11, 18)).getTime());
    expect($transactionMock).toHaveBeenCalledTimes(1);
    expect(logRows).toHaveLength(1);
  });

  it("UPDATE mengubah jenis ke 'rutin' → skip overlap check (bisa dikosongkan rentang)", async () => {
    // Change to routine holiday — overlap check should be skipped
    const updated: any = await svc.updateHoliday(
      'hol-target',
      {
        jenis: 'rutin',
        namaHari: ['Sabtu', 'Minggu'],
      } as any,
      'admin-1'
    );

    expect(updated.jenis).toBe('rutin');
    expect($transactionMock).toHaveBeenCalledTimes(1);
    expect(logRows).toHaveLength(1);
  });
});

describe("skenario 24 — overlap validation menggunakan formula interval standar (robustness)", () => {
  it("edge case: holiday 1 hari (start == end) tidak overlap dengan holiday lain hari yang sama jika tidak persis sama", async () => {
    // Seeding: holiday 1 hari pada 12-10
    holidayRows['hol-day10'] = {
      id: 'hol-day10',
      nama: 'Libur 10 Des',
      tanggalMulai: new Date(Date.UTC(2026, 11, 10)),
      tanggalSelesai: new Date(Date.UTC(2026, 11, 10)),
      jenis: 'nasional',
      keterangan: '',
      namaHari: '[]',
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    };

    // Create holiday pada 12-11 (berurutan tapi tidak overlap karena end < next start)
    const created: any = await svc.createHolidayWithAudit(
      {
        nama: 'Libur 11 Des',
        tanggalMulai: new Date(Date.UTC(2026, 11, 11)),
        tanggalSelesai: new Date(Date.UTC(2026, 11, 11)),
        jenis: 'khusus',
      } as any,
      'admin-1'
    );

    expect(created.nama).toBe('Libur 11 Des');
    expect(logRows).toHaveLength(1);
  });

  it("edge case: holiday berkelanjutan (start1 < start2 < end1 < end2) → overlap", async () => {
    holidayRows['hol-long'] = {
      id: 'hol-long',
      nama: 'Libur Panjang',
      tanggalMulai: new Date(Date.UTC(2026, 11, 1)),
      tanggalSelesai: new Date(Date.UTC(2026, 11, 10)),
      jenis: 'nasional',
      keterangan: '',
      namaHari: '[]',
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    };

    // Create holiday 12-05 to 12-15 (overlap karena 12-05 < 12-10 AND 12-01 < 12-15)
    await expect(
      svc.createHolidayWithAudit(
        {
          nama: 'Libur Overlap Panjang',
          tanggalMulai: new Date(Date.UTC(2026, 11, 5)),
          tanggalSelesai: new Date(Date.UTC(2026, 11, 15)),
          jenis: 'khusus',
        } as any,
        'admin-1'
      )
    ).rejects.toThrow('Tanggal bertabrakan dengan hari libur');
  });

  it("edge case: holiday dalam holiday (start1 < start2 < end2 < end1) → overlap", async () => {
    holidayRows['hol-enclosing'] = {
      id: 'hol-enclosing',
      nama: 'Libur Melingkupi',
      tanggalMulai: new Date(Date.UTC(2026, 11, 1)),
      tanggalSelesai: new Date(Date.UTC(2026, 11, 30)),
      jenis: 'nasional',
      keterangan: '',
      namaHari: '[]',
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    };

    // Create holiday 12-10 to 12-20 (sepenuhnya di dalam hol-enclosing)
    await expect(
      svc.createHolidayWithAudit(
        {
          nama: 'Libur Di Dalam',
          tanggalMulai: new Date(Date.UTC(2026, 11, 10)),
          tanggalSelesai: new Date(Date.UTC(2026, 11, 20)),
          jenis: 'khusus',
        } as any,
        'admin-1'
      )
    ).rejects.toThrow('Tanggal bertabrakan dengan hari libur');
  });
});
