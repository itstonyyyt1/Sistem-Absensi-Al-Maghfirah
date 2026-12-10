# LAPORAN KONVERSI GAMBAR → WEBP
## Sistem Absensi Karyawan Yayasan Al-Maghfirah

- **Tanggal:** 2026-12-09
- **Branch:** `feature/revisi-absensi` (tidak berpindah branch, tidak ada commit/push/merge/deployment)
- **Jalur yang dipilih:** A — konversi in-place dari PNG asli dengan `sharp` (sudah ada di project), tanpa file WebP pra-siap
- **Status:** Implementasi + verifikasi selesai. **PNG asli dipertahankan** — menunggu persetujuan Anda sebelum dihapus.
- **Catatan:** Ditemukan 1 bug pra-ada di `src/proxy.ts` yang membuat foto masjid (dan logo, `robots.txt`) tidak dapat dimuat tanpa cookie sesi. Sudah diperbaiki dengan mengubah 1 matcher proxy (dengan persetujuan Anda), tanpa mengubah logika autentikasi. Lihat bagian **5.4**.

---

## 1. RINGKASAN

| Item | Nilai |
|---|---|
| Gambar dikonversi | 2 dari 3 aset statis (`mosque-photo`, `mosque-illustration`) |
| Logo yayasan | **Tetap PNG** sesuai keputusan Anda (favicon & komponen tidak disentuh) |
| Perubahan kode | 2 baris (1 reference per file) |
| Dependency baru | Tidak ada (`sharp` sudah terpasang v0.34.3) |
| Total penghematan | **275.836 → 60.542 byte = −215.294 byte (−78,1%)** |
| Lint + TypeScript | Bersih, tanpa error |
| File yang dihapus | Tidak ada (PNG asli dipertahankan untuk persetujuan Anda) |

## 2. DAFTAR PERUBAHAN

### 2a. File yang ditambahkan
| File | Ukuran | Dimensi | Mode |
|---|---|---|---|
| `public/mosque-photo.webp` | 30.852 B | 653×423 (sama) | WebP lossy, quality 82 |
| `public/mosque-illustration.webp` | 29.690 B | 1000×250 (sama) | WebP lossless (memastikan 0 perubahan visual) |

### 2b. Referensi kode yang diperbarui (2 baris)
| File | Baris | Sebelum | Sesudah |
|---|---|---|---|
| `src/components/absensi/LoginScreen.tsx` | 131 | `src="/mosque-photo.png"` | `src="/mosque-photo.webp"` |
| `src/components/absensi/MosqueIllustration.tsx` | 32 | `src="/mosque-illustration.png"` | `src="/mosque-illustration.webp"` |

Hanya atribut `src` yang berubah; layout, class, ukuran tampilan, alt, dan perilaku komponen **tidak disentuh**.

### 2c. Yang TIDAK diubah (sesuai keputusan)
- `public/logo-almaghfirah.png` — tetap PNG; `layout.tsx:26` (favicon) dan `MosqueIllustration.tsx:14` tetap menunjuk ke logo PNG.
- `public/logo.svg` — dipertahankan, tidak dihapus.
- 4 file WebP pra-siap di `Downloads\aset foto webp` — diabaikan, tidak disalin ke repo.
- `fotoUrl` (base64 DB), avatar fallback, tile OpenStreetMap, marker Leaflet, lampiran pengajuan izin — tidak disentuh.
- API, database, schema Prisma, business logic, UI/UX — tidak disentuh.
- `public/_headers` — tidak perlu diubah (hanya mengatur `/_next/static/*`, tidak ada aturan cache per-ekstensi gambar).
- Logika `src/proxy.ts` (validasi sesi, cookie, redirect, role) — **tidak diubah**; hanya matcher-nya (lihat 2d).

### 2d. Perbaikan bug pra-ada di `src/proxy.ts` (dengan persetujuan Anda, 2026-12-09)
| File | Lokasi | Perubahan |
|---|---|---|
| `src/proxy.ts` | `config.matcher` (akhir file) | Matcher lama `'/((?!api|_next/static|_next/image|favicon.ico).*)'` → `'/((?!api|_next/static|_next/image|favicon\\.ico|.*\\.(?:png|jpe?g|gif|webp|avif|svg|ico|css|js|mjs|map|txt|xml|json|woff2?|ttf|otf|eot)$).*)'` sehingga aset statis `public/` tidak lagi diintercept proxy tanpa cookie. |

## 3. UKURAN SEBELUM & SESUDAH (diukur, bukan perkiraan)

