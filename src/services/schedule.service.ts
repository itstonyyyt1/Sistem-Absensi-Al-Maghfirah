import { getDb } from '@/lib/db';
import {
  CreateWorkScheduleInput,
  UpdateWorkScheduleInput
} from '@/validations/schedule.validation';
import { getJakartaDayBounds, getDayIndexInJakarta } from '@/lib/utils';
import { isRoutineHoliday } from './routine-holiday.service';

/**
 * Get all work schedules with pagination
 */
export async function getAllWorkSchedules(page: number = 1, limit: number = 10) {
  const db = getDb();
  const skip = (page - 1) * limit;

  const [schedules, total] = await Promise.all([
    db.work_schedules.findMany({
      skip,
      take: limit,
      where: {
        deletedAt: null,
        isDefault: false,
      },
      orderBy: {
        createdAt: 'desc',
      },
      include: {
        employees: {
          select: {
            id: true,
            name: true,
            nip: true,
            jabatan: { select: { kode: true, nama: true } },
          },
        },
      },
    }),
    db.work_schedules.count({
      where: {
        deletedAt: null,
        isDefault: false,
      },
    }),
  ]);

  return {
    data: schedules.map(item => ({
      ...item,
      employees: item.employees ? { ...item.employees, jabatan: item.employees.jabatan?.nama ?? null } : null,
    })),
    total,
    page,
    totalPages: Math.ceil(total / limit),
  };
}

/**
 * Get work schedule by ID
 */
export async function getWorkScheduleById(id: string) {
  const db = getDb();
  const result = await db.work_schedules.findUnique({
    where: { id },
    include: {
      employees: {
        select: {
          id: true,
          name: true,
          nip: true,
          jabatan: { select: { kode: true, nama: true } },
        },
      },
    },
  });
  if (!result) return null;
  return {
    ...result,
    employees: result.employees ? { ...result.employees, jabatan: result.employees.jabatan?.nama ?? null } : null,
  };
}

/**
 * Get default work schedule
 */
export async function getDefaultWorkSchedule() {
  const db = getDb();
  const result = await db.work_schedules.findFirst({
    where: {
      isDefault: true,
      deletedAt: null,
    },
    include: {
      employees: {
        select: {
          id: true,
          name: true,
          nip: true,
          jabatan: { select: { kode: true, nama: true } },
        },
      },
    },
  });
  if (!result) return null;
  return {
    ...result,
    employees: result.employees ? { ...result.employees, jabatan: result.employees.jabatan?.nama ?? null } : null,
  };
}

/**
 * Create new work schedule with single employee
 */
export async function createWorkSchedule(input: CreateWorkScheduleInput) {
  const db = getDb();
  // Check for duplicate namaJadwal
  const existingName = await db.work_schedules.findUnique({
    where: { namaJadwal: input.namaJadwal },
  });

  if (existingName) {
    throw new Error('Nama jadwal sudah ada. Pilih nama yang berbeda.');
  }

  // Check if employee already has a special schedule
  const existingSpecial = await db.work_schedules.findFirst({
    where: {
      employeeId: input.employeeId,
      isDefault: false,
      deletedAt: null,
    },
  });

  if (existingSpecial) {
    throw new Error('Karyawan sudah memiliki jadwal kerja khusus. Hapus jadwal lama terlebih dahulu.');
  }

  const created = await db.work_schedules.create({
    data: {
      namaJadwal: input.namaJadwal,
      jamMasuk: input.jamMasuk,
      jamPulang: input.jamPulang,
      toleransiTerlambat: input.toleransiTerlambat,
      hariKerja: input.hariKerja,
      isDefault: input.isDefault,
      employees: {
        connect: { id: input.employeeId },
      },
    },
    include: {
      employees: {
        select: {
          id: true,
          name: true,
          nip: true,
          jabatan: { select: { kode: true, nama: true } },
        },
      },
    },
  });
  return {
    ...created,
    employees: created.employees ? { ...created.employees, jabatan: created.employees.jabatan?.nama ?? null } : null,
  };
}

