// API client utility
const API_BASE = '/api';

export interface ApiResponse<T> {
  data?: T;
  message?: string;
  error?: string;
}

/**
 * Fetch with error handling
 */
async function fetchAPI<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
    ...options,
  });

  if (!response.ok) {
    const contentType = response.headers.get('content-type');
    let errorMessage = 'Terjadi kesalahan pada server';

    try {
      if (contentType?.includes('application/json')) {
        const errorBody = await response.json() as { error?: string; message?: string };
        errorMessage = errorBody.error || errorBody.message || errorMessage;
      } else {
        // Jika response bukan JSON (misal HTML error page), jangan tampilkan HTML-nya
        console.error('API non-JSON response:', await response.text());
        errorMessage = `API Error (${response.status}): ${response.statusText}`;
      }
    } catch (e) {
      errorMessage = 'Gagal memproses respon dari server';
    }

    throw new Error(errorMessage);
  }

  return response.json();
}

/**
 * Holiday API helpers
 */
export const holidayApi = {
  /** Get all holidays with optional filtering */
  getAll: async (jenis?: 'rutin' | 'nasional' | 'khusus' | 'collective_leave', year?: string) => {
    const params = new URLSearchParams();
    if (jenis) params.append('jenis', jenis);
    if (year) params.append('year', year);
    
    const url = `/admin/holidays${params.toString() ? `?${params.toString()}` : ''}`;
    return fetchAPI<{ data: any[]; total: number; page: number; totalPages: number }>(url);
  },

  /** Get holiday by ID */
  getById: async (id: string) => {
    // GET returns holiday object directly
    const response = await fetch(`${API_BASE}/admin/holidays/${id}`, {
      headers: { 'Content-Type': 'application/json' },
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'Unknown error' } as { error?: string })) as { error?: string };
      throw new Error(error.error || 'API request failed');
    }
    return response.json() as Promise<any>;
  },

  /** Create new holiday */
  create: async (holiday: {
    nama: string;
    tanggalMulai: string | Date;
    tanggalSelesai: string | Date;
    jenis: 'rutin' | 'nasional' | 'khusus' | 'collective_leave';
    keterangan?: string;
  }) => {
    // Normalize dates to ISO strings
    const normalizedHoliday = {
      ...holiday,
      tanggalMulai: holiday.tanggalMulai instanceof Date ? holiday.tanggalMulai.toISOString() : holiday.tanggalMulai,
      tanggalSelesai: holiday.tanggalSelesai instanceof Date ? holiday.tanggalSelesai.toISOString() : holiday.tanggalSelesai,
    };
    return fetchAPI<any>('/admin/holidays', {
      method: 'POST',
      body: JSON.stringify(normalizedHoliday),
    });
  },

  /** Update holiday */
  update: async (id: string, data: Partial<{
    nama: string;
    tanggalMulai: Date;
    tanggalSelesai: Date;
    jenis: 'rutin' | 'nasional' | 'khusus' | 'collective_leave';
    keterangan: string;
  }>) => {
    // Convert Date objects to ISO strings for API compatibility
    const normalizedData = {
      ...data,
      ...(data.tanggalMulai && { tanggalMulai: data.tanggalMulai.toISOString() }),
      ...(data.tanggalSelesai && { tanggalSelesai: data.tanggalSelesai.toISOString() }),
    };
    return fetchAPI<any>(`/admin/holidays/${id}`, {
      method: 'PUT',
      body: JSON.stringify(normalizedData),
    });
  },

  /** Delete holiday */
  delete: async (id: string) => {
    return fetchAPI<{ message: string }>(`/admin/holidays/${id}`, {
      method: 'DELETE',
    });
  },
};

/**
 * Employee API helpers (for admin employee management)
 */
export const employeeApi = {
  /** Get all employees */
  getAll: async () => {
    return fetchAPI<{ data: any[]; total: number; page: number; totalPages: number }>(
      '/admin/employees'
    );
  },

  /** Get employee by ID */
  getById: async (id: string) => {
    return fetchAPI<any>(`/admin/employees/${id}`);
  },
};

/**
 * Work Schedule API helpers
 */
