import { z } from 'zod';

// Valid jenis koreksi absensi
export const ATTENDANCE_JENIS_KOREKSI_OPTIONS = [
  'koreksi_masuk',
  'koreksi_pulang',
  'koreksi_keduanya',
  'koreksi_pulang_lembur',
] as const;

// Valid status persetujuan
export const ATTENDANCE_CORRECTION_STATUS_OPTIONS = ['pending', 'approved', 'rejected'] as const;

// Helper function to validate time format (HH:MM)
function isValidTimeFormat(time: string): boolean {
  const timeRegex = /^([01]?[0-9]|2[0-3]):[0-5][0-9]$/;
  return timeRegex.test(time.trim());
}

// Schema untuk membuat attendance correction (dari karyawan)
export const createAttendanceCorrectionSchema = z.object({
  tanggal: z.string()
    .min(1, 'Tanggal harus diisi')
    .transform((val) => new Date(val)),
  jenisKoreksi: z.enum(ATTENDANCE_JENIS_KOREKSI_OPTIONS),
  deskripsi: z.string()
    .min(1, 'Deskripsi wajib diisi')
    .max(500, 'Maksimal 500 karakter'),
  jamMasukBaru: z.string().optional(),
  jamPulangBaru: z.string().optional(),
}).refine(
  (data) => data.tanggal instanceof Date && !isNaN(data.tanggal.getTime()),
  { message: 'Tanggal tidak valid' }
).refine(
  (data) => {
    // jamMasukBaru wajib untuk jenis koreksi yang menulis jam masuk
    if (['koreksi_masuk', 'koreksi_keduanya'].includes(data.jenisKoreksi)) {
      return !!data.jamMasukBaru && data.jamMasukBaru.trim().length > 0;
    }
    return true;
  },
  { message: 'Waktu masuk baru harus diisi untuk jenis koreksi ini', path: ['jamMasukBaru'] }
).refine(
  (data) => {
    // jamPulangBaru wajib untuk jenis koreksi yang menulis jam pulang
    if (['koreksi_pulang', 'koreksi_keduanya'].includes(data.jenisKoreksi)) {
      return !!data.jamPulangBaru && data.jamPulangBaru.trim().length > 0;
    }
    return true;
  },
  { message: 'Waktu pulang baru harus diisi untuk jenis koreksi ini', path: ['jamPulangBaru'] }
).refine(
  (data) => {
    if (data.jamMasukBaru && !isValidTimeFormat(data.jamMasukBaru)) {
      return false;
    }
    return true;
  },
  { message: 'Format waktu masuk baru tidak valid. Gunakan format HH:MM (contoh: 08:30)', path: ['jamMasukBaru'] }
).refine(
  (data) => {
    if (data.jamPulangBaru && !isValidTimeFormat(data.jamPulangBaru)) {
      return false;
    }
    return true;
  },
  { message: 'Format waktu pulang baru tidak valid. Gunakan format HH:MM (contoh: 17:30)', path: ['jamPulangBaru'] }
);

