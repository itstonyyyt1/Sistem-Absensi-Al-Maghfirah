"use client";

import * as React from "react";
import {
  Filter,
  CalendarCheck,
  Clock,
  CalendarDays,
  Cross,
  Umbrella,
  XCircle,
  Briefcase,
  Info,
  Search,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  MapPin,
  Navigation,
  User,
  Check,
  FileText,
  X,
  ExternalLink,
  AlertTriangle,
} from "lucide-react";
import {
  Card,
  CardBody,
  CardHeader,
  KpiCard,
  StatusBadge,
  InfoRow,
  BlueButton,
} from "../shared/ui";
import { SelectInput, Dash } from "../shared/form";
import { gpsApi } from "../shared/api";
import {
  cn,
  formatDateWithDay,
  formatTimeInJakarta,
  getDayNameInIndonesian,
  getDayIndexInJakarta,
  getFirstDayOfMonth,
  getFirstDayOfNextMonth,
  getCurrentDateInJakarta,
} from "@/lib/utils";

// Import Leave Request types from validation file
import type { LeaveRequestListItem, LeaveRequestResponse } from "@/validations/leave.validation";
import type { StatusType } from "../shared/ui";

// Types
type AttendanceStatus = 'hadir' | 'terlambat' | 'izin' | 'sakit' | 'cuti' | 'tidak-hadir' | 'lembur' | 'libur' | 'libur-rutin' | 'perjalanan-dinas';

interface AttendanceRecord {
  id: string;
  tanggal: string;
  jamMasuk: string | null;
  jamPulang: string | null;
  jamMasukLembur: string | null;
  jamPulangLembur: string | null;
  status: AttendanceStatus;
  keterangan?: string;
  dikoreksi?: boolean;
  gps_locations?: {
    id: string;
    nama: string;
    radius?: number;
  } | null | [];
}

interface ActiveGpsLocation {
  id: string;
  nama: string;
  radius?: number;
}

interface AttendanceHistoryResponse {
  data: AttendanceRecord[];
  total: number;
  page: number;
  totalPages: number;
  limit?: number;
}

interface SummaryStats {
  total: number;
  hadir: number;
  terlambat: number;
  izin: number;
  sakit: number;
  cuti: number;
  tidakHadir: number;
  lembur: number;
  libur: number;
  perjalananDinas: number;
}

interface WorkSchedule {
  id: string;
  namaJadwal: string;
  jamMasuk: string;
  jamPulang: string;
  hariKerja: string;
}

// Indonesian day names indexed by weekday (0 = Minggu ... 6 = Sabtu)
const DAY_NAMES_ID = [
  "Minggu",
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
];

/**
 * Parse the free-text `hariKerja` field into the set of weekday indices that
 * are working days.
 *
 * Two formats occur in the data:
 *  - range shorthand (default seed / API fallback): "Senin - Jumat"
 *  - expanded list (built by the admin form's `activeDays.join(" - ")`):
 *    "Senin - Selasa - Rabu - Kamis - Jumat"
 *
 * A string naming exactly two days is treated as a contiguous range from the
 * earlier to the later weekday in Monday-first order. Strings naming one or
 * many days are treated as a literal list. Returns null if no day name is
 * found (fall back to "Libur" in that case).
 */
function parseWorkDays(hariKerja?: string | null): Set<number> | null {
  if (!hariKerja || !hariKerja.trim()) return null;
  const found: number[] = [];
  for (let i = 0; i < DAY_NAMES_ID.length; i++) {
    if (hariKerja.includes(DAY_NAMES_ID[i])) found.push(i);
  }
  if (found.length === 0) return null;
  // Monday-first position: Senin=0 ... Minggu=6 (Sunday is always the max
  // endpoint, so a two-day range never wraps).
  const toPos = (i: number) => (i + 6) % 7;
  if (found.length === 2) {
    const lo = Math.min(toPos(found[0]), toPos(found[1]));
    const hi = Math.max(toPos(found[0]), toPos(found[1]));
    const set = new Set<number>();
    for (let p = lo; p <= hi; p++) set.add((p + 1) % 7);
    return set;
  }
  return new Set(found);
}

// Helper function to get work schedule display
function getWorkScheduleDisplay(date: Date, schedule?: WorkSchedule): string {
  if (!schedule) return "--:--";

  // Use the Jakarta weekday: attendance.tanggal is stored as 17:00 UTC
  // (= 00:00 WIB of the day), so a browser in a non-WIB zone would shift the
  // day via local getDay().
  const dayIndex = getDayIndexInJakarta(date);
  if (dayIndex === -1) return "Libur";

  const workDays = parseWorkDays(schedule.hariKerja);
  if (!workDays || !workDays.has(dayIndex)) {
    return "Libur";
  }
  return `${schedule.jamMasuk} - ${schedule.jamPulang}`;
}

