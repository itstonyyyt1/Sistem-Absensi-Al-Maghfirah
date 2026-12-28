import { getDb } from '@/lib/db';
import { getDayIndexInJakarta, getCurrentJakartaDateTime } from '@/lib/utils';
import { getEmployeeById } from '@/services/employee.service';
import {
  getRoutineHolidayDays,
  DAY_NAMES_ID,
} from '@/services/routine-holiday.service';
import { isHoliday } from '@/services/holiday.service';
import { z } from 'zod';

export const createPerjalananDinasSchema = z.object({
  tujuan: z.string().min(1, 'Tujuan wajib diisi'),
  alasan: z.string().min(1, 'Alasan wajib diisi'),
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
  tanggalMulai: z.string().transform((v) => new Date(v)),
  tanggalSelesai: z.string().transform((v) => new Date(v)),
}).refine((data) => data.tanggalMulai <= data.tanggalSelesai, {
  message: 'Tanggal mulai tidak boleh melebihi tanggal selesai',
  path: ['tanggalMulai']
});

export const updatePerjalananDinasSchema = z.object({
  status: z.enum(['disetujui', 'ditolak', 'dibatalkan']),
  catatanAdmin: z.string().optional(),
  alasanPenolakan: z.string().optional(),
});

// Schema untuk pembatalan persetujuan perjalanan dinas (Admin only) — Opsi A
export const cancelPerjalananDinasSchema = z.object({
  status: z.literal('dibatalkan'),
  alasanPembatalan: z.string()
    .min(1, 'Alasan pembatalan wajib diisi')
    .max(500, 'Alasan pembatalan terlalu panjang (maksimal 500 karakter)'),
  catatanAdmin: z.string()
    .max(500, 'Catatan admin terlalu panjang')
    .optional(),
});

function jakartaDayFromDateUTC(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function jktDayStartUTC(day: Date): Date {
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() - 1, 17, 0, 0, 0));
}

export async function createPerjalananDinas(
  employeeId: string,
  input: z.infer<typeof createPerjalananDinasSchema>
) {
  const db = getDb();

  // 1. Check overlap with pending/approved travel requests
  const overlappingTravel = await db.perjalanan_dinas_requests.findFirst({
    where: {
      employeeId,
      status: { in: ['pending', 'disetujui'] },
      OR: [
        {
          tanggalMulai: { lte: input.tanggalSelesai },
          tanggalSelesai: { gte: input.tanggalMulai },
        },
      ],
      deletedAt: null,
    },
  });

  if (overlappingTravel) {
    throw new Error('Anda sudah memiliki pengajuan perjalanan dinas atau cuti/izin untuk periode tersebut');
  }

  // 2. Check overlap with pending/approved leave requests (izin/sakit/cuti)
  const overlappingLeave = await db.leave_requests.findFirst({
    where: {
      employeeId,
      status: { in: ['pending', 'approved'] },
      OR: [
        {
          tanggalMulai: { lte: input.tanggalSelesai },
          tanggalSelesai: { gte: input.tanggalMulai },
        },
      ],
      deletedAt: null,
    },
  });

  if (overlappingLeave) {
    throw new Error('Anda sudah memiliki pengajuan perjalanan dinas atau cuti/izin untuk periode tersebut');
  }

  const durasi = Math.ceil((input.tanggalSelesai.getTime() - input.tanggalMulai.getTime()) / (1000 * 60 * 60 * 24)) + 1;

  return await db.perjalanan_dinas_requests.create({
    data: {
      employeeId,
      tujuan: input.tujuan,
      alasan: input.alasan,
      tanggalMulai: input.tanggalMulai,
      tanggalSelesai: input.tanggalSelesai,
      durasiHari: durasi,
      status: 'pending',
      lampiranUrl: input.lampiranUrl || null,
    }
  });
}

export async function updatePerjalananDinasStatus(
  id: string,
  adminId: string,
  input: z.infer<typeof updatePerjalananDinasSchema>
) {
  const db = getDb();
  return await db.$transaction(async (tx) => {
    // Atomic update count guard
    const updated = await tx.perjalanan_dinas_requests.updateMany({
      where: { id, status: 'pending', deletedAt: null },
      data: {
        status: input.status,
        catatanAdmin: input.catatanAdmin || null,
        alasanPenolakan: input.alasanPenolakan || null,
        approvedById: adminId,
        approvedAt: input.status === 'disetujui' ? new Date() : null,
      }
    });

    if (updated.count === 0) throw new Error('Pengajuan tidak ditemukan atau sudah diproses');

    const request = await tx.perjalanan_dinas_requests.findUnique({ where: { id } });
    if (input.status === 'disetujui') await ensureTravelAttendanceForRequest(tx, request!);

    return request;
  });
}

