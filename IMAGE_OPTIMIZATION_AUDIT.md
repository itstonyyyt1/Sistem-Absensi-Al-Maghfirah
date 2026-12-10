# AUDIT OPTIMASI GAMBAR → WEBP
## Sistem Absensi Karyawan Yayasan Al-Maghfirah

- **Branch:** `feature/revisi-absensi`
- **Tanggal audit:** 2026-12-09
- **Cakupan:** seluruh aset gambar statis + referensi dinamis/eksternal
- **Status:** **TAHAP 1 (AUDIT SAJA)** — tidak ada file yang diubah. Menunggu persetujuan sebelum implementasi.

---

## 1. RINGKASAN EKSEKUTIF

Permukaan gambar yang harus dikonversi ternyata **kecil dan bersih**:

- Hanya ada **3 file raster statis fisik** di `public/` yang benar-benar dipakai aplikasi.
- **Tidak ada** penggunaan `next/image`, tidak ada `url(...)` gambar di CSS, tidak ada `data:image`, tidak ada bundling image via import.
- Gambar **dinamis** (foto profil dari DB) dan gambar **eksternal** (marker Leaflet, tile OpenStreetMap) **di luar cakupan** — tidak boleh dikonversi.
- Ada **4 file WebP pra-siap** yang sudah kamu letakkan di `Downloads\aset foto webp` (di luar repo).

### 3 aset statis yang layak dikonversi (total ~330 KB)

| File | Dimensi | Ukuran | Dipakai di |
|---|---|---|---|
| `public/mosque-photo.png` | 653×423 | 231.803 B (226,4 KB) | `LoginScreen.tsx:131` |
| `public/logo-almaghfirah.png` | 300×300 | 62.129 B (60,7 KB) | `layout.tsx:26` (favicon), `MosqueIllustration.tsx:14` |
| `public/mosque-illustration.png` | 1000×250 | 44.033 B (43,0 KB) | `MosqueIllustration.tsx:32` |
| **Total** | | **337.965 B (330,1 KB)** | |

`mosque-photo.png` adalah file terbesar dan satu-satunya di halaman awal (login) → **prioritas tertinggi**.

---

## 2. INVENTARIS ASET STATIS (fisik, di `public/`)

| File | Format | Dimensi | Ukuran B | KB | Rasio | Kategori | Referensi kode | Status |
|---|---|---|---|---|---|---|---|---|
| `public/mosque-photo.png` | PNG | 653×423 | 231.803 | 226,4 | 3:2 | Foto (foto masjid halaman login) | `src/components/absensi/LoginScreen.tsx:131` | **Layak konversi** |
| `public/logo-almaghfirah.png` | PNG | 300×300 | 62.129 | 60,7 | 1:1 | Logo yayasan (favicon + ilustrasi) | `src/app/layout.tsx:26`, `src/components/absensi/MosqueIllustration.tsx:14` | **Layak konversi ⚠️ (lihat §5)** |
| `public/mosque-illustration.png` | PNG | 1000×250 | 44.033 | 43,0 | 4:1 | Ilustrasi/logo horizontal, ada alpha channel | `src/components/absensi/MosqueIllustration.tsx:32` | **Layak konversi (pertahankan alpha)** |
| `public/logo.svg` | SVG | vektor (viewBox 30×30) | 1.065 | 1,0 | vektor | Ikon/vektor | **Tidak ada referensi (orphan)** | **JANGAN konversi** (vektor). Tidak terpakai — kandidat hapus bila ingin merapikan. |

> Catatan: semua PNG di atas memiliki alpha channel yang sehat; `mosque-illustration.png` secara eksplisit mengandalkan latar transparan (blend ke gradien). Konversi **wajib mempertahankan alpha**.

---

## 3. ASET DI LUAR CAKUPAN (TIDAK DIKONVERSI)