/**
 * Update work schedule
 */
export async function updateWorkSchedule(id: string, input: UpdateWorkScheduleInput) {
  const db = getDb();
  const existing = await db.work_schedules.findUnique({
    where: { id },
    include: {
      employees: {
        select: {
          id: true,
          name: true,
          nip: true,
          jabatan: { select: { kode: true, nama: true } },
        },
      },
    },
  });

  if (!existing) {
    throw new Error('Jadwal kerja tidak ditemukan');
  }

  // Build update data
  const updateData: any = {};
  if (input.namaJadwal) {
    if (input.namaJadwal !== existing.namaJadwal) {
      const duplicate = await db.work_schedules.findUnique({
        where: { namaJadwal: input.namaJadwal },
      });
      if (duplicate) {
        throw new Error('Nama jadwal sudah ada. Pilih nama yang berbeda.');
      }
    }
    updateData.namaJadwal = input.namaJadwal;
  }
  if (input.jamMasuk) updateData.jamMasuk = input.jamMasuk;
  if (input.jamPulang) updateData.jamPulang = input.jamPulang;
  if (input.toleransiTerlambat !== undefined) updateData.toleransiTerlambat = input.toleransiTerlambat;
  if (input.hariKerja) updateData.hariKerja = input.hariKerja;
  if (input.isDefault !== undefined) updateData.isDefault = input.isDefault;

  // Handle employeeId update
  if (input.employeeId) {
    // Check if employee already has a special schedule (excluding current one)
    const existingSpecial = await db.work_schedules.findFirst({
      where: {
        id: { not: id },
        employeeId: input.employeeId,
        isDefault: false,
        deletedAt: null,
      },
    });

    if (existingSpecial) {
      throw new Error('Karyawan sudah memiliki jadwal kerja khusus. Hapus jadwal lama terlebih dahulu.');
    }

    updateData.employeeId = input.employeeId;
  }

  // If no other fields to update, just return
  if (Object.keys(updateData).length === 0) {
    return {
      ...existing,
      employees: existing.employees ? { ...existing.employees, jabatan: existing.employees.jabatan?.nama ?? null } : null,
    };
  }

  const updated = await db.work_schedules.update({
    where: { id },
    data: updateData,
    include: {
      employees: {
        select: {
          id: true,
          name: true,
          nip: true,
          jabatan: { select: { kode: true, nama: true } },
        },
      },
    },
  });

  return {
    ...updated,
    employees: updated.employees ? { ...updated.employees, jabatan: updated.employees.jabatan?.nama ?? null } : null,
  };
}

/**
 * Delete (hard delete) work schedule
 */
export async function deleteWorkSchedule(id: string) {
  const db = getDb();
  const existing = await db.work_schedules.findUnique({ where: { id } });

  if (!existing) {
    throw new Error('Jadwal kerja tidak ditemukan');
  }

  if (existing.isDefault) {
    // If deleting default, just return error - cannot delete default
    throw new Error('Tidak dapat menghapus jadwal default. Nonaktifkan terlebih dahulu.');
  }

  // Hard delete - permanent removal
  return await db.work_schedules.delete({
    where: { id },
  });
}

/**
 * Set default work schedule
 * If isDefault is true, sets the specified schedule as default and removes default from others
 */
export async function setDefaultSchedule(id: string, isDefault: boolean = true) {
  const db = getDb();
  const schedule = await db.work_schedules.findUnique({ where: { id } });

  if (!schedule) {
    throw new Error('Jadwal kerja tidak ditemukan');
  }

  if (isDefault) {
    // Remove default from all other schedules
    await db.work_schedules.updateMany({
      where: {
        isDefault: true,
        id: { not: id },
      },
      data: { isDefault: false },
    });

    return await db.work_schedules.update({
      where: { id },
      data: { isDefault: true },
    });
  } else {
    return await db.work_schedules.update({
      where: { id },
      data: { isDefault: false },
    });
  }
}

/**
 * Get work schedule for specific employee
 * Returns employee's custom schedule if exists, otherwise returns default schedule
 */
