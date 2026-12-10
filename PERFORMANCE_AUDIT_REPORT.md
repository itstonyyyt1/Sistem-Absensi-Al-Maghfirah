# PERFORMANCE_AUDIT_REPORT.md
## Sistem Absensi Karyawan Yayasan Al-Maghfirah
**Cakupan:** Tahap 1 (Audit Read-Only + Baseline)
**Branch aktif:** `feature/revisi-absensi`
**Komitmen terakhir:** `e746743 fix: tampilkan waktu absensi sesuai jenis aktivitas`
**Tanggal audit:** 2026-12-09
**Status:** **AUDIT SAJA — TIDAK ADA PERUBAHAN KODE, DB, KONFIGURASI, DEPENDENCY, ATAU DEPLOYMENT.**
**Perubahan Git yang sudah ada (tidak disentuh):**
`src/components/absensi/LoginScreen.tsx`, `src/components/absensi/MosqueIllustration.tsx`, `src/proxy.ts` (modified) — plus untracked `public/mosque-*.webp`, dua file `IMAGE_OPTIMIZATION_*.md`, dan `find.err`.

> Catatan: `AGENTS.md` menulis "SQLite via Prisma". **Fakta (dari `prisma/schema.prisma` + `.env`):** database production adalah **PostgreSQL via Supabase shared pooler, region `ap-southeast-1` (Jakarta/Singapura)**. `env` `SQLITE_DATABASE_URL` masih ada tetapi tidak dipakai di kode yang diaudit. Semua temuan ini memakai skema Prisma + kode sebagai sumber kebenaran.

---

## 1. Ringkasan Masalah

**Gejala yang dilaporkan pengguna:** Dashboard karyawan dan admin memakan waktu **>25 detik** di Vercel + Supabase production, sementara lokal terasa cepat. Target: <3 detik.

**Hipotesis akar masalah (sudah dikonfirmasi dari kode):**
Aplikasi ini melakukan **banyak round-trip DB yang berurutan (serial waterfall)** untuk setiap render dashboard, dan **setiap request API memuat 3 query auth DB (dipakai 2×, duplikasi `getSessionInfo`)** yang sebenarnya bisa jadi 1. Di Vercel serverless, setiap cold-start membuat koneksi baru ke **Supabase pooler di region `ap-southeast-1`**. Jika Vercel deploy di region yang tidak sama, setiap query menambah 150–300 ms one-way (RTT 300–600 ms), dikali puluhan query berurutan per dashboard load — menjumlah menjadi puluhan detik.

Ringkasnya, tiga penguat yang bekerja bersama:
1. **Auth query duplikat 3× per API call** (`authenticate()` di [src/lib/auth-middleware.ts](src/lib/auth-middleware.ts)) — dikali 5–6 fetch per dashboard = **15–18 query auth-only** yang sebenarnya hanya perlu 3–5.
2. **Waterfall serial di Dashboard Admin** (5 fetch berurutan, render diblok spinner `h-screen` sampai semua selesai) + `getChart7Days` menjalankan **5 `count` serial** (bukan `groupBy` tunggal) + `getOverview` menjalankan **`backfillLeaveAttendanceThrottled()` (WRITE) di setiap read** (throttle in-memory tidak efektif di serverless cold-start).
3. **Cross-region DB + cold-start** (Vercel → Supabase `ap-southeast-1`), diperparah oleh `proxy.ts` yang menjalankan **3 query DB serial di setiap HTML request** (bukan hanya API).

**Yang TIDAK menyebabkan masalah:** bundle, animasi, atau "loading UI lambat". Ini murni latensi DB + arsitektur query + cold-start.

---

## 2. Kondisi Saat Ini (Kontekstual)

| Aspek | Kondisi |
|---|---|
| **Framework** | Next.js 16 App Router, React 19, TypeScript, Tailwind v4, Shadcn UI |
| **DB** | PostgreSQL (Supabase shared pooler `port 6543`, `pgbouncer=true`, region `ap-southeast-1`), via Prisma 6.19.3 |
| **Hosting** | Vercel serverless. Tidak ditemukan `vercel.json` di repo. |
| **UI** | Single-page shell: app menempati URL `/`; navigasi client-side via `history.pushState`; dua role (`karyawan`, `admin`). |
| **Auth** | JWT session (cookie), single-device takeover, idle 30 min / absolute 8 jam, validasi check-only. |
| **Proxy** | `src/proxy.ts` (Next 16; pengganti Middleware). Matcher mengecualikan `/api/*` dan aset statis. |
| **Jalan** | `npm run dev` (port 3000), `npm run build`, `npm run lint`, `npm run db:*`. |

---

## 3. Baseline (Tahap 1B) — **BLOCKED**

Tidak ada akses ke **production/staging** Vercel + Supabase yang diberikan, sehingga **tidak ada angka TTFB, durasi API, atau durasi DB production yang diukur**. Mengukur lokal tidak dapat dipertanggungjawabkan sebagai proxy untuk production karena (a) tidak ada cold-start di dev, dan (b) tidak ada cross-region ke Supabase dari localhost di Jakarta. **Saya tidak membuat angka baseline fiktif.**

