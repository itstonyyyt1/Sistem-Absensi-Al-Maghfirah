// Vitest globals available via globals: true in vitest.config.ts
// No explicit imports from 'vitest' to avoid Node v24 / vitest 5.x compatibility issues

// Mode A: verifikasi validasi multi-lokasi GPS.
// Mock store hoisted agar bertahan melampaui cache getDb() antar test.
const gps_locations = {
  findMany: vi.fn(),
};

vi.mock('@/lib/db', () => ({
  getDb: vi.fn(() => ({ gps_locations })),
}));

let validatePositionAgainstAnyLocation;

beforeAll(async () => {
  const mod = await import('./gps.service');
  validatePositionAgainstAnyLocation = mod.validatePositionAgainstAnyLocation;
});

// Koordinat realistis sesuai data produksi (hanya dipakai sebagai fixture test):
// - Kantor Al-Maghfirah: -6.225045, 106.81845 (radius 100)
// - Cafe MWS: -6.1537, 106.7425 (radius 100)
const KANTOR = {
  id: 'loc-kantor',
  nama: 'Kantor Al-Maghfirah',
  latitude: -6.225045,
  longitude: 106.81845,
  radius: 100,
  isActive: true,
  deletedAt: null,
};

const CAFE = {
  id: 'loc-cafe',
  nama: 'Cafe MWS',
  latitude: -6.1537,
  longitude: 106.7425,
  radius: 100,
  isActive: true,
  deletedAt: null,
};

const INACTIVE = {
  id: 'loc-nonaktif',
  nama: 'Lokasi Nonaktif',
  latitude: -6.225045, // tepat di atas Kantor
  longitude: 106.81845,
  radius: 100,
  isActive: false,
  deletedAt: null,
};

// Titik ~10 m dari Kantor (di dalam radius 100 m)
const POINT_KANTOR = { latitude: -6.22495, longitude: 106.8185, accuracy: 10 };

// Titik ~5 m dari Cafe MWS (di dalam radius 100 m)
const POINT_CAFE = { latitude: -6.1536, longitude: 106.7426, accuracy: 10 };

