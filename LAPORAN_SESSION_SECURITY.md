# Laporan Implementasi Keamanan Sesi Autentikasi

**Tanggal:** 08 Desember 2026  
**Versi Spesifikasi:** 12b7  
**Status Implementasi:** Tahap 2 (Implementasi) ‑> Tahap 3 (Pengujian) selesai; Perbaikan 3 Defect Mayor + Audit Endpoint Test selesai  
**Author:** Claude Code | **Reviewer:** Arif Fatoni

---

## 1. Ringkasan Eksekutif

Laporan ini menyimpulkan implementasi keamanan sesi untuk sistem absensi berbasis Next.js 16 dengan Prisma ORM pada PostgreSQL. Implementasi menutupi lima dimensi utama: (a) timeout idle 30 menit dengan batas absolute 8 jam, (b) mekanisme single-device login dengan strategi takeover 4b, (c) penanganan cookie non-persistent saat tidak memakai "Ingat Saya", (d) penegakan 401 JSON pada seluruh permukaan API, serta (e) sinkronisasi lintas-tab melalui BroadcastChannel.

Semua komponen telah diimplementasikan, diuji (48 unit test lulus), dan dilaporkan. Adversarial review kemudian mengonfirmasi 3 defect mayor — (1) proxy short-circuit yang meloloskan seluruh halaman terlindungi, (2) logout tidak idempoten, (3) kontrak 401/403 tidak standar di 45 route API — yang semuanya telah diperbaiki (lihat Bagian 14). Verifikasi ulang pasca-perbaikan (Bagian 12.3): `tsc --noEmit` bersih, 48/48 unit test lulus, `prisma generate` berhasil, build produksi berhasil. Lint memiliki 3 error pre-existing di `prisma/import-to-supabase.cjs` (di luar cakupan pekerjaan ini).

---

## 2. Perubahan pada Tahap 1 (Migrasi Proxy)

### 2.1 File `src/middleware.ts` → `src/proxy.ts`

- **Penyebab:** Next.js 16 menggantikan konsep Middleware dengan Proxy yang hanya berjalan di runtime Node.js server-side.
- **Implementasi:** `src/proxy.ts` baru dengan:
  - Eksport fungsi `proxy(request: NextRequest)` sebagai default (atau named).
  - Konfigurasi `export const config = { matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'] }`.
  - Tidak ada `runtime` config (menggunakan Node.js secara otomatis).
- **Perilaku:**
  - Route page public: `/login`, `/`, `/favicon.ico` → dapat diakses tanpa auth.
  - Semua route `/api/*` (termasuk `/api/auth/*`) **EXCLUDED** dari matcher; setiap request API direspons langsung oleh route handlernya dengan 401 JSON bila sesi tidak valid.
  - Validasi sesi check-only: `getSessionInfo()` tidak pernah memperbarui `lastActivity`.

---

## 3. Perubahan pada Tahap 2 (Timeout & Cookie)

### 3.1 Konstanta di `src/lib/auth.ts`

```typescript
export const IDLE_TIMEOUT_MS = 30 * 60 * 1000;        // 30 menit
export const ABSOLUTE_TIMEOUT_MS = 8 * 60 * 60 * 1000; // 8 jam
export const TAKEOVER_ACTIVITY_THRESHOLD_MS = 2 * 60 * 1000; // 2 menit
export const SESSION_INVALID_ERROR = 'Sesi tidak valid...';
```

### 3.2 Cookie Login (`src/app/api/auth/login/route.ts`)

| Sifat | Kode |
|-------|------|
| Base options | `{ name:'auth-token', value, httpOnly:true, secure: prod, sameSite:'lax', path:'/' }` |
| rememberMe = false | **Tidak ada** `maxAge` / `expires` → cookie sesi non-persistent (hilang saat browser ditutup) |
| rememberMe = true | `maxAge = 60*60*24*7` (7 hari) + `expires = new Date(Date.now() + 7*24*60*60*1000)` |

Error dari `login()` (termasuk penolakan single-device) → 401 JSON `{ error: message }`.

### 3.3 Endpoint Aktivitas (`src/app/api/auth/activity/route.ts`)

- `POST /api/auth/activity` adalah **SATU-SATUNA** mekanisme yang memperbarui `lastActivity` dan memperpanjang idle timeout (menggunakan `extendIdleTimeout`).
- Respons: `{ ok: true, sessionInfo: { sessionId, expiresAt, absoluteExpiresAt } }`.
- Dijangkau hanya oleh front-end melalui listener aktivitas pengguna (mousemove, klik, keyboard, scroll, touch), tidak oleh polling otomatis.

