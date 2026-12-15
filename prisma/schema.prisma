generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider  = "postgresql"
  url       = env("DATABASE_URL")
  directUrl = env("DIRECT_URL")
}

model attendance_corrections {
  id                  String       @id @default(cuid())
  attendanceId        String?
  employeeId          String?
  adminId             String?
  tanggal             DateTime
  jenisKoreksi        String
  deskripsi           String
  status              String       @default("pending")
  jamMasukBaru        DateTime?
  jamPulangBaru       DateTime?
  jamMasukLemburBaru  DateTime?
  jamPulangLemburBaru DateTime?
  catatanAdmin        String?
  alasanPenolakan     String?
  approvedAt          DateTime?
  approvedById        String?
  createdAt           DateTime     @default(now())
  updatedAt           DateTime     @updatedAt
  adminPerson         employees?   @relation("admin_corrections", fields: [adminId], references: [id])
  employee            employees?   @relation("employee_corrections", fields: [employeeId], references: [id])
  attendances         attendances? @relation(fields: [attendanceId], references: [id], onDelete: Cascade)

  @@index([status])
  @@index([jenisKoreksi])
  @@index([employeeId, status])
}

model attendances {
  id                     String                   @id @default(cuid())
  employeeId             String
  gpsLocationId          String?
  tanggal                DateTime
  jamMasuk               DateTime?
  jamPulang              DateTime?
  jamMasukLembur         DateTime?
  jamPulangLembur        DateTime?
  latMasuk               Float?
  longMasuk              Float?
  latPulang              Float?
  longPulang             Float?
  fotoMasukUrl           String?
  fotoPulangUrl          String?
  status                 String
  keterangan             String?
  dikoreksi              Boolean                  @default(false)
  deletedAt              DateTime?
  createdAt              DateTime                 @default(now())
  updatedAt              DateTime                 @updatedAt
  attendance_corrections attendance_corrections[]
  employees              employees                @relation(fields: [employeeId], references: [id])
  gps_locations          gps_locations?           @relation(fields: [gpsLocationId], references: [id])
  quiz_submissions       quiz_submissions[]

  @@unique([employeeId, tanggal])
  @@index([employeeId, tanggal])
  @@index([tanggal, status])
}

model employees {
  id                      String                   @id @default(cuid())
  nip                     String                   @unique
  name                    String
  email                   String                   @unique
  passwordHash            String
  role                    String                   @default("karyawan")
  jabatanKode             String?                  @default("takmir")
  telepon                 String?
  jenisKelamin            String?
  tempatLahir             String?
  tanggalLahir            DateTime?
  agama                   String?                  @default("Islam")
  alamat                  String?
  avatarColor             String?
  fotoUrl                 String?
  sisaCuti                Int                      @default(12)
  isActive                Boolean                  @default(true)
  deletedAt               DateTime?
  createdAt               DateTime                 @default(now())
  updatedAt               DateTime                 @updatedAt
  admin_activity_logs     admin_activity_logs[]
  admin_corrections       attendance_corrections[] @relation("admin_corrections")
  attendance_corrections  attendance_corrections[] @relation("employee_corrections")
  attendances             attendances[]
  jabatan                 jabatans?                @relation("EmployeeJabatan", fields: [jabatanKode], references: [kode])
  holiday_sync_logs       holiday_sync_logs[]
  leave_requests          leave_requests[]         @relation("employee_leave_requests")
  approved_leave_requests leave_requests[]         @relation("approvedBy_leave_requests")
  cancelled_leave_requests leave_requests[]        @relation("LeaveRequestCancelledBy")
  travel_dinas_requests   perjalanan_dinas_requests[] @relation("employee_travel_dinas_requests")
  approved_travel_dinas   perjalanan_dinas_requests[] @relation("approvedBy_travel_dinas_requests")
  cancelled_travel_dinas  perjalanan_dinas_requests[] @relation("TravelRequestCancelledBy")
  quiz_submissions        quiz_submissions[]
  request_attachments     request_attachments[]
  sessions                sessions[]
  work_schedules          work_schedules[]

  @@index([jabatanKode])
}

model jabatans {
  id        String      @id @default(cuid())
  kode      String      @unique
  nama      String
  createdAt DateTime    @default(now())
  updatedAt DateTime    @updatedAt
  employees employees[] @relation("EmployeeJabatan")
}

model gps_locations {
  id          String        @id @default(cuid())
  nama        String        @unique
  latitude    Float
  longitude   Float
  radius      Int           @default(100)
  isActive    Boolean       @default(true)
  deletedAt   DateTime?
  createdAt   DateTime      @default(now())
  updatedAt   DateTime      @default(now())
  attendances attendances[]
}

model holidays {
  id             String    @id @default(cuid())
  nama           String    @unique
  tanggalMulai   DateTime
  tanggalSelesai DateTime
  jenis          String    @default("nasional")
  keterangan     String?
  namaHari       String?   @default("[]")
  deletedAt      DateTime?
  createdAt      DateTime  @default(now())
  updatedAt      DateTime  @updatedAt
  source         String?
}