export const scheduleApi = {
  /** Get all schedules */
  getAll: async () => {
    return fetchAPI<{ data: any[]; total: number; page: number; totalPages: number; default: any }>(
      '/admin/schedules'
    );
  },

  /** Get schedule by ID */
  getById: async (id: string) => {
    return fetchAPI<any>(`/admin/schedules/${id}`);
  },

  /** Create new schedule */
  create: async (schedule: {
    namaJadwal: string;
    jamMasuk: string;
    jamPulang: string;
    hariKerja: string;
    toleransiTerlambat?: number;
    employeeId?: string;
  }) => {
    return fetchAPI<any>('/admin/schedules', {
      method: 'POST',
      body: JSON.stringify(schedule),
    });
  },

  /** Update schedule */
  update: async (id: string, data: Partial<{
    namaJadwal: string;
    jamMasuk: string;
    jamPulang: string;
    hariKerja: string;
    toleransiTerlambat: number;
    isDefault: boolean;
    employeeId?: string;
  }>) => {
    return fetchAPI<any>(`/admin/schedules/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  /** Delete schedule */
  delete: async (id: string) => {
    return fetchAPI<{ message: string }>(`/admin/schedules/${id}`, {
      method: 'DELETE',
    });
  },

  /** Set default schedule; optional payload persists field changes too */
  setDefault: async (
    id: string,
    isDefault: boolean = true,
    data?: {
      jamMasuk?: string;
      jamPulang?: string;
      hariKerja?: string;
      toleransiTerlambat?: number;
    },
  ) => {
    return fetchAPI<any>(`/admin/schedules/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ isDefault, ...data }),
    });
  },
};

/**
 * GPS Location API helpers
 */
