import { z } from 'zod';

// Valid jenis pengajuan
export const LEAVE_JENIS_OPTIONS = ['izin', 'sakit', 'cuti'] as const;

// Valid status pengajuan
export const LEAVE_STATUS_OPTIONS = ['pending', 'approved', 'rejected', 'dibatalkan'] as const;

// Valid jenis izin keperluan
export const IZIN_KEPERLUAN_OPTIONS = ['keluarga', 'pribadi', 'mendesak', 'lainnya'] as const;

// Schema untuk membuat leave request (dari karyawan)
export const createLeaveRequestSchema = z.object({
  jenis: z.enum(LEAVE_JENIS_OPTIONS),
  tanggalMulai: z.string()
    .min(1, 'Tanggal mulai harus diisi')
    .transform((val) => new Date(val)),
  tanggalSelesai: z.string()
    .min(1, 'Tanggal selesai harus diisi')
    .transform((val) => new Date(val)),
  alasan: z.string()
    .min(1, 'Alasan tidak boleh kosong')
    .max(500, 'Alasan terlalu panjang (maksimal 500 karakter)'),
  lampiranUrl: z.string().refine(
    (url) => {
      // Allow relative URLs from our upload endpoint: /api/uploads/{id}
      if (url.startsWith('/api/uploads/')) return true;
      // Allow absolute http/https URLs
      try {
        const u = new URL(url);
        return u.protocol === 'http:' || u.protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'URL lampiran tidak valid. Harus berupa URL absolut (http/https) atau URL upload lokal (/api/uploads/...)' }
  ).refine(
    (url) => !url.startsWith('blob:'),
    { message: 'URL lampiran tidak valid (blob: URL tidak diperbolehkan)' }
  ).optional(),
  izinKeperluan: z.enum(IZIN_KEPERLUAN_OPTIONS).optional(),
}).refine(
  (data) => data.tanggalMulai instanceof Date && data.tanggalSelesai instanceof Date && data.tanggalMulai <= data.tanggalSelesai,
  { message: 'Tanggal mulai tidak boleh lebih dari tanggal selesai' }
);

// Schema untuk update status (dari admin)
export const updateLeaveRequestSchema = z.object({
  status: z.enum(LEAVE_STATUS_OPTIONS),
  catatanAdmin: z.string()
    .max(500, 'Catatan admin terlalu panjang')
    .optional(),
  alasanPenolakan: z.string()
    .max(500, 'Alasan penolakan terlalu panjang')
    .optional(),
});

// Schema untuk pembatalan persetujuan (Admin only) — Opsi A
export const cancelLeaveRequestSchema = z.object({
  status: z.literal('dibatalkan'),
  alasanPembatalan: z.string()
    .min(1, 'Alasan pembatalan wajib diisi')
    .max(500, 'Alasan pembatalan terlalu panjang (maksimal 500 karakter)'),
  catatanAdmin: z.string()
    .max(500, 'Catatan admin terlalu panjang')
    .optional(),
});

// Schema untuk pencarian/filter leave request.
// Jenis/status diperluas untuk menyertakan pengajuan perjalanan dinas
// ('perjalanan-dinas', 'disetujui', 'ditolak') karena daftar pengajuan
// digabung di sisi server. Pembuatan pengajuan tetap memakai
// LEAVE_JENIS_OPTIONS / LEAVE_STATUS_OPTIONS saja.
export const leaveRequestSearchParamsSchema = z.object({
  jenis: z.enum([...LEAVE_JENIS_OPTIONS, 'perjalanan-dinas' as const]).optional(),
  status: z.enum([...LEAVE_STATUS_OPTIONS, 'disetujui' as const, 'ditolak' as const]).optional(),
  employeeId: z.string().optional(),
  page: z.number().min(1).default(1),
  limit: z.number().min(1).max(100).default(10),
  // Date filters
  month: z.number().min(1).max(12).optional(),
  year: z.number().min(1900).max(2100).optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

// Types
export type CreateLeaveRequestInput = z.infer<typeof createLeaveRequestSchema>;
export type UpdateLeaveRequestInput = z.infer<typeof updateLeaveRequestSchema>;
export type LeaveRequestSearchParams = z.infer<typeof leaveRequestSearchParamsSchema>;
export type LeaveJenis = typeof LEAVE_JENIS_OPTIONS[number];
export type LeaveStatus = typeof LEAVE_STATUS_OPTIONS[number];

// Response type
export interface LeaveRequest {
  id: string;
  employeeId: string;
  employee?: {
    id: string;
    name: string;
    nip: string;
    jabatan: string;
  };
  approvedById?: string | null;
  approvedBy?: {
    id: string;
    name: string;
  } | null;
  jenis: string; // "izin" | "sakit" | "cuti" | "perjalanan-dinas"
  tujuan?: string | null; // Hanya untuk pengajuan perjalanan dinas
  tanggalMulai: Date;
  tanggalSelesai: Date;
  durasiHari: number;
  alasan: string;
  lampiranUrl?: string | null;
  izinKeperluan?: string | null; // keluarga, pribadi, mendesak, lainnya
  status: string; // "pending" | "approved" | "rejected" | "disetujui" | "ditolak"
  catatanAdmin?: string | null;
  alasanPenolakan?: string | null; // Alasan khusus penolakan
  approvedAt?: Date | null;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface LeaveRequestListItem {
  id: string;
  employeeId: string;
  employee: {
    id: string;
    name: string;
    nip: string;
    jabatan: string | null;
    sisaCuti: number;
  } | null;
  approvedBy: {
    id: string;
    name: string;
  } | null;
  jenis: string; // "izin" | "sakit" | "cuti" | "perjalanan-dinas"
  tujuan?: string | null; // Hanya untuk pengajuan perjalanan dinas
  tanggalMulai: Date;
  tanggalSelesai: Date;
  durasiHari: number;
  alasan: string;
  lampiranUrl?: string | null;
  izinKeperluan?: string | null; // keluarga, pribadi, mendesak, lainnya
  status: string; // "pending" | "approved" | "rejected" | "disetujui" | "ditolak" | "dibatalkan"
  catatanAdmin?: string | null;
  alasanPenolakan?: string | null; // Alasan khusus penolakan
  alasanPembatalan?: string | null; // Alasan pembatalan oleh admin (Opsi A)
  dibatalkanPada?: Date | null; // Waktu pembatalan (Opsi A)
  dibatalkanOlehId?: string | null; // Admin yang membatalkan (Opsi A)
  approvedAt?: Date | null;
  approvedById?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// Response type for AdminActivityLog
export interface AdminActivityLogResponse {
  id: string;
  adminId: string;
  admin: {
    id: string;
    name: string;
    nip: string;
  };
  actionType: string;
  entityId: string;
  entityType: string;
  action: string;
  reason?: string | null;
  notes?: string | null;
  metadata?: any;
  createdAt: Date;
}

export interface LeaveRequestResponse {
  data: LeaveRequestListItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}