describe('GPS Service - Mode A multi-location validation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('A. validasi multi-lokasi', () => {
    test('posisi di dalam radius Kantor Al-Maghfirah diterima dan mencatat id Kantor', async () => {
      gps_locations.findMany.mockResolvedValue([KANTOR, CAFE]);
      const result = await validatePositionAgainstAnyLocation(POINT_KANTOR);
      expect(result).not.toBeNull();
      expect(result!.isValid).toBe(true);
      expect(result!.location.id).toBe('loc-kantor');
      expect(result!.radius).toBe(100);
      expect(result!.distance).toBeLessThanOrEqual(100);
    });

    test('posisi di dalam radius Cafe MWS diterima dan mencatat id Cafe MWS', async () => {
      // Urutan array sengaja dibalik: hasil tidak boleh bergantung pada urutan baris DB
      gps_locations.findMany.mockResolvedValue([CAFE, KANTOR]);
      const result = await validatePositionAgainstAnyLocation(POINT_CAFE);
      expect(result).not.toBeNull();
      expect(result!.isValid).toBe(true);
      expect(result!.location.id).toBe('loc-cafe');
      expect(result!.distance).toBeLessThanOrEqual(100);
    });

    test('posisi di luar semua radius ditolak (isValid: false) dengan diagnostik lokasi terdekat', async () => {
      // Titik di luar kedua lokasi (di tengah, jauh dari keduanya)
      gps_locations.findMany.mockResolvedValue([KANTOR, CAFE]);
      const result = await validatePositionAgainstAnyLocation({
        latitude: -6.18,
        longitude: 106.78,
      });
      expect(result).not.toBeNull();
      expect(result!.isValid).toBe(false);
      expect(result!.distance).toBeGreaterThan(100);
      // Diagnostik tetap menunjuk salah satu lokasi aktif, bukan mengarang data
      expect(['loc-kantor', 'loc-cafe']).toContain(result!.location.id);
    });

    test('posisi di dalam dua lokasi tumpang-tindih: lokasi TERDEKAT yang terpilih', async () => {
      // Dua lokasi yang saling tumpang-tindih dengan radius besar
      const LOCA = {
        id: 'loc-a',
        nama: 'Lokasi A',
        latitude: -6.225,
        longitude: 106.818,
        radius: 300,
        isActive: true,
        deletedAt: null,
      };
      const LOCB = {
        id: 'loc-b',
        nama: 'Lokasi B',
        latitude: -6.2253,
        longitude: 106.8184,
        radius: 300,
        isActive: true,
        deletedAt: null,
      };
      // Titik lebih dekat ke B (~45 m) daripada A (~75 m)
      const point = { latitude: -6.2254, longitude: 106.8186, accuracy: 5 };

      gps_locations.findMany.mockResolvedValue([LOCA, LOCB]);
      const r1 = await validatePositionAgainstAnyLocation(point);
      expect(r1!.isValid).toBe(true);
      expect(r1!.location.id).toBe('loc-b');

      // Urutan dibalik → hasil tetap deterministik
      gps_locations.findMany.mockResolvedValue([LOCB, LOCA]);
      const r2 = await validatePositionAgainstAnyLocation(point);
      expect(r2!.location.id).toBe('loc-b');
      expect(r2!.distance).toBe(r1!.distance);
    });

    test('jarak sama persis: tie-break deterministik berdasarkan id lokasi', async () => {
      // Dua lokasi berkoordinat identik → jarak Haversine bit-identik
      // untuk keduanya, sehingga tie-break oleh id benar-benar teruji.
      const LON_LAT = { latitude: -6.225, longitude: 106.818 };
      const LOCX = {
        id: 'loc-x',
        nama: 'Lokasi X',
        ...LON_LAT,
        radius: 200,
        isActive: true,
        deletedAt: null,
      };
      const LOCY = {
        id: 'loc-y',
        nama: 'Lokasi Y',
        ...LON_LAT,
        radius: 200,
        isActive: true,
        deletedAt: null,
      };
      const point = { ...LON_LAT, accuracy: 5 };

      gps_locations.findMany.mockResolvedValue([LOCX, LOCY]);
      const r1 = await validatePositionAgainstAnyLocation(point);
      expect(r1!.isValid).toBe(true);
      expect(r1!.distance).toBe(0);
      expect(r1!.location.id).toBe('loc-x'); // id leksikografis lebih kecil menang

      gps_locations.findMany.mockResolvedValue([LOCY, LOCX]);
      const r2 = await validatePositionAgainstAnyLocation(point);
      expect(r2!.location.id).toBe('loc-x');
    });

    test('lokasi tidak aktif tidak pernah digunakan', async () => {
      // Query filter harus meminta isActive: true dan deletedAt: null
      gps_locations.findMany.mockResolvedValue([KANTOR, INACTIVE]);
      const result = await validatePositionAgainstAnyLocation(POINT_KANTOR);
      expect(gps_locations.findMany).toHaveBeenCalledWith({
        where: { isActive: true, deletedAt: null },
      });
      // Bahkan jika baris nonaktif ikut terkirim dari DB, hanya lokasi valid aktif
      // yang boleh diterima; lokasi nonaktif tidak mungkin menjadi hasil.
      expect(['loc-kantor']).toContain(result!.location.id);
    });

    test('tidak ada lokasi aktif: mengembalikan null', async () => {
      gps_locations.findMany.mockResolvedValue([]);
      const result = await validatePositionAgainstAnyLocation(POINT_KANTOR);
      expect(result).toBeNull();
    });

    test('radius disimpan dihormati persis — tidak ada toleransi tambahan (Mode A, bukan Mode B)', async () => {
      const STRICT = {
        ...KANTOR,
        radius: 50,
      };
      gps_locations.findMany.mockResolvedValue([STRICT]);
      // Titik ~10 m dari Kantor → tetap valid di radius 50
      const inRange = await validatePositionAgainstAnyLocation(POINT_KANTOR);
      expect(inRange!.isValid).toBe(true);
      expect(inRange!.radius).toBe(50);

      // Titik ~80 m dari Kantor (di luar radius 50, di dalam radius 100 lama)
      // → harus DITOLAK; radius tidak boleh diperbesar diam-diam.
      const outOfRange = await validatePositionAgainstAnyLocation({
        latitude: -6.2240,
        longitude: 106.818,
        accuracy: 5,
      });
      expect(outOfRange!.isValid).toBe(false);
      expect(outOfRange!.radius).toBe(50);
      expect(outOfRange!.distance).toBeGreaterThan(50);
    });
  });
});