### 3a. Gambar eksternal (URL pihak ketiga — tidak bisa diubah)
| Sumber | Detail | Referensi |
|---|---|---|
| Marker Leaflet (standar) | `https://cdnjs.cloudflare.com/.../marker-icon.png` | `shared/LeafletMap.tsx:85` |
| Marker Leaflet (retina) | `.../marker-icon-2x.png` | `shared/LeafletMap.tsx:84` |
| Shadow Leaflet | `.../marker-shadow.png` | `shared/LeafletMap.tsx:86` |
| Tile OpenStreetMap | `https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png` | `shared/LeafletMap.tsx:124` |

→ Disajikan CDN eksternal; konversi harus dilakukan di sisi mereka, bukan di repo ini.

### 3b. Gambar dinamis dari database (runtime / data pengguna)
| Sumber | Detail | Referensi |
|---|---|---|
| `fotoUrl` (foto profil) | Base64 data URL, disimpan di DB, di-render lewat API `/api/auth/profile` & `/api/admin/profile` | `TopHeader.tsx:82`, `screens/ProfilScreens.tsx:345`, alur upload di `ProfilScreens.tsx:237-273` |
| `avatarColor` (fallback avatar) | Warna disimpan di DB, dirender jadi gradien/SVG inisial | `TopHeader.tsx:64`, `screens/AdminScreens*.tsx` |

→ Ini **data dinamis**, bukan aset statis. Mengubah formatnya = mengubah alur upload/DB, yang **dilarang** oleh aturan ("jangan mengubah ... foto profil pengguna yang diunggah secara dinamis tanpa audit alur upload"). **Tidak disentuh.**

---

## 4. ASET WEBP PRA-SIAP (di `Downloads\aset foto webp`, di luar repo)

Semua file ini adalah **VP8X WebP (format extended, punya alpha)** — valid dan menyimpan alpha. Dimensi diverifikasi via decoder.

| File WebP | Dimensi | Ukuran | KB | Cocok dengan | Catatan |
|---|---|---|---|---|---|
| `gambar-masjid-login.webp` | 653×423 | 27.092 | 26,5 | `mosque-photo.png` | Foto login. Hemat ~200 KB bila dipakai. |
| `logo-yayasan-navbar.webp` | 1000×250 | 23.210 | 22,7 | `mosque-illustration.png` | Ilustrasi horizontal. Hemat ~20 KB. |
| `logoyayasan1.webp` | 300×300 | 13.016 | 12,7 | `logo-almaghfirah.png` | Logo 1:1. Hemat ~48 KB. |
| `logo-yayasan2.webp` | 1471×1600 | 91.584 | 89,4 | **TIDAK ADA padanan** | Aset baru/alternatif. File terbesar. Belum jelas peruntukannya. |

### Proyeksi penghematan bila memakai WebP pra-siap (3 file yang cocok)
- Total PNG saat ini: **337.965 B (330,1 KB)**
- Total WebP pra-siap (3 file cocok): **63.318 B (61,8 KB)**
- **Penghematan: 274.647 B (268,2 KB) ≈ 81,3%**
- (Rumus: ((337.965 − 63.318) / 337.965) × 100 ≈ 81,3%)

> `logo-yayasan2.webp` (1471×1600, 89,4 KB) **tidak termasuk** di atas karena tidak ada padanannya di `public/`.

---

## 5. ⚠️ TITIK PENGAMBILAN KEPUTUSAN (Wajib dikonfirmasi sebelum implementasi)

Pemeriksaan perbandingan piksel antara PNG saat ini dan WebP pra-siap menunjukkan bahwa WebP pra-siap **BUKAN re-encode dari pixel yang sama** — selisih visualnya 21–31%:

| Pasangan | Selisih piksel (perkiraan) | Makna |
|---|---|---|
| `logo-almaghfirah.png` ↔ `logoyayasan1.webp` | ~26% berbeda | Konten berbeda, bukan sekadar ganti format |
| `mosque-illustration.png` ↔ `logo-yayasan-navbar.webp` | ~21% berbeda | Ilustrasi/logo yang **berbeda** |
| `mosque-photo.png` ↔ `gambar-masjid-login.webp` | ~31% berbeda | Foto yang **berbeda** |

