# AUDIT PENGHAPUSAN FITUR `IDLE_TIMEOUT`
### Sistem Absensi Karyawan — Yayasan Al-Maghfirah

- **Cabang:** `feature/revisi-absensi`
- **Tanggal audit:** 2026-12-10
- **Cakupan:** Tahap 1 (audit baca-saja) + Tahap 2 (laporan dampak). **Tidak ada kode yang diubah.**
- **Status:** menunggu persetujuan (approval) sebelum Tahap 3 (implementasi).

> **Catatan metodologi:** Audit dilakukan baca-saja terhadap seluruh permukaan fitur idle-timeout (client, server, API, DB schema, test, docs). Temuan diverifikasi silang oleh 7 dimensi audit (client-app, server-auth, activity-endpoint, db-schema, tests, role-protection, docs) plus pembacaan langsung `src/lib/auth.ts` dan `prisma/schema.prisma`. `PRD.md` (sebutan di spec) **tidak ditemukan** di repo (glob `**/PRD*.md` kosong) — referensi itu diabaikan.

---

## 1. Ringkasan Eksekutif

Fitur `IDLE_TIMEOUT` (auto-logout setelah 30 menit tidak aktif, dengan modal peringatan) **terkumpul secara fisik** dengan tiga mekanisme keamanan sesi yang **berbeda dan harus dipertahankan**:

| Mekanisme | Kolom / Fungsi | Status |
|---|---|---|
| **Idle timeout (30 mnt)** | `sessions.expiresAt` + `extendIdleTimeout()` + `POST /api/auth/activity` | **INI yang akan dihapus** |
| **Absolute timeout (8 jam)** | `sessions.absoluteExpiresAt` (di-set sekali saat login) | **PESAN/KEBIJAKAN — harus tetap** |
| **Single-device takeover** | `takeoverSession()` + ambang `lastActivity` 2 mnt | **PESAN/KEBIJAKAN — harus tetap** |
| **Validasi check-only** | `getSessionInfo()` (proxy, middleware, `/api/auth/me`, `getUserById`) | **PESAN/KEBIJAKAN — harus tetap** |

