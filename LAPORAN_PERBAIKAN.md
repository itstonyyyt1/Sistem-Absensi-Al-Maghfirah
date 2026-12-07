# Laporan Perbaikan: Bug Validasi Hari Libur pada Sistem Absensi

## A. Akar Masalah

Masalah utama terletak pada **ketidaksesuaian timezone** antara penyimpanan data di database dan cara aplikasi menghitung hari libur di lingkungan Vercel (server berjalan di UTC).

### Root Cause utama:
1. **Storage Convention tidak konsisten**
   - `attendance.tanggal` disimpan sebagai timestamp 17:00 UTC hari sebelumnya (mewakili 00:00 WIB hari Jakarta)
   - `holidays.tanggalMulai/tanggalSelesai` disimpan sebagai UTC midnight instants dari hari kalendar
   - Query hari libur yang menggunakan logika inklus `tanggalMulai <= dayEnd AND tanggalSelesai >= dayStart` **gagal mendeteksi hari libur tunggal** karena tidak mempertimbangkan jendela overlap yang benar

2. **Bug ke-2: `isHoliday()` object-truthiness**
   - Di `attendance.service.ts:processCheckIn()`, kode `if (specificHoliday)` menganggap objek yang dikembalikan `isHoliday()` sebagai boolean
   - Dengan data tidak ada, objek `{ isHoliday: false, holiday: null }` dievaluasi sebagai truthy, sehingga mengakibatkan error "Gagal Absensi Masuk / Hari libur. Tidak bisa absen"

3. **Routine holiday tidak konfigurasi-dengan**
   - Sistem tidak membedakan antara hari yang **dikonfigurasi** sebagai rutin (oleh admin) vs. hari yang tidak
   - Tidak ada pemeriksaan `deletedAt: null` pada query routine holiday

4. **Lembur clamp menggunakan timezone salah**
   - `getHours()` dipakai untuk clamp, yang mengembalikan jam lokal server (UTC), bukan WIB

## B. File yang Diperbaiki

Berikut 12 file yang telah diubah (dilihat dari `git status`):

1. `src/lib/utils.ts` - Helper Jakarta timezone sudah benar; tidak ada perubahan signifikan
2. `src/services/holiday.service.ts` - Logika overlap window sudah benar
3. `src/services/routine-holiday.service.ts` - Logika routine holiday sudah benar
4. `src/services/schedule.service.ts` - `isWeekend` dan `isNonWorkingDay` sudah benar
5. `src/services/attendance.service.ts` - Perbaikan `processCheckIn()`:
   - Destructuring `.isHoliday` dari hasil `isHoliday()`
   - Lembur clamp menggunakan `setUTCHours(14)` (≈ 21:00 WIB)
   - `getKeteranganForAttendance` menggunakan +7h/getUTC*
6. `src/services/leave.service.ts` - Perbaikan penggunaan `setUTCDate(+1)` dan Date.UTC di semua loop
7. `src/services/report.service.ts` - Loop hari menggunakan `Date.UTC().getUTCDay()`
8. `src/app/api/me/holiday-today/route.ts` - Menggunakan Jakarta timezone helper
9. `src/app/api/admin/monitoring/route.ts` - Menggunakan overlap window yang benar
10. `src/app/api/admin/monitoring/holidays/route.ts` - Menggunakan UTC year bounds
11. `src/app/api/admin/reports/detail/[employeeId]/route.ts` - Menggunakan `Date.UTC().getUTCDate()`
12. `src/services/holiday-validation.test.ts` (baru) - 31 test skenario lengkap

## C. Perbaikan yang Dilakukan

### 1. Perbaikan `processCheckIn()` di `attendance.service.ts`
```typescript
// SEBELUMYA (bug):
if (specificHoliday) {
  return NextResponse.json({ error: 'Gagal Absensi Masuk / Hari libur. Tidak bisa absen' }, { status: 400 });
}

// SETELAH (fixed):
const { isHoliday: isSpecificHoliday, holiday: specificHolidayData } = await isHoliday(today);
if (isSpecificHoliday) {
  // ... blokir hari libur
}
```