| File | Sebelum (PNG) | Sesudah (WebP) | Hemat (byte) | Hemat (%) |
|---|---|---|---|---|
| `mosque-photo` | 231.803 B | 30.852 B | 200.951 B | **86,7%** |
| `mosque-illustration` | 44.033 B | 29.690 B | 14.343 B | **32,6%** |
| **Total** | **275.836 B** | **60.542 B** | **215.294 B** | **78,1%** |

Formula: ((275.836 − 60.542) / 275.836) × 100 = 78,08% → 78,1%.

Catatan: `mosque-illustration` hanya 32,6% karena file-nya kecil dan didominasi area transparan (83,6% piksel) + dipilih lossless demi jaminan 0 perubahan visual — trade-off yang disepakati di keputusan Anda ("jika diperlukan, gunakan WebP lossless").

## 4. HASIL PENGUJIAN

### 4a. Validitas file
- Kedua file ber-MIME/format `webp` valid (dikonfirmasi via parser `sharp`), dimensi identik dengan sumber: 653×423 dan 1000×250. ✅
- Rasio aspek dan ukuran tampilan tidak berubah (CSS `max-h/object-contain` tetap, hanya ekstensi file yang berbeda). ✅

### 4b. Transparansi ilustrasi
Perbandingan bucket-level seluruh piksel PNG vs WebP (4 channel):
- Bucket piksel **opak** (22.484): selisih rata-rata **0**, maks **0** → identik.
- Bucket piksel **semi-transparan** (18.572): selisih rata-rata **0**, maks **0** → identik (termasuk nilai alfa).
- Bucket piksel **transparan penuh** (208.944): alfa tetap 0 (maks Δ alfa = 0). Warna RGB di balik piksel yang 100% transparan boleh berbeda antar-encoder dan **tidak pernah dirender** — bukan perubahan visual.
- Jumlah piksel per bucket identik di kedua file. **Transparansi tidak rusak.** ✅

### 4c. Cek visual
- Ilustrasi: panel side-by-side (asli | hasil-decode | diff) → **0 piksel berubah yang terlihat**; panel diff hitam pekat di seluruh area konten logo & teks. ✅
- Foto masjid (lossy q82): konten opak rata-rata selisih 2,26/255 (terburu 21/255 pada 1 piksel), beberapa piksel tepi semi-transparan bergeser hingga 145/255 (perilaku wajar lossy di tepi), alfa tidak berubah. **Tidak diklaim identik piksel** — selaras dengan instruksi Anda. Secara visual: foto tetap sama, hanya sedikit noise kompresi yang tidak terlihat normal. ✅

### 4d. Referensi
- Grep seluruh `src/`: **tidak ada lagi** referensi ke `mosque-photo.png` / `mosque-illustration.png`. ✅
- Referensi `logo-almaghfirah.png` tetap 2 tempat (layout.tsx:26, MosqueIllustration.tsx:14), sesuai keputusan. ✅

### 4e. Lint & TypeScript
- `npm run lint` (eslint .) → **sukses, 0 error/warning**. ✅
- `npx tsc --noEmit` → **sukses, 0 error**. ✅

## 5. MASALAH YANG DITEMUKAN