Ini berpotongan dengan **Aturan Wajib #1** (jangan konversi logo yayasan secara paksa) dan **#2** (jangan mengganti foto dengan gambar yang berbeda secara visual).

**Ada dua jalur, keduanya aman, memilih salah satu:**

### Jalur A — Konversi in-place, pixel tetap identik (paling aman, hormati aturan #1/#2)
- Konversi `public/*.png` → `public/*.webp` **dari file aslinya** dengan kualitas 80–85, mempertahankan dimensi & alpha.
- **Tidak memakai** file pra-siap; artwork/logo yang ada tetap sama, hanya formatnya yang jadi WebP.
- `sharp` **sudah ada** di `package.json` (v0.34.3) → **tidak perlu install paket baru**.
- Setelah diverifikasi: perbarui 3 referensi kode + favicon, lalu hapus PNG lama.
- Penghematan diukur setelah konversi (untuk `mosque-photo.png` yang foto, perkiraan ~40–60%).

### Jalur B — Pakai file WebP pra-siap (jika kamu memang ingin artwork revisi/lebih besar)
- Salin 3 WebP yang cocok ke `public/` (dengan nama sesuai) + perbarui referensi.
- ⚠️ **Implikasi:** logo & foto halaman login akan **terlihat berubah** (artwork yang berbeda). `logo-yayasan2.webp` (1471×1600) perlu kejelasan peruntukannya dulu.
- Sesuai hanya bila perubahan visual itu memang dikehendaki.

**Keputusan lain yang perlu kamu tentukan:**
1. **Jalur A atau Jalur B?** (A = pixel identik, aman; B = artwork pra-siap, tampilan berubah)
2. **`logo-almaghfirah.png` (logo yayasan):** ikut dikonversi, atau dipertahankan sebagai PNG karena Aturan #1? (Dalam Jalur A bisa dikonversi tanpa mengubah tampilan logo.)
3. **`logo-yayasan2.webp` (1471×1600):** apa peruntukannya? Tambahkan sebagai aset baru, atau abaikan?
4. **`public/logo.svg` (orphan, tidak dipakai):** dipertahankan, atau dibersihkan?
5. **Nama file hasil:** pertahankan nama asal (hanya ganti ekstensi `.png`→`.webp`) agar referensi kode minimal, atau pakai nama dari file pra-siap?

---

## 6. REKOMENDASI RENCANA KONVERSI (menunggu persetujuan)

Prioritas (dari aturan tahap 2):
1. `mosque-photo.png` — file terbesar, ada di halaman awal (login), termudah berdampak.
2. `mosque-illustration.png` — muncul di ilustrasi layout.
3. `logo-almaghfirah.png` — favicon + ilustrasi; karena logo, perlakukan dengan hati-hati (lihat §5).

Ketentuan teknis konversi:
- Format target: **WebP**, kualitas **80–85**, **pertahankan dimensi & alpha channel**.
- Tidak memperbesar, tidak memotong, rasio tetap.
- Alat: `sharp` (sudah tersedia) untuk Jalur A; salin file untuk Jalur B.
- Verifikasi tiap file: MIME `image/webp` benar, dimensi sesuai, alpha terjaga, bisa dibuka, ukuran hasil < asal.
- Update semua referensi (3 lokasi kode + 1 favicon), pastikan tidak ada sisa referensi ke `.png` lama.
- Hapus PNG lama **hanya** setelah referensi diganti & diverifikasi.

**Tidak akan disentuh:** Leaflet/tile eksternal, `fotoUrl` & `avatarColor` dinamis, `logo.svg` (vektor), UI/UX, API, DB, migrasi.

---

## 7. HASIL AUDIT (poin-poin utama)

- [x] Inventory seluruh aset statis, dinamis, eksternal selesai.
- [x] Ukuran, dimensi, & lokasi penggunaan terdokumentasi.
- [x] Gambar dinamis/eksternal ditandai out-of-scope.
- [x] Rencana konversi disusun.
- [ ] **Berhenti di sini** — menunggu persetujuan jalur (A/B) + 5 keputusan di §5 sebelum menyentuh file.