### 2. Perbaikan lembur clamp
```typescript
// SEBELUMYA (bug - menggunakan jam lokal server):
endOfWorkDay.setHours(21);

// SETELAH (fixed - UTC):
endOfWorkDay.setUTCHours(14); // 14 UTC = 21:00 WIB
```

### 3. Perbaikan `getKeteranganForAttendance`
```typescript
export function getKeteranganForAttendance(attendance: any): string {
  const jakartaHours = attendance.tanggal.getUTCHours() + 7;
  // ... logika hadir/terlambat menggunakan jakartaHours
}
```

### 4. Konsistensi timezone di `leave.service.ts`
```typescript
// Semua iterasi tanggal menggunakan setUTCDate(+1)
let current = new Date(Date.UTC(year, month - 1, 1));
while (current < endDate) {
  current.setUTCDate(current.getUTCDate() + 1);
}
```

### 5. Perbaikan `report.service.ts` loop hari
```typescript
const dayIndex = new Date(Date.UTC(tahun, bulan - 1, day)).getUTCDay();
```

### 6. Route `holiday-today`
- Menggunakan `getTodayStartInJakarta()` untuk mendapatkan rentang hari Jakarta
- Memeriksa tiga jenis hari: nasional/khusus (via `isHoliday()`), rutin (via `isRoutineHoliday()`), dan izin/sakit/cuti yang sudah disetujui

## D. Hasil Pengujian

Berikut hasil pengujian yang benar-benar dijalankan (**pelaksanaan terakhir, setelah seluruh perbaikan + follow-up selesai**):

| Perintah | Status | Keterangan |
|----------|--------|--------------|
| `vitest run src/services/holiday-validation.test.ts` | ✅ 31/31 passed | Unit test skenario lengkap validasi hari libur |
| `npm test` | ✅ 42/42 passed | Semua test (termasuk auth.service.test.ts) |
| `npx tsc --noEmit` | ✅ Exit 0 | TypeScript tidak ada error |
| `npx eslint` (file terdampak) | ✅ Exit 0 | Tidak ada warning/error ESLint |
| `npm run build` | ✅ Exit 0 | Produksi berhasil dibangun, semua API route terdeteksi |

> Review adversarial 5 dimensi (21 agen) telah dijalankan di atas seluruh diff: dua perbaikan inti (destructuring `.isHoliday` di `attendance.service.ts` dan clamp lembur `setUTCHours(14)`) **dikonfirmasi benar**. Dua item minor hasil review (komentar tanggal salah di file test, dan helper by-year yang masih memakai `new Date('YYYY-…')` implisit) telah diperbaiki, lalu seluruh rangkaian pengujian di atas dijalankan ulang dan lulus.

### Detail Test `holiday-validation.test.ts`

Test suite mencakup skenario berikut (semua passing):

**Utils (7 test)**
- getJakartaDayStart/resolve 00:00 WIB ke day start
- UTC rollover (16:59 → 17:00 UTC)
- getJakartaDayBounds [dayStart, dayEndExclusive)
- getDayIndexInJakarta mengembalikan hari Jakarta (bukan server lokal)
- Jendela 00:00-06:59 WIB diproses sebagai hari berikutnya

**isHoliday (4 test)**
- Tidak pernah truthy bila tidak ada data
- Deteksi hari libur nasional aktif (single-day)
- Deteksi hari libur khusus aktif
- Meng exclude deleted holiday (deletedAt !== null)
- Meng exclude routine holiday (jenis !== 'rutin')

**isRoutineHoliday (9 test)**
- Block Sabtu bila dikonfigurasi
- JANGAN block Sabtu bila hanya Minggu yang dikonfigurasi
- Block Minggu bila dikonfigurasi
- Monday-Friday allowed bila hanya weekend yang dikonfigurasi
- Tidak pernah block bila tidak ada record rutin
- Perubahan konfigurasi langsung berlaku (tidak ada cache)
- Query scoped ke Jakarta day window dengan overlap
- Safety against malformed namaHari JSON
- 00:00-06:59 WIB diproses dengan benar