1. **Metrik awal yang menyesatkan (sudah diklarifikasi):** perbandingan piksel full-frame pertama menghasilkan "mean diff 39,1" untuk ilustrasi — ini efek angka RGB tidak-berlaku di balik piksel 100% transparan. Metrik yang benar (hanya piksel terlihat, 4 channel) hasilnya **0,0**. Tidak ada perubahan visual apa pun.
2. **EPERM Windows saat hapus file temp:** proses konversi pertama gagal di langkah hapus file temp (handle sharp masih terbuka) — file target-nya sendiri sudah berhasil ditulis; temp file dibersihkan manual dan seluruh skrip temp (`*.cjs`, `.vischeck/`) sudah dihapus dari repo.
3. **Tidak ada masalah fungsional** pada hasil konversi; tidak ada gambar rusak, tidak ada referensi patah.
4. **Bug pra-ada di `src/proxy.ts` — aset `public/` diintercept proxy (DITEMUKAN SETELAH KONVERSI, SUDAH DIPERBAIKI):**
   - **Gejala:** foto masjid di halaman login kosong (screenshot dari Anda).
   - **Akar masalah:** matcher proxy lama `'/((?!api|_next/static|_next/image|favicon.ico).*)'` tidak mengecualikan file statis `public/`. Dokumen Proxy Next.js 16 memperingatkan: *"Without a matcher, Proxy runs on every request, including ... assets in the public/ folder ... auth logic or redirects can unintentionally block CSS, JS, or images from loading."* Akibatnya request `/mosque-photo.webp`, `/mosque-illustration.webp`, `/logo-almaghfirah.png`, `robots.txt` **tanpa cookie sesi** dijawab **307 → /login** + `set-cookie: auth-token=; Max-Age=0` (tanda khas proxy ini).
   - **Mengapa baru muncul sekarang:** foto sebelumnya masih tampil karena `.png` sudah ter-cache di browser. Setelah referensi diganti ke `.webp` (URL baru, belum ke-cache), browser request ulang tanpa cookie → kena redirect proxy → gambar gagal. Bug ini sebenarnya **sudah ada sebelum konversi** (PNG pun ikut 307 bila direquest segar); konversi hanya mengungkapkannya.
   - **Perbaikan (dengan persetujuan Anda, batasan ketat):** 1 baris matcher di `src/proxy.ts` (baris ~116) ditambah alternatif `.*\.(?:png|jpe?g|gif|webp|avif|svg|ico|css|js|mjs|map|txt|xml|json|woff2?|ttf|otf|eot)$`. Setiap pengecualian ber-`$`-anchored (perlu ekstensi) atau start-anchored prefix — halaman/API tanpa ekstensi (`/admin`, `/karyawan`, `/api/...`) **tidak mungkin** terlewat. Logika proxy (validasi sesi, cookie, redirect, role) **tidak disentuh sama sekali**.
   - **Hasil pengujian (semua tanpa cookie sesi):**

     | Skenario | Hasil | Status |
     |---|---|---|
     | `GET /mosque-photo.webp` | 200, `image/webp`, URL efektif tetap `/mosque-photo.webp` | **PASS** |
     | `GET /mosque-illustration.webp` | 200, `image/webp` | **PASS** |
     | `GET /logo-almaghfirah.png` | 200, `image/png` | **PASS** |
     | `GET /logo.svg` | 200, `image/svg+xml` | **PASS** |
     | `GET /robots.txt` | 200, `text/plain` | **PASS** |
     | `GET /admin` | 307 → `/login` + cookie dihapus (tetap terlindungi) | **PASS** |
     | `GET /admin/employees/new` | 307 → `/login` | **PASS** |
     | `GET /api/auth/me` | 401 JSON (kontrak API self-protect, tak berubah) | **PASS** |
     | `GET /` (halaman login) | 200, HTML-nya memuat referensi `mosque-photo.webp` + `logo-almaghfirah.png` | **PASS** |

     Catatan: `/login` adalah 404 — halaman login dirender di path root `/` (shell SPA `AbsensiApp`); behavior ini sudah ada dan tidak saya ubah.
   - **Perubahan perilaku autentikasi:** hanya aset statis `public/` (ber-ekstensi) kini melewati proxy tanpa pemeriksaan sesi. Tidak ada perubahan pada proteksi halaman, API, validasi sesi, cookie, redirect, maupun pemeriksaan role ADMIN/EMPLOYEE.
5. **Verifikasi akhir (setelah perbaikan proxy):** `npm run lint` → exit 0; `npx tsc --noEmit` → exit 0. ✅

## 6. HAL YANG BELUM DILAKUKAN (menunggu persetujuan Anda)

Sesuai aturan "Jangan menghapus file asli PNG sampai hasil verifikasi disetujui":
- `public/mosque-photo.png` (231.803 B) dan `public/mosque-illustration.png` (44.033 B) **masih ada di tempat**.
- Setelah Anda menyetujui hasil di atas, langkah berikutnya adalah menghapus 2 file PNG tersebut saja (total 275.836 B). Logo PNG, logo.svg, dan file lainnya tidak dihapus.

## 7. LANGKAH SELANJUTNYA (opsional, setelah persetujuan)

1. Hapus `public/mosque-photo.png` dan `public/mosque-illustration.png`.
2. (Opsional) Uji di browser: buka halaman login dan sidebar untuk melihat foto masjid & ilustrasi logo tampil normal di desktop & mobile — semua referensi sudah menunjuk ke file WebP yang valid.
3. Tetap tidak ada commit/push/deployment sesuai aturan Anda — keputusan commit tetap di tangan Anda.

## 8. CATATAN KESELURUHAN REPO

- Gambar dinamis (`fotoUrl` base64) dan gambar eksternal (CDN Leaflet/OSM) **di luar cakupan** dan tidak terpengaruh.
- Jika nanti ingin dikonversi aset lain atau migrasi ke `next/image`, itu di luar scope pekerjaan ini.