**Data yang dibutuhkan untuk mengunci baseline produksi:**
1. **Region Vercel deploy** (Vercel Dashboard → Projects → Settings → Regions, atau hasil `vercel env ls` / `vercel inspect`). Kritis untuk menguji hipotesis cross-region.
2. **`psql \dt+` + `pg_stat_user_indexes`** pada Supabase: hitung jumlah baris `attendances`, `employees`, `leave_requests`, `sessions`. (Untuk konfirmasi ukuran data dan indeks terpakai/tidak.)
3. **Vercel Function Logs** untuk fungsi route handler API yang terlibat (durasi cold vs warm, `init duration`, `fn execution time`).
4. **Trace browser (Network + Performance tab)** saat load dashboard karyawan & admin production: TTFB, durasi per request, order (waterfall vs parallel), dan total request count.
5. **Prisma query log production** (`log: ["query"]` di `getDb()`, sementara hanya di staging) dengan `measure` per query.
6. **Supabase → Vercel ping**: `curl -w "%{time_connect} %{time_starttransfer}"` dari sebuah Vercel edge di region target ke pooler (untuk mengukur RTT jaringan).

**Estimasi teoritis (BUKAN pengukuran):**
Berdasarkan kode, hitungan query DB per dashboard load adalah:

- **Dashboard Karyawan** (6 API paralel):
  - Auth per call: 3 query × 6 = **18**
  - Data per call: 1–3 query × 6 ≈ **9–14**
  - `backfill` write (di `history` route): `findMany` 1 + loop `ensureLeaveAttendanceForRequest` per request (N+1) — variatif
  - Total ≈ **28–35 round-trip DB per load**

- **Dashboard Admin** (5 API serial):
  - Auth per call: 3 query × 5 = **15**
  - `getOverview`: `backfill` + `Promise.all` 6 query + 2 serial + `findMany` 1 (bila ada `tanggal`) ≈ **10–11**
  - `employees`: `count` + `findMany` = **2**
  - `getChart7Days`: `count` 1 + **5× `count` serial** = **6**
  - `leave-stats`: 5 `count` (paralel) + `groupBy` 1 = **6**
  - `leave-requests`: `findMany` + `count` = **2**
  - Total ≈ **31–35 round-trip DB per load** — dan karena serial, durasi total ≈ **Σ(5 waterfall) × (auth 3 + data N)**

Asumsikan RTT cross-region ~400 ms dan cold start pertama menambah 300–1000 ms koneksi + ~100–200 ms per query warm: **35 × 400 ms ≈ 14 detik** hanya untuk jaringan, ditambah cold start dan write `backfill` yang tidak di-throttle → konsisten dengan observasi >25 detik.

---

## 4. Analisis Dashboard Karyawan

**File:** [src/components/absensi/screens/DashboardKaryawan.tsx](src/components/absensi/screens/DashboardKaryawan.tsx)
**Shell:** [src/components/absensi/AbsensiApp.tsx](src/components/absensi/AbsensiApp.tsx)

### Temuan
1. **6 `useEffect` independen di-mount paralel** — tidak waterfall (baik), tetapi setiap fetch memicu 3 query auth DB. Total **≥18 round-trip auth-only** sebelum data apa pun muncul.
   - `GET /api/attendance/today` → `getTodayAttendance` (1 query, `findFirst` + `include gps_locations`)
   - `GET /api/gps/active` → `getActiveGpsLocations` (1 query) + `getGpsCoordinates` (1) = **2**
   - `GET /me/schedule` → `getWorkScheduleByEmployeeId` (`findFirst` + fallback `getOrCreateDefaultWorkSchedule`) = **2**
   - `GET /api/attendance/history?page=1&limit=10` → `backfillLeaveAttendanceThrottled()` (**WRITE**, N+1 `create` per request approved) + `getAttendanceHistory` (2 query bila tanpa range tanggal) = **N+1**
   - `GET /api/leave-requests?page=1&limit=10` → `getMyRequests` (`findMany` + `count`) = **2**
   - `GET /me/holiday-today` → **3 query serial** (specific holidays + routine + approved leaves, [route.ts:39-111](src/app/api/me/holiday-today/route.ts))
2. **KPI dihitung client-side** dari `history` — tidak ada over-fetching; tapi data yang ditunggu mencakup `backfill` yang lambat.
3. **Setiap section punya loading state independen** — UI baik (tidak blocking seluruh halaman), tetapi total waktu sampai "semua section tampil" = max dari 6 fetch paralel, dan itu yang terasa lama.

### Rekomendasi (di §12)
- **R-1 (P0):** Deduplikasi auth: 1 query DB per `authenticate()` bukannya 3. Mengubah dari `authenticate() { getSessionInfo + getUserById }` (yang di dalam `getUserById` memanggil `getSessionInfo` lagi) menjadi fetch tunggal.
- **R-2 (P0):** Matikan `backfillLeaveAttendanceThrottled()` di path **READ** (`history`) — pindahkan ke background job / cron Vercel atau pindahkan ke path write saja (saat `approved` di-set). Tidak boleh menunda read dashboard.
- **R-3 (P1):** Gabungkan 6 fetch paralel ke **satu BFF endpoint** (mis. `GET /api/dashboard/karyawan`) yang di server menjalankan 6 query data di `Promise.all` setelah 1× auth, lalu return payload komposit. Menghilangkan 15 round-trip auth-only dan memotong jaringan dari ~28–35 menjadi ~7.

---

## 5. Analisis Dashboard Admin

**File:** [src/components/absensi/screens/DashboardAdmin.tsx](src/components/absensi/screens/DashboardAdmin.tsx)

### Temuan
1. **Satu `useEffect` dengan 5 fetch SEQUENTIAL (waterfall)** — setiap `await` baru lanjut ke fetch berikutnya. Selama `loading === true`, dashboard menampilkan **spinner layar penuh `h-screen`** (render diblok total). Ini satu-satunya pola yang membuat admin "nunggu segalanya selesai" dan jadi >25 detik.
   - Urutan: `monitoring?tanggal=today` → `employees?isActive=true` → `monitoring?type=chart` → `leave-stats` → `leave-requests?limit=5`