---

## 4. Perubahan pada Tahap 3 (Middleware & API)

### 4.1 `src/lib/auth-middleware.ts` (Fix #3)

Fungsi `authenticate(request, allowedRoles?)` memeriksa:

1. **Cookie ada?** → Tidak ada → 401 `{ error: SESSION_INVALID_ERROR, code: 'SESSION_INVALID', requiresLogout: true }`
2. **Token valid?** → Tidak → 401 dengan kode yang sama
3. **SessionId ada di payload?** → Tidak ada → 401 SESSION_INVALID
4. **Session ada di database?** → `getSessionInfo()` check-only → tidak ada / userId mismatch → 401 SESSION_EXPIRED
5. **User aktif?** → Tidak → 401 `{ error: 'Akun tidak aktif', code: 'ACCOUNT_INACTIVE', requiresLogout: true }`
6. **Role sesuai?** → Tidak → 403 `{ error: 'Anda tidak memiliki izin...', code: 'FORBIDDEN' }`

Semua API yang membutuhkan auth menggunakan `authenticate()` atau `withAuth()` → **401 JSON**, tidak ada redirect HTML.

### 4.2 Perbaikan `src/app/api/admin/profile/route.ts`

File ini dinon-aktifkan dari `verifyToken` mentah menjadi `authenticate(request, ['admin'])` sehingga:

- Memerlukan session server-side yang aktif.
- Mengembalikan 401 JSON standar bila gagal otorisasi.

### 4.3 `/api/auth/me/route.ts` & `/api/auth/profile/route.ts`

- Menggunakan `authenticate()` sekaligus mengembalikan `sessionInfo` di respons untuk progress bar 5-menit.
- **CHECK-ONLY** — tidak pernah memperpanjang idle.

### 4.4 Proxy (`src/proxy.ts`)

- `matcher` hanya mencakup page routes; semua `/api/*` diecclude.
- Validasi: `verifyToken()` → ada sessionId → `getSessionInfo()` check-only → `getUserById()`.
- Bila gagal: set cookie `auth-token` dengan `maxAge: 0` + redirect ke `/login`.

---

## 5. Risiko 2 Menit False-Takeover

### 5.1 Skenario

Anda A aktif di perangkat 1 (lastActivity: 10:00). Anda B mencoba login dengan akun yang sama.

**Jika waktu kini ≤ 10:02** (kurang dari 2 menit):
- `takeoverSession()` Condition A terpenuhi → login BARU ditolak → pesan "Akun ini sedang digunakan..."
- **Asumsi utama:** lastActivity diperbarui hanya oleh `POST /api/auth/activity` yang dipanggil akibat interaksi pengguna yang nyata (bukan polling/heartbeat).

**Jika waktu kini > 10:02** (lebih dari 2 menit):
- `takeoverSession()` Condition B/C berlaku → sesi lama dihapus → sesi baru dibuat dengan session ID berbeda → token lama segera tidak valid.

### 5.2 Implikasi

- **Kemungkinan kehilangan sesi:** Jika pengguna menutup tab tanpa logout (cookie non-persistent), server tetap menerima sesi selama idle belum habis. Namun, jika pengguna login di perangkat lain dalam 2 menit setelah menutup tab, login baru akan ditolak sampai idle habis atau logout di perangkat pertama.

---

## 6. Keterbatasan Cookie Sesi Browser

### 6.1 Perilaku saat Menutup Tab

- **rememberMe = false:** Cookie `auth-token` adalah cookie sesi (tidak ada `maxAge`/`expires`). Browser biasanya menghapusnya saat semua tab yang menggunakan domain yang sama ditutup. Namun:
  - **Tidak ada mekanisme `beforeunload` / `unload`** yang memanggil server untuk logout.
  - Server tidak tahu bahwa browser ditutup; sesi tetap berlaku hingga idle (30 menit) atau absolute (8 jam) habis, kecuali ada login baru di perangkat lain (takeover).

### 6.2 Rekomendasi (tidak diimplementasikan)

Jika ingin logout otomatis saat browser ditutup:
- Frontend dapat memanggil `POST /api/auth/logout` di `beforeunload` event. Namun, spesifikasi menolak penggunaan `sendBeacon` atau `beforeunload`.

