"use client";

import * as React from "react";
import {
  CheckCircle2,
  Clock,
  CalendarDays,
  Cross,
  Umbrella,
  XCircle,
  MapPin,
  CalendarCheck,
  Briefcase,
  Navigation,
  LogIn,
  LogOut,
  FileText,
  ClipboardList,
  History,
} from "lucide-react";
import {
  Card,
  CardBody,
  CardHeader,
  KpiCard,
  StatusBadge,
  PrimaryButton,
  InfoRow,
} from "../shared/ui";
import { Dash } from "../shared/form";
import { attendanceApi, gpsApi, leaveRequestApi, meApi } from "../shared/api";
import { formatTimeInJakarta, normalizeScheduleTime, getCurrentDateInJakarta } from "@/lib/utils";
import type { ScreenId } from "../navigation";
import type { StatusType } from "../shared/ui";

interface AttendanceRecord {
  id: string;
  tanggal: string;
  jamMasuk: string;
  jamPulang: string;
  jamMasukLembur?: string;
  jamPulangLembur?: string;
  status: StatusType;
  keterangan?: string;
  latMasuk?: number;
  longMasuk?: number;
  gps_locations?: {
    id: string;
    nama: string;
    radius?: number;
  } | null;
}

interface PengajuanRow {
  id: string;
  jenis: "izin" | "sakit" | "cuti";
  periode: string;
  tanggalPengajuan: string;
  status: "pending" | "approved" | "rejected";
}