// Schema untuk membuat attendance correction oleh admin
export const createAdminAttendanceCorrectionSchema = z.object({
  employeeId: z
    .string()
    .cuid('ID karyawan tidak valid')
    .or(z.string().uuid('ID karyawan tidak valid')),
  tanggal: z.string()
    .min(1, 'Tanggal harus diisi')
    .transform((val) => new Date(val)),
  jenisKoreksi: z.preprocess(
    (val) => (typeof val === 'string' ? val.replace(/-/g, '_') : val),
    z.enum(ATTENDANCE_JENIS_KOREKSI_OPTIONS)
  ),
  deskripsi: z.string()
    .min(1, 'Deskripsi wajib diisi')
    .max(500, 'Maksimal 500 karakter'),
  jamMasukBaru: z.string().optional().nullable(),
  jamPulangBaru: z.string().optional().nullable(),
  jamMasukLemburBaru: z.string().optional().nullable(),
  jamPulangLemburBaru: z.string().optional().nullable(),
}).refine(
  (data) => data.tanggal instanceof Date && !isNaN(data.tanggal.getTime()),
  { message: 'Tanggal tidak valid' }
).refine(
  (data) => {
    // At least one time field must be provided based on jenisKoreksi
    if (['koreksi_masuk', 'koreksi_keduanya'].includes(data.jenisKoreksi)) {
      return !!data.jamMasukBaru && data.jamMasukBaru.trim().length > 0;
    }
    return true;
  },
  { message: 'Waktu masuk baru harus diisi untuk jenis koreksi ini', path: ['jamMasukBaru'] }
).refine(
  (data) => {
    // koreksi_pulang_lembur: jamPulangBaru opsional (wajib hanya bila
    // absensi tanggal itu belum punya jamPulang — dicek di service).
    if (['koreksi_pulang', 'koreksi_keduanya'].includes(data.jenisKoreksi)) {
      return !!data.jamPulangBaru && data.jamPulangBaru.trim().length > 0;
    }
    return true;
  },
  { message: 'Waktu pulang baru harus diisi untuk jenis koreksi ini', path: ['jamPulangBaru'] }
).refine(
  (data) => {
    if (['koreksi_pulang_lembur'].includes(data.jenisKoreksi)) {
      return !!data.jamPulangLemburBaru && data.jamPulangLemburBaru.trim().length > 0;
    }
    return true;
  },
  { message: 'Waktu pulang lembur baru harus diisi untuk jenis koreksi ini', path: ['jamPulangLemburBaru'] }
).refine(
  (data) => {
    // Validate time format for jamMasukBaru if provided
    if (data.jamMasukBaru && !isValidTimeFormat(data.jamMasukBaru)) {
      return false;
    }
    return true;
  },
  { message: 'Format waktu masuk baru tidak valid. Gunakan format HH:MM (contoh: 08:30)', path: ['jamMasukBaru'] }
).refine(
  (data) => {
    // Validate time format for jamPulangBaru if provided
    if (data.jamPulangBaru && !isValidTimeFormat(data.jamPulangBaru)) {
      return false;
    }
    return true;
  },
  { message: 'Format waktu pulang baru tidak valid. Gunakan format HH:MM (contoh: 17:30)', path: ['jamPulangBaru'] }
).refine(
  (data) => {
    // Validate time format for jamMasukLemburBaru if provided
    if (data.jamMasukLemburBaru && !isValidTimeFormat(data.jamMasukLemburBaru)) {
      return false;
    }
    return true;
  },
  { message: 'Format waktu masuk lembur baru tidak valid. Gunakan format HH:MM (contoh: 19:30)', path: ['jamMasukLemburBaru'] }
).refine(
  (data) => {
    // Validate time format for jamPulangLemburBaru if provided
    if (data.jamPulangLemburBaru && !isValidTimeFormat(data.jamPulangLemburBaru)) {
      return false;
    }
    return true;
  },
  { message: 'Format waktu pulang lembur baru tidak valid. Gunakan format HH:MM (contoh: 21:00)', path: ['jamPulangLemburBaru'] }
);

// Schema untuk update status (dari admin)
export const updateAttendanceCorrectionSchema = z.object({
  status: z.enum(ATTENDANCE_CORRECTION_STATUS_OPTIONS),
  catatanAdmin: z.string()
    .max(500, 'Catatan admin terlalu panjang')
    .optional(),
  alasanPenolakan: z.string()
    .max(500, 'Alasan penolakan terlalu panjang')
    .optional(),
}).refine(
  (data) => {
    // Jika status rejected, alasanPenolakan wajib diisi
    if (data.status === 'rejected') {
      return !!data.alasanPenolakan && data.alasanPenolakan.trim().length > 0;
    }
    return true;
  },
  { message: 'Alasan penolakan harus diisi bila status ditolak' }
);

// Schema untuk pembatalan koreksi (admin only)
export const cancelAttendanceCorrectionSchema = z.object({
  alasanPembatalan: z.string()
    .min(1, 'Alasan pembatalan wajib diisi')
    .max(500, 'Alasan pembatalan maksimal 500 karakter'),
});