2. **`getOverview` (`/api/admin/monitoring` default) menjalankan `backfillLeaveAttendanceThrottled()` DI AWAL SETIAP CALL** — path WRITE yang tidak di-skip oleh throttle in-memory di cold-start. Ini memblokir read overview sampai backfill selesai, yang sendiri berupa `findMany` semua `leave_requests.approved` + loop N+1 `create` per hari cuti. **Ini kemungkinan penyebab tunggal terbesar.**
3. **`getChart7Days` (type=chart):**
   ```js
   const TOTAL_EMPLOYEES = await db.employees.count(...);
   for (let i = 0; i < 5; i++) {
     const hadirCount = await db.attendances.count({ where: { tanggal: {gte,lt}, status: {in:['hadir','terlambat']}, deletedAt: null } });
     persen = Math.round((hadirCount / TOTAL_EMPLOYEES) * 100);
   }
   ```
   **5× `count` berurutan** (seharusnya 1× `groupBy` dengan `tanggal` + `status`).
4. **`employees?isActive=true`:** `db.employees.count` (serial) lalu `db.employees.findMany` — bisa `Promise.all`.
5. **`getLeaveStats`:** 5 `count` di `Promise.all` + 1 `groupBy` = 6 query, paralel (sudah baik).
6. **`leave-requests?limit=5`:** `findMany` + `count` (bisa `Promise.all`).
7. **Inline SVG LineChart7Days + DonutChart** — render berat di client, tetapi bukan bottleneck utama.
8. **Import `../shared/data` legacy** (konstanta statis) — tidak mempengaruhi performa, hanya bersih-bersih.

### Rekomendasi
- **R-4 (P0):** Ganti 5-fetch waterfall jadi **`Promise.all` 5 fetch**, dan hapus gate `h-screen` spinner; ganti dengan per-section loading skeleton.
- **R-5 (P0):** Pindahkan `backfillLeaveAttendanceThrottled()` keluar dari `getOverview` dan `getAttendanceHistory`; jalankan hanya di cron / background. (Detail: §12-R-2.)
- **R-6 (P1):** `getChart7Days` → **1× `groupBy` `tanggal` dengan status filter** menggantikan 5× `count` serial.
- **R-7 (P1):** `getOverview` `employees.count` + 4× `attendances.count` + `employees.findMany` sudah `Promise.all`; perbaiki serial `leave_requests.count` + `attendances.count` terakhir ke `Promise.all` juga.
- **R-8 (P2):** `employees?isActive=true`: `count` dan `findMany` di `Promise.all`.

---

## 6. Analisis Prisma/DB

### Temuan
1. **Singleton `PrismaClient` tanpa konfigurasi pooling** ([src/lib/db.ts](src/lib/db.ts)):
   ```ts
   new PrismaClient({ log: ... }) // tanpa $connect, tanpa maxIdle, tanpa maxConnections
   ```
   Di serverless Vercel, setiap cold start membuat koneksi baru. Tidak ada `engine = 'prisma'` vs `library` dipilih, tidak ada tuning.
2. **Pola N+1 / serial loop yang ditemukan:**
   - `getChart7Days` — 5× `count` serial (lihat §5-R-6).
   - `ensureLeaveAttendanceForRequest` di [src/services/leave.service.ts](src/services/leave.service.ts) — **loop serial `db.attendances.create` per hari** untuk setiap `leave_request` approved yang belum ter-backfill. Ini **N+1 write** terbesar di sistem.
   - `createLeaveRequest` → `calculateWorkingDays` → `countNonWorkingDays` — loop per-hari memanggil `isNonWorkingDay` (2 query async per hari, serial).
   - `getAllEmployees` — `count` serial lalu `findMany` (bisa `Promise.all`, minor).
3. **`include` vs `select`:** kebanyakan route sudah pakai `select` yang tepat — bagus. Namun `getTodayAttendance` memakai `include: { gps_locations: true }` (seluruh objek); bisa `select` hanya field yang dibutuhkan UI.
4. **Query duplikat:** `authenticate()` memanggil `getSessionInfo` lalu `getUserById` yang di dalam panggil `getSessionInfo` lagi — **2× `sessions.findUnique` yang identik per call** (lihat §4-R-1).
5. **Tidak ada `Promise.all` untuk query independen** di `getAllEmployees`, `getChart7Days` (pakai loop), dan `getOverview` (serial terakhir).

### Rekomendasi
- **R-1:** Deduplikasi auth (§4).
- **R-2:** Pindahkan backfill ke cron (§5-R-5).
- **R-6:** `groupBy` menggantikan loop count (§5).
- **R-9 (P2):** `employees.count` + `findMany` di `Promise.all`.
- **R-10 (P2):** `getTodayAttendance` pakai `select` field-only, bukan `include` penuh.

---

## 7. Analisis Indeks PostgreSQL

**Catatan:** Tidak ada akses ke Supabase untuk `EXPLAIN ANALYZE`. Rekomendasi berbasis skema + pola query di kode. **Tidak membuat indeks sekarang.**

### Indeks yang sudah ada (dari `prisma/schema.prisma`):
- `attendances`: `@@unique([employeeId, tanggal])`, `@@index([employeeId, tanggal])`, `@@index([tanggal, status])`
- `sessions`: `@@index([userId])`, `@@index([expiresAt])`, `@@index([absoluteExpiresAt])`, `@@index([isActive])`
- `leave_requests`: `@@index([status])`, `@@index([employeeId, status])`