export function DashboardKaryawan({
  onNavigate,
}: {
  onNavigate: (s: ScreenId) => void;
}) {
  const [todayAttendance, setTodayAttendance] = React.useState<{
    data?: AttendanceRecord | null;
    isLoading: boolean;
    error: string | null;
  }>({ isLoading: true, error: null });

  const [activeLocations, setActiveLocations] = React.useState<{
    data: any[];
    isLoading: boolean;
  }>({ data: [], isLoading: true });

  const [schedule, setSchedule] = React.useState<{
    data?: {
      id: string;
      namaJadwal: string;
      jamMasuk: string;
      jamPulang: string;
      hariKerja: string;
    } | null;
    isLoading: boolean;
    error: string | null;
  }>({ isLoading: true, error: null });

  const [history, setHistory] = React.useState<{
    data: AttendanceRecord[];
    isLoading: boolean;
    error: string | null;
  }>({ data: [], isLoading: true, error: null });

  // Statistik kehadiran bulan berjalan — diambil dari API yang sama dengan
  // halaman Riwayat Kehadiran (riwayat hanya memuat 10 data terbaru, jadi
  // hitungannya tidak bisa diambil dari situ). Bulan & tahun dihitung dalam
  // zona WIB agar konsisten dengan filter halaman Riwayat; saat bulan
  // berganti, query reset ke bulan baru sehingga angkanya kembali dari 0.
  const [summaryStats, setSummaryStats] = React.useState<{
    hadir: number;
    terlambat: number;
    izin: number;
    sakit: number;
    cuti: number;
    tidakHadir: number;
    lembur: number;
    perjalananDinas: number;
  } | null>(null);

  // Fetch attendance summary for the current WIB month (same endpoint that
  // the Riwayat Kehadiran page uses for its KPI cards)
  React.useEffect(() => {
    const fetchSummary = async () => {
      try {
        const today = getCurrentDateInJakarta(); // YYYY-MM-DD
        const [year, month] = today.split("-").map(Number);
        const data = await attendanceApi.getSummary({ bulan: month, tahun: year });
        setSummaryStats(data);
      } catch (error) {
        setSummaryStats(null);
      }
    };
    fetchSummary();
  }, []);

  // Fetch today's attendance
  React.useEffect(() => {
    const fetchToday = async () => {
      try {
        const data = await attendanceApi.getToday();
        setTodayAttendance({ data: data.data, isLoading: false, error: null });
      } catch (error) {
        setTodayAttendance({ isLoading: false, error: "Gagal mengambil data absensi", data: null });
      }
    };
    fetchToday();
  }, []);

  // Fetch active GPS locations
  React.useEffect(() => {
    const fetchGps = async () => {
      try {
        const data = await gpsApi.getActive();
        setActiveLocations({ data: data.data, isLoading: false });
      } catch (error) {
        setActiveLocations({ data: [], isLoading: false });
      }
    };
    fetchGps();
  }, []);

  // Fetch user's work schedule
  React.useEffect(() => {
    const fetchSchedule = async () => {
      try {
        const data = await meApi.getSchedule();
        setSchedule({ data: data, isLoading: false, error: null });
      } catch (error) {
        setSchedule({ data: null, isLoading: false, error: "Gagal mengambil jadwal kerja" });
      }
    };
    fetchSchedule();
  }, []);

  // Fetch attendance history
  React.useEffect(() => {
    const fetchHistory = async () => {
      try {
        const data = await attendanceApi.getHistory({
          page: 1,
          limit: 10,
        });
        setHistory({ data: data.data, isLoading: false, error: null });
      } catch (error) {
        setHistory({ data: [], isLoading: false, error: "Gagal mengambil riwayat" });
      }
    };
    fetchHistory();
  }, []);

  // Fetch leave requests for "Pengajuan Terakhir" section
  const [leaveRequests, setLeaveRequests] = React.useState<{
    data: any[];
    isLoading: boolean;
    error: string | null;
  }>({ data: [], isLoading: true, error: null });

  React.useEffect(() => {
    const fetchLeaveRequests = async () => {
      try {
        const data = await leaveRequestApi.getMyRequests({
          page: 1,
          limit: 10,
        });
        setLeaveRequests({ data: data.data, isLoading: false, error: null });
      } catch (error) {
        setLeaveRequests({ data: [], isLoading: false, error: "Gagal mengambil pengajuan" });
      }
    };
    fetchLeaveRequests();
  }, []);

  // Fetch holiday and approved leave status for today
  const [holidayToday, setHolidayToday] = React.useState<{
    data: {
      today: string;
      isTodayHoliday: boolean;
      holiday: { id: string; nama: string; jenis: string; keterangan: string | null; namaHari: string } | null;
      approvedLeaves: { id: string; jenis: 'izin' | 'sakit' | 'cuti'; tanggalMulai: string; tanggalSelesai: string }[];
      approvedTravels: { id: string; tujuan: string; tanggalMulai: string; tanggalSelesai: string }[];
    } | null;
    isLoading: boolean;
    error: string | null;
  }>({ data: null, isLoading: true, error: null });

  React.useEffect(() => {
    const fetchHolidayToday = async () => {
      try {
        const data = await meApi.getHolidayToday();
        setHolidayToday({ data: data.data, isLoading: false, error: null });
      } catch (error) {
        setHolidayToday({ data: null, isLoading: false, error: "Gagal memeriksa status hari libur" });
      }
    };
    fetchHolidayToday();
  }, []);

  const formatDate = (dateString?: string) => {
    if (!dateString) return "";
    try {
      const date = new Date(dateString);
      return date.toLocaleDateString("id-ID", {
        weekday: "long",
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
    } catch {
      return dateString;
    }
  };

  // Format period for leave requests - handles date range or single date
  const formatPeriod = (periode?: string) => {
    if (!periode) return "";
    // If periode contains a range (e.g., "2024-01-15 - 2024-01-16")
    if (periode.includes(" - ")) {
      const parts = periode.split(" - ");
      try {
        const start = new Date(parts[0]);
        const end = new Date(parts[1]);
        if (start.toDateString() === end.toDateString()) {
          return start.toLocaleDateString("id-ID", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          });
        }
        return `${start.toLocaleDateString("id-ID", {
          day: "2-digit",
          month: "short",
        })} - ${end.toLocaleDateString("id-ID", {
          day: "2-digit",
          month: "short",
        })}`;
      } catch {
        return periode;
      }
    }
    // Single date
    try {
      const date = new Date(periode);
      return date.toLocaleDateString("id-ID", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
    } catch {
      return periode;
    }
  };

  const formatDateTime = () => {
    const now = new Date();
    return now.toLocaleDateString("id-ID", {
      weekday: "long",
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };

  // Statistik KPI bulan ini (sumber data sama dengan halaman Riwayat Kehadiran).
  // "Hadir" menyertakan terlambat — sama persis seperti rumus di Riwayat.
  const hadirCount =
    (summaryStats?.hadir ?? 0) + (summaryStats?.terlambat ?? 0);

  const checkInRecord = todayAttendance.data;
  const hasCheckedIn = !!checkInRecord?.jamMasuk;
  const hasCheckedOut = !!checkInRecord?.jamPulang;
  const hasLemburCheckedOut = !!checkInRecord?.jamPulangLembur;
  // Sediakan "sudah absen pulang" jika sudah checkout normal atau lembur
  const anyCheckedOut = hasCheckedOut || hasLemburCheckedOut;
  const checkInTime = checkInRecord?.jamMasuk ? (formatTimeInJakarta(checkInRecord.jamMasuk) as string).replace(":", ".") : "--:--";
  const checkOutTime = checkInRecord?.jamPulang ? (formatTimeInJakarta(checkInRecord.jamPulang) as string).replace(":", ".") : "--:--";
  const lemburCheckInTime = checkInRecord?.jamMasukLembur ? (formatTimeInJakarta(checkInRecord.jamMasukLembur) as string).replace(":", ".") : "--:--";
  const lemburCheckOutTime = checkInRecord?.jamPulangLembur ? (formatTimeInJakarta(checkInRecord.jamPulangLembur) as string).replace(":", ".") : "--:--";
  const finalCheckOutTime = hasLemburCheckedOut ? lemburCheckOutTime : checkOutTime;
  const isLemburCheckout = hasLemburCheckedOut && !hasCheckedOut;
  const attendanceStatus = checkInRecord?.status || "hadir";

  // Mode A: informasi lokasi absensi harus jujur.
  // - Jika rekam absensi hari ini menyimpan lokasi, tampilkan lokasi itu.
  // - Jika belum ada rekam, JANGAN menampilkan salah satu lokasi aktif
  //   seolah-olah itu lokasi pengguna; tampilkan daftar lokasi aktif.
  const activeCount = activeLocations.data.length;
  const activeLocationNames = activeLocations.data
    .map((l) => l.nama)
    .filter((n: any): n is string => !!n);

  // Kartu absen (hanya saat sudah ada rekam absensi): gunakan lokasi yang
  // benar-benar tersimpan pada rekam, bukan tebakan dari daftar lokasi aktif.
  const recordLocationLabel =
    checkInRecord?.gps_locations?.nama || "Lokasi tidak tercatat";

  // Panel "Informasi Hari Ini"
  let locationName: string;
  let locationRadius: string;
  if (checkInRecord?.gps_locations?.nama) {
    locationName = checkInRecord.gps_locations.nama;
    locationRadius =
      typeof checkInRecord.gps_locations.radius === "number"
        ? `${checkInRecord.gps_locations.radius} meter`
        : "—";
  } else if (activeLocations.isLoading) {
    locationName = "Memuat lokasi aktif...";
    locationRadius = "—";
  } else if (checkInRecord && !checkInRecord.gps_locations) {
    // Record exists but GPS location is null/broken — display honest info
    locationName = "Lokasi tidak tercatat";
    locationRadius = "—";
  } else if (activeCount === 0) {
    locationName = "Belum ada lokasi aktif";
    locationRadius = "—";
  } else {
    locationName =
      activeCount === 1
        ? activeLocationNames.join(", ")
        : activeLocationNames.join(", ");
    locationRadius = "100 Meter";
  }

  return (
    <div className="space-y-6">
      {/* Notification banner for holiday and approved leave */}
      {!holidayToday.isLoading && holidayToday.error && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800">
          {holidayToday.error}
        </div>
      )}
      {holidayToday.data && holidayToday.data.isTodayHoliday && holidayToday.data.holiday && (
        <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-sm font-medium text-red-800">
          Hari ini Libur {holidayToday.data.holiday.nama} Kamu Tidak Wajib Melakukan Absensi
        </div>
      )}
      {holidayToday.data && !holidayToday.data.isTodayHoliday &&
        holidayToday.data.approvedLeaves &&
        holidayToday.data.approvedLeaves.length > 0 && (
        <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-sm font-medium text-red-800">
          Hari ini Kamu memiliki pengajuan {holidayToday.data.approvedLeaves[0].jenis} yang sudah disetujui Kamu Tidak Wajib Melakukan Absensi
        </div>
      )}
      {holidayToday.data && !holidayToday.data.isTodayHoliday &&
        (!holidayToday.data.approvedLeaves || holidayToday.data.approvedLeaves.length === 0) &&
        holidayToday.data.approvedTravels &&
        holidayToday.data.approvedTravels.length > 0 && (
        <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-sm font-medium text-red-800">
          Hari ini Kamu memiliki pengajuan perjalanan dinas yang sudah disetujui Kamu Tidak Wajib Melakukan Absensi
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        <KpiCard
          label="Hadir"
          value={hadirCount}
          unit="Hari"
          icon={CheckCircle2}
          tone="green"
        />
        <KpiCard
          label="Terlambat"
          value={summaryStats?.terlambat ?? 0}
          unit="Hari"
          icon={Clock}
          tone="amber"
        />
        <KpiCard
          label="Izin"
          value={summaryStats?.izin ?? 0}
          unit="Hari"
          icon={CalendarDays}
          tone="blue"
        />
        <KpiCard
          label="Sakit"
          value={summaryStats?.sakit ?? 0}
          unit="Hari"
          icon={Cross}
          tone="blue"
        />
        <KpiCard
          label="Cuti"
          value={summaryStats?.cuti ?? 0}
          unit="Hari"
          icon={Umbrella}
          tone="teal"
        />
        <KpiCard
          label="Tidak Hadir"
          value={summaryStats?.tidakHadir ?? 0}
          unit="Hari"
          icon={XCircle}
          tone="red"
        />
        <KpiCard
          label="Lembur"
          value={summaryStats?.lembur ?? 0}
          unit="Hari"
          icon={Briefcase}
          tone="blue"
        />
        <KpiCard
          label="Perjalanan Dinas"
          value={summaryStats?.perjalananDinas ?? 0}
          unit="Hari"
          icon={MapPin}
          tone="violet"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        {/* Absensi Hari Ini - wider */}
        <Card className="lg:col-span-3">
          <CardHeader
            title="Absensi Hari Ini"
            subtitle={formatDateTime()}
            icon={CalendarCheck}
            iconColor="green"
            action={
              todayAttendance.isLoading ? (
                <div className="h-5 w-16 animate-pulse rounded bg-slate-300"></div>
              ) : (
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                  {hasCheckedIn
                    ? anyCheckedOut
                      ? "Semua Selesai"
                      : "Hari Kerja"
                    : "Hari Kerja"}
                </span>
              )
            }
          />
          <CardBody>
            {todayAttendance.isLoading ? (
              <div className="px-5 py-8">
                <div className="space-y-3">
                  <div className="h-4 w-full max-w-xs animate-pulse rounded bg-slate-200"></div>
                  <div className="h-10 w-full animate-pulse rounded bg-slate-200"></div>
                  <div className="h-4 w-3/4 animate-pulse rounded bg-slate-200"></div>
                </div>
              </div>
            ) : todayAttendance.error ? (
              <div className="px-5 py-4 text-sm text-slate-500">
                {todayAttendance.error}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {/* Masuk card */}
                {hasCheckedIn ? (
                  <div className="relative rounded-2xl border-2 border-emerald-500 bg-emerald-50 p-4">
                  <div className="absolute right-3 top-3 flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white">
                    <CheckCircle2 className="h-4 w-4" />
                  </div>
                  <div className="flex items-center gap-2 text-emerald-700">
                    <LogIn className="h-5 w-5" />
                    <span className="text-sm font-bold">Masuk</span>
                  </div>
                  <p className="mt-2 text-2xl font-extrabold text-emerald-900">
                    {checkInTime}
                    <span className="text-sm font-bold text-emerald-600"> WIB</span>
                  </p>
                  <p className="mt-1 text-xs font-medium text-emerald-700">
                    {attendanceStatus === "terlambat"
                      ? "Terlambat"
                      : "Tepat waktu"} &middot; {recordLocationLabel}
                  </p>
                </div>
              ) : (
                <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-4">
                  <div className="flex items-center gap-2 text-slate-500">
                    <LogIn className="h-5 w-5" />
                    <span className="text-sm font-bold">Masuk</span>
                  </div>
                  <p className="mt-2 text-2xl font-extrabold text-slate-400">
                    Belum Absensi
                  </p>
                  <p className="mt-1 text-xs font-medium text-slate-500">
                    Batas masuk: {schedule.isLoading ? "08:00" : normalizeScheduleTime(schedule.data?.jamMasuk)} WIB
                  </p>
                </div>
              )}

              {/* Pulang card */}
              {hasCheckedIn ? (
                anyCheckedOut ? (
                  <div className="relative rounded-2xl border-2 border-emerald-500 bg-emerald-50 p-4">
                    <div className="absolute right-3 top-3 flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white">
                      <CheckCircle2 className="h-4 w-4" />
                    </div>
                    <div className="flex items-center gap-2 text-emerald-700">
                      <LogOut className="h-5 w-5" />
                      <span className="text-sm font-bold">Pulang</span>
                    </div>
                    <p className="mt-2 text-2xl font-extrabold text-emerald-900">
                      {finalCheckOutTime}
                      <span className="text-sm font-bold text-emerald-600"> WIB</span>
                    </p>
                    <p className="mt-1 text-xs font-medium text-emerald-700">
                      {isLemburCheckout ? "Lembur" : "Tepat waktu"} &middot; {recordLocationLabel}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-4">
                    <div className="flex items-center gap-2 text-slate-500">
                      <LogOut className="h-5 w-5" />
                      <span className="text-sm font-bold">Pulang</span>
                    </div>
                    <p className="mt-2 text-2xl font-extrabold text-slate-400">
                      Belum Absensi
                    </p>
                    <p className="mt-1 text-xs font-medium text-slate-500">
                      Batas pulang: {schedule.isLoading ? "17:00" : normalizeScheduleTime(schedule.data?.jamPulang)} WIB
                    </p>
                  </div>
                )
              ) : (
                <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-4">
                  <div className="flex items-center gap-2 text-slate-500">
                    <LogOut className="h-5 w-5" />
                    <span className="text-sm font-bold">Pulang</span>
                  </div>
                  <p className="mt-2 text-2xl font-extrabold text-slate-400">
                    Absen Masuk Dulu
                  </p>
                  <p className="mt-1 text-xs font-medium text-slate-500">
                    Lakukan absen masuk terlebih dahulu
                  </p>
                </div>
              )}
            </div>
            )}

            {/* Card Lembur - ditampilkan setelah absen pulang lembur */}
            {hasLemburCheckedOut && (
              <div className="relative mt-4 rounded-2xl border-2 border-violet-500 bg-violet-50 p-4">
                <div className="absolute right-3 top-3 flex h-6 w-6 items-center justify-center rounded-full bg-violet-500 text-white">
                  <CheckCircle2 className="h-4 w-4" />
                </div>
                <div className="flex items-center gap-2 text-violet-700">
                  <Briefcase className="h-5 w-5" />
                  <span className="text-sm font-bold">Absen Pulang Lembur</span>
                </div>
                <p className="mt-2 text-2xl font-extrabold text-violet-900">
                  {lemburCheckOutTime}
                  <span className="text-sm font-bold text-violet-600"> WIB</span>
                </p>
                <p className="mt-1 text-xs font-medium text-violet-700">
                  Lembur &middot; {recordLocationLabel}
                </p>
                {checkInRecord?.jamMasukLembur && (
                  <p className="mt-1 text-xs text-violet-600">
                    Masuk lembur: {lemburCheckInTime} WIB
                  </p>
                )}
                <p className="mt-1 text-xs text-violet-600">
                  Pulang lembur: {lemburCheckOutTime} WIB
                </p>
              </div>
            )}

            <div className="mt-4">
              {!hasCheckedIn && (
                <PrimaryButton
                  icon={Navigation}
                  onClick={() => onNavigate("absensi-masuk")}
                >
                  Lakukan Absensi Masuk
                </PrimaryButton>
              )}
              {hasCheckedIn && !hasCheckedOut && !checkInRecord?.jamPulangLembur && (
                <PrimaryButton
                  icon={Navigation}
                  onClick={() => onNavigate("absensi-pulang")}
                >
                  Lakukan Absensi Pulang
                </PrimaryButton>
              )}
              {hasLemburCheckedOut && (
                <div className="flex items-center gap-2 rounded-xl border-2 border-violet-200 bg-violet-50 p-3">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-violet-600" />
                  <div>
                    <p className="text-sm font-bold text-violet-800">
                      Sudah Absen Pulang Lembur
                    </p>
                    <p className="text-xs font-medium text-violet-600">
                      Absensi pulang lembur tercatat pada {lemburCheckOutTime} WIB
                    </p>
                  </div>
                </div>
              )}
              {anyCheckedOut && (
                <div className="rounded-2xl border-2 border-emerald-500 bg-emerald-50 p-4">
                  <div className="flex items-center gap-2 text-emerald-700">
                    <CheckCircle2 className="h-5 w-5" />
                    <span className="text-sm font-bold">Semua Absensi Selesai</span>
                  </div>
                  <p className="mt-2 text-lg font-extrabold text-emerald-900">
                    Kamu sudah melakukan semua Absensi
                  </p>
                  <p className="mt-1 text-xs font-medium text-emerald-700">
                    Terima kasih atas kehadiranmu hari ini
                  </p>
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {!hasCheckedIn && (
                <button
                  onClick={() => onNavigate("absensi-masuk")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50"
                >
                  <LogIn className="h-3.5 w-3.5" /> Absen Masuk
                </button>
              )}
              {hasCheckedIn && !checkInRecord?.jamPulang && !checkInRecord?.jamPulangLembur && (
                <button
                  onClick={() => onNavigate("absensi-pulang")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-50"
                >
                  <LogOut className="h-3.5 w-3.5" /> Absen Pulang
                </button>
              )}
              {hasLemburCheckedOut && (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-bold text-violet-700">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Sudah Absen Pulang Lembur
                </div>
              )}
              <button
                onClick={() => onNavigate("pengajuan-izin")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-white px-3 py-1.5 text-xs font-bold text-amber-700 hover:bg-amber-50"
              >
                <ClipboardList className="h-3.5 w-3.5" /> Izin
              </button>
              <button
                onClick={() => onNavigate("pengajuan-sakit")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-white px-3 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-50"
              >
                <Cross className="h-3.5 w-3.5" /> Sakit
              </button>
              <button
                onClick={() => onNavigate("pengajuan-cuti")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-white px-3 py-1.5 text-xs font-bold text-teal-700 hover:bg-teal-50"
              >
                <Umbrella className="h-3.5 w-3.5" /> Cuti
              </button>
            </div>
          </CardBody>
        </Card>

        {/* Informasi Hari Ini - narrower */}
        <Card className="lg:col-span-2">
          <CardHeader title="Informasi Hari Ini" icon={Briefcase} iconColor="blue" />
          <CardBody className="divide-y divide-slate-100">
            {schedule.isLoading ? (
                <div className="h-4 w-24 animate-pulse rounded bg-slate-200" />
              ) : schedule.error ? (
                <div className="px-4 py-2 text-sm text-slate-500">
                  {schedule.error}
                </div>
              ) : (
                <InfoRow
                  label="Jadwal Kerja"
                  value={schedule.data ? `${normalizeScheduleTime(schedule.data.jamMasuk)} - ${normalizeScheduleTime(schedule.data.jamPulang)} WIB` : "08:00 - 17:00 WIB"}
                  icon={Clock}
                />
              )}
            <InfoRow label="Lokasi Absensi" value={locationName} icon={MapPin} />
            <InfoRow label="Radius Lokasi" value={locationRadius} icon={Navigation} />
            <InfoRow
              label="Status Hari"
              value={hasCheckedIn ? "Hari Kerja" : "Hari Kerja"}
              icon={CalendarCheck}
            />
            <div className="flex items-center justify-between pt-3">
              <span className="text-xs font-medium text-slate-500">
                Presensi berbasis geolokasi aktif
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                GPS Terhubung
              </span>
            </div>
          </CardBody>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Pengajuan Terakhir */}
        <Card>
          <CardHeader
            title="Pengajuan Terakhir"
            icon={FileText}
            iconColor="blue"
            action={
              <button
                onClick={() => onNavigate("riwayat-pengajuan")}
                className="inline-flex items-center gap-1 text-sm font-semibold text-blue-600 hover:text-blue-700"
              >
                Lihat Semua
              </button>
            }
          />
          <CardBody className="p-0">
            {leaveRequests.isLoading ? (
              <div className="px-5 py-4">
                <div className="animate-pulse rounded-lg bg-slate-200 h-4 w-3/4"></div>
              </div>
            ) : leaveRequests.error ? (
              <div className="px-5 py-4 text-sm text-slate-500">
                {leaveRequests.error}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {leaveRequests.data.slice(0, 4).map((item: any) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-3 px-5 py-3 hover:bg-slate-50"
                  >
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                      {item.jenis === "izin" ? (
                        <ClipboardList className="h-4 w-4" />
                      ) : item.jenis === "sakit" ? (
                        <Cross className="h-4 w-4" />
                      ) : (
                        <Umbrella className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold capitalize text-slate-900">
                        Pengajuan {item.jenis}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {formatPeriod(item.periode)} &middot; Diajukan: {item.tanggalPengajuan}
                      </p>
                    </div>
                    <StatusBadge status={item.status as any} />
                  </div>
                ))}
                {leaveRequests.data.length === 0 && (
                  <div className="px-5 py-4 text-center text-slate-500 text-sm">
                    Tidak ada pengajuan terakhir
                  </div>
                )}
              </div>
            )}
          </CardBody>
        </Card>

        {/* Riwayat Kehadiran Terakhir */}
        <Card>
          <CardHeader
            title="Riwayat Kehadiran Terakhir"
            icon={History}
            iconColor="green"
            action={
              <button
                onClick={() => onNavigate("riwayat-kehadiran")}
                className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-600 hover:text-emerald-700"
              >
                Lihat Semua
              </button>
            }
          />
          <CardBody className="p-0">
            {history.isLoading ? (
              <div className="px-5 py-4">
                <div className="animate-pulse rounded-lg bg-slate-200 h-4 w-3/4"></div>
              </div>
            ) : history.error ? (
              <div className="px-5 py-4 text-sm text-slate-500">
                {history.error}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-blue-600 text-left text-xs font-bold uppercase tracking-wider text-white">
                      <th className="px-4 py-2.5">Tanggal</th>
                      <th className="px-4 py-2.5">Masuk</th>
                      <th className="px-4 py-2.5">Pulang</th>
                      <th className="px-4 py-2.5 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {history.data.slice(0, 5).map((r, i) => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {formatDate(r.tanggal)}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-700">
                          {formatTimeInJakarta(r.jamMasuk) || <Dash />}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-700">
                          {formatTimeInJakarta(r.jamPulang) || <Dash />}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <StatusBadge status={r.status} />
                        </td>
                      </tr>
                    ))}
                    {history.data.length === 0 && (
                      <tr>
                        <td colSpan={4} className="px-4 py-3 text-center text-slate-500">
                          Tidak ada riwayat kehadiran
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