export function RiwayatKehadiran() {
  const [data, setData] = React.useState<AttendanceHistoryResponse | null>(null);
  const [summaryStats, setSummaryStats] = React.useState<SummaryStats | null>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [filters, setFilters] = React.useState({
    bulan: new Date().getMonth() + 1,
    tahun: new Date().getFullYear(),
    status: '',
    startDate: getCurrentDateInJakarta(),
    endDate: getCurrentDateInJakarta(),
  });
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [workSchedule, setWorkSchedule] = React.useState<WorkSchedule | null>(null);
  const [registeredLocations, setRegisteredLocations] = React.useState<ActiveGpsLocation[]>([]);
  const [isLocationLoading, setIsLocationLoading] = React.useState(true);
  const [locationError, setLocationError] = React.useState<string | null>(null);

  // Ambil daftar lokasi GPS terdaftar/aktif — sama dengan panel
  // "Informasi Hari Ini" di Dashboard Karyawan.
  React.useEffect(() => {
    const fetchRegistered = async () => {
      setIsLocationLoading(true);
      setLocationError(null);
      try {
        const data = await gpsApi.getActive();
        setRegisteredLocations(data.data || []);
      } catch (e: any) {
        setLocationError(e.message || 'Gagal memuat lokasi terdaftar');
        setRegisteredLocations([]);
      } finally {
        setIsLocationLoading(false);
      }
    };
    fetchRegistered();
  }, []);

  // Generate month/year options
  const currentYear = new Date().getFullYear();
  const monthOptions = Array.from({ length: 12 }, (_, i) => ({
    value: (i + 1).toString().padStart(2, '0'),
    label: new Date(currentYear, i, 1).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })
  }));

  const yearOptions = Array.from({ length: 24 }, (_, i) => {
    const year = currentYear - 10 + i;
    return { value: year.toString(), label: year.toString() };
  });

  // Fetch data
  const fetchData = React.useCallback(async () => {
    setIsLoading(true);
    setError(null);
    
    try {
      // Calculate date range from month/year filter
      const bulanNum = parseInt(filters.bulan.toString(), 10);
      const tahunNum = parseInt(filters.tahun.toString(), 10);
      
      const startDate = filters.startDate || getFirstDayOfMonth(tahunNum, bulanNum);
      const endDate = filters.endDate || getFirstDayOfNextMonth(tahunNum, bulanNum);
      
      // Fetch attendance history
      const params = new URLSearchParams();
      params.append('startDate', startDate);
      params.append('endDate', endDate);
      if (filters.status) params.append('status', filters.status);
      params.append('page', '1');
      params.append('limit', '50');
      
      const response = await fetch(`/api/attendance/history?${params.toString()}`);
      if (!response.ok) {
        throw new Error('Gagal mengambil data riwayat');
      }
      const attendanceData: AttendanceHistoryResponse = await response.json();
      setData(attendanceData);
      
      // Fetch summary stats
      const summaryResponse = await fetch(`/api/attendance/summary?bulan=${bulanNum}&tahun=${tahunNum}`);
      if (summaryResponse.ok) {
        const statsData: SummaryStats = await summaryResponse.json();
        setSummaryStats(statsData);
      }
      
      // Fetch work schedule
      const scheduleResponse = await fetch(`/api/me/schedule`);
      if (scheduleResponse.ok) {
        const scheduleData = await scheduleResponse.json() as WorkSchedule;
        setWorkSchedule(scheduleData);
      }

    } catch (e: any) {
      setError(e.message || 'Terjadi kesalahan');
    } finally {
      setIsLoading(false);
    }
  }, [filters]);

  // Fetch on mount and when filters change
  React.useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Reset filters
  const handleResetFilters = () => {
    setFilters({
      bulan: new Date().getMonth() + 1,
      tahun: new Date().getFullYear(),
      status: '',
      startDate: getCurrentDateInJakarta(),
      endDate: getCurrentDateInJakarta(),
    });
  };

  // Get selected record details
  const selectedRecord = data?.data.find(r => r.id === selectedId);

  // Status list for filter
  const STATUS_OPTIONS = [
    { value: '', label: 'Semua Status' },
    { value: 'hadir', label: 'Hadir' },
    { value: 'terlambat', label: 'Terlambat' },
    { value: 'izin', label: 'Izin' },
    { value: 'sakit', label: 'Sakit' },
    { value: 'cuti', label: 'Cuti' },
    { value: 'tidak-hadir', label: 'Tidak Hadir' },
    { value: 'lembur', label: 'Lembur' },
    { value: 'libur', label: 'Libur' },
    { value: 'libur-rutin', label: 'Libur Rutin' },
    { value: 'perjalanan-dinas', label: 'Perjalanan Dinas' },
  ];

  // Calculate pagination range
  const getPaginationRange = () => {
    if (!data) return { start: 0, end: 0 };
    const start = (data.page - 1) * 10 + 1;
    const end = Math.min(data.page * 10, data.total);
    return { start, end };
  };

  const paginationRange = getPaginationRange();

  // Calculate summary stats (hadir includes terlambat since late arrivals are still present)
  const hadirCount = (summaryStats?.hadir ?? 0) + (summaryStats?.terlambat ?? 0);

  return (
    <div className="space-y-6">
      {/* Filter card */}
      <Card>
        <CardHeader title="Filter Data" icon={Filter} iconColor="blue" />
        <CardBody>
          <div className="flex flex-wrap gap-3 items-center">
            {/* Rentang Tanggal */}
            <input
              type="date"
              value={filters.startDate}
              onChange={(e) => setFilters(f => ({ ...f, startDate: e.target.value }))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            <span className="text-slate-400">s/d</span>
            <input
              type="date"
              value={filters.endDate}
              onChange={(e) => setFilters(f => ({ ...f, endDate: e.target.value }))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            {/* Bulan */}
            <SelectInput
              value={filters.bulan.toString().padStart(2, '0')}
              onChange={(v) => setFilters(f => ({ ...f, bulan: parseInt(v), startDate: '', endDate: '' }))}
              options={monthOptions}
              className="w-32"
            />
            {/* Tahun */}
            <SelectInput
              value={filters.tahun.toString()}
              onChange={(v) => setFilters(f => ({ ...f, tahun: parseInt(v), startDate: '', endDate: '' }))}
              options={yearOptions}
              className="w-24"
            />
            {/* Status */}
            <SelectInput
              value={filters.status}
              onChange={(v) => setFilters(f => ({ ...f, status: v }))}
              options={STATUS_OPTIONS}
              placeholder="Semua Status"
            />
          </div>
          {/* Action Buttons */}
          <div className="flex gap-2 mt-3">
            <BlueButton icon={Search} onClick={fetchData} disabled={isLoading}>
              Tampilkan
            </BlueButton>
            <BlueButton variant="outline" icon={RefreshCw} onClick={handleResetFilters} disabled={isLoading}>
              Reset
            </BlueButton>
          </div>
        </CardBody>
      </Card>

      {/* Summary stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        <KpiCard label="Hadir" value={hadirCount} unit="Hari" icon={CalendarCheck} tone="green" />
        <KpiCard label="Terlambat" value={summaryStats?.terlambat ?? 0} unit="Hari" icon={Clock} tone="amber" />
        <KpiCard label="Izin" value={summaryStats?.izin ?? 0} unit="Hari" icon={CalendarDays} tone="blue" />
        <KpiCard label="Sakit" value={summaryStats?.sakit ?? 0} unit="Hari" icon={Cross} tone="blue" />
        <KpiCard label="Cuti" value={summaryStats?.cuti ?? 0} unit="Hari" icon={Umbrella} tone="teal" />
        <KpiCard label="Tidak Hadir" value={summaryStats?.tidakHadir ?? 0} unit="Hari" icon={XCircle} tone="red" />
        <KpiCard label="Lembur" value={summaryStats?.lembur ?? 0} unit="Hari" icon={Briefcase} tone="blue" />
        <KpiCard label="Perjalanan Dinas" value={summaryStats?.perjalananDinas ?? 0} unit="Hari" icon={MapPin} tone="violet" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Table - wider */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="Detail Riwayat Kehadiran"
            icon={CalendarCheck}
            iconColor="blue"
            action={
              <span className="text-xs text-slate-500">
                Menampilkan <b className="text-slate-700">{paginationRange.start}</b> - <b className="text-slate-700">{paginationRange.end}</b> dari{" "}
                <b className="text-slate-700">{data?.total ?? 0} data</b>
              </span>
            }
          />
          <CardBody className="p-0">
            {isLoading ? (
              <div className="p-4 text-center">Memuat data...</div>
            ) : error ? (
              <div className="p-4 text-center text-rose-600">{error}</div>
            ) : data?.data.length === 0 ? (
              <div className="p-4 text-center text-slate-500">Tidak ada data absensi</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-blue-600 text-left text-xs font-bold uppercase tracking-wider text-white">
                      <th className="px-4 py-2.5">No</th>
                      <th className="px-4 py-2.5">Tanggal</th>
                      <th className="px-4 py-2.5">Hari</th>
                      <th className="px-4 py-2.5">Jadwal Kerja</th>
                      <th className="px-4 py-2.5">Jam Masuk</th>
                      <th className="px-4 py-2.5">Jam Pulang</th>
                      <th className="px-4 py-2.5">Masuk Lembur</th>
                      <th className="px-4 py-2.5">Pulang Lembur</th>
                      <th className="px-4 py-2.5 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data?.data.map((r, i) => {
                      const recordDate = new Date(r.tanggal);
                      const scheduleDisplay = workSchedule ? getWorkScheduleDisplay(recordDate, workSchedule) : "--:--";
                      
                      return (
                        <tr
                          key={r.id}
                          onClick={() => setSelectedId(r.id)}
                          className={cn(
                            "cursor-pointer transition-colors",
                            selectedId === r.id
                              ? "bg-blue-50"
                              : "hover:bg-slate-50",
                          )}
                        >
                          <td className="px-4 py-3 font-medium text-slate-500">{paginationRange.start + i}</td>
                          <td className="px-4 py-3 font-bold text-slate-900">
                            {formatDateWithDay(r.tanggal)}
                            {r.dikoreksi && (
                              <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">
                                Dikoreksi
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-slate-600">
                            {getDayNameInIndonesian(r.tanggal)}
                          </td>
                          <td className="px-4 py-3 text-slate-600 text-xs">
                            {r.status === 'libur' ? 'Libur' : scheduleDisplay}
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-700">
                            {r.jamMasuk ? formatTimeInJakarta(r.jamMasuk) : <Dash />}
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-700">
                            {r.jamPulang ? formatTimeInJakarta(r.jamPulang) : <Dash />}
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-700">
                            {r.jamMasukLembur ? formatTimeInJakarta(r.jamMasukLembur) : <Dash />}
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-700">
                            {r.jamPulangLembur ? formatTimeInJakarta(r.jamPulangLembur) : <Dash />}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <StatusBadge status={r.status} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {/* Pagination */}
            {data && data.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3">
                <span className="text-xs text-slate-500">
                  Menampilkan <b className="text-slate-700">{data.page}</b> halaman dari{" "}
                  <b className="text-slate-700">{data.totalPages} halaman</b>
                </span>
                <div className="flex items-center gap-1.5">
                  <button 
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                    onClick={() => {}}
                    disabled
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  {Array.from({ length: Math.min(3, data.totalPages) }, (_, i) => i + 1).map((page) => (
                    <button
                      key={page}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-sm font-bold text-slate-600 hover:bg-slate-50"
                    >
                      {page}
                    </button>
                  ))}
                  <button 
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                    onClick={() => {}}
                    disabled
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </CardBody>
        </Card>

        {/* Detail card */}
        <Card className="lg:col-span-1">
          <CardHeader title="Detail Kehadiran" icon={Info} iconColor="blue" />
          <CardBody className="divide-y divide-slate-100">
            {selectedRecord ? (
              <>
                <InfoRow 
                  label="Tanggal" 
                  value={formatDateWithDay(selectedRecord.tanggal)} 
                  icon={CalendarDays} 
                />
                <InfoRow 
                  label="Hari" 
                  value={getDayNameInIndonesian(selectedRecord.tanggal)} 
                  icon={CalendarCheck} 
                />
                <div className="py-2.5">
                  <div className="mb-1.5 text-sm font-semibold text-slate-600">Status</div>
                  <StatusBadge status={selectedRecord.status} />
                </div>
                {workSchedule && (
                  <InfoRow
                    label="Jadwal Kerja"
                    value={getWorkScheduleDisplay(new Date(selectedRecord.tanggal), workSchedule)}
                    icon={Clock}
                  />
                )}
                <InfoRow
                  label="Jam Masuk"
                  value={selectedRecord.jamMasuk ? formatTimeInJakarta(selectedRecord.jamMasuk) : <Dash />}
                  icon={Clock}
                />
                <InfoRow
                  label="Jam Pulang"
                  value={selectedRecord.jamPulang ? formatTimeInJakarta(selectedRecord.jamPulang) : <Dash />}
                  icon={Clock}
                />
                <InfoRow
                  label="Jam Masuk Lembur"
                  value={selectedRecord.jamMasukLembur ? formatTimeInJakarta(selectedRecord.jamMasukLembur) : <Dash />}
                  icon={Clock}
                />
                <InfoRow
                  label="Jam Pulang Lembur"
                  value={selectedRecord.jamPulangLembur ? formatTimeInJakarta(selectedRecord.jamPulangLembur) : <Dash />}
                  icon={Clock}
                />
                {/* Lokasi absensi: sama dengan panel "Informasi Hari Ini"
                    di Dashboard Karyawan — tampilkan titik lokasi terdaftar
                    saat ini dari halaman Daftar Lokasi GPS. */}
                {(() => {
                  // Loading state
                  if (isLocationLoading) {
                    return <div className="py-2 text-center text-slate-400 text-sm">Memuat lokasi aktif...</div>;
                  }

                  // Error state
                  if (locationError) {
                    return (
                      <div className="py-2">
                        <InfoRow
                          label="Lokasi Absensi"
                          value={
                            <span className="text-rose-600">{locationError}</span>
                          }
                          icon={MapPin}
                        />
                      </div>
                    );
                  }

                  // Type guard for valid GPS location
                  const isValidGpsLocation = (loc: any): loc is { nama: string; radius?: number } =>
                    loc && typeof loc === 'object' && !Array.isArray(loc) && typeof loc.nama === 'string';

                  // Record has valid GPS stored
                  if (isValidGpsLocation(selectedRecord.gps_locations)) {
                    return (
                      <>
                        <InfoRow
                          label="Lokasi Absensi"
                          value={selectedRecord.gps_locations.nama}
                          icon={MapPin}
                        />
                        <InfoRow
                          label="Radius Lokasi"
                          value={
                            typeof selectedRecord.gps_locations.radius === "number"
                              ? `${selectedRecord.gps_locations.radius} meter`
                              : "—"
                          }
                          icon={Navigation}
                        />
                      </>
                    );
                  }

                  // Record exists but has no valid GPS stored (null/undefined or empty array)
                  if (selectedRecord) {
                    return (
                      <>
                        {/* Show "Lokasi tidak tercatat" for the record's own GPS */}
                        <InfoRow
                          label="Lokasi Absensi"
                          value="Tidak tercatat"
                          icon={MapPin}
                        />
                        {/* Show registered locations if available */}
                        {registeredLocations.length > 0 ? (
                          <div className="mt-2">
                            <div className="text-xs font-semibold text-slate-600 mb-1">Lokasi Terdaftar</div>
                            <div className="text-sm text-slate-700">
                              {registeredLocations.map((l) => l.nama).join(", ")}
                            </div>
                            <InfoRow
                              label="Radius Lokasi"
                              value={
                                registeredLocations.length === 1 &&
                                typeof registeredLocations[0].radius === "number"
                                  ? `${registeredLocations[0].radius} meter`
                                  : "—"
                              }
                              icon={Navigation}
                            />
                          </div>
                        ) : (
                          <InfoRow
                            label="Lokasi Terdaftar"
                            value="Belum ada lokasi aktif"
                            icon={MapPin}
                          />
                        )}
                      </>
                    );
                  }

                  // No registered locations
                  if (registeredLocations.length === 0 && !isLocationLoading) {
                    return (
                      <InfoRow
                        label="Lokasi Absensi"
                        value="Belum ada lokasi aktif"
                        icon={MapPin}
                      />
                    );
                  }

                  // Fallback (shouldn't reach here, but safety net)
                  return (
                    <InfoRow
                      label="Lokasi Absensi"
                      value="Belum ada lokasi aktif"
                      icon={MapPin}
                    />
                  );
                })()}
                {selectedRecord.keterangan && (
                  <div className="py-2.5">
                    <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-600">
                      <Info className="h-4 w-4 text-slate-400" />
                      Keterangan
                    </div>
                    <p className="text-sm font-medium text-slate-700">
                      {selectedRecord.keterangan}
                    </p>
                  </div>
                )}
              </>
            ) : (
              <div className="py-8 text-center text-slate-500">
                Pilih baris untuk melihat detail
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

export function RiwayatPengajuan() {
  const [data, setData] = React.useState<LeaveRequestResponse | null>(null);
  const [filters, setFilters] = React.useState({
    jenis: '',
    status: '',
    page: 1,
    limit: 10,
  });
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);

  const selectedRequest = React.useMemo(
    () => data?.data.find(r => r.id === selectedId) ?? null,
    [data, selectedId]
  );

  // Fetch data
  const fetchData = React.useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams();
      if (filters.jenis) params.append('jenis', filters.jenis);
      if (filters.status) params.append('status', filters.status);
      params.append('page', filters.page.toString());
      params.append('limit', filters.limit.toString());

      const response = await fetch(`/api/leave-requests?${params.toString()}`, {
        credentials: 'include',
      });
      if (!response.ok) {
        const errorBody = (await response.json().catch(() => ({ error: 'Gagal mengambil data' }))) as { error?: string };
        throw new Error(errorBody.error || 'Gagal mengambil data pengajuan');
      }
      const result = await response.json() as LeaveRequestResponse;
      setData(result);
    } catch (e: any) {
      setError(e.message || 'Terjadi kesalahan');
      setData(null);
    } finally {
      setIsLoading(false);
    }
  }, [filters]);

  // Fetch on mount and when filters change
  React.useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Calculate statistics from data
  const stats = React.useMemo(() => {
    if (!data?.data) {
      return { total: 0, pending: 0, approved: 0, rejected: 0, dibatalkan: 0 };
    }
    const total = data.total;
    const pending = data.data.filter(r => r.status === 'pending').length;
    const approved = data.data.filter(r => r.status === 'approved' || r.status === 'disetujui').length;
    const rejected = data.data.filter(r => r.status === 'rejected' || r.status === 'ditolak').length;
    const dibatalkan = data.data.filter(r => r.status === 'dibatalkan').length;
    return { total, pending, approved, rejected, dibatalkan };
  }, [data]);

  // Get status label for filter - matches StatusBadge mapping
  const STATUS_OPTIONS = [
    { value: '', label: 'Semua Status' },
    { value: 'pending', label: 'Menunggu' },
    { value: 'approved', label: 'Disetujui' },
    { value: 'rejected', label: 'Ditolak' },
    { value: 'dibatalkan', label: 'Dibatalkan' },
  ];

  // Calculate pagination range
  const getPaginationRange = () => {
    if (!data) return { start: 0, end: 0 };
    const start = (data.page - 1) * 10 + 1;
    const end = Math.min(data.page * 10, data.total);
    return { start, end };
  };

  const paginationRange = getPaginationRange();

  // Helper to format period
  const formatPeriod = (request: LeaveRequestListItem): string => {
    const tanggalMulai = new Date(request.tanggalMulai);
    const tanggalSelesai = new Date(request.tanggalSelesai);
    const format = (d: Date) => d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
    const isMultiDay = tanggalMulai.getTime() !== tanggalSelesai.getTime();
    return isMultiDay ? `${format(tanggalMulai)} - ${format(tanggalSelesai)}` : format(tanggalMulai);
  };

  // Helper to format tanggal pengajuan
  const formatTanggalPengajuan = (date: Date): string => {
    return new Date(date).toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  };

  return (
    <div className="space-y-6">
      {/* Summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <KpiCard label="Total Pengajuan" value={stats.total} icon={CalendarDays} tone="blue" />
        <KpiCard label="Menunggu" value={stats.pending} icon={Clock} tone="amber" />
        <KpiCard label="Disetujui" value={stats.approved} icon={CalendarCheck} tone="green" />
        <KpiCard label="Ditolak" value={stats.rejected} icon={XCircle} tone="red" />
        <KpiCard label="Dibatalkan" value={stats.dibatalkan} icon={AlertTriangle} tone="amber" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Table - wider */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="Daftar Pengajuan"
            icon={Filter}
            iconColor="blue"
            action={
              <div className="flex items-center gap-2">
                <SelectInput
                  className="w-40"
                  value={filters.jenis}
                  onChange={(v) => setFilters(f => ({ ...f, jenis: v, page: 1 }))}
                  placeholder="Semua Jenis"
                  options={[{ value: "", label: "Semua Jenis" }, { value: "izin", label: "Izin" }, { value: "sakit", label: "Sakit" }, { value: "cuti", label: "Cuti" }, { value: "perjalanan-dinas", label: "Perjalanan Dinas" }]}
                />
                <SelectInput
                  className="w-40"
                  value={filters.status}
                  onChange={(v) => setFilters(f => ({ ...f, status: v, page: 1 }))}
                  placeholder="Semua Status"
                  options={STATUS_OPTIONS}
                />
              </div>
            }
          />
          <CardBody className="p-0">
            {/* Loading, Error, Empty states */}
            {isLoading ? (
              <div className="p-4 text-center">Memuat data...</div>
            ) : error ? (
              <div className="p-4 text-center text-rose-600">{error}</div>
            ) : data?.data.length === 0 ? (
              <div className="p-4 text-center text-slate-500">Tidak ada data pengajuan</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-blue-600 text-left text-xs font-bold uppercase tracking-wider text-white">
                      <th className="px-4 py-2.5">No</th>
                      <th className="px-4 py-2.5">Jenis</th>
                      <th className="px-4 py-2.5">Periode</th>
                      <th className="px-4 py-2.5">Durasi</th>
                      <th className="px-4 py-2.5">Lampiran</th>
                      <th className="px-4 py-2.5">Tanggal Pengajuan</th>
                      <th className="px-4 py-2.5 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data?.data.map((request, i) => (
                      <tr
                        key={request.id}
                        onClick={() => setSelectedId(request.id)}
                        className={cn(
                          "cursor-pointer transition-colors",
                          selectedId === request.id
                            ? "bg-blue-50"
                            : "hover:bg-slate-50",
                        )}
                      >
                        <td className="px-4 py-3 font-medium text-slate-500">
                          {paginationRange.start + i}
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center gap-1.5 font-bold capitalize text-slate-900">
                            <span
                              className={cn(
                                "flex h-6 w-6 items-center justify-center rounded-lg",
                                request.jenis === "izin"
                                  ? "bg-amber-100 text-amber-700"
                                  : request.jenis === "sakit"
                                  ? "bg-sky-100 text-sky-700"
                                  : request.jenis === "perjalanan-dinas"
                                  ? "bg-violet-100 text-violet-700"
                                  : "bg-teal-100 text-teal-700",
                              )}
                            >
                              {request.jenis === "izin" ? (
                                <CalendarDays className="h-3.5 w-3.5" />
                              ) : request.jenis === "sakit" ? (
                                <Cross className="h-3.5 w-3.5" />
                              ) : request.jenis === "perjalanan-dinas" ? (
                                <MapPin className="h-3.5 w-3.5" />
                              ) : (
                                <Umbrella className="h-3.5 w-3.5" />
                              )}
                            </span>
                            {request.jenis === "perjalanan-dinas"
                              ? "Perjalanan Dinas"
                              : request.jenis}
                            {request.jenis === "perjalanan-dinas" && request.tujuan ? (
                              <span className="font-medium text-slate-500"> Menuju {request.tujuan}</span>
                            ) : null}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-700">
                          {formatPeriod(request)}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {request.durasiHari} hari
                        </td>
                        <td className="px-4 py-3">
                          {(() => {
                            if (!request.lampiranUrl) {
                              return request.jenis === "sakit" ? (
                                <span className="text-xs text-slate-400">Wajib lampirkan</span>
                              ) : (
                                <span className="text-slate-400">-</span>
                              );
                            }
                            const isLegacyBlob = request.lampiranUrl.startsWith('blob:');
                            if (isLegacyBlob) {
                              return <span className="text-xs text-slate-400 italic">Lampiran tidak tersedia (data lama)</span>;
                            }
                            return (
                              <a
                                href={request.lampiranUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-1.5 text-blue-600 hover:underline"
                              >
                                <FileText className="h-4 w-4" />
                                <span className="text-xs">Lihat</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            );
                          })()}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {formatTanggalPengajuan(request.createdAt)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <StatusBadge status={request.status as StatusType} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {/* Pagination */}
            {data && data.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3">
                <span className="text-xs text-slate-500">
                  Menampilkan <b className="text-slate-700">{paginationRange.start}</b> - <b className="text-slate-700">{paginationRange.end}</b> dari{" "}
                  <b className="text-slate-700">{data.total}</b> data
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                    onClick={() => setFilters(f => ({ ...f, page: f.page - 1 }))}
                    disabled={filters.page === 1}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  {Array.from({ length: Math.min(3, data.totalPages) }, (_, i) => i + 1).map((page) => (
                    <button
                      key={page}
                      className={cn(
                        "flex h-8 w-8 items-center justify-center rounded-lg border text-sm font-bold",
                        filters.page === page
                          ? "bg-blue-600 text-white border-blue-600"
                          : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50",
                      )}
                      onClick={() => setFilters(f => ({ ...f, page }))}
                    >
                      {page}
                    </button>
                  ))}
                  <button
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                    onClick={() => setFilters(f => ({ ...f, page: f.page + 1 }))}
                    disabled={filters.page === data.totalPages}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </CardBody>
        </Card>

        {/* Detail card */}
        <Card className="lg:col-span-1">
          <CardHeader title="Detail Pengajuan" icon={Info} iconColor="blue" />
          <CardBody className="divide-y divide-slate-100">
            {selectedRequest ? (
              <>
                <InfoRow
                  label="Jenis"
                  value={
                    <>
                      {selectedRequest.jenis === "perjalanan-dinas"
                        ? "Perjalanan Dinas"
                        : selectedRequest.jenis}
                      {selectedRequest.jenis === "perjalanan-dinas" && selectedRequest.tujuan && (
                        <span className="ml-2 font-medium text-slate-500">Menuju {selectedRequest.tujuan}</span>
                      )}
                    </>
                  }
                  icon={
                    selectedRequest.jenis === "izin"
                      ? CalendarDays
                      : selectedRequest.jenis === "sakit"
                      ? Cross
                      : selectedRequest.jenis === "perjalanan-dinas"
                      ? MapPin
                      : Umbrella
                  }
                />
                <InfoRow label="Periode" value={formatPeriod(selectedRequest)} icon={CalendarDays} />
                <InfoRow label="Durasi" value={`${selectedRequest.durasiHari} hari`} icon={Clock} />
                <InfoRow
                  label="Lampiran"
                  value={
                    (() => {
                      if (!selectedRequest.lampiranUrl) {
                        return selectedRequest.jenis === "sakit" ? (
                          <span className="text-slate-400">Wajib lampirkan</span>
                        ) : (
                          <Dash />
                        );
                      }
                      const isLegacyBlob = selectedRequest.lampiranUrl.startsWith('blob:');
                      if (isLegacyBlob) {
                        return <span className="text-sm text-slate-400 italic">Lampiran tidak tersedia (data lama)</span>;
                      }
                      const label = selectedRequest.jenis === "sakit" ? "Surat Dokter" : "Dokumen Perjalanan Dinas";
                      return (
                        <a
                          href={selectedRequest.lampiranUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1.5 text-blue-600 hover:underline"
                        >
                          <FileText className="h-4 w-4" />
                          <span className="text-sm">Lihat {label}</span>
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      );
                    })()
                  }
                  icon={FileText}
                />
                <InfoRow label="Tanggal Pengajuan" value={formatTanggalPengajuan(selectedRequest.createdAt)} icon={CalendarCheck} />
                <InfoRow label="Alasan" value={selectedRequest.alasan} icon={Info} />
                <div className="py-2.5">
                  <div className="mb-1.5 text-sm font-semibold text-slate-600">Status</div>
                  <StatusBadge status={selectedRequest.status as StatusType} />
                </div>
                {(() => {
                  // Single unified admin note block (mirrors AdminScreens1 logic):
                  // - For dibatalkan: show cancellation reason and date from alasanPembatalan and dibatalkanPada
                  // - For rejected/ditolak: show rejection reason from alasanPenolakan (travel) or catatanAdmin (leave)
                  // - For approved/disetujui: show catatanAdmin ("Disetujui" or custom note)
                  // - For pending/other: don't show
                  if (selectedRequest.status === "dibatalkan") {
                    const reason = selectedRequest.alasanPembatalan || "";
                    const cancelledAt = selectedRequest.dibatalkanPada;
                    return (
                      <div className="py-2.5">
                        <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-600">
                          <AlertTriangle className="h-4 w-4 text-amber-500" />
                          Alasan Pembatalan
                        </div>
                        <p className="text-sm font-medium text-amber-700">{reason || "-"}</p>
                        {cancelledAt && (
                          <p className="text-xs text-slate-500 mt-1">
                            Dibatalkan pada: {new Date(cancelledAt).toLocaleDateString('id-ID', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </p>
                        )}
                      </div>
                    );
                  } else if (selectedRequest.status === "rejected" || selectedRequest.status === "ditolak") {
                    const rawReason = selectedRequest.jenis === "perjalanan-dinas"
                      ? selectedRequest.alasanPenolakan
                      : selectedRequest.catatanAdmin;
                    // Normalisasi data lama: baris cuti/izin yang ditolak sebelum perbaikan
                    // menyimpan alasannya di catatanAdmin dengan prefix "Penolakan: " —
                    // buang prefix-nya karena heading di atas sudah "Alasan Penolakan".
                    const reason = (rawReason || "").replace(/^Penolakan:\s*/i, "");
                    if (reason) {
                      return (
                        <div className="py-2.5">
                          <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-600">
                            <XCircle className="h-4 w-4 text-rose-500" />
                            Alasan Penolakan
                          </div>
                          <p className="text-sm font-medium text-rose-700">{reason}</p>
                        </div>
                      );
                    }
                  } else if (selectedRequest.status === "approved" || selectedRequest.status === "disetujui") {
                    if (selectedRequest.catatanAdmin) {
                      return (
                        <div className="py-2.5">
                          <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-600">
                            <Info className="h-4 w-4 text-blue-500" />
                            Catatan Admin
                          </div>
                          <p className="text-sm font-medium text-slate-700">{selectedRequest.catatanAdmin}</p>
                        </div>
                      );
                    }
                  }
                  return null;
                })()}
              </>
            ) : (
              <div className="py-8 text-center text-slate-500">
                Pilih pengajuan untuk melihat detail
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