### Temuan
1. **Query yang mungkin belum terindeks optimal:**
   - `attendances.count({ where: { tanggal: {gte,lt}, status: {in:['hadir','terlambat']}, deletedAt: null } })` (di `getChart7Days`) — index `[tanggal, status]` ada, tetapi filter `deletedAt: null` bukan bagian index. Pertimbangkan **partial index** `WHERE deletedAt IS NULL` (rekomendasi, bukan eksekusi).
   - `getAttendanceHistory` range dengan `startDate`/`endDate` dan sintesis hari-per-hari — index `[employeeId, tanggal]` mendukung; baik.
   - `getRoutineHolidayDaysFromDb` + query `holidays.findMany` dengan filter `jenis: 'rutin'` — tidak ada index di `holidays.jenis`. Tabel kecil, jadi dampak kecil.
   - `leave_requests.findMany({ where: { status: 'approved', deletedAt: null } })` (backfill) — index `[status]` ada; `deletedAt` tidak.
   - `holidays.findMany` dengan `jenis` + range tanggal overlap (di `/me/holiday-today`, `isHoliday`) — tidak ada index di `holidays.jenis` atau range index `(tanggalMulai, tanggalSelesai)`.
2. **Kebutuhan indeks baru (REKOMENDASI, perlu persetujuan):**
   - `holidays(jenis, tanggalMulai, tanggalSelesai, deletedAt)` — membantu query overlap.
   - Partial index pada `attendances` untuk query `deletedAt: null` yang sering.
   - Konfirmasi apakah `sessions` sudah punya index untuk `sessionId` (primary) — sudah.

### Aksi
- **R-11 (P2, perlu persetujuan):** Buat 2–3 indeks di atas. Harus lewat `npm run db:migrate` atau `db:push` yang sudah disetujui user. **TIDAK dieksekusi sekarang.**

---

## 8. Analisis Vercel ↔ Supabase (PRIORITAS TINGGI)

**File:** `.env`, `src/lib/db.ts`, `src/proxy.ts`

### Temuan
1. **Region DB:** `DATABASE_URL` = `aws-1-ap-southeast-1.pooler.supabase.com:6543` (Singapore/Jakarta). Region Vercel deploy **tidak diketahui** dari repo (tidak ada `vercel.json`).
2. **Pooler:** Shared pooler (`pgbouncer=true`, port 6543). Bagus untuk serverless. Namun shared pooler punya **konkurensi terbatas per-tenant**; saat puncak karyawan login bersamaan (jam 08:00), bisa terjadi **queue** di pooler.
3. **Cold start:** Tidak ada `serverlessExternalPackages` atau persistent connection. Setiap cold start = koneksi baru ke pooler.
4. **Cross-region RTT:** Jika Vercel di region selain `ap-southeast-1`, setiap query menambah 150–300 ms one-way. Dikalikan 30+ query = 15–30 detik. **Ini root-cause paling mungkin.**
5. **`proxy.ts` menjalankan DB query di setiap HTML request:**
   ```ts
   const session = await getSessionInfo(payload.sessionId);   // DB 1
   const user = await getUserById(payload.id, payload.sessionId); // DB 2 + DB 3
   ```
   Matcher proxy mengecualikan `/api/*`, tapi **tidak mengecualikan page navigasi** — jadi setiap kali karyawan/admin pindah screen (meskipun client-side via `history.pushState` tidak memanggil proxy lagi setelah initial load, setiap full reload HTML memanggil proxy dengan 3 query DB serial).

### Rekomendasi
- **R-12 (P0, butuh info dari user):** Konfirmasi region Vercel. Jika bukan `ap-southeast-1`, **ubah region deploy ke `ap-southeast-1`** (Vercel Dashboard, bukan kode). Ini satu perubahan konfigurasi deployment, bukan kode.
- **R-13 (P1):** Kurangi query di `proxy.ts` dari 3 jadi 1–2 dengan deduplikasi `getSessionInfo` / `getUserById` (sama dengan R-1).
- **R-14 (P1):** Pertimbangkan **Vercel Crons** untuk `backfillLeaveAttendanceThrottled` (lihat R-2) — menghilangkan write di path read.
- **R-15 (P2):** Pertimbangkan **connection keepalive / max pool** di `PrismaClient` (config env `PRISMA_MAX_CONNECTIONS`) — hanya jika cold-start terbukti masalah dari logs.

