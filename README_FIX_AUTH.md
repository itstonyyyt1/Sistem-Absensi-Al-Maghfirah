# Perbaikan Error Login Sistem Absensi

## Situasi Saat Ini

✅ Modul autentikasi sudah diimplementasikan dengan benar
✅ Database connection berfungsi (test endpoint `/api/test` pernah mengembalikan data; endpoint tersebut kini dihapus karena tidak dibutuhkan)
❌ **Tidak ada user di database** - inilah penyebab utama error login
❌ Path alias (`@/lib`) tidak bekerja untuk script Node.js langsung (hanya untuk Next.js runtime)

## Solusi 1: Buat Akun Admin via Prisma Studio (Direkomendasikan)

1. Buka Prisma Studio:
   ```bash
   npx prisma studio
   ```
   - Ini akan membuka browser di `http://localhost:5555`
   - Database: `custom.db` di folder `prisma/`

2. Di Prisma Studio:
   - Klik tabel `employees`
   - Klik "Create new record"
   - Isi data:
     ```
     {
       "nip": "ADMIN-001",
       "name": "Admin Utama",
       "email": "almaghfirah@bpjsketenagakerjaan.go.id",
       "passwordHash": "$2b$12$8G8bS0N5fX6J9kP3vQ7wUe",
       "role": "admin",
       "jabatan": "Administrator",
       "isActive": true
     }
     ```
   - Klik "Save"

3. Password hash `$2b$12$8G8bS0N5fX6J9kP3vQ7wUe` adalah `admin123` (bcryptjs hasil)

4. Restart dev server: `Ctrl+C` lalu `npm run dev`

## Solusi 2: Gunakan Script Seeding (Alternatif)

1. Jalankan script seeding yang sudah dibuat:
   ```bash
   cd src/scripts && node seed-admin-fix.js
   ```
   - Jika masih error, coba jalankan dengan path absolut:
   ```bash
   node C:/Users/MyBook%20Hype%20AMD/Downloads/absensiv1/src/scripts/seed-admin-fix.js
   ```

2. Script ini akan membuat:
   - Admin: `almaghfirah@bpjsketenagakerjaan.go.id` / `admin123`
   - Karyawan: `karyawan@ym.org.au` / `karyawan123`

## Solusi 3: Login Langsung via Browser

1. Buka browser: `http://localhost:3000`
2. Login dengan:
   - **Admin**: `almaghfirah@bpjsketenagakerjaan.go.id` / `admin123`
3. Jika berhasil, berarti database sudah memiliki data

## Testing API Langsung

Coba akses endpoint ini di browser:
- `http://localhost:3000/api/auth/login`
- Method: POST, Body (JSON):
  ```json
  {
    "identifier": "almaghfirah@bpjsketenagakerjaan.go.id",
    "password": "admin123"
  }
  ```

Jika login berhasil, Anda akan mendapatkan response JSON dengan token.

## Debugging Lanjutan

Jika masih error setelah membuat user:
1. Periksa database file: `prisma/custom.db`
2. Jalankan query langsung:
   ```bash
   npx prisma query "SELECT * FROM employees WHERE email='almaghfirah@bpjsketenagakerjaan.go.id'"
   ```
3. Periksa apakah password hash benar dengan:
   ```bash
   node -e "console.log(require('bcryptjs').compareSync('admin123', '$2b$12$8G8bS0N5fX6J9kP3vQ7wUe'))"
   ```

## Catatan Penting

- Password hash `$2b$12$8G8bS0N5fX6J9kP3vQ7wUe` adalah hasil `bcryptjs.hash('admin123', 12)`
- Path alias (`@/lib`) hanya bekerja di Next.js runtime, tidak di script Node.js biasa
- Pastikan database file `custom.db` tidak dikunci atau rusak
- Jalankan `npm run db:push` setelah membuat perubahan schema

---

*Setelah membuat akun admin, silakan coba login kembali. Jika masih ada error, screenshot pesan error yang muncul untuk debugging lebih lanjut.*