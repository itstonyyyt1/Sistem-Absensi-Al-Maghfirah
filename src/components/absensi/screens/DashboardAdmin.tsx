"use client";

import * as React from "react";
import {
  Users,
  CheckCircle2,
  Clock,
  XCircle,
  FileText,
  Cross,
  Umbrella,
  Zap,
  Database,
  ClipboardCheck,
  CalendarCheck,
  BarChart3,
  BookOpen,
  ClipboardList,
  AlertTriangle,
  TriangleAlert,
  Timer,
  Briefcase,
} from "lucide-react";
import {
  Card,
  CardBody,
  CardHeader,
  KpiCard,
  StatusBadge,
} from "../shared/ui";
import type { StatusType } from "../shared/ui";
import {
  buildDonutSegments,
  attendancePercent,
  type DonutStats,
  type DonutSegment,
} from "./donutChart";
import { DateChip } from "../shared/form";
import {
  PENGAJUAN_LIST,
  AKTIVITAS_ABSENSI,
  STATistik_7_HARI,
} from "../shared/data";
import { formatTimeInJakarta } from "@/lib/utils";

// Types for API responses
interface LeaveStats {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  dibatalkan: number;
  byJenis: {
    izin: number;
    sakit: number;
    cuti: number;
  };
}

interface MonitoringStats {
  total: number;
  hadir: number;
  terlambat: number;
  izin: number;
  sakit: number;
  cuti: number;
  tidakHadir: number;
  lembur: number;
  tepatWaktu: number;
}

interface PengajuanRow {
  id: string;
  nama: string;
  jenis: "izin" | "sakit" | "cuti";
  periode: string;
  tanggalPengajuan: string;
  status: "pending" | "approved" | "rejected";
  alasan?: string;
  durasiHari?: number;
}

interface AktivitasAbsensiRow {
  id: string;
  nama: string;
  jabatan: string;
  status: StatusType;
  waktu: string;
  jamPulang: boolean;
}

interface AbsentEmployee {
  id: string;
  nama: string;
  jabatan: string;
}
import type { ScreenId } from "../navigation";