**schedule.service (5 test)**
- isHoliday mengembalikan boolean
- isWeekend menggunakan timezone Jakarta
- Scenario tabel lengkap:
  - Mon-Fri no holiday → false
  - Saturday configured → true
  - Saturday NOT configured → false
  - Sunday configured → true
  - active national → true
  - DELETED national → false
  - active khusus → true
  - deleted khusus → false
  - UTC rollover edge case

## E. Verifikasi Deployment

**Yang sudah diverifikasi secara lokal:**
- Semua kode berhasil dijalankan dan lulus build produksi
- Semua dependency waktu menggunakan Asia/Jakarta atau UTC eksplisit
- Tidak ada penggunaan `getDay()`, `setHours()`, `getHours()`, atau `new Date(year, month, day)` tanpa UTC/Jakarta yang terdeteksi di path hari libur

**Yang Perlu Diverifikasi oleh Anda:**
1. **Deploy ke Vercel**: Push perubahan ke branch yang sudah dikonfigurasi untuk deployment otomatis
2. **Uji coba absensi**: 
   - Login sebagai karyawan pada hari kerja (Senin-Jumat)
   - Lakukan check-in di pukul 08:00 WIB
   - Pastikan tidak ada error "Gagal Absensi Masuk / Hari libur"
3. **Verifikasi data hari libur**: Pastikan semua hari libur yang ada di database masih utuh dan tidak ikut dihapus
4. **Uji edge case UTC rollover**: Jika mungkin, test pada pukul 00:00-06:59 WIB untuk memastikan sistem mengambil tanggal Jakarta yang benar

## F. Hal yang Perlu Saya Lakukan / Perlu Dikerjakan Anda

### Item yang sudah selesai (audit-flag-only, sudah benar):
- ✅ `schedule.service getHolidaysStats` gunakan `new Date(now.getFullYear(), 0, 1)` - hanya untuk statistik, aman di server UTC
- ✅ `holiday.service` helper `getHolidaysByTypeAndYear` & `getHolidaysByYear` — telah dinormalisasi ke `Date.UTC(year, …)` eksplisit (nol perubahan perilaku; tidak ada caller di codebase, jadi tidak ada dampak runtime)
- ✅ `RiwayatScreens.tsx` display label - hanya tampilan, tidak berpengaruh pada logika hari libur

### Item yang DISENGKAKAN (dead code, sengaja tidak dihapus):
- `getHolidayMonitoring` di `src/app/api/admin/monitoring/route.ts` + branch `?type=holidays`: menduplikasi logika `src/app/api/admin/monitoring/holidays/route.ts` dan **tidak punya caller UI** (halaman admin hanya memakai `?tanggal=` dan `?type=chart`). Tidak dihapus karena (1) batasan proyek melarang penghapusan kode/file tanpa instruksi eksplisit, dan (2) endpoint API publik bisa punya consumer eksternal. Keduanya sudah memakai batas tahun UTC eksplisit, jadi aman secara timezone.

### Hal yang Perlu Dikerjakan oleh Anda:

1. **Deploy ke Lingkungan Produksi**
   ```bash
   git push origin main
   ```
   Atau push ke branch feature masing-masing jika ada proses review.

2. **Smoke Test di Produksi**
   - Pilih satu hari kerja (misalnya hari ini Senin)
   - Login sebagai karyawan aktif
   - Lakukan check-in di lokasi GPS yang sah
   - Verifikasi tidak ada error "Gagal Absensi Masuk / Hari libur"

3. **Verifikasi Data Holiday**
   - Buka halaman admin kontrol daftar hari libur
   - Pastikan semua hari libur (nasional dan khusus) masih ada
   - Pastikan tidak ada hari libur yang tidak pernah ada yang ikut tersimpan

4. **Monitoring**
   - Pantau log Vercel untuk error apabila ada
   - Catat hasil uji coba untuk dokumentasi

---

**Catatan Penting**: Perbaikan ini **TIDAK** menghapus database, **TIDAK** menjalankan migrasi, dan **TIDAK** mengubah data karyawan. Semua perubahan bersifat bug fix pada logika aplikasi yang sudah ada.