**Poin kunci yang menentukan hasil:** idle dan absolute adalah **dua kolom DB terpisah** (`expiresAt` vs `absoluteExpiresAt`) yang dicek **bersamaan** di `getSessionInfo` [auth.ts:187](src/lib/auth.ts#L187). Jadi menghapus idle *secara benar* bukan sekadar "buang UI countdown" — ia menuntut perubahan 2 baris logika server (hapus separuh cek idle di `:187` dan alihkan `expiresAt` saat pembuatan sesi ke `absoluteExpiresAt`). Perubahan itulah yang menyentuh **durasi sesi**, sehingga **memerlukan persetujuan eksplisit** Anda (bertentangan dengan constraint "jangan mengubah durasi session").

Ada **dua opsi** implementasi (lihat §7). Rekomendasi saya: **Opsi B** (penghapusan penuh idle, sesi hidup hingga batas absolute 8 jam) karena hanya ia yang benar-benar memenuhi tujuan "fitur idle mengganggu UX". Tapi Opsi B mengubah perilaku durasi sesi → perlu approval Anda.

---

## 2. Inventarisasi File & Perannya

Klasifikasi: **[HAPUS]** = aman dihapus; **[TETAP]** = wajib dipertahankan; **[SALING]** = tercampur, perlu bedah baris-per-baris.

### 2.1 Layer server / auth

| File | Peran | Baris idle | Klasifikasi |
|---|---|---|---|
| [src/lib/auth.ts](src/lib/auth.ts) | Inti siklus hidup sesi (JWT, takeover, validasi, destroy) | `IDLE_TIMEOUT_MS` `:53`; `extendIdleTimeout` `:222–269`; separuh idle di `getSessionInfo` `:187`; `expiresAt` saat create `:147` | **[SALING]** — inti |
| [src/proxy.ts](src/proxy.ts) | Gate sesi halaman (Next 16), check-only | hanya komentar `:29–31`,`:78` | **[TETAP]** (bersihkan komentar) |
| [src/lib/auth-middleware.ts](src/lib/auth-middleware.ts) | Gate API + role check + 401/403 | hanya komentar `:27–29`,`:58–59`,`:69–70` | **[TETAP]** (bersihkan komentar) |
| [src/services/auth.service.ts](src/services/auth.service.ts) | `login` (takeover+lockout), `getUserById` (check-only), `changePassword`, `logout` | hanya komentar `:135–137` | **[TETAP]** |
| [src/app/api/auth/activity/route.ts](src/app/api/auth/activity/route.ts) | **Satu-satunya** pemanggil `extendIdleTimeout`; hanya memperpanjang idle | seluruh file | **[HAPUS]** — seluruh file |
| [src/app/api/auth/login/route.ts](src/app/api/auth/login/route.ts) | Login manual + cookie (rememberMe) | komentar `:57–63` | **[TETAP]** |
| [src/app/api/auth/me/route.ts](src/app/api/auth/me/route.ts) | Validasi sesi check-only (dipakai heartbeat client) | komentar `:56–58`; payload `sessionInfo.expiresAt` `:94–99` | **[TETAP]** (payload idle opsional) |
| [src/app/api/auth/logout/route.ts](src/app/api/auth/logout/route.ts) | Logout manual + `destroySession` (idempoten) | **nol** | **[TETAP]** |
| [src/app/api/auth/password/route.ts](src/app/api/auth/password/route.ts) | Ganti password (rusak semua sesi) | komentar `:18` | **[TETAP]** |
| [src/app/api/auth/profile/route.ts](src/app/api/auth/profile/route.ts) | CRUD profil | komentar `:11` | **[TETAP]** |
| [prisma/schema.prisma](prisma/schema.prisma) | Model `sessions` | kolom `lastActivity`, `expiresAt` | **[TETAP]** — constraint larangan migrasi → kolom tetap, jadi vestigial |

### 2.2 Layer client

| File | Peran | Baris / simbol idle | Klasifikasi |
|---|---|---|---|
| [src/components/absensi/AbsensiApp.tsx](src/components/absensi/AbsensiApp.tsx) | Shell SPA; timer idle, listener, report, modal | import `:7`; konstanta `:53–56`; `SessionInfo` `:58–65`; state `:158–160`; `hasLoggedOutRef` `:167–170`; `handleLogoutRef` `:213`; throttle `:218–219`; `startIdleTimer` `:222–284`; `reportUserActivity` `:292–321`; `resetInactivity` `:325–327`; blok timer login `:345–352`; `handleStayLoggedIn` `:355–371`; cleanup `:433–443`; global listener `:517–528`; baris idle di heartbeat `:542,549–551`; render modal `:623–630` | **[SALING]** — bedah baris-per-baris |
| [src/components/absensi/shared/IdleTimeoutModal.tsx](src/components/absensi/shared/IdleTimeoutModal.tsx) | Modal countdown + "Tetap Masuk" / "Keluar" + beep | **seluruh file** (100% fitur idle) | **[HAPUS]** — seluruh file |
| [src/components/absensi/navigation.ts](src/components/absensi/navigation.ts) | Allowlist layar per role (`canAccessScreen`) | **nol** (role-pure) | **[TETAP]** |
| [src/components/absensi/AppShell.tsx](src/components/absensi/AppShell.tsx) | Modal konfirmasi logout manual | **nol** | **[TETAP]** |
| [src/components/absensi/LoginScreen.tsx](src/components/absensi/LoginScreen.tsx) | UI login; role ditentukan server | **nol** | **[TETAP]** |
| [src/app/admin/layout.tsx](src/app/admin/layout.tsx) | Guard halaman admin (JWT `role==='admin'`) | **nol** | **[TETAP]** |

### 2.3 Test

| File | Klasifikasi | Catatan |
|---|---|---|
| [src/components/absensi/__tests__/AbsensiApp.test.ts… timeout](src/components/absensi/__tests__/AbsensiApp.timeout.test.ts) | **[HAPUS]** — seluruh file | ~40 `it` di 12 `describe`, semua khusus idle/countdown/modal/auto-logout. Konstanta & fixture didefinisikan lokal, tidak diekspor → aman. |
| [src/components/absensi/broadcast-channel-guard.test.ts](src/components/absensi/broadcast-channel-guard.test.ts) | **[TETAP]** | Regression guard BroadcastChannel untuk sync logout cross-tab (non-idle). |
| [src/services/auth.service.test.ts](src/services/auth.service.test.ts) | **[SALING]** — 2 baris | Hapus `extendIdleTimeoutMock` `:17` dan entry-nya di `vi.mock` `:31` **hanya jika** `extendIdleTimeout` dihapus dari `auth.ts`. Blok test login/takeover/logout semua **tetap**. |
| [src/services/gps.service.test.ts](src/services/gps.service.test.ts), [holiday-validation.test.ts](src/services/holiday-validation.test.ts), [globals-only.test.ts](src/services/globals-only.test.ts) | **[TETAP]** | Nol referensi idle. |

### 2.4 Dokumentasi (jadi stale setelah removal)

- [LAPORAN_SESSION_SECURITY.md](LAPORAN_SESSION_SECURITY.md) — 18 referensi idle/absolute/`extendIdleTimeout`. **Stale**, update di follow-up pass.
- [PERFORMANCE_AUDIT_REPORT.md](PERFORMANCE_AUDIT_REPORT.md) — 6 referensi. **Stale**, update di follow-up pass.
- Risk level: **rendah** (dokumentasi, bukan kode).

### 2.5 False positive (BUKAN fitur idle — jangan disentuh)

- [AbsensiScreen.tsx:206–207](src/components/absensi/screens/AbsensiScreen.tsx#L206) — `"idle"` hanya label status deteksi GPS (`idle | loading | success`).
- [AdminScreens3.tsx:1105](src/components/absensi/screens/AdminScreens3.tsx#L1105) — `timeout` opsional `navigator.geolocation`.
- `AdminScreens2.tsx` (`inactiveQuizzes`), `leave.service.ts`, `/api/admin/activity-logs` — fitur terpisah, tidak terkait.

---

## 3. Mekanisme Sesi yang Terlibat (detail teknis)

### 3.1 `getSessionInfo` [auth.ts:187](src/lib/auth.ts#L187) — pintu validasi tunggal
```ts
if (now > session.expiresAt || now > session.absoluteExpiresAt) { /* sesi inaktif */ }
```
Cek idle (`expiresAt`) dan cek absolute (`absoluteExpiresAt`) **disatukan di satu boolean**. Konsumen: `proxy.ts:79`, `auth-middleware.ts:71`, `/api/auth/me`, `getUserById` (`auth.service.ts:138`). Ini mekanisme validasi **check-only** yang menopang seluruh proteksi sesi.

### 3.2 `takeoverSession` [auth.ts:98–162](src/lib/auth.ts#L98) — single-device
- `:123` menolak login baru bila sesi lama `lastActivity >= now - 2 mnt` (ambang `TAKEOVER_ACTIVITY_THRESHOLD_MS`, `:58`).
- `:146` set `lastActivity = now`; `:147` set `expiresAt = now + IDLE_TIMEOUT_MS`; `:148` set `absoluteExpiresAt = now + ABSOLUTE_TIMEOUT_MS`.
- **Tidak dimodifikasi** — ia memakai `lastActivity` sebagai ambang 2 mnt, bukan sebagai mekanisme idle-expiry. Tetap berfungsi.

### 3.3 `extendIdleTimeout` [auth.ts:222–269](src/lib/auth.ts#L222)
- **Satu-satunya** pembaruan `lastActivity`/`expiresAt` setelah login. Update keduanya saja, **tidak pernah** menyentuh `absoluteExpiresAt`.
- Dipanggil **hanya** oleh `POST /api/auth/activity`. Menghapusnya ⇒ idle tak lagi diperpanjang.

---

## 4. Dampak Penghapusan pada Auth / Sesi

1. **Login (kriteria 1):** tidak terdampak — `takeoverSession` + `generateToken` bebas logika idle. ✅
2. **Logout manual (kriteria 2):** tidak terdampak — `destroySession` + clear cookie, nol referensi idle. ✅
3. **Validasi sesi (kriteria 3):** `getSessionInfo` check-only tetap; hanya separuh cek idle yang dihapus (Opsi B). ✅
4. **Proteksi role (kriteria 4–5):** `auth-middleware.ts:102–109` (role `['admin']`/`['karyawan']` → 403), `admin/layout.tsx:20–23`, `canAccessScreen` (client) — **semuanya murni berbasis role+JWT**, nol ketergantungan idle. ✅
5. **API tetap terlindungi (kriteria 6):** semua route memvalidasi via `verifyToken` + check-only; hapus `/api/auth/activity` tidak mengurangi proteksi route lain. ✅
6. **Mekanisme lain tidak ikut terhapus (kriteria 7):** absolute 8 jam + single-device takeover + check-only validation **semua dipertahankan**. ✅

**Efek satu-satunya (perubahan perilaku):** setelah removal, sesi dengan cookie valid akan hidup **hingga 8 jam** (batas absolute) **tanpa** auto-logout 30 mnt. Jika hanya UI-nya yang dibuang (Opsi A), justru user aktif akan di-logout ~30 mnt *tanpa* peringatan.

---

## 5. Risiko Keamanan Pasca-Penghapusan

- **Yang tetap terjaga:** batas absolute 8 jam; single-device takeover (ambang 2 mnt); validasi check-only di semua lapisan (tidak ada route yang lagi-lagi memperpanjang timeout); role gate; clear cookie; logout idempoten.
- **Yang hilang:** cap 30-menit inaktivitas. Sesi hidup hingga 8 jam meski tak aktif (cookie `rememberMe` bisa 7 hari, tapi baris sesi tetap di-cap 8 jam absolute dari login terakhir).
- **Dampak permukaan serang (sebaliknya mengecil):** `POST /api/auth/activity` kini adalah write DB ber-otentikasi **tanpa rate-limit server** (throttle hanya di client) — pencuri cookie bisa polling untuk menjaga `lastActivity` segar dan kalahkan expiry idle selamanya; endpoint juga mengembalikan `SessionInfo` (nama/email). Menghapusnya **memperkecil** permukaan serang.
- **Side-effect takeover:** tanpa perpanjangan idle, `lastActivity` stuck di waktu login → setelah 2 mnt, login dari perangkat ke-2 akan *takeover* (logout perangkat aktif). Ini perilaku yang **sudah** berlaku sekarang saat idle habis, bukan regresi baru.

**Net assessment:** removal **tidak mengurangi** keamanan inti; ia memangkas satu lapisan kenyamanan anti-logout. Risiko residual (sesi 8 jam) adalah keputusan kebijakan, bukan kebocoran.

---

## 6. Evaluasi 7 Kriteria Keberhasilan

| # | Kriteria | Opsi A (client-only) | Opsi B (penuh) |
|---|---|---|---|
| 1 | Login tetap sukses | ✅ | ✅ |
| 2 | Logout manual tetap jalan | ✅ | ✅ |
| 3 | Sesi tetap bisa divalidasi | ✅ | ✅ |
| 4 | EMPLOYEE tak bisa ke ADMIN | ✅ | ✅ |
| 5 | ADMIN tetap akses penuh | ✅ | ✅ |
| 6 | API tetap terlindungi | ✅ | ✅ |
| 7 | Mekanisme keamanan sesi lain tak ikut terhapus | ✅ | ✅ |
| — | *Tujuan: fitur idle benar-benar hilang dari UX* | ❌ (auto-logout 30 mnt tetap di server, tanpa peringatan) | ✅ |

Kedua opsi lolos 7 kriteria; **hanya Opsi B** yang mencapai tujuan fungsional.

---

## 7. Rekomendasi Implementasi Minimal

### Opsi A — "Hapus lapisan UX saja" (paling kecil, TIDAK mencapai tujuan)
1. Hapus [IdleTimeoutModal.tsx](src/components/absensi/shared/IdleTimeoutModal.tsx) (seluruh file).
2. Di [AbsensiApp.tsx](src/components/absensi/AbsensiApp.tsx): hapus semua simbol §2.2 (import, konstanta, state, `startIdleTimer`, `reportUserActivity`, `resetInactivity`, global listener, render modal, blok timer di login/heartbeat). **Pertahankan** heartbeat 30 dtk (check-only) & `handleLogout` & BroadcastChannel.
3. Hapus [AbsensiApp.timeout.test.ts](src/components/absensi/__tests__/AbsensiApp.timeout.test.ts).
4. **Jangan** sentuh server. `POST /api/auth/activity` jadi tak dipanggil (bisa dibiarkan).
- **Konsekuensi:** idle expiry 30 mnt tetap berlaku server-side → user aktif auto-logout tanpa modal. UX tetap "terganggu".

### Opsi B — "Hapus fitur idle sepenuhnya" (rekomendasi)
1. **Hapus** [src/app/api/auth/activity/route.ts](src/app/api/auth/activity/route.ts) (seluruh file).
2. **Hapus** `extendIdleTimeout` dari [auth.ts:222–269](src/lib/auth.ts#L222).
3. **Ubah** `getSessionInfo` [auth.ts:187](src/lib/auth.ts#L187): `now > session.expiresAt || now > session.absoluteExpiresAt` → `now > session.absoluteExpiresAt`.
4. **Ubah** `takeoverSession` [auth.ts:147](src/lib/auth.ts#L147): `expiresAt: now + IDLE_TIMEOUT_MS` → `expiresAt: now + ABSOLUTE_TIMEOUT_MS` (kolom non-nullable tetap terisi; idle tak lagi lebih pendek).
5. **Hapus** konstanta `IDLE_TIMEOUT_MS` [auth.ts:53](src/lib/auth.ts#L53) (vestigial setelah 3–4).
6. **Hapus** simbol idle client (§2.2) + [IdleTimeoutModal.tsx](src/components/absensi/shared/IdleTimeoutModal.tsx) + [AbsensiApp.timeout.test.ts](src/components/absensi/__tests__/AbsensiApp.timeout.test.ts); bersihkan `extendIdleTimeoutMock` di [auth.service.test.ts:17,31](src/services/auth.service.test.ts#L17).
7. **Opsional kosmetik:** perbarui komentar stale di `proxy.ts`, `auth-middleware.ts`, `/me`, `/login`, `/password`, `/profile`, `auth.service.ts`; buang `expiresAt` dari payload `sessionInfo` di `/me` (bisa dibiarkan, aman).
- **PESAN:** langkah 3 & 4 **mengubah durasi efektif sesi** (30 mnt idle → 8 jam). Ini bertentangan dengan constraint "jangan mengubah durasi session" → **perlu approval eksplisit Anda di Tahap 3.**

### Yang TIDAK DISENTUH (kedua opsi)
`takeoverSession` (kecuali line 147 pada Opsi B), `destroySession`/`destroyAllUserSessions`, route `logout`, mekanisme cookie/JWT, sifat check-only `getSessionInfo`/`authenticate`/`proxy`, dan **seluruh** `prisma/schema.prisma` (constraint larangan migrasi — kolom `expiresAt`/`lastActivity` tetap ada, hanya jadi vestigial). Semua perubahan Git yang ada **dipertahankan**.

---

## 8. Daftar Tindakan (checklist, siap eksekusi setelah approval)

```
[ ] 1.  src/app/api/auth/activity/route.ts            → hapus file
[ ] 2.  src/lib/auth.ts:222–269  (extendIdleTimeout)  → hapus
[ ] 3.  src/lib/auth.ts:187  (separuh cek idle)        → ubah
[ ] 4.  src/lib/auth.ts:147  (expiresAt saat create)   → ubah ke ABSOLUTE_TIMEOUT_MS
[ ] 5.  src/lib/auth.ts:53   (IDLE_TIMEOUT_MS)         → hapus
[ ] 6.  src/components/absensi/shared/IdleTimeoutModal.tsx → hapus file
[ ] 7.  src/components/absensi/AbsensiApp.tsx           → hapus simbol idle §2.2
[ ] 8.  src/components/absensi/__tests__/AbsensiApp.timeout.test.ts → hapus file
[ ] 9.  src/services/auth.service.test.ts:17,31        → hapus mock
[ ] 10. komentar stale (proxy, middleware, /me,/login,/password,/profile, auth.service) → bersihkan
[ ] 11. (follow-up) LAPORAN_SESSION_SECURITY.md + PERFORMANCE_AUDIT_REPORT.md → update
```

---

## 9. Keputusan yang Butuh Anda

**Minta persetujuan untuk Opsi B?** Opsi B satu-satunya yang benar-benar menghilangkan auto-logout idle dan mencapai tujuan "UX tidak terganggu". Namun ia mengubah durasi sesi efektif dari 30 menit (idle) menjadi 8 jam (absolute) — melanggar constraint "jangan mengubah durasi session", jadi saya tidak akan mengeksekusi sebelum Anda mengonfirmasi.

Setelah approval, saya akan menjalankan checklist §8 pada branch `feature/revisi-absensi`, **tanpa** commit/push/migrasi/dependency, dan memvalidasi 7 kriteria keberhasilan + test.