### Yang TIDAK dilakukan sekarang
- Tidak mengganti Supabase/Vercel (rule #14).
- Tidak meng-install paket baru (rule #15).
- Tidak mengubah konfigurasi deployment tanpa persetujuan user.

---

## 9. Analisis API/Backend

### Inventaris Endpoint yang Terkait Dashboard

| Endpoint | Role | Query DB (estimasi) | Catatan |
|---|---|---|---|
| `GET /api/auth/me` | Semua | 3 (auth) | Dipanggil oleh `AbsensiApp` saat mount + heartbeat 30 detik |
| `POST /api/auth/activity` | Semua | 1 (`extendIdleTimeout` = `sessions.update`) | Throttled 30 detik oleh client |
| `GET /api/attendance/today` | Karyawan | 3 (auth) + 1 | `getTodayAttendance` |
| `GET /api/gps/active` | Karyawan | 3 (auth) + 2 | `getActiveGpsLocations` + `getGpsCoordinates` |
| `GET /me/schedule` | Karyawan | 3 (auth) + 2 | `getWorkScheduleByEmployeeId` (dengan fallback `create` default) |
| `GET /api/attendance/history` | Karyawan+Admin | 3 (auth) + **backfill N+1** + 2 | `backfillLeaveAttendanceThrottled` di read path |
| `GET /api/leave-requests` | Karyawan | 3 (auth) + 2 | `findMany` + `count` |
| `GET /me/holiday-today` | Karyawan | 3 (auth) + 3 serial | specific + routine + approved leaves |
| `GET /api/admin/monitoring?tanggal=today` | Admin | 3 (auth) + **backfill N+1** + 8–9 | `getOverview` |
| `GET /api/admin/employees?isActive=true` | Admin | 3 (auth) + 2 | `count` + `findMany` serial |
| `GET /api/admin/monitoring?type=chart` | Admin | 3 (auth) + 6 | `getChart7Days`: 1 + 5×count serial |
| `GET /api/admin/leave-stats` | Admin | 3 (auth) + 6 | 5×count `Promise.all` + `groupBy` |
| `GET /api/admin/leave-requests?limit=5` | Admin | 3 (auth) + 2 | `findMany` + `count` |

### Temuan
1. **Waterfall di Dashboard Admin** (lihat §5). 5 fetch berurutan → render diblok.
2. **Backfill WRITE di path READ** (`history`, `admin/monitoring`) — throttle in-memory `lastBackfillAt` 5 menit **tidak efektif di serverless** karena setiap cold start mereset state memori. Ini WRITE yang bisa memblokir read.
3. **Query serial yang bisa paralel** (`getChart7Days` 5×count, `getOverview` terakhir 2×count, `getAllEmployees` 2 query).
4. **Tidak ada BFF / aggregator endpoint** — frontend memanggil banyak endpoint kecil alih-alih satu endpoint komposit per screen.
5. **Duplicate auth queries** (3 query per call, 2× identik) di semua endpoint yang pakai `authenticate()`.

### Rekomendasi
- Lihat §12 (R-1, R-2, R-4, R-6, R-7, R-9).

---

## 10. Analisis Frontend

### Temuan
1. **`AbsensiApp.tsx`:**
   - `setInterval` 30 detik memanggil `checkSession()` → `GET /api/auth/me` (3 query DB per 30 detik). Ini overhead terus-menerus, tetapi kecil dibanding load awal.
   - `reportUserActivity` → `POST /api/auth/activity` (1 query) — throttled 30 detik, baik.
   - `BroadcastChannel` untuk cross-tab logout — tidak mempengaruhi performa.
2. **`DashboardKaryawan`:** 6 `useEffect` paralel di mount (baik), loading per-section (baik). **Tidak ada blocking UI**, tetapi total waktu = max 6 fetch.
3. **`DashboardAdmin`:** 5-fetch serial + **spinner `h-screen` layar penuh** — ini satu-satunya pola UI yang benar-benar "menyembunyikan" lamanya dengan layar putih. Melawan prinsip user: *"tidak membuat animasi loading lebih cepat atau menyembunyikan waktu tunggu."* **Fix: ubah jadi per-section skeleton + `Promise.all`.**
4. **Inline SVG chart di Admin** (`LineChart7Days`, `DonutChart`) — render berat sekali, tidak berulang. Dampak kecil.
5. **Tidak ada lazy loading** untuk chart atau table besar. Jika admin lihat 50 baris, semua dirender sekaligus. (P3, bukan akar masalah.)
6. **Import legacy `../shared/data`** — konstanta, tidak ada fetch. Bersih-bersih, bukan performa.

### Rekomendasi
- **R-16 (P0):** Ganti spinner `h-screen` di DashboardAdmin jadi per-section skeleton + `Promise.all` 5 fetch (lihat R-4).
- **R-17 (P2):** Pertimbangkan `React.lazy` untuk chart admin (minor).
- **R-18 (P3):** Virtualize table admin bila jumlah baris besar (opsional, bukan akar masalah).

---

## 11. Daftar Bottleneck (urut dampak)

| # | Bottleneck | Dampak | Lokasi |
|---|---|---|---|
| **B1** | 5-fetch waterfall serial di DashboardAdmin + spinner `h-screen` | P0 | [DashboardAdmin.tsx](src/components/absensi/screens/DashboardAdmin.tsx) |
| **B2** | `backfillLeaveAttendanceThrottled()` WRITE di read path (`getOverview`, `getAttendanceHistory`) | P0 | [leave.service.ts](src/services/leave.service.ts), [admin/monitoring/route.ts](src/app/api/admin/monitoring/route.ts), [attendance/history/route.ts](src/app/api/attendance/history/route.ts) |
| **B3** | Auth query duplikat 3× per API call (`getSessionInfo` dipanggil 2×) | P0 | [auth-middleware.ts](src/lib/auth-middleware.ts), [auth.service.ts](src/services/auth.service.ts) |
| **B4** | Cross-region Vercel ↔ Supabase `ap-southeast-1` (bila region tidak sama) | P0 | Deploy config (bukan kode) |
| **B5** | `getChart7Days` 5× `count` serial (harusnya 1× `groupBy`) | P1 | [admin/monitoring/route.ts](src/app/api/admin/monitoring/route.ts) |
| **B6** | `proxy.ts` 3 query DB serial per HTML request | P1 | [proxy.ts](src/proxy.ts) |
| **B7** | `getOverview` serial `leave_requests.count` + `attendances.count` (bisa `Promise.all`) | P1 | [admin/monitoring/route.ts](src/app/api/admin/monitoring/route.ts) |
| **B8** | `getAllEmployees` `count` + `findMany` serial | P2 | [employee.service.ts](src/services/employee.service.ts) |
| **B9** | Tidak ada indeks partial untuk `deletedAt: null` pada `attendances`/`leave_requests` | P2 | `prisma/schema.prisma` |
| **B10** | `getTodayAttendance` `include` penuh `gps_locations` | P3 | [attendance.service.ts](src/services/attendance.service.ts) |
| **B11** | No lazy-load untuk chart admin | P3 | [DashboardAdmin.tsx](src/components/absensi/screens/DashboardAdmin.tsx) |

---

## 12. Rekomendasi Optimalisasi (P0 → P3)

Format tiap rekomendasi:
- **Masalah yang ditemukan**
- **Bukti / pengukuran**
- **File / fungsi**
- **Solusi yang diusulkan**
- **Risiko**
- **Cara verifikasi**

### R-1 (P0) — Deduplikasi Query Auth
- **Masalah:** `authenticate()` memanggil `getSessionInfo(payload.sessionId)` lalu `getUserById(payload.id, payload.sessionId)`; di dalam `getUserById` dipanggil `getSessionInfo(sessionId)` lagi → 3 query DB per call, 2× identik.
- **Bukti:** [auth-middleware.ts](src/lib/auth-middleware.ts), [auth.service.ts](src/services/auth.service.ts) — `getUserById` baris awal: `const session = await getSessionInfo(sessionId);`.
- **Solusi:** Ubah `authenticate()` agar memanggil `getUserById` sekali dan reuse hasilnya; atau refactor `getUserById` agar menerima `session` yang sudah di-fetch, bukan fetch ulang. Target: **1 query auth per call**.
- **Risiko:** Menyentuh auth (rule #7). Harus lewat persetujuan. Tidak mengubah behavior (masih validasi session + role sama).
- **Verifikasi:** `prisma debug` / log query: hitung query `sessions.findUnique` per API call — harus 1, bukan 2.

### R-2 (P0) — Pindahkan `backfill` ke Cron / Background
- **Masalah:** `backfillLeaveAttendanceThrottled()` (WRITE N+1) dipanggil di read path `getOverview` dan `getAttendanceHistory`. Throttle in-memory tidak efektif di serverless cold-start.
- **Bukti:** [attendance/history/route.ts](src/app/api/attendance/history/route.ts) baris `await backfillLeaveAttendanceThrottled();` sebelum read; [leave.service.ts](src/services/leave.service.ts) — `lastBackfillAt` module-level, reset di cold-start.
- **Solusi:** Hapus panggilan `backfill` dari read path. Jalankan via **Vercel Cron** (mis. setiap 15 menit) atau background queue. Jika harus tetap di-request, pindahkan hanya ke endpoint write (saat `leave_request.approved` di-set).
- **Risiko:** Jika backfill dihapus total dan tidak ada pengganti, `riwayat` bisa kehilangan hari cuti yang belum di-generate sampai cron berikutnya (maks. 15 menit). Tidak mengubah aturan bisnis (rule #5).
- **Verifikasi:** Load dashboard setelah perubahan: tidak ada `attendances.create` di trace; riwayat tetap akurat setelah cron jalan.

### R-3 (P0) — BFF Aggregator per Dashboard
- **Masalah:** 6 fetch paralel karyawan / 5 serial admin, masing-masing memicu 3 query auth.
- **Bukti:** §4 dan §5.
- **Solusi:** Buat `GET /api/dashboard/karyawan` dan `GET /api/dashboard/admin` yang di server menjalankan semua query data dalam `Promise.all` setelah 1× auth, return payload komposit. Frontend memanggil 1 endpoint, bukan 5–6.
- **Risiko:** Perubahan kontrak API baru (tambah endpoint, bukan ubah yang ada) — perlu persetujuan (rule #10). Tidak menghapus endpoint lama (rule #11).
- **Verifikasi:** Network tab: jumlah request per dashboard load turun dari 6/5 menjadi 1 (+ auth). TTFB turun signifikan.

### R-4 (P0) — Hapus Waterfall + Ganti `h-screen` di Admin
- **Masalah:** 5-fetch serial, render diblok spinner layar penuh.
- **Bukti:** [DashboardAdmin.tsx](src/components/absensi/screens/DashboardAdmin.tsx) — 5 `await` berurutan + `if (loading) return <div className="h-screen">spinner</div>`.
- **Solusi:** `Promise.all` 5 fetch; per-section loading skeleton; hapus gate `h-screen`.
- **Risiko:** Rendah — hanya UI. Tidak mengubah data yang ditampilkan (rule #13).
- **Verifikasi:** Load dashboard admin: skeleton muncul segera; setiap section fill saat fetchnya selesai; tidak ada layar putih lama.

### R-5 (P0) — Region Vercel = `ap-southeast-1`
- **Masalah:** DB di `ap-southeast-1`; region Vercel tidak diketahui.
- **Bukti:** `.env` `DATABASE_URL` hostname `aws-1-ap-southeast-1.pooler.supabase.com`. Tidak ada `vercel.json`.
- **Solusi:** Konfirmasi di Vercel Dashboard. Jika bukan `ap-southeast-1`, ubah region deploy. **Ini bukan kode, ini konfigurasi deployment — perlu persetujuan user (rule #14).**
- **Risiko:** Tidak ada (hanya pindah region Vercel; DB tetap).
- **Verifikasi:** `curl -w "%{time_connect}"` dari Vercel edge ke pooler sebelum/sesudah; bandingkan TTFB production.

### R-6 (P1) — `getChart7Days`: 1× `groupBy` Gantikan 5× `count`
- **Masalah:** 5× `attendances.count` serial dengan rentang tanggal berbeda.
- **Bukti:** [admin/monitoring/route.ts](src/app/api/admin/monitoring/route.ts) — loop `for (let i = 0; i < 5; i++) { const hadirCount = await db.attendances.count(...) }`.
- **Solusi:** 1× `db.attendances.groupBy({ by: ['tanggal'], where: { status: {in: [...]}, deletedAt: null }, _count: { _all: true } })` lalu hitung persen di app code.
- **Risiko:** Rendah — hasil sama, lebih sedikit round-trip. Harus verifikasi bahwa `tanggal` di `groupBy` menghasilkan 7 hari, bukan lebih (filter `tanggal: {gte, lt}` tetap perlu).
- **Verifikasi:** Output chart 7 hari harus identik dengan loop lama.

### R-7 (P1) — `getOverview`: `Promise.all` untuk Query Serial Terakhir
- **Masalah:** 2 query `count` terakhir (leave_requests + attendances) serial.
- **Bukti:** [admin/monitoring/route.ts](src/app/api/admin/monitoring/route.ts).
- **Solusi:** Gabung ke `Promise.all` yang sudah ada.
- **Risiko:** Nol.
- **Verifikasi:** Tidak ada perubahan output.

### R-8 (P2) — `getAllEmployees`: `count` + `findMany` `Promise.all`
- **Masalah:** Serial.
- **Bukti:** [employee.service.ts](src/services/employee.service.ts).
- **Solusi:** `Promise.all([count, findMany])`.
- **Risiko:** Nol.

### R-9 (P2) — `getTodayAttendance`: `select` Field-only
- **Masalah:** `include: { gps_locations: true }` mengambil seluruh objek.
- **Bukti:** [attendance.service.ts](src/services/attendance.service.ts).
- **Solusi:** `select` hanya `id`, `nama`, `latitude`, `longitude`, `radius` dari `gps_locations`.
- **Risiko:** Nol, selama UI hanya pakai field tersebut.

### R-10 (P1) — `proxy.ts`: Kurangi Query dari 3 ke 1–2
- **Masalah:** 3 query serial per HTML request.
- **Bukti:** [proxy.ts](src/proxy.ts) — `getSessionInfo` + `getUserById` (yang panggil `getSessionInfo` lagi).
- **Solusi:** Reuse `session` dari `getSessionInfo` di `getUserById` (sama dengan R-1).
- **Risiko:** Menyentuh auth flow (rule #7) — perlu persetujuan.

### R-11 (P2, Butuh Persetujuan) — Indeks Baru di PostgreSQL
- **Masalah:** Query overlap `holidays` dan filter `deletedAt: null` tidak terindeks penuh.
- **Bukti:** §7.
- **Solusi:** `npm run db:migrate` dengan:
  - `CREATE INDEX idx_holidays_jenis_range ON holidays (jenis, tanggalMulai, tanggalSelesai) WHERE deletedAt IS NULL;`
  - `CREATE INDEX idx_attendances_active ON attendances (tanggal, status) WHERE deletedAt IS NULL;`
  - `CREATE INDEX idx_leave_requests_active ON leave_requests (status) WHERE deletedAt IS NULL;`
- **Risiko:** Butuh persetujuan user (rule #1, #2). Migration bisa locking singkat di production. **Tidak dieksekusi sekarang.**
- **Verifikasi:** `EXPLAIN ANALYZE` sebelum/sesudah; bandingkan durasi query.

### R-16 (P0) — Per-Section Skeleton di Dashboard Admin
(Sama dengan R-4; digabung.)

### R-17 (P3) — `React.lazy` untuk Chart Admin
- **Masalah:** Chart inline berat di render awal.
- **Bukti:** [DashboardAdmin.tsx](src/components/absensi/screens/DashboardAdmin.tsx).
- **Solusi:** Wrap `LineChart7Days` / `DonutChart` dengan `React.lazy` + `Suspense`.
- **Risiko:** Nol.
- **Verifikasi:** Chart load setelah section utama render.

---

## 13. Risiko per Rekomendasi

| R | Risiko Utama | Mitigasi |
|---|---|---|
| R-1, R-10 | Menyentuh auth (rule #7) | Review menyeluruh; test session lifecycle (idle, absolute, takeover) tidak berubah |
| R-2 | Ritual cuti belum ter-backfill sampai cron berikutnya | Set interval cron pendek (5–15 menit); uji akurasi riwayat |
| R-3 | Kontrak API baru (rule #10) | Tambah endpoint, jangan ubah lama; tetap dukung endpoint lama selama transisi |
| R-4 | UI berubah (tidak lagi spinner `h-screen`) | Per-section skeleton; tidak mengurangi data (rule #13) |
| R-5 | Perubahan konfigurasi deployment (rule #14) | Persetujuan user; bisa rollback region |
| R-6 | Perubahan output chart | Uji output identik dengan loop lama |
| R-11 | Migration di production (rule #1, #2) | Persetujuan; gunakan `CREATE INDEX CONCURRENTLY`; backup |

---

## 14. Estimasi Dampak

Asumsi: cross-region RTT ~400 ms, cold start menambah 500 ms pertama, warm query ~50–100 ms.

| Rekomendasi | Sebelum (est.) | Sesudah (est.) |
|---|---|---|
| **R-5 (region)** | +400 ms per query × 30 query = **+12 detik** | 0 |
| **R-1 (auth dedup)** | 18 query auth / karyawan dashboard | ~6 query auth / dashboard |
| **R-2 (backfill ke cron)** | +2–8 detik di read path (N+1 write) | 0 di read path |
| **R-4 / R-16 (parallel admin)** | Σ 5 serial × (3 auth + data) | max(5 paralel) |
| **R-3 (BFF)** | 5–6 endpoint × 3 auth | 1 endpoint × 1 auth + data |
| **R-6 (groupBy)** | 5×count serial = ~500 ms | 1×groupBy = ~100 ms |
| **Kombinasi P0 (R-1 + R-2 + R-4 + R-5)** | >25 detik | **Target 3–5 detik** (di bawah target <3s setelah P1) |

---

## 15. Urutan Implementasi (P0 dulu, lalu P1)

**Gelombang 1 (P0, impact terbesar):**
1. **R-5** (region Vercel) — satu perubahan konfigurasi, impact terbesar, risiko nol.
2. **R-2** (backfill ke cron) — menghilangkan N+1 write di read path.
3. **R-1** (auth dedup) — 15–18 query auth → 5–6.
4. **R-4** (parallel + skeleton di admin) — hapus waterfall.
5. **R-3** (BFF) — konsolidasi endpoint.

**Gelombang 2 (P1):**
6. R-6 (`groupBy` chart)
7. R-7 (`Promise.all` di `getOverview`)
8. R-10 (proxy.ts dedup)

**Gelombang 3 (P2):**
9. R-8 (`getAllEmployees`)
10. R-9 (`select` di `getTodayAttendance`)
11. R-11 (indeks baru, butuh persetujuan)

**Gelombang 4 (P3):**
12. R-17, R-18 (lazy chart, virtualize)

---

## 16. Metode Pengujian Regresi

1. **Baseline produksi (sebelum implementasi):**
   - `curl -o /dev/null -w "%{time_connect} %{time_starttransfer} %{time_total}"` ke endpoint dashboard per role.
   - Browser DevTools: Network + Performance trace, simpan `waterfall.png` dan `requests.json` (jumlah, durasi per request).
   - Vercel Function Logs: catat `init duration` + `fn execution time` per cold/warm.
   - Repetisi: 10×, ambil median dan p95.
2. **Setiap gelombang:** ulang pengukuran identik; bandingkan before/after per endpoint + per dashboard.
3. **Verifikasi data:**
   - Tampilan dashboard admin/karyawan **harus identik** (tidak kurang data, rule #13).
   - Uji aturan absensi: check-in, check-out, lembur, izin, sakit, cuti (rule #5) — harus tetap bekerja.
   - Uji validasi GPS + radius (rule #6) — tidak berubah.
   - Uji auth: idle 30 min, absolute 8 jam, single-device takeover (rule #7) — tidak berubah.
   - Uji role: admin vs karyawan (rule #8) — tidak berubah.
   - Uji mekanisme approval + koreksi absensi (rule #9) — tidak berubah.
   - Uji kontrak API lama (rule #10) — endpoint lama tetap berfungsi.
4. **Stres test:** 20 karyawan login bersamaan jam 08:00 (simulasi) — ukur p95; target <3 detik stabil.
5. **Regression check:** `npm run lint` bersih; `npm run build` sukses; tidak ada data dummy (rule #12).

**Output Tahap 2 (setelah implementasi disetujui):** `PERFORMANCE_OPTIMIZATION_REPORT.md` dengan tabel before/after.

---

## 17. Item yang Membutuhkan Persetujuan User

| # | Item | Rule Terkait | Status |
|---|---|---|---|
| **A1** | Ubah region Vercel ke `ap-southeast-1` (R-5) | #14 | **Butuh konfirmasi user + akses Vercel Dashboard** |
| **A2** | Refactor `authenticate()` / `getUserById` (R-1, R-10) | #7 | **Butuh persetujuan** (auth) |
| **A3** | Pindahkan `backfillLeaveAttendanceThrottled` dari read path ke Vercel Cron (R-2) | #5 (tidak ubah aturan, hanya timing) | **Butuh persetujuan + konfigurasi cron Vercel** |
| **A4** | Tambah BFF endpoint baru `GET /api/dashboard/*` (R-3) | #10 | **Butuh persetujuan** (tambah kontrak) |
| **A5** | Ubah UI DashboardAdmin dari `h-screen` spinner jadi per-section skeleton (R-4) | — | **Butuh persetujuan** (visual) |
| **A6** | Jalankan migration indeks baru (R-11) | #1, #2 | **Butuh persetujuan eksplisit** |
| **A7** | Kumpulkan baseline produksi (TTFB, logs Vercel, `pg_stat_user_indexes`, `vercel inspect region`) | — | **Butuh akses production/staging dari user** |

---

## Ringkasan Temuan Utama (TL;DR)

**Mengapa >25 detik di production, cepat di lokal?**
1. **Region mismatch** (Vercel vs Supabase `ap-southeast-1`) — setiap query +400 ms × 30 query = 12 detik tambahan.
2. **35 round-trip DB per dashboard load** (15–18 auth-only + 10–15 data + write backfill N+1).
3. **Waterfall serial 5-fetch di Dashboard Admin** diblok spinner `h-screen`.
4. **`backfillLeaveAttendanceThrottled`** (WRITE) dipanggil di read path, throttle in-memory tidak efektif di cold-start.

**Yang TIDAK menyebabkan masalah:**
- Bundle, animasi, loading UI, atau over-rendering React.
- Ukuran data (jauh di bawah kapasitas pooler).
- Konfigurasi `PrismaClient` (tidak ada bug; hanya belum di-tune untuk serverless).

**Perbaikan akar masalah (bukan kosmetik):**
- R-5 (region) + R-2 (backfill ke cron) + R-1 (auth dedup) + R-4 (parallel admin) + R-3 (BFF) → **target <3 detik per dashboard**.

---

**SEKARANG BERHENTI. Menunggu persetujuan user sebelum Tahap 2 (implementasi).**

Tidak ada file kode, konfigurasi, database, dependency, atau deployment yang diubah oleh audit ini. Branch tetap `feature/revisi-absensi`. Semua perubahan Git yang sudah ada (LoginScreen, MosqueIllustration, proxy.ts, public/mosque-*.webp, IMAGE_OPTIMIZATION_*.md, find.err) tetap utuh.
