import { getDb } from '@/lib/db';
import { hashPassword, destroyAllUserSessions } from '@/lib/auth';
import { randomUUID } from 'crypto';
import {
  CreateEmployeeInput,
  UpdateEmployeeInput,
  EmployeeSearchParams,
  Employee,
  EmployeeMinimal,
} from '@/validations/employee.validation';

/**
 * Generate avatar color gradient based on employee name
 */
function generateAvatarColor(name: string): string {
  const gradients = [
    'from-emerald-500 to-green-600',
    'from-indigo-500 to-purple-600',
    'from-blue-500 to-indigo-600',
    'from-teal-500 to-cyan-600',
    'from-violet-500 to-fuchsia-600',
    'from-amber-500 to-orange-600',
    'from-rose-500 to-pink-600',
    'from-cyan-500 to-blue-600',
    'from-lime-500 to-green-600',
    'from-slate-500 to-gray-600',
  ];
  
  const index = name.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0) % gradients.length;
  return gradients[index];
}

/**
 * Map Prisma employee to API response (remove passwordHash)
 */
function mapToEmployee(employee: any): Employee {
  return {
    id: employee.id,
    nip: employee.nip,
    name: employee.name,
    email: employee.email,
    role: employee.role,
    jabatan: employee.jabatan?.kode ?? null,
    telepon: employee.telepon,
    jenisKelamin: employee.jenisKelamin,
    tempatLahir: employee.tempatLahir,
    tanggalLahir: employee.tanggalLahir,
    agama: employee.agama,
    alamat: employee.alamat,
    avatarColor: employee.avatarColor,
    sisaCuti: employee.sisaCuti,
    isActive: employee.isActive,
    deletedAt: employee.deletedAt,
    createdAt: employee.createdAt,
    updatedAt: employee.updatedAt,
  };
}

/**
 * Get all employees with pagination, search, and filter
 */