async function ensureTravelAttendanceForRequest(tx: any, req: any) {
  const routineDays = await getRoutineHolidayDays();
  const start = new Date(req.tanggalMulai);
  const end = new Date(req.tanggalSelesai);
  const cursor = new Date(start);

  while (cursor.getTime() <= end.getTime()) {
    const dayUTC = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate()));
    if (!routineDays.includes(DAY_NAMES_ID[dayUTC.getUTCDay()])) {
        const holiday = await isHoliday(dayUTC);
        if (!holiday.isHoliday) {
           await tx.attendances.upsert({
             where: { employeeId_tanggal: { employeeId: req.employeeId, tanggal: jktDayStartUTC(dayUTC) } },
             update: { status: 'perjalanan-dinas', keterangan: 'Perjalanan Dinas' },
             create: { employeeId: req.employeeId, tanggal: jktDayStartUTC(dayUTC), status: 'perjalanan-dinas', keterangan: 'Perjalanan Dinas' }
           });
        }
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
}

/**
 * Get all travel requests for admin with pagination and filtering
 */
export async function getAllPerjalananDinas(params: {
  status?: string;
  employeeId?: string;
  page?: number;
  limit?: number;
}) {
  const { status, employeeId, page = 1, limit = 10 } = params;
  const skip = (page - 1) * limit;
  const db = getDb();

  const where: any = { deletedAt: null };
  if (status) where.status = status;
  if (employeeId) where.employeeId = employeeId;

  const [data, total] = await Promise.all([
    db.perjalanan_dinas_requests.findMany({
      skip,
      take: limit,
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        employee: {
          select: {
            id: true,
            name: true,
            nip: true,
            jabatan: { select: { nama: true } },
          },
        },
      },
    }),
    db.perjalanan_dinas_requests.count({ where }),
  ]);

  return {
    data: data.map(item => ({
      ...item,
      employee: item.employee
        ? { ...item.employee, jabatan: item.employee.jabatan?.nama ?? null }
        : null,
    })),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

/**
 * Get travel requests for a specific employee with optional filters
 */
export async function getPerjalananDinasByEmployee(
  employeeId: string,
  options?: {
    status?: string;
    page?: number;
    limit?: number;
  }
) {
  const { status, page = 1, limit = 10 } = options || {};
  const db = getDb();

  const where: any = {
    employeeId,
    deletedAt: null,
  };

  if (status) where.status = status;

  const [data, total] = await Promise.all([
    db.perjalanan_dinas_requests.findMany({
      skip: (page - 1) * limit,
      take: limit,
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        employee: {
          select: {
            id: true,
            name: true,
            nip: true,
            jabatan: { select: { nama: true } },
          },
        },
      },
    }),
    db.perjalanan_dinas_requests.count({ where }),
  ]);

  return {
    data: data.map(item => ({
      ...item,
      employee: item.employee
        ? { ...item.employee, jabatan: item.employee.jabatan?.nama ?? null }
        : null,
    })),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

/**
 * Get a travel request by ID (with employee info)
 */
export async function getPerjalananDinasById(id: string) {
  const db = getDb();
  return await db.perjalanan_dinas_requests.findUnique({
    where: { id, deletedAt: null },
    include: {
      employee: {
        select: {
          id: true,
          name: true,
          nip: true,
          jabatan: { select: { nama: true } },
        },
      },
    },
  });
}

/**
 * Delete/Update per-day attendance rows created for an approved travel request
 * when the request is later cancelled (admin "Batalkan Persetujuan").
 * - Rows without check-in data (jamMasuk: null) AND without admin correction
 *   (dikoreksi: false) are DELETED. Cancelled days then count as regular
 *   working days (Tidak Hadir / Libur / Libur Rutin depending on the day).
 * - Rows WITH admin correction (dikoreksi: true) are UPDATED: status is
 *   changed from 'perjalanan-dinas' to 'tidak-hadir', PRESERVING
 *   jamMasuk, jamPulang, dikoreksi, and all other fields.
 *   This makes corrected rows appear as regular working days in reports.
 * Idempotent. Returns the number of rows affected (deleted + updated).
 */
async function clearCancelledTravelAttendance(
  tx: any,
  request: { employeeId: string; tanggalMulai: Date; tanggalSelesai: Date }
): Promise<number> {
  // Same 17:00-UTC range math as ensureTravelAttendanceForRequest
  const start = new Date(request.tanggalMulai);
  const end = new Date(request.tanggalSelesai);
  const rangeStart = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() - 1, 17, 0, 0, 0)
  );
  const rangeEnd = new Date(
    Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate() + 1, 17, 0, 0, 0)
  );

  // 1. Delete rows without check-in and without admin correction
  const delRes = await tx.attendances.deleteMany({
    where: {
      employeeId: request.employeeId,
      status: 'perjalanan-dinas',
      tanggal: { gte: rangeStart, lt: rangeEnd },
      jamMasuk: null,
      dikoreksi: false,
      deletedAt: null,
    },
  });

  // 2. Update status of admin-corrected rows (preserve jamMasuk/jamPulang/dikoreksi).
  //    The keterangan is replaced with the standard "Tidak Hadir" text so the
  //    day looks like a regular working day — no trace of the cancelled
  //    travel request remains in any report.
  const updRes = await tx.attendances.updateMany({
    where: {
      employeeId: request.employeeId,
      status: 'perjalanan-dinas',
      tanggal: { gte: rangeStart, lt: rangeEnd },
      dikoreksi: true,
      deletedAt: null,
    },
    data: { status: 'tidak-hadir', keterangan: 'Tidak Hadir' },
  });

  return delRes.count + updRes.count;
}