model perjalanan_dinas_requests {
  id              String     @id @default(cuid())
  employeeId      String
  approvedById    String?
  tujuan          String
  alasan          String
  lampiranUrl     String?
  status          String     @default("pending")
  catatanAdmin    String?
  alasanPenolakan String?
  tanggalMulai    DateTime
  tanggalSelesai  DateTime
  durasiHari      Int
  approvedAt      DateTime?
  // NEW: Cancellation fields (Opsi A)
  dibatalkanOlehId String?              @map("dibatalkan_oleh_id")
  dibatalkanOleh   employees?            @relation("TravelRequestCancelledBy", fields: [dibatalkanOlehId], references: [id], onDelete: SetNull)
  dibatalkanPada   DateTime?             @map("dibatalkan_pada")
  alasanPembatalan String?              @map("alasan_pembatalan")
  deletedAt       DateTime?
  createdAt       DateTime   @default(now())
  updatedAt       DateTime   @updatedAt
  employee        employees  @relation("employee_travel_dinas_requests", fields: [employeeId], references: [id])
  approvedBy      employees? @relation("approvedBy_travel_dinas_requests", fields: [approvedById], references: [id])

  @@index([status])
  @@index([employeeId, status])
  @@index([employeeId, tanggalMulai])
  @@index([dibatalkanPada])
}

model leave_requests {
  id             String     @id @default(cuid())
  employeeId     String
  approvedById   String?
  jenis          String
  tanggalMulai   DateTime
  tanggalSelesai DateTime
  durasiHari     Int
  alasan         String
  lampiranUrl    String?
  status         String     @default("pending")
  catatanAdmin   String?
  approvedAt     DateTime?
  // NEW: Cancellation fields (Opsi A)
  dibatalkanOlehId String?              @map("dibatalkan_oleh_id")
  dibatalkanOleh   employees?            @relation("LeaveRequestCancelledBy", fields: [dibatalkanOlehId], references: [id], onDelete: SetNull)
  dibatalkanPada   DateTime?             @map("dibatalkan_pada")
  alasanPembatalan String?              @map("alasan_pembatalan")
  deletedAt      DateTime?
  createdAt      DateTime   @default(now())
  updatedAt      DateTime   @updatedAt
  izinKeperluan  String?
  employee       employees  @relation("employee_leave_requests", fields: [employeeId], references: [id])
  approvedBy     employees? @relation("approvedBy_leave_requests", fields: [approvedById], references: [id])

  @@index([status])
  @@index([employeeId, status])
  @@index([dibatalkanPada])
}

model quiz_submissions {
  id           String       @id @default(cuid())
  quizId       String
  employeeId   String
  attendanceId String?
  jawaban      String
  isBenar      Boolean
  tanggal      DateTime     @default(now())
  createdAt    DateTime     @default(now())
  quizzes      quizzes      @relation(fields: [quizId], references: [id])
  employees    employees    @relation(fields: [employeeId], references: [id])
  attendances  attendances? @relation(fields: [attendanceId], references: [id])

  @@index([employeeId, tanggal])
}

model quizzes {
  id               String             @id @default(cuid())
  pertanyaan       String             @unique
  opsiA            String
  opsiB            String
  opsiC            String
  opsiD            String
  kunci            String
  pembahasan       String
  status           String             @default("aktif")
  deletedAt        DateTime?
  createdAt        DateTime           @default(now())
  updatedAt        DateTime           @updatedAt
  quiz_submissions quiz_submissions[]
}

model work_schedules {
  id                 String     @id @default(cuid())
  employeeId         String?
  namaJadwal         String     @unique
  jamMasuk           String
  jamPulang          String
  toleransiTerlambat Int        @default(15)
  hariKerja          String     @default("Senin - Jumat")
  isDefault          Boolean    @default(false)
  deletedAt          DateTime?
  createdAt          DateTime   @default(now())
  updatedAt          DateTime   @updatedAt
  employees          employees? @relation(fields: [employeeId], references: [id], onDelete: Cascade)
}

model admin_activity_logs {
  id         String    @id @default(cuid())
  adminId    String
  actionType String
  entityId   String
  entityType String
  action     String
  reason     String?
  notes      String?
  metadata   String?
  createdAt  DateTime  @default(now())
  updatedAt  DateTime  @updatedAt
  admin      employees @relation(fields: [adminId], references: [id])
}

model holiday_sync_logs {
  id            String     @id @default(cuid())
  action        String
  year          Int?
  totalImported Int        @default(0)
  added         Int        @default(0)
  updated       Int        @default(0)
  skipped       Int        @default(0)
  errorCount    Int        @default(0)
  source        String?
  adminId       String?
  createdAt     DateTime   @default(now())
  updatedAt     DateTime   @updatedAt
  admin         employees? @relation(fields: [adminId], references: [id])

  @@index([action, createdAt])
  @@index([year])
}

model request_attachments {
  id         String   @id @default(cuid())
  uploaderId String
  fileName   String
  mimeType   String
  sizeBytes  Int
  data       Bytes
  createdAt  DateTime @default(now())

  uploader employees @relation(fields: [uploaderId], references: [id], onDelete: Cascade)

  @@index([uploaderId])
}

model sessions {
  id              String    @id @default(cuid())
  userId          String    @unique
  userAgent       String?
  ipAddress       String?
  createdAt       DateTime  @default(now())
  lastActivity    DateTime  @updatedAt
  expiresAt       DateTime
  absoluteExpiresAt DateTime
  isActive        Boolean   @default(true)

  user            employees @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@index([expiresAt])
  @@index([absoluteExpiresAt])
  @@index([isActive])
}