export async function getWorkScheduleByEmployeeId(employeeId: string) {
  const db = getDb();
  // First try to get special (employee-specific) schedule for this employee
  // Note: Custom schedules have employeeId set AND isDefault = false
  const specialSchedule = await db.work_schedules.findFirst({
    where: {
      employeeId,
      isDefault: false,
      deletedAt: null,
    },
    include: {
      employees: {
        select: {
          id: true,
          name: true,
          nip: true,
          jabatan: { select: { kode: true, nama: true } },
        },
      },
    },
  });

  if (specialSchedule) {
    return {
      ...specialSchedule,
      employees: specialSchedule.employees ? { ...specialSchedule.employees, jabatan: specialSchedule.employees.jabatan?.nama ?? null } : null,
    };
  }

  // Fall back to default schedule (isDefault = true, employeeId = null),
  // creating it if it does not exist yet.
  const defaultSchedule = await getOrCreateDefaultWorkSchedule();
  return defaultSchedule;
}

/**
 * Check if a date is a specific (national / special) holiday.
 *
 * Bounds are stored as UTC-midnight instants; query with the overlap window
 * of the Jakarta day containing `date` (see holiday.service.isHoliday).
 */
export async function isHoliday(date: Date): Promise<boolean> {
  const db = getDb();
  const { dayStart, dayEndExclusive } = getJakartaDayBounds(date);

  // Exclude routine holidays (jenis='rutin'): their stored range
  // spans 1970-2100, so they would match every date otherwise.
  // Routine weekday patterns are handled separately by isRoutineHoliday().
  const holiday = await db.holidays.findFirst({
    where: {
      jenis: { not: 'rutin' },
      tanggalMulai: {
        lt: dayEndExclusive,
      },
      tanggalSelesai: {
        gte: dayStart,
      },
      deletedAt: null,
    },
  });

  return !!holiday;
}

/**
 * Check if a date falls on a weekend (Sabtu/Minggu) in JAKARTA time.
 * The server (Vercel) runs UTC, so the local getDay() can disagree with the
 * Jakarta day of week around UTC rollover; use the Jakarta day index instead.
 */
export function isWeekend(date: Date): boolean {
  const dayIndex = getDayIndexInJakarta(date); // 0 = Minggu, 6 = Sabtu
  return dayIndex === 0 || dayIndex === 6;
}

/**
 * Check if a date should be considered a non-working day
 * (either a fixed holiday date OR a custom routine holiday day)
 */
export async function isNonWorkingDay(date: Date): Promise<boolean> {
  // Check if it's a specific holiday date
  const isSpecificHoliday = await isHoliday(date);
  if (isSpecificHoliday) {
    return true;
  }

  // Check if it's a routine holiday (based on day of week)
  const isRoutine = await isRoutineHoliday(date);
  return isRoutine;
}

/**
 * Get default work schedule, creating it if it does not exist yet.
 * The global default row (isDefault = true, employeeId = null) must always
 * exist so that non-custom employees can fall back to it.
 */
export async function getOrCreateDefaultWorkSchedule() {
  const existing = await getDefaultWorkSchedule();
  if (existing) return existing;

  const include = {
    employees: {
      select: {
        id: true,
        name: true,
        nip: true,
        jabatan: { select: { kode: true, nama: true } },
      },
    },
  };

  const db = getDb();
  try {
    const created = await db.work_schedules.create({
      data: {
        namaJadwal: 'Jadwal Kerja Global',
        jamMasuk: '08:00',
        jamPulang: '17:00',
        toleransiTerlambat: 15,
        hariKerja: 'Senin - Jumat',
        isDefault: true,
      },
      include,
    });
    return {
      ...created,
      employees: created.employees ? { ...created.employees, jabatan: created.employees.jabatan?.nama ?? null } : null,
    };
  } catch {
    // Name already taken (e.g. soft-deleted or created in a race): reuse a
    // non-default row with that name by promoting it, or find any row and
    // promote the first one.
    let fallback = await db.work_schedules.findFirst({
      where: { namaJadwal: 'Jadwal Kerja Global', deletedAt: null },
    });
    if (!fallback) {
      // Only promote a schedule that is NOT tied to a specific employee,
      // so the global default stays a global schedule.
      fallback = await db.work_schedules.findFirst({
        where: { deletedAt: null, employeeId: null },
        orderBy: { createdAt: 'asc' },
      });
    }
    if (!fallback) {
      throw new Error('Tidak dapat membuat jadwal kerja default');
    }

    // Remove default flag from all other schedules, then promote this one.
    await db.work_schedules.updateMany({
      where: { isDefault: true, id: { not: fallback.id } },
      data: { isDefault: false },
    });
    const updated = await db.work_schedules.update({
      where: { id: fallback.id },
      data: { isDefault: true },
      include,
    });
    return {
      ...updated,
      employees: updated.employees ? { ...updated.employees, jabatan: updated.employees.jabatan?.nama ?? null } : null,
    };
  }
}