export const gpsApi = {
  /** Get all GPS locations (admin) */
  getAll: async () => {
    return fetchAPI<{ data: any[] }>(`/admin/gps`);
  },

  /** Get active GPS locations for karyawan */
  getActive: async () => {
    return fetchAPI<{ data: any[] }>(`/gps/active`);
  },

  /** Get GPS location by ID */
  getById: async (id: string) => {
    return fetchAPI<any>(`/admin/gps/${id}`);
  },

  /** Create new GPS location */
  create: async (location: {
    nama: string;
    latitude: number;
    longitude: number;
    radius?: number;
    isActive?: boolean;
  }) => {
    return fetchAPI<any>(`/admin/gps`, {
      method: 'POST',
      body: JSON.stringify(location),
    });
  },

  /** Update GPS location */
  update: async (id: string, data: Partial<{
    nama: string;
    latitude: number;
    longitude: number;
    radius: number;
    isActive: boolean;
  }>) => {
    return fetchAPI<any>(`/admin/gps/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  /** Delete GPS location */
  delete: async (id: string) => {
    return fetchAPI<{ message: string }>(`/admin/gps/${id}`, {
      method: 'DELETE',
    });
  },

  /** Validate employee position */
  validate: async (params: {
    latitude: number;
    longitude: number;
    locationId?: string;
    accuracy?: number;
  }) => {
    const searchParams = new URLSearchParams();
    searchParams.append('latitude', params.latitude.toString());
    searchParams.append('longitude', params.longitude.toString());
    if (params.locationId) searchParams.append('locationId', params.locationId);
    if (params.accuracy) searchParams.append('accuracy', params.accuracy.toString());

    const url = `/gps/validate?${searchParams.toString()}`;
    return fetchAPI<{
      isValid: boolean;
      distance: number;
      radius: number;
      location: { id: string; nama: string; latitude: number; longitude: number };
      accuracy?: number;
    }>(url);
  },
};

/**
 * User profile API helpers
 */
export const meApi = {
  /** Get current user's profile */
  get: async () => {
    return fetchAPI<{ data: { id: string; name: string; email: string; role: string; nip?: string; jabatan?: string } }>('/me');
  },

  /** Get current user's work schedule (including custom schedule if assigned) */
  getSchedule: async () => {
    return fetchAPI<{
      id: string;
      namaJadwal: string;
      jamMasuk: string;
      jamPulang: string;
      hariKerja: string;
    }>('/me/schedule');
  },

  /**
   * Get today's holiday status for the current user:
   * whether today is a holiday (per admin holiday management) and any
   * APPROVED leave requests (izin/sakit/cuti) that cover today.
   */
  getHolidayToday: async () => {
    return fetchAPI<{
      data: {
        today: string;
        isTodayHoliday: boolean;
        holiday: {
          id: string;
          nama: string;
          jenis: string;
          keterangan: string | null;
          namaHari: string;
        } | null;
        approvedLeaves: {
          id: string;
          jenis: 'izin' | 'sakit' | 'cuti';
          tanggalMulai: string;
          tanggalSelesai: string;
        }[];
        approvedTravels: {
          id: string;
          tujuan: string;
          tanggalMulai: string;
          tanggalSelesai: string;
        }[];
      };
    }>('/me/holiday-today');
  },
};

/**
 * Attendance API helpers
 */
export const attendanceApi = {
  /** Get today's attendance for current user */
  getToday: async () => {
    return fetchAPI<{ data: any }>('/attendance/today');
  },

  /** Get check-out info (includes check-in record and quiz) */
  getCheckOut: async () => {
    return fetchAPI<{ data: any }>('/attendance/check-out');
  },

  /** Get lembur check-out info (today's attendance + active quiz; ungated) */
  getCheckOutLembur: async () => {
    return fetchAPI<{ data: { attendance: any; quiz: any } }>(
      '/attendance/check-out-lembur'
    );
  },

  /** Check in (absen masuk) */
  checkIn: async (data: {
    latitude: number;
    longitude: number;
    accuracy?: number;
  }) => {
    return fetchAPI<{ 
      success: boolean; 
      message: string; 
      data: any;
    }>('/attendance/check-in', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  /** Check out (absen pulang) */
  checkOut: async (data: {
    latitude: number;
    longitude: number;
    accuracy?: number;
    quizId?: string;
    quizAnswer?: 'A' | 'B' | 'C' | 'D';
  }) => {
    return fetchAPI<{ 
      success: boolean; 
      message: string; 
      data: any;
      attendance?: any;
      quiz?: any;
      quizSubmission?: any;
    }>('/attendance/check-out', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  /** Check out lembur (absen pulang lembur) — jam lembur 17.00–20.00 WIB; setelah 20.00 WIB tetap diterima, dicatat maksimal 20.00 WIB */
  checkOutLembur: async (data: {
    latitude: number;
    longitude: number;
    accuracy?: number;
    quizId?: string;
    quizAnswer?: 'A' | 'B' | 'C' | 'D';
  }) => {
    return fetchAPI<{ 
      success: boolean; 
      message: string; 
      data: any;
      attendance?: any;
      quiz?: any;
      quizSubmission?: any;
    }>('/attendance/check-out-lembur', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  /** Get attendance history */
  getHistory: async (params?: {
    startDate?: string;
    endDate?: string;
    status?: 'hadir' | 'terlambat' | 'izin' | 'sakit' | 'cuti' | 'tidak-hadir' | 'lembur' | 'libur';
    page?: number;
    limit?: number;
  }) => {
    const searchParams = new URLSearchParams();
    if (params?.startDate) searchParams.append('startDate', params.startDate);
    if (params?.endDate) searchParams.append('endDate', params.endDate);
    if (params?.status) searchParams.append('status', params.status);
    if (params?.page) searchParams.append('page', params.page.toString());
    if (params?.limit) searchParams.append('limit', params.limit.toString());

    const url = `/attendance/history${searchParams.toString() ? `?${searchParams.toString()}` : ''}`;
    return fetchAPI<{
      data: any[];
      total: number;
      page: number;
      totalPages: number
    }>(url);
  },

  /** Get monthly attendance summary statistics */
  getSummary: async (params?: { bulan?: number; tahun?: number }) => {
    const searchParams = new URLSearchParams();
    if (params?.bulan) searchParams.append('bulan', params.bulan.toString());
    if (params?.tahun) searchParams.append('tahun', params.tahun.toString());
    const url = `/attendance/summary${searchParams.toString() ? `?${searchParams.toString()}` : ''}`;
    return fetchAPI<{
      total: number;
      hadir: number;
      terlambat: number;
      izin: number;
      sakit: number;
      cuti: number;
      tidakHadir: number;
      lembur: number;
      libur: number;
      liburRutin: number;
      perjalananDinas: number;
    }>(url);
  },
};

/**
 * Quiz API helpers
 */
export const quizApi = {
  /** Get a random active quiz */
  getRandom: async () => {
    return fetchAPI<{ 
      data: { id: string; pertanyaan: string; opsiA: string; opsiB: string; opsiC: string; opsiD: string };
    }>('/quizzes/random');
  },

  /** Get active quizzes (admin) */
  getActive: async () => {
    return fetchAPI<{ data: any[] }>('/quizzes');
  },

  /** Submit quiz answer */
  submit: async (data: { quizId: string; answer: 'A' | 'B' | 'C' | 'D' }) => {
    return fetchAPI<{ 
      success: boolean; 
      message: string; 
      data: any;
    }>(`/quizzes/${data.quizId}/submit`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
};

/**
 * Leave Request API helpers (for karyawan)
 */
export const leaveRequestApi = {
  /** Get own leave requests with optional filtering */
  getMyRequests: async (params?: {
    status?: 'pending' | 'approved' | 'rejected';
    page?: number;
    limit?: number;
    month?: number;
    year?: number;
    startDate?: string;
    endDate?: string;
  }) => {
    const searchParams = new URLSearchParams();
    if (params?.status) searchParams.append('status', params.status);
    if (params?.page) searchParams.append('page', params.page.toString());
    if (params?.limit) searchParams.append('limit', params.limit.toString());
    if (params?.month) searchParams.append('month', params.month.toString());
    if (params?.year) searchParams.append('year', params.year.toString());
    if (params?.startDate) searchParams.append('startDate', params.startDate);
    if (params?.endDate) searchParams.append('endDate', params.endDate);
    
    const url = `/leave-requests${searchParams.toString() ? `?${searchParams.toString()}` : ''}`;
    return fetchAPI<{ 
      data: any[]; 
      total: number; 
      page: number; 
      limit: number;
      totalPages: number 
    }>(url);
  },

  /** Get own leave request by ID */
  getById: async (id: string) => {
    return fetchAPI<{ data: any }>(`/me/leave-requests/${id}`);
  },

  /** Create new leave request */
  create: async (data: {
    jenis: 'izin' | 'sakit' | 'cuti';
    tanggalMulai: string | Date;
    tanggalSelesai: string | Date;
    alasan: string;
    lampiranUrl?: string;
  }) => {
    const normalizedData = {
      ...data,
      tanggalMulai: data.tanggalMulai instanceof Date ? data.tanggalMulai.toISOString() : data.tanggalMulai,
      tanggalSelesai: data.tanggalSelesai instanceof Date ? data.tanggalSelesai.toISOString() : data.tanggalSelesai,
    };
    return fetchAPI<{ 
      message: string; 
      data: any;
    }>(`/leave-requests`, {
      method: 'POST',
      body: JSON.stringify(normalizedData),
    });
  },

  /** Delete own leave request */
  delete: async (id: string) => {
    return fetchAPI<{ message: string }>(`/me/leave-requests/${id}`, {
      method: 'DELETE',
    });
  },

  /** Get leave balance */
  getBalance: async (year?: number) => {
    const params = new URLSearchParams();
    if (year) params.append('year', year.toString());
    return fetchAPI<{ data: { sisaCuti: number; terpakaiCuti: number; totalCuti: number } }>(
      `/me/leave-balance${params.toString() ? `?${params.toString()}` : ''}`
    );
  },
};

/**
 * Admin Leave Request API helpers
 */
export const adminLeaveRequestApi = {
  /** Get all leave requests (admin only) with filtering */
  getAll: async (params?: {
    jenis?: 'izin' | 'sakit' | 'cuti';
    status?: 'pending' | 'approved' | 'rejected';
    employeeId?: string;
    page?: number;
    limit?: number;
  }) => {
    const searchParams = new URLSearchParams();
    if (params?.jenis) searchParams.append('jenis', params.jenis);
    if (params?.status) searchParams.append('status', params.status);
    if (params?.employeeId) searchParams.append('employeeId', params.employeeId);
    if (params?.page) searchParams.append('page', params.page.toString());
    if (params?.limit) searchParams.append('limit', params.limit.toString());

    const url = `/admin/leave-requests${searchParams.toString() ? `?${searchParams.toString()}` : ''}`;
    return fetchAPI<{
      data: any[];
      total: number;
      page: number;
      limit: number;
      totalPages: number
    }>(url);
  },

  /** Get leave request by ID (admin) */
  getById: async (id: string) => {
    return fetchAPI<{ data: any }>(`/admin/leave-requests/${id}`);
  },

  /** Approve/reject leave request */
  updateStatus: async (id: string, data: {
    status: 'approved' | 'rejected';
    catatanAdmin?: string;
  }) => {
    return fetchAPI<{
      message: string;
      data: any;
    }>(`/admin/leave-requests/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  /** Delete leave request (admin) */
  delete: async (id: string) => {
    return fetchAPI<{ message: string }>(`/admin/leave-requests/${id}`, {
      method: 'DELETE',
    });
  },
};

/**
 * Travel (Business Trip) Request API helpers (for karyawan)
 */
export const perjalananDinasApi = {
  /** Get own travel requests with optional filtering */
  getMyRequests: async (params?: {
    status?: 'pending' | 'disetujui' | 'ditolak';
    page?: number;
    limit?: number;
  }) => {
    const searchParams = new URLSearchParams();
    if (params?.status) searchParams.append('status', params.status);
    if (params?.page) searchParams.append('page', params.page.toString());
    if (params?.limit) searchParams.append('limit', params.limit.toString());

    const url = `/perjalanan-dinas${searchParams.toString() ? `?${searchParams.toString()}` : ''}`;
    return fetchAPI<{
      data: any[];
      total: number;
      page: number;
      limit: number;
      totalPages: number
    }>(url);
  },

  /** Get own travel request by ID */
  getById: async (id: string) => {
    return fetchAPI<{ data: any }>(`/me/perjalanan-dinas/${id}`);
  },

  /** Create new travel request */
  create: async (data: {
    tujuan: string;
    alasan: string;
    lampiranUrl?: string;
    tanggalMulai: string | Date;
    tanggalSelesai: string | Date;
  }) => {
    const normalizedData = {
      ...data,
      tanggalMulai: data.tanggalMulai instanceof Date ? data.tanggalMulai.toISOString() : data.tanggalMulai,
      tanggalSelesai: data.tanggalSelesai instanceof Date ? data.tanggalSelesai.toISOString() : data.tanggalSelesai,
    };
    return fetchAPI<{
      message: string;
      data: any;
    }>(`/perjalanan-dinas`, {
      method: 'POST',
      body: JSON.stringify(normalizedData),
    });
  },

  /** Delete own pending travel request */
  delete: async (id: string) => {
    return fetchAPI<{ message: string }>(`/me/perjalanan-dinas/${id}`, {
      method: 'DELETE',
    });
  },
};

/**
 * Admin Travel (Business Trip) Request API helpers
 */
export const adminPerjalananDinasApi = {
  /** Get all travel requests (admin only) with filtering */
  getAll: async (params?: {
    status?: 'pending' | 'disetujui' | 'ditolak';
    employeeId?: string;
    page?: number;
    limit?: number;
  }) => {
    const searchParams = new URLSearchParams();
    if (params?.status) searchParams.append('status', params.status);
    if (params?.employeeId) searchParams.append('employeeId', params.employeeId);
    if (params?.page) searchParams.append('page', params.page.toString());
    if (params?.limit) searchParams.append('limit', params.limit.toString());

    const url = `/admin/perjalanan-dinas${searchParams.toString() ? `?${searchParams.toString()}` : ''}`;
    return fetchAPI<{
      data: any[];
      total: number;
      page: number;
      limit: number;
      totalPages: number
    }>(url);
  },

  /** Get travel request by ID (admin) */
  getById: async (id: string) => {
    return fetchAPI<{ data: any }>(`/admin/perjalanan-dinas/${id}`);
  },

  /** Approve/reject travel request */
  updateStatus: async (id: string, data: {
    status: 'disetujui' | 'ditolak';
    catatanAdmin?: string;
    alasanPenolakan?: string;
  }) => {
    return fetchAPI<{
      message: string;
      data: any;
    }>(`/admin/perjalanan-dinas/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },
};

/**
 * Attendance Correction API helpers (for admin)
 */
export const attendanceCorrectionApi = {
  /** Get all attendance corrections (admin only) with filtering */
  getAll: async (params?: {
    status?: 'pending' | 'approved' | 'rejected';
    jenisKoreksi?: 'koreksi_masuk' | 'koreksi_pulang' | 'koreksi_keduanya' | 'koreksi_pulang_lembur';
    adminId?: string;
    page?: number;
    limit?: number;
  }) => {
    const searchParams = new URLSearchParams();
    if (params?.status) searchParams.append('status', params.status);
    if (params?.jenisKoreksi) searchParams.append('jenisKoreksi', params.jenisKoreksi);
    if (params?.adminId) searchParams.append('adminId', params.adminId);
    if (params?.page) searchParams.append('page', params.page.toString());
    if (params?.limit) searchParams.append('limit', params.limit.toString());

    const url = `/attendance-corrections${searchParams.toString() ? `?${searchParams.toString()}` : ''}`;
    return fetchAPI<{
      data: any[];
      total: number;
      page: number;
      limit: number;
      totalPages: number
    }>(url);
  },

  /** Get attendance correction by ID (admin) */
  getById: async (id: string) => {
    return fetchAPI<{ data: any }>(`/attendance-corrections/${id}`);
  },

  /** Approve/reject attendance correction */
  updateStatus: async (id: string, data: {
    status: 'approved' | 'rejected';
    catatanAdmin?: string;
    alasanPenolakan?: string;
  }) => {
    return fetchAPI<{
      message: string;
      data: any;
    }>(`/attendance-corrections/${id}/status`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },
};

/**
 * Reports API helpers (for admin)
 */
export const reportApi = {
  /** Get attendance summary report (rekap) by month/year */
  getRekap: async (params: { bulan?: number; tahun: number; periode?: 'bulanan' | 'tahunan' }) => {
    const searchParams = new URLSearchParams();
    if (params.bulan) searchParams.append('bulan', params.bulan.toString());
    searchParams.append('tahun', params.tahun.toString());
    if (params.periode) searchParams.append('periode', params.periode);

    return fetchAPI<{
      data: any[];
      totalKaryawan: number;
      hariKerja: number;
      bulan?: number;
      tahun: number;
      periode?: 'bulanan' | 'tahunan';
    }>(`/admin/reports/rekap?${searchParams.toString()}`, {
      method: 'GET',
    });
  },

  /** Get detailed attendance report for a specific employee */
  getDetail: async (params: { employeeId: string; bulan?: number; tahun: number; periode?: 'bulanan' | 'tahunan' }) => {
    const searchParams = new URLSearchParams();
    if (params.bulan) searchParams.append('bulan', params.bulan.toString());
    searchParams.append('tahun', params.tahun.toString());
    if (params.periode) searchParams.append('periode', params.periode);

    return fetchAPI<{
      data: any[];
      totalHari: number;
      karyawan: { id: string; nama: string; nip: string; jabatan: string };
      bulan?: number;
      tahun: number;
      periode?: 'bulanan' | 'tahunan';
    }>(`/admin/reports/detail/${params.employeeId}?${searchParams.toString()}`);
  },

  /** Get all active employees (for dropdowns) */
  getEmployees: async () => {
    return fetchAPI<{
      data: any[];
    }>('/admin/reports/detail');
  },
};

/**
 * Routine Holiday API helpers (for admin)
 */
export const routineHolidayApi = {
  /** Get routine holiday configuration */
  getConfig: async () => {
    return fetchAPI<{ data: any }>(`/admin/routine-holidays`);
  },

  /** Update routine holiday configuration */
  updateConfig: async (data: { days: string[] }) => {
    return fetchAPI<{ message: string; data: any }>(`/admin/routine-holidays`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },
};