export function DashboardAdmin({
  onNavigate,
}: {
  onNavigate: (s: ScreenId) => void;
}) {
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [kpiStats, setKpiStats] = React.useState<{
    totalKaryawan: number;
    hadir: number;
    terlambat: number;
    tidakHadir: number;
    izin: number;
    sakit: number;
    cuti: number;
    tepatWaktu: number;
    pendingPerjalananDinas: number;
  }>({
    totalKaryawan: 0,
    hadir: 0,
    terlambat: 0,
    tidakHadir: 0,
    izin: 0,
    sakit: 0,
    cuti: 0,
    tepatWaktu: 0,
    pendingPerjalananDinas: 0,
  });
  const [leaveStats, setLeaveStats] = React.useState<LeaveStats | null>(null);
  const [pendingPengajuan, setPendingPengajuan] = React.useState<PengajuanRow[]>([]);
  const [recentAktivitas, setRecentAktivitas] = React.useState<AktivitasAbsensiRow[]>([]);
  const [chartData, setChartData] = React.useState<Array<{ hari: string; tgl: string; persen: number | null }>>([]);
  const [absentEmployees, setAbsentEmployees] = React.useState<AbsentEmployee[]>([]);

  // Fetch data from APIs
  React.useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        // Fetch attendance monitoring stats (dengan tanggal hari ini agar data berupa list aktivitas)
        const todayStr = new Date().toISOString().split('T')[0];
        const monitoringResponse = await fetch(
          `/api/admin/monitoring?tanggal=${todayStr}`,
          {
            method: 'GET',
            credentials: 'include',
          }
        );

        if (!monitoringResponse.ok) {
          throw new Error('Gagal mengambil data monitoring');
        }

        const monitoringData = await monitoringResponse.json() as { stats?: MonitoringStats; tidakHadirList?: unknown[]; total?: number } & Record<string, unknown>;

        // Fetch total active employee count
        const employeesResponse = await fetch('/api/admin/employees?isActive=true', {
          method: 'GET',
          credentials: 'include',
        });
        let totalKaryawan = monitoringData.total || 0;
        if (employeesResponse.ok) {
          const empData = await employeesResponse.json() as { total?: number };
          totalKaryawan = empData.total || 0;
        }

        // Set KPI stats from monitoring data (defensif: field bisa kosong/undefined)
        const statsRaw = monitoringData?.stats;
        const stats: MonitoringStats = statsRaw
          ? {
              total: statsRaw.total ?? 0,
              hadir: statsRaw.hadir ?? 0,
              terlambat: statsRaw.terlambat ?? 0,
              izin: statsRaw.izin ?? 0,
              sakit: statsRaw.sakit ?? 0,
              cuti: statsRaw.cuti ?? 0,
              tidakHadir: statsRaw.tidakHadir ?? 0,
              lembur: statsRaw.lembur ?? 0,
              tepatWaktu: statsRaw.tepatWaktu ?? 0,
            }
          : { total: 0, hadir: 0, terlambat: 0, izin: 0, sakit: 0, cuti: 0, tidakHadir: 0, lembur: 0, tepatWaktu: 0 };
        const rawHadir = stats.hadir || 0;
        const rawTerlambat = stats.terlambat || 0;

        setKpiStats({
          totalKaryawan,
          hadir: rawHadir + rawTerlambat, // Terlambat dihitung juga sebagai hadir
          terlambat: rawTerlambat,
          tidakHadir: stats.tidakHadir || 0,
          izin: stats.izin || 0,
          sakit: stats.sakit || 0,
          cuti: stats.cuti || 0,
          tepatWaktu: stats.tepatWaktu || 0,
          pendingPerjalananDinas: 0, // Diupdate terpisah saat data pengajuan dimuat
        });

        // Set list of absent employees
        const rawAbsentList = monitoringData?.tidakHadirList;
        if (Array.isArray(rawAbsentList)) {
          setAbsentEmployees(rawAbsentList as AbsentEmployee[]);
        } else {
          setAbsentEmployees([]);
        }

        // Fetch 7-day attendance chart data
        const chartResponse = await fetch('/api/admin/monitoring?type=chart', {
          method: 'GET',
          credentials: 'include',
        });

        if (chartResponse.ok) {
          const chartDataResult = await chartResponse.json() as { data?: { hari: string; tgl: string; persen: number | null }[] };
          setChartData(
            (chartDataResult.data || []).map((d) => ({
              hari: d.hari,
              tgl: d.tgl,
              // persen sudah dihitung oleh backend dengan rumus:
              // (hadir + terlambat) / total karyawan aktif × 100.
              // Clamp ke [0, 100]; biarkan null jika tidak ada data hari tersebut.
              persen: d.persen != null ? Math.min(100, Math.max(0, d.persen)) : null,
            }))
          );
        } else {
          // Fallback to empty array on error
          setChartData([]);
        }

        // Fetch leave statistics
        const leaveResponse = await fetch('/api/admin/leave-stats', {
          method: 'GET',
          credentials: 'include',
        });

        if (leaveResponse.ok) {
          const leaveData = await leaveResponse.json() as { data: LeaveStats };
          setLeaveStats(leaveData.data ?? null);
        }

        // Fetch pending perjalanan dinas count
        const perjalananResponse = await fetch('/api/admin/perjalanan-dinas?status=pending&limit=1', {
          method: 'GET',
          credentials: 'include',
        });

        if (perjalananResponse.ok) {
          const perjalananData = await perjalananResponse.json() as { total: number };
          setKpiStats(prev => ({ ...prev, pendingPerjalananDinas: perjalananData.total || 0 }));
        } else {
          console.error('Error fetching pending perjalanan dinas count');
        }

        // Fetch latest pengajuan (pengajuan terbaru, semua status - sesuai halaman Persetujuan Pengajuan)
        const pengajuanResponse = await fetch('/api/admin/leave-requests?limit=5', {
          method: 'GET',
          credentials: 'include',
        });

        if (pengajuanResponse.ok) {
          const pengajuanData = await pengajuanResponse.json() as { data?: any[] };
          setPendingPengajuan(
            (pengajuanData.data || []).map((p: any) => ({
              id: p.id,
              nama: p.employee?.name || p.nama || '-',
              jenis: p.jenis,
              periode: `${new Date(p.tanggalMulai).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })} - ${new Date(p.tanggalSelesai).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })}`,
              tanggalPengajuan: new Date(p.createdAt).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }),
              status: p.status,
              alasan: p.alasan,
              durasiHari: p.durasiHari,
            }))
          );
        }

        // Fetch recent aktivitas absensi dari list monitoring hari ini
        const aktivitasSource = Array.isArray(monitoringData?.data) ? monitoringData.data : [];
        const formattedAktivitas: AktivitasAbsensiRow[] = aktivitasSource
          .filter((a: any) => a.status !== 'tidak-hadir')
          .slice(0, 5)
          .map((a: any) => ({
            id: a.id,
            nama: a.nama,
            jabatan: a.jabatan || '-',
            status: (a.status || 'tidak-hadir') as StatusType,
            jamPulang: !!a.jamPulang,
            waktu: a.jamPulang
              ? formatTimeInJakarta(a.jamPulang)
              : a.jamMasuk
                ? formatTimeInJakarta(a.jamMasuk)
                : '-',
          }));
        setRecentAktivitas(formattedAktivitas);

      } catch (err) {
        console.error('Error fetching dashboard data:', err);
        setError('Gagal memuat data dashboard');
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  // Loading state
  if (loading) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-slate-100">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-emerald-500 border-t-transparent"></div>
      </div>
    );
  }

  // Error state
  if (error) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-slate-100">
        <div className="text-center">
          <AlertTriangle className="mx-auto mb-2 h-8 w-8 text-amber-500" />
          <p className="text-slate-600">{error}</p>
          <button
            onClick={() => window.location.reload()}
            className="mt-4 inline-flex items-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            Coba Lagi
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Welcome banner */}
      <div className="flex flex-col gap-4 rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-teal-50 to-sky-50 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white shadow-sm">
            <Users className="h-6 w-6 text-emerald-600" />
          </div>
          <div>
            <h2 className="text-xl font-extrabold text-slate-900 sm:text-2xl">
              Selamat Datang, <strong>Admin</strong>
            </h2>
            <p className="text-sm text-slate-600">
              Kelola, pantau, dan analisis aktivitas kehadiran seluruh karyawan <br />
              <strong>Yayasan Al-Maghfirah</strong>.
            </p>
          </div>
        </div>
        <DateChip date={new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} />
      </div>

      {/* KPI cards — Row 1: main attendance stats */}
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          <KpiCard label="Total Karyawan" value={kpiStats.totalKaryawan} icon={Users} tone="blue" />
          <KpiCard label="Hadir Hari Ini" value={kpiStats.hadir} icon={CheckCircle2} tone="green" highlight />
          <KpiCard label="Hadir Tepat Waktu" value={kpiStats.tepatWaktu} icon={Timer} tone="teal" />
          <KpiCard label="Terlambat" value={kpiStats.terlambat} icon={Clock} tone="amber" />
        </div>

        {/* KPI cards — Row 2: leave requests + Pengajuan Perjalanan Dinas */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {leaveStats && (
            <>
              <KpiCard label="Pengajuan Izin" value={leaveStats.byJenis.izin} icon={FileText} tone="blue" />
              <KpiCard label="Pengajuan Sakit" value={leaveStats.byJenis.sakit} icon={Cross} tone="green" />
              <KpiCard label="Pengajuan Cuti" value={leaveStats.byJenis.cuti} icon={TriangleAlert} tone="blue" />
              <KpiCard label="Dibatalkan" value={leaveStats.dibatalkan} icon={AlertTriangle} tone="amber" />
            </>
          )}
          <KpiCard label="Pengajuan Perjalanan Dinas" value={kpiStats.pendingPerjalananDinas} icon={Briefcase} tone="violet" />
        </div>
      </div>

      {/* Quick access */}
      <div>
        <div className="mb-3 flex items-center gap-2">
          <Zap className="h-4 w-4 text-blue-600" />
          <h3 className="text-base font-bold text-slate-900">Akses Cepat</h3>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {[
            { label: "Kelola Karyawan", icon: Database, screen: "data-karyawan" as ScreenId, tone: "blue" },
            { label: "Persetujuan Pengajuan", icon: ClipboardCheck, screen: "persetujuan-pengajuan" as ScreenId, tone: "amber" },
            { label: "Monitoring Absensi", icon: CalendarCheck, screen: "monitoring-absensi" as ScreenId, tone: "green" },
            { label: "Rekap & Laporan", icon: BarChart3, screen: "laporan-rekap" as ScreenId, tone: "blue" },
            { label: "Input Soal Kuis Islam", icon: BookOpen, screen: "tambah-pertanyaan" as ScreenId, tone: "teal" },
          ].map((q) => {
            const Icon = q.icon;
            return (
              <button
                key={q.label}
                onClick={() => onNavigate(q.screen)}
                className="group flex flex-col items-start gap-2 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
              >
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                    q.tone === "blue"
                      ? "bg-blue-50 text-blue-600"
                      : q.tone === "green"
                        ? "bg-emerald-50 text-emerald-600"
                        : q.tone === "amber"
                          ? "bg-amber-50 text-amber-600"
                          : "bg-teal-50 text-teal-600"
                  }`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <p className="text-sm font-bold leading-tight text-slate-800">
                  {q.label}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* List of Absent Employees - only show when there are absent employees */}
      {absentEmployees.length > 0 && (
        <Card>
          <CardHeader
            title={`Karyawan Tidak Hadir (${absentEmployees.length})`}
            icon={XCircle}
            iconColor="red"
          />
          <CardBody>
            <div className="divide-y divide-slate-100">
              {absentEmployees.map((emp, idx) => (
                <div
                  key={emp.id}
                  className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-slate-50"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-slate-400">{idx + 1}</span>
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-red-400 to-pink-500 text-white">
                      <Users className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="font-medium text-slate-900">{emp.nama}</p>
                      <p className="text-xs text-slate-500">{emp.jabatan}</p>
                    </div>
                  </div>
                  <StatusBadge status="tidak-hadir" />
                </div>
              ))}
            </div>
          </CardBody>
        </Card>
      )}

      {/* Charts row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Line chart - wider */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="Grafik Statistik Kehadiran (Minggu Ini)"
            icon={BarChart3}
            iconColor="green"
          />
          <CardBody>
            <LineChart7Days data={chartData} />
          </CardBody>
        </Card>

        {/* Donut chart */}
        <Card className="lg:col-span-1">
          <CardHeader title="Persentase Kehadiran (Hari Ini)" icon={CheckCircle2} iconColor="blue" />
          <CardBody>
            <DonutChart stats={kpiStats} />
          </CardBody>
        </Card>
      </div>

      {/* Bottom row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Pengajuan terbaru */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="Pengajuan Terbaru"
            icon={FileText}
            iconColor="blue"
            action={
              <button
                onClick={() => onNavigate("persetujuan-pengajuan")}
                className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-600 hover:text-emerald-700"
              >
                Lihat Semua
              </button>
            }
          />
          <CardBody className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-blue-600 text-left text-xs font-bold uppercase tracking-wider text-white">
                    <th className="px-4 py-2.5">No</th>
                    <th className="px-4 py-2.5">Nama Karyawan</th>
                    <th className="px-4 py-2.5">Jenis</th>
                    <th className="px-4 py-2.5">Periode</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Tanggal Pengajuan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pendingPengajuan.length > 0 ? (
                    pendingPengajuan.map((p, i) => (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-medium text-slate-500">{i + 1}</td>
                        <td className="px-4 py-3 font-bold text-slate-900">{p.nama}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold capitalize ${
                              p.jenis === "izin"
                                ? "bg-amber-100 text-amber-700"
                                : p.jenis === "sakit"
                                  ? "bg-sky-100 text-sky-700"
                                  : "bg-blue-100 text-blue-700"
                            }`}
                          >
                            {p.jenis}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {p.periode || '-'}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold capitalize ${
                              p.status === "approved"
                                ? "bg-emerald-100 text-emerald-700"
                                : p.status === "rejected"
                                  ? "bg-red-100 text-red-700"
                                  : "bg-amber-100 text-amber-700"
                            }`}
                          >
                            {p.status === "approved"
                              ? "Disetujui"
                              : p.status === "rejected"
                                ? "Ditolak"
                                : "Menunggu"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {p.tanggalPengajuan || '-'}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="px-4 py-3 text-center text-slate-500">
                        Belum ada pengajuan terbaru
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardBody>
        </Card>

        {/* Aktivitas absensi terbaru */}
        <Card className="lg:col-span-1">
          <CardHeader
            title="Aktivitas Absensi Terbaru"
            icon={Clock}
            iconColor="blue"
            action={
              <button
                onClick={() => onNavigate("monitoring-absensi")}
                className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-600 hover:text-emerald-700"
              >
                Lihat Semua
              </button>
            }
          />
          <CardBody className="divide-y divide-slate-100 p-0">
            {recentAktivitas.length > 0 ? (
              recentAktivitas.map((a) => (
                <div key={a.id} className="flex items-center gap-3 px-5 py-3">
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-green-600 text-white"
                  >
                    <Users className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-slate-900">{a.nama}</p>
                    <p className="truncate text-xs text-slate-500">{a.jabatan}</p>
                  </div>
                  <div className="flex flex-col items-end gap-0.5">
                    <StatusBadge status={a.status} />
                    <span className="text-xs text-slate-500">
                      {a.jamPulang
                        ? `Pukul ${a.waktu}`
                        : `Masuk ${a.waktu}`}
                    </span>
                  </div>
                </div>
              ))
            ) : (
              <div className="px-5 py-3 text-center text-slate-500">
                Tidak ada data aktivitas absensi
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

/* Simple inline line chart using SVG */
interface LineChartDataPoint {
  hari: string;
  tgl: string;
  persen: number | null;
}

function LineChart7Days({ data }: { data: LineChartDataPoint[] }) {
  const max = 100;
  const min = 0;
  const width = 560;
  const height = 220;
  const padX = 30;
  const padY = 20;
  const range = max - min;

  // Build position map; valid points get {x,y}, invalid get null
  const positions = data.map((d, i) => {
    if (d.persen == null) return null;
    const x = padX + (i * (width - padX * 2)) / (Math.max(data.length - 1, 1));
    const clampedPersen = Math.max(0, Math.min(100, d.persen));
    const y = height - padY - ((clampedPersen - min) / range) * (height - padY * 2);
    return { x, y, idx: i, ...d } as const;
  });

  // Build line segments only between consecutive valid points (no crossing through gaps)
  type Segment = { x1: number; y1: number; x2: number; y2: number };
  const segs: Segment[] = [];
  for (let a = 0, b = a + 1; b < positions.length; a++, b++) {
    const pa = positions[a];
    const pb = positions[b];
    if (pa && pb) {
      segs.push({ x1: pa.x, y1: pa.y, x2: pb.x, y2: pb.y });
    }
  }
  const segsPath = segs.map((s) => `M ${s.x1} ${s.y1} L ${s.x2} ${s.y2}`).join(" ");

  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id="chartArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10b981" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Grid lines */}
        {[0, 25, 50, 75, 100].map((g) => {
          const y = height - padY - ((g - min) / range) * (height - padY * 2);
          return (
            <g key={g}>
              <line
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke="#e2e8f0"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <text x={5} y={y + 4} fontSize="10" fill="#94a3b8" fontWeight="600">
                {g}%
              </text>
            </g>
          );
        })}

        {/* Line segments (only between valid adjacent points) */}
        <path d={segsPath} fill="none" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" />

        {/* Dots + labels for valid points only */}
        {positions.map((pos, i) =>
          pos ? (
            <g key={i}>
              <circle cx={pos.x} cy={pos.y} r="4" fill="white" stroke="#10b981" strokeWidth="2" />
              <text
                x={pos.x}
                y={pos.y - 10}
                fontSize="11"
                fill="#047857"
                fontWeight="700"
                textAnchor="middle"
              >
                {pos.persen}%
              </text>
              <text x={pos.x} y={height - 5} fontSize="10" fill="#64748b" textAnchor="middle">
                {pos.hari}
              </text>
              <text x={pos.x} y={height - 18} fontSize="9" fill="#94a3b8" textAnchor="middle">
                {pos.tgl}
              </text>
            </g>
          ) : (
            <g key={i}>
              {/* X-axis label only (no dot, no value) for future/upcoming days */}
              <text x={padX + (i * (width - padX * 2)) / (Math.max(data.length - 1, 1))} y={height - 5} fontSize="10" fill="#cbd5e1" textAnchor="middle">
                {data[i].hari}
              </text>
              <text x={padX + (i * (width - padX * 2)) / (Math.max(data.length - 1, 1))} y={height - 18} fontSize="9" fill="#e2e8f0" textAnchor="middle">
                {data[i].tgl}
              </text>
            </g>
          )
        )}
      </svg>
      <div className="mt-3 flex items-center justify-center gap-1.5 text-xs">
        <span className="h-2 w-2 rounded-full bg-emerald-500" />
        <span className="font-medium text-slate-600">Persentase Kehadiran</span>
      </div>
    </div>
  );
}

/* Donut chart using SVG */
function DonutChart({ stats }: { stats: DonutStats }) {
  const totalKaryawan = Number.isFinite(stats.totalKaryawan) ? stats.totalKaryawan : 0;
  const segments = buildDonutSegments(stats);
  // Denominator is total active employees, not the sum of segments, so the
  // percentages reflect each group's share of the whole workforce.
  const total = totalKaryawan;
  const hadirPercent = attendancePercent(stats);
  const radius = 55;
  const stroke = 22;
  const cx = 75;
  const cy = 75;
  const circ = 2 * Math.PI * radius;

  const arcs: Array<DonutSegment & { dash: number; offset: number }> = [];
  let offset = 0;
  for (const s of segments) {
    const fraction = total > 0 ? s.value / total : 0;
    const dash = fraction * circ;
    arcs.push({ ...s, dash, offset: circ - offset });
    offset += dash;
  }

  return (
    <div className="flex w-full flex-col items-center gap-5">
      <div className="relative">
        <svg width="150" height="150" viewBox="0 0 150 150">
          {arcs.map((a, i) => (
            <circle
              key={i}
              cx={cx}
              cy={cy}
              r={radius}
              fill="none"
              stroke={a.color}
              strokeWidth={stroke}
              strokeDasharray={`${a.dash} ${circ - a.dash}`}
              strokeDashoffset={a.offset}
              transform={`rotate(-90 ${cx} ${cy})`}
              strokeLinecap="butt"
            />
          ))}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          {total > 0 ? (
            <>
              <span className="text-3xl font-extrabold text-slate-900">{hadirPercent}%</span>
              <span className="text-xs font-bold text-slate-500">Hadir</span>
            </>
          ) : (
            <>
              <span className="text-3xl font-extrabold text-slate-900">0%</span>
              <span className="text-xs font-bold text-slate-500">Hadir</span>
            </>
          )}
        </div>
      </div>
      <ul className="w-full max-w-[280px] space-y-3 text-sm">
        {segments.map((s) => (
          <li key={s.label} className="flex w-full items-center gap-2">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: s.color }}
            />
            <span className="min-w-0 flex-1 font-semibold text-slate-700">
              {s.label}
            </span>
            <span className="shrink-0 font-bold tabular-nums text-slate-900">
              {total > 0 ? Math.round((s.value / total) * 100) : 0}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