// Schema untuk pencarian/filter attendance correction
export const attendanceCorrectionSearchParamsSchema = z.object({
  status: z.enum(ATTENDANCE_CORRECTION_STATUS_OPTIONS).optional(),
  jenisKoreksi: z.enum(ATTENDANCE_JENIS_KOREKSI_OPTIONS).optional(),
  adminId: z.string().optional(),
  employeeId: z.string().min(1).optional(),
  tanggal: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD')
    .optional(),
  page: z.number().min(1).default(1),
  limit: z.number().min(1).max(100).default(10),
});

// Types
export type CreateAttendanceCorrectionInput = z.infer<typeof createAttendanceCorrectionSchema>;
export type UpdateAttendanceCorrectionInput = z.infer<typeof updateAttendanceCorrectionSchema>;
export type CancelAttendanceCorrectionInput = z.infer<typeof cancelAttendanceCorrectionSchema>;
export type AttendanceCorrectionSearchParams = z.infer<typeof attendanceCorrectionSearchParamsSchema>;
export type JenisKoreksi = typeof ATTENDANCE_JENIS_KOREKSI_OPTIONS[number];
export type AttendanceCorrectionStatus = typeof ATTENDANCE_CORRECTION_STATUS_OPTIONS[number];

// Input types for check-in/check-out
export interface CheckInInput {
  latitude: number;
  longitude: number;
  accuracy: number;
  quizAnswer?: string;
  quizId?: string;
}

export interface CheckOutInput {
  latitude: number;
  longitude: number;
  accuracy: number;
  quizAnswer?: string;
  quizId?: string;
}

export interface AttendanceHistoryQuery {
  startDate?: string;
  endDate?: string;
  status?: string;
  page?: number;
  limit?: number;
}

// Response type
export interface AttendanceCorrection {
  id: string;
  tanggal: Date;
  jenisKoreksi: string;
  deskripsi?: string | null;
  status: string;
  catatanAdmin?: string | null;
  alasanPenolakan?: string | null;
  approvedAt?: Date | null;
  approvedById?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AttendanceCorrectionWithRelations extends AttendanceCorrection {
  attendance?: {
    id: string;
    employeeId: string;
    tanggal: Date;
    jamMasuk?: Date | null;
    jamPulang?: Date | null;
    jamMasukLembur?: Date | null;
    jamPulangLembur?: Date | null;
    status: string;
    dikoreksi: boolean;
  };
  employee?: {
    id: string;
    name: string;
    nip: string;
    jabatan: string | null;
  };
  adminPerson?: {
    id: string;
    name: string;
    nip: string;
  };
}

export interface AttendanceCorrectionListItem extends AttendanceCorrection {
  attendance?: {
    id: string;
    tanggal: Date;
    jamMasuk?: Date | null;
    jamPulang?: Date | null;
  } | null;
  employee?: {
    id: string;
    name: string;
    nip: string;
    jabatan: string | null;
  } | null;
  adminPerson?: {
    id: string;
    name: string;
    nip: string;
  } | null;
}

export interface AttendanceCorrectionResponse {
  data: AttendanceCorrectionListItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

// Missing schemas for API routes
export const checkInSchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
  accuracy: z.number(),
  quizAnswer: z.string().optional(),
  quizId: z.string().optional(),
});

export const checkOutSchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
  accuracy: z.number(),
  quizAnswer: z.string().optional(),
  quizId: z.string().optional(),
});

export const attendanceHistoryQuerySchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  status: z.enum(['hadir', 'terlambat', 'izin', 'sakit', 'cuti', 'tidak-hadir', 'lembur', 'libur', 'libur-rutin']).optional(),
  page: z.number().min(1).default(1),
  limit: z.number().min(1).max(100).default(10),
});

export const quizSubmitSchema = z.object({
  quizId: z.string().optional(),
  answer: z.string(),
});

// Schema for admin attendance lookups
export const attendanceLookupSchema = z.object({
  employeeId: z.string().cuid('ID karyawan tidak invalid'),
  tanggal: z.string()
    .min(1, 'Tanggal harus diisi')
    .transform((val) => new Date(val)),
});