/**
 * Update the global default work schedule.
 * - Creates the default row if it does not exist yet.
 * - Demotes any other schedule flagged as default.
 * - Only touches the default row; employee-linked custom schedules are
 *   never modified. Every employee without a custom schedule resolves to
 *   this row dynamically (see getWorkScheduleByEmployeeId), so changing it
 *   propagates to all of them automatically.
 */
export async function updateDefaultWorkSchedule(input: {
  jamMasuk?: string;
  jamPulang?: string;
  hariKerja?: string;
  toleransiTerlambat?: number;
}) {
  const defaultSchedule = await getOrCreateDefaultWorkSchedule();

  // Keep exactly one default schedule.
  const db = getDb();
  await db.work_schedules.updateMany({
    where: { isDefault: true, id: { not: defaultSchedule.id } },
    data: { isDefault: false },
  });

  // Fields that were not provided keep their current values.
  const updated = await db.work_schedules.update({
    where: { id: defaultSchedule.id },
    data: {
      jamMasuk: input.jamMasuk ?? defaultSchedule.jamMasuk,
      jamPulang: input.jamPulang ?? defaultSchedule.jamPulang,
      hariKerja: input.hariKerja ?? defaultSchedule.hariKerja,
      toleransiTerlambat:
        input.toleransiTerlambat ?? defaultSchedule.toleransiTerlambat,
      isDefault: true,
    },
    include: {
      employees: {
        select: {
          id: true,
          name: true,
          nip: true,
          jabatan: { select: { kode: true, nama: true } },
        },
      },
    },
  });

  return {
    ...updated,
    employees: updated.employees ? { ...updated.employees, jabatan: updated.employees.jabatan?.nama ?? null } : null,
  };
}

/**
 * Get all holidays within a date range
 */
export async function getHolidaysInRange(startDate: Date, endDate: Date) {
  const db = getDb();
  return await db.holidays.findMany({
    where: {
      deletedAt: null,
      OR: [
        {
          tanggalMulai: { gte: startDate, lte: endDate },
        },
        {
          tanggalSelesai: { gte: startDate, lte: endDate },
        },
        {
          tanggalMulai: { lte: startDate },
          tanggalSelesai: { gte: endDate },
        },
      ],
    },
    orderBy: { tanggalMulai: 'asc' },
  });
}

/**
 * Get holiday statistics
 */
export async function getHolidaysStats() {
  const db = getDb();
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 1);
  const end = new Date(now.getFullYear(), 11, 31);

  const holidays = await db.holidays.findMany({
    where: {
      deletedAt: null,
      OR: [
        {
          tanggalMulai: { gte: start, lte: end },
        },
        {
          tanggalSelesai: { gte: start, lte: end },
        },
      ],
    },
  });

  return {
    total: holidays.length,
    nasional: holidays.filter(h => h.jenis === 'nasional').length,
    khusus: holidays.filter(h => h.jenis === 'khusus').length,
    rutin: holidays.filter(h => h.jenis === 'rutin').length,
    collective_leave: holidays.filter(h => h.jenis === 'collective_leave').length,
  };
}