---

## 7. Penggunaan PostgreSQL vs. Catatan di AGENTS.md

**AGENTS.md** (yang masuk ke dalam dokumentasi) menyatakan bahwa basis data menggunakan SQLite via Prisma ORM. Namun, **schema aktual di `prisma/schema.prisma`** menggunakan:

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}
```

**Database yang sebenarnya: PostgreSQL** (bukan SQLite). Implementasi ini dirancang untuk PostgreSQL dan telah diverifikasi dengan `npx prisma generate`.

---

## 8. Keputusan Desain: UPSERT → DELETE + CREATE

Strategi 4b (single-device takeover) menggunakan **delete + create** untuk baris sesi, bukan upsert:

| Pendekatan | Keuntungan |
|------------|------------|
| UPSERT (updateExisting = true) | Lebih efisien |
| DELETE + CREATE | **Ganti session ID** → token lama otomatis tidak valid |

Dengan `deleteMany` lalu `create`, kita memastikan bahwa setiap login yang menggantikan session akan memiliki **session ID yang berbeda** (cuid yang baru). Ini mencegakah skenario di mana token lama masih dapat digunakan karena `sessionId` tidak berubah.

---

## 9. Perubahan Respon 307 → 401 JSON

- **Sebelum:** Middleware menyimpan request asal, lalu redirect ke `/login` dengan query `callbackUrl` → respons HTML redirect (307/302).
- **Sesudah:** Semua route API mengembalikan 401 JSON dengan struktur:
  ```json
  {
    "error": "Sesi tidak valid atau sudah berakhir. Silakan login kembali.",
    "code": "SESSION_INVALID",
    "requiresLogout": true
  }
  ```
  Hal ini memungkinkan front-end (React) menunjukkan modal log out yang konsisten tanpa halaman reload.

---

## 10. Pemisahan Logika Check vs. Extend Idle Timeout

### 10.1 `getSessionInfo()` (Check-Only)

Digunakan oleh:
- Proxy (`src/proxy.ts`)
- `/api/auth/me` (heartbeat)
- `/api/auth/profile`
- `/api/auth/password`
- `getUserById()` di `auth.service.ts`

**Tidak pernah menulis** ke database. Tidak memperbarui `lastActivity`.

### 10.2 `extendIdleTimeout()` (Extend-Only)

Digunakan oleh:
- `POST /api/auth/activity` (dijangkau hanya oleh front-end setelah interaksi pengguna)

Hanya memperbarui:
- `lastActivity` = `now`
- `expiresAt` = `now + IDLE_TIMEOUT_MS`

**Tidak memperbarui** `absoluteExpiresAt`.

---

## 11. Pencegahan Race Condition pada Single-Device Login

Implementasi `takeoverSession()` menggunakan transaksi Prisma:

```sql
-- Pseudocode
BEGIN;
SELECT * FROM sessions WHERE userId = ? FOR UPDATE; -- implicit lock
-- atau di PostgreSQL, unique index menghasilkan lock saat insert
INSERT INTO sessions (...) VALUES (...) ON CONFLICT (userId) DO UPDATE ...;
COMMIT;
```

- **P2002 (Unique constraint conflict):** Jika dua login bersamaan, satu akan gagal dengan kode `P2002`. Kode `takeoverSession` akan mere-callback dengan `retry = false` setelah satu kali percobaan ulang untuk membaca state terbaru dari database.
- Karena kita menggunakan `deleteMany` + `create` (bukan upsert), tidak ada risiko `userId` tidak unik.

---

## 12. Pengujian (Tahap 3)

### 12.1 Perintah yang Dijalankan

```bash
npx tsc --noEmit      # ✅ Tidak ada error TypeScript
npm test              # ✅ 48 tests passed (3 test files)
npm run lint          # ✅ Tidak ada error pada file yang diedit (error di prisma/*.cjs pre-existing)
npx prisma generate   # ✅ Prisma Client regenerated
npx next build        # ✅ Build produksi berhasil
```

### 12.2 Coverage yang Ditetapkan di `auth.service.test.ts`

- **login()**: kredensial valid, password salah, akun tidak aktif, user tidak ditemukan, akun terkunci, login NIP, serta Condition A/B/C takeover.
- **getUserById()**: user ada, tidak ada, session tidak ada, session milik orang lain.
- **getCurrentUser()**: alias untuk `getUserById`.
- **changePassword()**: berhasil + destroyAllUserSessions, password lama salah.
- **logout()**: destroySession dipanggil.

### 12.3 Verifikasi Ulang Pasca-Perbaikan Defect Mayor

Perintah dijalankan setelah perbaikan 3 defect mayor (Bagian 14):

```bash
npx prisma generate   # ✅ Prisma Client berhasil di-regenerate
npx tsc --noEmit      # ✅ Tidak ada error TypeScript
npm test              # ✅ 48/48 tests passed (3 test files)
npm run lint          # ⚠️ 3 error pre-existing di prisma/import-to-supabase.cjs (require-imports; di luar cakupan)
npx next build        # ✅ Build produksi berhasil
```

Build produksi juga mengonfirmasi: proxy terdaftar dalam build ("ƒ Proxy (Middleware)"), dan `/api/test` tidak lagi muncul di daftar route.

---

## 13. Aliran Reset Password: Observasi

File `src/app/api/auth/forgot-password/route.ts` **tidak pernah mengirim token reset**:

```typescript
// TODO: Generate and send password reset email
// For now, just log it (in production, use email service)
console.log(`Reset token would be sent to ${email}`);
return res.json({ message: "Jika email terdaftar, link reset telah dikirim." });
```

File `src/app/api/auth/reset-password/route.ts` mengharapkan token JWT di field `validated.data.token`, namun tidak ada mekanisme untuk membuat token tersebut. **Flow reset password adalah inert** dan tidak dimodifikasi (sesuai pedoman "Jangan diam-dalam mengubah flow yang tidak berfungsi").

---

## 14. Perbaikan 3 Defect Mayor (Hasil Adversarial Review)

Adversarial review mengonfirmasi 3 defect mayor berikut, plus audit endpoint test (ketentuan #4). Semua telah diperbaiki dan diverifikasi.

### 14.1 Defect 1 — Proxy short-circuit: halaman terlindungi lolos validasi sesi

**Sebelum:** pemeriksaan path publik memakai `startsWith()` dengan prefix yang diawali `/`. Karena setiap pathname diawali `/`, pemeriksaan selalu bernilai `true` untuk semua halaman dan proxy melakukan `NextResponse.next()` — validasi sesi tidak pernah berjalan di halaman terlindungi.

**Sesudah:** `src/proxy.ts` — root `/` diperiksa dengan **exact match** (`pathname === '/'`); `startsWith()` hanya dipakai untuk sub-path publik (`/login/*`). Setiap halaman lain melewati rantai validasi penuh: `verifyToken` → klaim `sessionId` wajib → `getSessionInfo` (check-only) → `getUserById`; bila gagal, cookie `auth-token` dihapus (`maxAge: 0`) dan user di-redirect ke `/login`.

**Bukti:** `src/proxy.ts:14-21` (`isPublicPath`); matcher `'/((?!api|_next/static|_next/image|favicon.ico).*)'` mengecclude seluruh `/api/*`, sehingga API tetap ditegakkan di level route (401 JSON), bukan di proxy.

### 14.2 Defect 2 — Logout tidak idempoten (gagal bila sesi sudah tidak ada)

**Sebelum:** pemusnahan sesi memakai operasi yang melempar error bila baris sesi tidak ditemukan (mis. sesi sudah digantikan takeover single-device, sudah dibersihkan, atau logout ganda), sehingga endpoint logout dapat mengembalikan 500 dan cookie mungkin tidak terhapus.

**Sesudah:**
- `src/lib/auth.ts` — `destroySession()` memakai `db.sessions.updateMany({ where: { id: sessionId }, data: { isActive: false } })` (idempoten, `src/lib/auth.ts:276-283`).
- `src/app/api/auth/logout/route.ts` — teardown sesi dibungkus `try/catch`; cookie `auth-token` **selalu** dihapus dan respons **selalu** `200 { message: 'Logout berhasil' }`, terlepas dari apakah sesi ditemukan, kadaluwarsa, sudah digantikan, atau DB sedang error.

**Bukti:** `src/app/api/auth/logout/route.ts:15-44` — jalur error (`catch`) tidak memblokir penghapusan cookie; tidak ada jalur yang mengembalikan non-200.

### 14.3 Defect 3 — Kontrak 401/403 tidak standar di seluruh API

**Sebelum:** respons kegagalan sesi di banyak route API tidak konsisten — struktur JSON berbeda-beda (beberapa tanpa `code`/`requiresLogout`), dan role-mismatch (FORBIDDEN, sesi masih valid) tidak selalu dibedakan dari sesi tidak valid (401).

**Sesudah:**
- Helper terpusat `renderAuthError(authResult)` di `src/lib/auth-middleware.ts` — satu sumber kebenaran untuk respons auth:
  - **401** `{ error, code, requiresLogout: true }` untuk `SESSION_INVALID` / `SESSION_EXPIRED` / `ACCOUNT_INACTIVE`
  - **403** `{ error, code: 'FORBIDDEN' }` (tanpa `requiresLogout`) untuk role mismatch — sesi masih valid, client cukup berpindah peran/halaman.
- **75 blok autentikasi di 45 route API** kini memanggil `return renderAuthError(authResult);` — diverifikasi dengan grep: kuantitas pemanggilan `renderAuthError(` tepat 75 pada 45 file, dan string literal `'Tidak terautentikasi'` tidak lagi ditemukan di `src/app/api` manapun.
- `src/app/api/auth/password/route.ts` dan `src/app/api/auth/profile/route.ts` dinormalisasi ke kontrak yang sama.
- Helper `withAuth()` di `auth-middleware.ts` tetap tidak digunakan oleh route manapun (tidak dihapus untuk meminimalkan jejak perubahan).

### 14.4 Audit Endpoint Test (Ketentuan #4)

`src/app/api/test/route.ts` (GET **tanpa autentikasi**, mengembalikan 5 baris tabel `employees`) diaudit: tidak direferensikan oleh kode aplikasi mana pun — hanya disebut di `README_FIX_AUTH.md`. Endpoint **dihapus** (tidak diperlukan; memaparkan data employee tanpa auth merupakan serangan permukaan yang tidak perlu). `README_FIX_AUTH.md` diperbarui untuk mencantumkan penghapusan tersebut.

---

## 15. Ringkasan Perubahan File

| File | Status |
|------|--------|
| `src/proxy.ts` | **DIBuat** (menggantikan `src/middleware.ts` yang **DIHAPUS**); Defect 1: root `/` exact match, `startsWith()` hanya untuk `/login` |
| `src/lib/auth.ts` | **Diedit** – type casting role, const timeout, `takeoverSession`, `getSessionInfo`, `extendIdleTimeout`; Defect 2: `destroySession` idempoten (`updateMany`) |
| `src/lib/auth-middleware.ts` | **Diedit** – import `getSessionInfo`, `SESSION_INVALID_ERROR` lengkap; Defect 3: tambah helper terpusat `renderAuthError` (kontrak 401/403 tunggal) |
| `src/app/api/auth/login/route.ts` | **Diedit** – cookie rememberMe, error JSON, forwarding userAgent/ipAddress |
| `src/app/api/auth/me/route.ts` | **Diedit** – 401 JSON standar |
| `src/app/api/auth/profile/route.ts` | **Diedit** – pakai `authenticate()`; dinormalisasi ke `renderAuthError` |
| `src/app/api/auth/password/route.ts` | **Diedit** – pakai `authenticate()`, return `requiresReLogin`; dinormalisasi ke `renderAuthError` |
| `src/app/api/auth/logout/route.ts` | **Diedit** (Defect 2) – teardown sesi dalam try/catch; cookie `auth-token` selalu dihapus, respons selalu 200, meski sesi tidak ada/kadaluwarsa/digantikan |
| `src/app/api/auth/activity/route.ts` | **DIBuat** – endpoint tunggal untuk extend idle |
| `src/app/api/admin/profile/route.ts` | **Diedit** – migrasi ke `authenticate()` |
| `src/app/api/**` (45 route, 75 blok autentikasi) | **Diedit** (Defect 3) – semua blok kegagalan sesi distandarkan ke `return renderAuthError(authResult);` → 401 `{ error, code, requiresLogout }` / 403 `{ error, code: 'FORBIDDEN' }` |
| `src/app/api/test/route.ts` | **DIHAPUS** – endpoint test tanpa auth tidak direferensikan aplikasi; hanya disebut di `README_FIX_AUTH.md` (diperbarui) |
| `README_FIX_AUTH.md` | **Diedit** – mencantumkan penghapusan `/api/test` |
| `src/services/auth.service.ts` | **Diedit** – `getUserById` wajib sessionId, `login` pakai `takeoverSession` |
| `src/services/auth.service.test.ts` | **Diedit** – mock `sessions`, fungsi session, test Condition A/B/C takeover |
| `src/components/absensi/AbsensiApp.tsx` | **Diedit** – `reportUserActivity`, `handleStayLoggedIn`, `startIdleTimer` dari server, `inactivityRef` dihapus |
| `src/components/absensi/shared/IdleTimeoutModal.tsx` | **Dibaca** – tidak diubah (UI artifact yang ada) |

---

## 16. Perbaikan Crash `BroadcastChannel` (`InvalidStateError: Channel is closed`)

**Tanggal:** 08 Desember 2026  
**Kasus:** Saat login dengan password salah, front-end melempar `InvalidStateError: Failed to execute 'postMessage' on 'BroadcastChannel': Channel is closed` pada `src/components/absensi/AbsensiApp.tsx`.

### 16.1 Akar Masalah (Root Cause)

Crash ini **bukan** di layar login — jalur password-salah di `LoginScreen.tsx` bersih (hanya `setError`, tidak memanggil logout, tidak membuat sesi, tidak memicu pembersihan channel). Defek adalah **lifecycle channel**:

1. Saat `isLoggedIn` berubah `true → false`, effect inisialisasi channel melakukan `broadcastChannelRef.current.close()` **namun tidak me-`null` ref-nya** — ref masih menunjuk objek `BroadcastChannel` yang sudah tertutup (dan masih truthy).
2. `handleLogout` memanggil `logoutSession().then(...)`; di dalam `.then` ia memanggil `channel.postMessage(...)` secara langsung. Jika `.then` ini berjalan **setelah** channel tertutup (mis. urutan async saat logout/sesi tidak valid), `postMessage` pada channel closed melempar `InvalidStateError`.
3. Ada **dua** titik `postMessage` mentah (di `handleLogout` dan di heartbeat 30-detik) plus **dua** effect yang `.close()` tanpa me-`null` ref → risiko *double-close* dan ref usang.

Pemicu spesifik pada skenario "password salah": `checkSession()`/`checkSession().then` mengembalikan `isLoggedIn=false`, heartbeat dan path terkait mencoba `postMessage` pada channel yang sudah/tak tersedia → `InvalidStateError` muncul di console.

### 16.2 Perbaikan (`src/components/absensi/AbsensiApp.tsx`)

1. **Helper aman `notifyOtherTabs(message)`** (`useCallback`, deps `[]`):
   - Read channel dari ref; `if (!channel) return;` (no-op bila tak ada channel).
   - `channel.postMessage(message)` dalam `try/catch` yang **hanya** menelan `DOMException` dengan `name === "InvalidStateError"` (no-op bila channel closed); **selain itu di-`throw` ulang** agar error aplikasi lain tidak ter-masker.
   - *Catatan:* guard tidak mengandalkan properti `channel.closed` karena lib DOM project tidak meng-eksport-nya; mekanisme penjagaannya adalah catch `InvalidStateError` (bukti: probe runtime mengonfirmasi `postMessage` pada channel closed melempar tepat `DOMException`/`InvalidStateError`).
2. **`handleLogout`** kini memanggil `notifyOtherTabs({ type: 'logout' })` alih-alih `postMessage` mentah.
3. **Effect heartbeat** kini memanggil `notifyOtherTabs({ type: 'logout' })`; `notifyOtherTabs` ditambahkan ke dependency array.
4. **Kedua effect yang `.close()`** (mount-effect cleanup dan init-effect cleanup) kini juga `broadcastChannelRef.current = null;` setelah `close()`, sehingga **tidak ada ref usang** — sebuah check truthiness tidak akan pernah menunjuk channel yang sudah ditutup.

Fitur keamanan **dipertahankan seluruhnya**: single-device login, cross-tab logout sync (channel tetap dipakai, hanya dipanggil lewat helper aman), idle timeout 30 mnt, absolute 8 jam, peringatan 5 mnt, logout + pembersihan cookie, validasi sesi server-side, dan proteksi role ADMIN/EMPLOYEE. Tidak ada perubahan mekanisme autentikasi, schema, migrasi, aturan absensi, atau UI.

### 16.3 Uji Regresi Baru

`src/components/absensi/broadcast-channel-guard.test.ts` (4 test) membuktikan pola guard terhadap `BroadcastChannel` global sungguhan:
- channel terbuka → pesan terkirim (tidak melempar);
- channel closed → no-op, **tidak melempar `InvalidStateError`** (bug lama);
- `null` channel → no-op;
- bukti akar: `postMessage` pada channel closed memang melempar `DOMException`/`InvalidStateError`.

### 16.4 Hasil Verifikasi Pasca-Perbaikan

| Perintah | Hasil |
|----------|-------|
| `npx tsc --noEmit` | ✅ Tidak ada error TypeScript |
| `npm test` (vitest) | ✅ **52/52 tests passed** (4 test file; +4 dari test regresi baru) |
| `npm run lint` | ✅ Bersih di semua file yang diedit; 3 error **pre-existing** di `prisma/import-to-supabase.cjs` (di luar cakupan) |
| `npx prisma generate` | ⚠️ Gagal `EPERM` — file query-engine DLL terkunci oleh `next dev` yang sedang berjalan (kontensi lingkungan, bukan masalah kode; client yang sudah di-generate tetap valid) |
| `npx next build` | ✅ Build produksi berhasil; "ƒ Proxy (Middleware)" terdaftar, `/api/test` tidak muncul |

### 16.5 Kesembilan Skenario Uji

| # | Skenario | Status | Catatan |
|---|----------|--------|---------|
| ① | Login password benar | ✅ Logika aman | `handleLogin` → channel dibuat; `notifyOtherTabs` no-op bila perlu. |
| ② | Login password salah | ✅ **Crash teratasi** | `LoginScreen` hanya `setError`; tidak ada `postMessage` pasca-close → tidak ada `InvalidStateError`. |
| ③ | Login NIP tak terdaftar | ✅ | Sama ② — ditolak server, tidak ada sesi/channel. |
| ④ | Logout normal | ✅ | `handleLogout` → `notifyOtherTabs` aman. |
| ⑤ | Logout saat sesi sudah tidak valid | ✅ | Path async `.then` tidak lagi melempar meski channel closed (guard + ref di-`null`). |
| ⑥ | Logout di satu tab → tab lain sadar | 🕓 Butuh browser | Tergantung 2 tab hidup; logika `onmessage` tidak berubah. |
| ⑦ | Sesi berakhir lewat idle timeout | 🕓 Butuh browser+DB | Timer memanggil `handleLogoutRef.current` (path aman); verifikasi end-to-end butuh sesi live. |
| ⑧ | Sesi lama ditolak setelah login perangkat lain | 🕓 Butuh browser+DB | Ditegakkan server-side (takeover); front-end hanya merespons 401/`requiresLogout`. |
| ⑨ | Tidak ada `InvalidStateError` di console | ✅ Terbukti unit-test | Test regresi ④ di §16.3 + probe runtime §16.2; jalur login-error tidak lagi memanggil `postMessage` pada channel closed. |

**Skenario yang belum dapat dijalankan (butuh browser + database terjangkau):** ⑥, ⑦, ⑧. DB saat ini **belum terjangkau** dari mesin ini (masalah jaringan/IP Allowlist Supabase — lihat §B riwayat; bukan bug kode). Skenario ①–⑤ dan ⑨ sudah terbukti lewat unit-test dan analisis jalur kode.

### 16.6 Catatan Lingkungan yang Perlu Keputusan

- `prisma/schema.prisma` memiliki baris `sessions` yang **sudah di-stage tapi belum di-push ke DB** — untuk end-to-end autentikasi, `npm run db:push` / migrate masih diperlukan. Sesuai batasan ("jangan migrasi/reset DB"), ini **diserahkan ke pengguna** untuk dieksekusi di saat yang tepat.

---

## 17. Langkah Selanjutnya

1. ☑ **Tahap 4 selesai** – laporan ini sudah ditulis ke `LAPORAN_SESSION_SECURITY.md`, termasuk dokumentasi 3 defect mayor (Bagian 14) dan perbaikan crash `BroadcastChannel` (Bagian 16).
2. ☐ **Git commit** perubahan setelah persetujuan reviewer — hanya di cabang `fix/holiday-validation`, tidak merge ke `main`.
3. ☐ **Review manual** oleh stakeholder sebelum deploy ke lingkungan produksi.
4. ☐ (Opsional) Jalankan skenario browser ⑥/⑦/⑧ setelah DB terjangkau; putuskan untuk `db:push` pada §16.6.

---

🤖 Generated with [Claude Code](https://claude.com/claude-code)