/**
 * Cancel travel request approval (Admin only) — Opsi A
 * Sets status to 'dibatalkan', removes the per-day
 * 'perjalanan-dinas' attendance rows created at approval (so cancelled
 * days count as regular working days), and writes an audit log.
 * dibatalkanPada = getCurrentJakartaDateTime() (cancellation date =
 * today Jakarta when admin clicks). Runs atomically in one transaction.
 */
export async function cancelPerjalananDinasApproval(
  id: string,
  adminId: string,
  input: { alasanPembatalan: string; catatanAdmin?: string }
): Promise<any> {
  const db = getDb();

  const request = await db.perjalanan_dinas_requests.findUnique({
    where: { id, deletedAt: null },
    include: {
      employee: {
        select: {
          id: true,
          name: true,
          nip: true,
          jabatan: { select: { kode: true, nama: true } },
        },
      },
      approvedBy: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });

  if (!request) {
    throw new Error('Pengajuan perjalanan dinas tidak ditemukan');
  }

  // Only approved requests can be cancelled
  if (request.status !== 'disetujui') {
    throw new Error('Hanya pengajuan dengan status disetujui yang dapat dibatalkan');
  }

  // Get admin info
  const admin = await db.employees.findUnique({
    where: { id: adminId, role: 'admin' },
    select: {
      id: true,
      name: true,
      nip: true,
    },
  });

  if (!admin) {
    throw new Error('Admin tidak ditemukan');
  }

  // Jakarta timestamp = effective date (Opsi A)
  const dibatalkanPada = getCurrentJakartaDateTime();

  // Atomic: flip status + clear per-day travel attendance rows + audit
  // log — either all succeed or nothing changes.
  let clearedAttendanceCount = 0;
  const updatedRequest = await db.$transaction(async (tx) => {
    const updated = await tx.perjalanan_dinas_requests.update({
      where: { id },
      data: {
        status: 'dibatalkan',
        dibatalkanOlehId: adminId,
        dibatalkanPada,
        alasanPembatalan: input.alasanPembatalan,
        catatanAdmin: input.catatanAdmin || null,
      },
      include: {
        employee: {
          select: {
            id: true,
            name: true,
            nip: true,
            jabatan: { select: { kode: true, nama: true } },
          },
        },
        approvedBy: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });

    // Cancelled days become regular working days: remove the per-day
    // 'perjalanan-dinas' rows created at approval (preserving rows
    // with real check-in data or admin corrections).
    clearedAttendanceCount = await clearCancelledTravelAttendance(tx, request);

    await tx.admin_activity_logs.create({
      data: {
        adminId: admin.id,
        actionType: 'travel_cancellation',
        entityId: id,
        entityType: 'PerjalananDinasRequest',
        action: 'dibatalkan',
        reason: input.alasanPembatalan,
        notes: input.catatanAdmin || null,
        metadata: JSON.stringify({
          karyawan: {
            id: updated.employee?.id,
            nama: updated.employee?.name,
            nip: updated.employee?.nip,
            jabatan: updated.employee?.jabatan?.nama ?? null,
          },
          jenis: 'perjalanan-dinas',
          tujuan: updated.tujuan,
          tanggalMulai: updated.tanggalMulai,
          tanggalSelesai: updated.tanggalSelesai,
          durasiHari: updated.durasiHari,
          dibatalkanPada,
          barisAbsensiDibersihkan: clearedAttendanceCount,
          dibatalkanOleh: { id: admin.id, nama: admin.name, nip: admin.nip },
        }),
      },
    });

    return updated;
  });

  return {
    ...updatedRequest,
    employee: updatedRequest.employee
      ? { ...updatedRequest.employee, jabatan: updatedRequest.employee.jabatan?.nama ?? null }
      : undefined,
  };
}

/**
 * Delete (soft delete) a travel request
 * Admin can delete any status; Karyawan only pending.
 */
export async function deletePerjalananDinas(id: string, employeeId: string | null): Promise<void> {
  const db = getDb();
  const request = await db.perjalanan_dinas_requests.findUnique({
    where: { id, deletedAt: null },
  });

  if (!request) {
    throw new Error('Pengajuan perjalanan dinas tidak ditemukan');
  }

  // If employeeId is provided, check ownership and status
  if (employeeId !== null) {
    if (request.employeeId !== employeeId) {
      throw new Error('Anda tidak memiliki izin untuk menghapus pengajuan ini');
    }
    if (request.status !== 'pending') {
      throw new Error('Hanya pengajuan dalam status pending yang dapat dihapus');
    }
  }

  await db.perjalanan_dinas_requests.update({
    where: { id },
    data: { deletedAt: new Date() },
  });
}