export async function getAllEmployees(params: EmployeeSearchParams) {
  const db = getDb();
  const { search, jabatan, isActive, page = 1, pageSize = 10 } = params;

  // Build where clause
  const where: any = {
    deletedAt: null, // Exclude soft-deleted employees
    role: 'karyawan', // Exclude admin accounts from employee list
  };

  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { nip: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
    ];
  }

  if (jabatan) {
    where.jabatanKode = jabatan;
  }

  if (isActive !== undefined) {
    where.isActive = isActive;
  }

  // Get total count
  const total = await db.employees.count({ where });

  // Get data with pagination
  const employees = await db.employees.findMany({
    where,
    skip: (page - 1) * pageSize,
    take: pageSize,
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      nip: true,
      name: true,
      email: true,
      role: true,
      jabatan: { select: { kode: true, nama: true } },
      telepon: true,
      jenisKelamin: true,
      tempatLahir: true,
      tanggalLahir: true,
      agama: true,
      alamat: true,
      avatarColor: true,
      sisaCuti: true,
      isActive: true,
      deletedAt: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  const totalPages = Math.ceil(total / pageSize);

  return {
    data: employees.map(mapToEmployee),
    total,
    page,
    pageSize,
    totalPages,
  };
}

/**
 * Get employee by ID (excludes soft-deleted employees)
 */
export async function getEmployeeById(id: string): Promise<Employee | null> {
  const db = getDb();
  const employee = await db.employees.findUnique({
    where: { id },
    select: {
      id: true,
      nip: true,
      name: true,
      email: true,
      role: true,
      jabatan: { select: { kode: true, nama: true } },
      telepon: true,
      jenisKelamin: true,
      tempatLahir: true,
      tanggalLahir: true,
      agama: true,
      alamat: true,
      avatarColor: true,
      sisaCuti: true,
      isActive: true,
      deletedAt: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  // Return null if soft-deleted
  if (employee && employee.deletedAt) {
    return null;
  }

  return employee ? mapToEmployee(employee) : null;
}

/**
 * Check if NIP already exists
 */
export async function checkNipExists(nip: string, excludeId?: string): Promise<boolean> {
  const db = getDb();
  const where: any = { nip };
  if (excludeId) {
    where.id = { not: excludeId };
  }
  const count = await db.employees.count({ where });
  return count > 0;
}

/**
 * Check if email already exists
 */
export async function checkEmailExists(email: string, excludeId?: string): Promise<boolean> {
  const db = getDb();
  const where: any = { email };
  if (excludeId) {
    where.id = { not: excludeId };
  }
  const count = await db.employees.count({ where });
  return count > 0;
}

/**
 * Check if a jabatan kode exists in the master `jabatans` table.
 * Used to validate that an employee's jabatan references a real entry.
 */
export async function checkJabatanExists(kode: string): Promise<boolean> {
  const db = getDb();
  const count = await db.jabatans.count({ where: { kode } });
  return count > 0;
}

/**
 * Create new employee
 */
export async function createEmployee(input: CreateEmployeeInput): Promise<Employee> {
  const db = getDb();
  // Hash password
  const passwordHash = await hashPassword(input.password);

  // Generate avatar color based on name
  const avatarColor = generateAvatarColor(input.name);

  // Create employee
  const employee = await db.employees.create({
    data: {
      id: randomUUID(),
      nip: input.nip,
      name: input.name,
      email: input.email,
      passwordHash,
      role: 'karyawan',
      jabatan: {
        connect: { kode: input.jabatan },
      },
      telepon: input.telepon || null,
      jenisKelamin: input.jenisKelamin || null,
      tempatLahir: input.tempatLahir || null,
      tanggalLahir: input.tanggalLahir,
      agama: input.agama || 'Islam',
      alamat: input.alamat || null,
      avatarColor,
      isActive: true,
      updatedAt: new Date(),
    },
    select: {
      id: true,
      nip: true,
      name: true,
      email: true,
      role: true,
      jabatan: { select: { kode: true, nama: true } },
      telepon: true,
      jenisKelamin: true,
      tempatLahir: true,
      tanggalLahir: true,
      agama: true,
      alamat: true,
      avatarColor: true,
      sisaCuti: true,
      isActive: true,
      deletedAt: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  return mapToEmployee(employee);
}

/**
 * Update employee
 */
export async function updateEmployee(id: string, input: UpdateEmployeeInput): Promise<Employee> {
  const db = getDb();
  // Prepare update data
  const updateData: any = {};

  if (input.name !== undefined) updateData.name = input.name;
  if (input.email !== undefined) updateData.email = input.email;
  if (input.jabatan !== undefined) updateData.jabatan = { connect: { kode: input.jabatan } };
  if (input.telepon !== undefined) updateData.telepon = input.telepon;
  if (input.jenisKelamin !== undefined) updateData.jenisKelamin = input.jenisKelamin;
  if (input.tempatLahir !== undefined) updateData.tempatLahir = input.tempatLahir;
  if (input.tanggalLahir !== undefined) updateData.tanggalLahir = input.tanggalLahir;
  if (input.agama !== undefined) updateData.agama = input.agama;
  if (input.alamat !== undefined) updateData.alamat = input.alamat;
  if (input.isActive !== undefined) updateData.isActive = input.isActive;

  const employee = await db.employees.update({
    where: { id },
    data: updateData,
    select: {
      id: true,
      nip: true,
      name: true,
      email: true,
      role: true,
      jabatan: { select: { kode: true, nama: true } },
      telepon: true,
      jenisKelamin: true,
      tempatLahir: true,
      tanggalLahir: true,
      agama: true,
      alamat: true,
      avatarColor: true,
      sisaCuti: true,
      isActive: true,
      deletedAt: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  return mapToEmployee(employee);
}

/**
 * Soft delete employee (set deletedAt and isActive = false)
 * This avoids foreign key constraint violations with related data
 */
export async function deleteEmployee(id: string): Promise<Employee> {
  const db = getDb();
  const employee = await db.employees.update({
    where: { id, isActive: true }, // Only delete if active
    data: {
      isActive: false,
      deletedAt: new Date(),
    },
  });

  return mapToEmployee(employee);
}

/**
 * Hard delete employee permanently (with cascade cleanup)
 * First deletes all related data, then deletes the employee
 */
export async function hardDeleteEmployee(id: string): Promise<Employee> {
  const db = getDb();

  // Get employee data first
  const employee = await db.employees.findUnique({
    where: { id },
  });

  if (!employee) {
    throw new Error('Employee not found');
  }

  // Attendance corrections must be deleted before the attendances they belong to,
  // so collect the IDs up front and order the deletes accordingly.
  const attendanceIds = (
    await db.attendances.findMany({
      where: { employeeId: id },
      select: { id: true },
    })
  ).map(a => a.id);

  // Run the whole cleanup in one atomic transaction so a failure mid-way
  // rolls back instead of leaving the employee behind with orphans removed.
  // leave_requests / perjalanan_dinas_requests must be physically deleted:
  // their employeeId FKs are ON DELETE RESTRICT, so any remaining row would
  // block the final employee delete. The *-by / dibatalkanOleh FKs are
  // handled too (approvedById is RESTRICT; dibatalkanOlehId is SetNull).
  // Corrections reference the employee via employeeId, adminId, and/or the
  // attendance rows about to be deleted, so clear all three in one call.
  const correctionWhere = {
    OR: [
      { employeeId: id },
      { adminId: id },
      { attendanceId: { in: attendanceIds } },
    ],
  };

  const results = await db.$transaction([
    db.leave_requests.deleteMany({
      where: {
        OR: [{ employeeId: id }, { approvedById: id }],
      },
    }),
    db.perjalanan_dinas_requests.deleteMany({
      where: {
        OR: [{ employeeId: id }, { approvedById: id }],
      },
    }),
    db.quiz_submissions.deleteMany({
      where: { employeeId: id },
    }),
    db.admin_activity_logs.deleteMany({
      where: { adminId: id },
    }),
    db.holiday_sync_logs.deleteMany({
      where: { adminId: id },
    }),
    db.attendance_corrections.deleteMany({
      where: correctionWhere,
    }),
    db.attendances.deleteMany({
      where: { employeeId: id },
    }),
    db.work_schedules.deleteMany({
      where: { employeeId: id },
    }),
    db.employees.delete({
      where: { id },
    }),
  ]);

  // Last element of the transaction is the employees.delete result.
  const deletedEmployee = results[results.length - 1];

  return mapToEmployee(deletedEmployee);
}

/**
 * Reactivate employee
 */
export async function reactivateEmployee(id: string): Promise<Employee> {
  const db = getDb();
  const employee = await db.employees.update({
    where: { id, isActive: false }, // Only reactivate if inactive
    data: {
      isActive: true,
      deletedAt: null,
    },
  });

  return mapToEmployee(employee);
}

/**
 * Reset password for employee (by admin)
 */
export async function resetEmployeePassword(id: string, newPassword: string): Promise<void> {
  const db = getDb();
  const passwordHash = await hashPassword(newPassword);

  await db.employees.update({
    where: { id },
    data: { passwordHash },
  });

  // Force logout everywhere so old sessions can't outlive the old password
  await destroyAllUserSessions(id);
}
