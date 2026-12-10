"use client";

import * as React from "react";
import {
  Users,
  CheckCircle2,
  Clock,
  XCircle,
  Filter,
  Search,
  Eye,
  MapPin,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Check,
  X,
  PencilLine,
  FileText,
  User,
  Briefcase,
  CalendarDays,
  AlertTriangle,
} from "lucide-react";
import {
  Card,
  CardBody,
  CardHeader,
  KpiCard,
  StatusBadge,
  OutlineActionButton,
  BlueButton,
  PrimaryButton,
  InfoRow,
  type StatusType,
} from "../shared/ui";
import { Field, TextInput, TextArea, SelectInput, Dash } from "../shared/form";
import { Modal } from "./AbsensiScreen";
import { PENGAJUAN_LIST } from "../shared/data";
import { cn, formatTimeInJakarta } from "@/lib/utils";

interface MonitoringData {
  id: string;
  nama: string;
  nip: string;
  jabatan: string;
  email: string;
  jamMasuk: string | null;
  jamPulang: string | null;
  jamMasukLembur: string | null;
  jamPulangLembur: string | null;
  status: StatusType;
  keterangan: string;
  dikoreksi: boolean;
}

// Map short jabatan codes to their full display names
const JABATAN_LABELS: Record<string, string> = {
  ga: 'General Affair',
  tk: 'Takmir',
  im: 'Imam Masjid',
  fc: 'Finance Controller',
  pd: 'Program Development',
};

function getJabatanLabel(jabatan: string): string {
  return JABATAN_LABELS[jabatan?.toLowerCase()] ?? jabatan;
}

/* =============== Monitoring Absensi =============== */

export function MonitoringAbsensi() {
  const [monitoringData, setMonitoringData] = React.useState<MonitoringData[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [selectedDate, setSelectedDate] = React.useState(new Date().toISOString().split('T')[0]);
  const [statusFilter, setStatusFilter] = React.useState<string>('all');
  const [error, setError] = React.useState<string | null>(null);

  // Fetch data from API
  React.useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        params.append('tanggal', selectedDate);
        if (statusFilter && statusFilter !== 'all') params.append('status', statusFilter);

        const response = await fetch(`/api/admin/monitoring?${params.toString()}`, {
          credentials: 'include',
        });
        if (!response.ok) {
          throw new Error('Gagal mengambil data monitoring');
        }
        const data = await response.json() as { data: MonitoringData[] };
        setMonitoringData(data.data || []);
      } catch (err: any) {
        setError(err.message || 'Gagal memuat data');
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [selectedDate, statusFilter]);

  // Calculate stats from actual data
  const stats = [
    { label: "Total Karyawan", value: monitoringData.length, icon: Users, tone: "blue" as const },
    { label: "Hadir Hari Ini", value: monitoringData.filter(m => m.status === 'hadir' || m.status === 'terlambat').length, icon: CheckCircle2, tone: "green" as const },
    { label: "Terlambat", value: monitoringData.filter(m => m.status === 'terlambat').length, icon: Clock, tone: "amber" as const },
    { label: "Tidak Hadir", value: monitoringData.filter(m => m.status === 'tidak-hadir').length, icon: XCircle, tone: "red" as const },
  ];

  const handleFilter = (status: string) => {
    setStatusFilter(status);
  };

  const handleDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSelectedDate(e.target.value);
  };

  const formattedDate = selectedDate ? new Date(selectedDate).toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }) : '';

  return (
    <div className="space-y-6">
      {/* Error message */}
      {error && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-700">
          {error}
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <KpiCard key={s.label} {...s} />
        ))}
      </div>

      {/* Filter card */}
      <Card>
        <CardHeader title="Filter Monitoring" icon={Filter} iconColor="blue" />
        <CardBody>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                Tanggal
              </label>
              <TextInput
                type="date"
                value={selectedDate}
                onChange={handleDateChange}
              />
            </div>
            <div className="flex-1">
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                Status Kehadiran
              </label>
              <SelectInput
                defaultValue={statusFilter}
                onChange={(value) => setStatusFilter(value)}
                options={[
                  { value: "all", label: "Semua Status" },
                  { value: "hadir", label: "Hadir" },
                  { value: "terlambat", label: "Terlambat" },
                  { value: "tidak-hadir", label: "Tidak Hadir" },
                  { value: "izin", label: "Izin" },
                  { value: "sakit", label: "Sakit" },
                  { value: "lembur", label: "Lembur" },
                  { value: "cuti", label: "Cuti" },
                ]}
              />
            </div>
            <BlueButton icon={Search} onClick={() => {}} disabled={loading}>
              {loading ? "Memuat..." : "Tampilkan"}
            </BlueButton>
          </div>
          {formattedDate && (
            <div className="mt-2 text-xs text-slate-500">
              Menampilkan data untuk: {formattedDate}
            </div>
          )}
        </CardBody>
      </Card>

      {/* Table */}
      <Card>
        <CardHeader
          title="Daftar Kehadiran Karyawan"
          icon={Users}
          iconColor="blue"
          action={
            <span className="text-xs text-slate-500">
              Menampilkan <b className="text-slate-700">1 - {monitoringData.length}</b> dari{" "}
              <b className="text-slate-700">{monitoringData.length} data</b>
            </span>
          }
        />
        <CardBody className="p-0">
          {loading ? (
            <div className="divide-y divide-slate-100">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="flex w-full items-center gap-3 px-3 py-3">
                  <div className="h-4 w-12 rounded bg-slate-200 animate-pulse" />
                  <div className="h-4 w-32 rounded bg-slate-200 animate-pulse" />
                  <div className="h-4 w-16 rounded bg-slate-200 animate-pulse" />
                  <div className="h-4 w-16 rounded bg-slate-200 animate-pulse" />
                </div>
              ))}
            </div>
          ) : monitoringData.length === 0 ? (
            <div className="px-5 py-8 text-center text-slate-500">
              Tidak ada data kehadiran untuk tanggal tersebut
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-blue-600 text-left text-xs font-bold uppercase tracking-wider text-white">
                    <th className="px-3 py-2.5">No</th>
                    <th className="px-3 py-2.5">Nama Karyawan</th>
                    <th className="px-3 py-2.5">NIP</th>
                    <th className="px-3 py-2.5">Jabatan</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Jam Masuk</th>
                    <th className="px-3 py-2.5">Jam Pulang</th>
                    <th className="px-3 py-2.5">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monitoringData.map((m, i) => (
                    <tr key={m.id} className="hover:bg-slate-50">
                      <td className="px-3 py-3 font-medium text-slate-500">{i + 1}</td>
                      <td className="px-3 py-3 font-bold text-slate-900">
                        {m.nama}
                        {m.dikoreksi && (
                          <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">
                            Dikoreksi
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-slate-600">{m.nip}</td>
                      <td className="px-3 py-3 text-slate-600">{getJabatanLabel(m.jabatan)}</td>
                      <td className="px-3 py-3">
                        <StatusBadge status={m.status} />
                      </td>
                      <td className="px-3 py-3 font-medium text-slate-700">
                        {formatTimeInJakarta(m.jamMasuk) ?? <Dash />}
                      </td>
                      <td className="px-3 py-3 font-medium text-slate-700">
                        {formatTimeInJakarta(m.jamPulang) ?? <Dash />}
                      </td>
                      <td className="px-3 py-3 text-slate-600">{m.keterangan}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

/* =============== Persetujuan Pengajuan =============== */

interface LeaveRequestRow {
  id: string;
  employeeId: string;
  employee?: {
    id: string;
    name: string;
    nip: string;
    jabatan: string;
    sisaCuti: number;
  };
  jenis: "izin" | "sakit" | "cuti";
  tanggalMulai: string;
  tanggalSelesai: string;
  durasiHari: number;
  alasan: string;
  lampiranUrl?: string | null;
  status: "pending" | "approved" | "rejected";
  catatanAdmin?: string | null;
  alasanPenolakan?: string | null;
  approvedAt?: string | null;
  approvedById?: string | null;
  approvedBy?: {
    id: string;
    name: string;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export function PersetujuanPengajuan() {
  const [requests, setRequests] = React.useState<LeaveRequestRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [showApprove, setShowApprove] = React.useState(false);
  const [showReject, setShowReject] = React.useState(false);
  const [rejectNote, setRejectNote] = React.useState("");
  const [actionLoading, setActionLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [jenisFilter, setJenisFilter] = React.useState<string>("all");
  const [page, setPage] = React.useState(1);
  const [totalPages, setTotalPages] = React.useState(1);
  const [total, setTotal] = React.useState(0);
  const [refreshTick, setRefreshTick] = React.useState(0);

  const selected = requests.find((r) => r.id === selectedId);

  // Fetch leave requests
  React.useEffect(() => {
    const fetchRequests = async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (jenisFilter !== "all") params.append("jenis", jenisFilter);
        // Don't filter by status - show all requests (pending, approved, rejected)
        params.append("page", page.toString());
        params.append("limit", "20");

        const response = await fetch(`/api/admin/leave-requests?${params.toString()}`, {
          credentials: 'include',
        });
        if (!response.ok) throw new Error("Gagal mengambil data pengajuan");
        
        const data = await response.json() as { data: LeaveRequestRow[]; totalPages: number; total: number };
        setRequests(data.data);
        setTotalPages(data.totalPages);
        setTotal(data.total);
      } catch (err: any) {
        setError(err.message || "Gagal memuat data");
      } finally {
        setLoading(false);
      }
    };
    fetchRequests();
  }, [jenisFilter, page, refreshTick]);

  // Calculate stats from actual data (all requests, not just pending)
  const pendingCount = requests.filter(r => r.status === "pending").length;
  const approvedCount = requests.filter(r => r.status === "approved").length;
  const rejectedCount = requests.filter(r => r.status === "rejected").length;

  const handleApprove = async () => {
    if (!selectedId) return;
    setActionLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/leave-requests/${selectedId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: 'include',
        body: JSON.stringify({ status: "approved", catatanAdmin: "Disetujui" }),
      });
      if (!response.ok) {
        const err = await response.json() as { error?: string };
        throw new Error(err.error || "Gagal menyetujui");
      }
      setShowApprove(false);
      // Update status pengajuan secara langsung tanpa menunggu refresh
      const now = new Date().toISOString();
      setRequests(prev =>
        prev.map(r =>
          r.id === selectedId
            ? { ...r, status: "approved" as const, catatanAdmin: "Disetujui", approvedAt: now, updatedAt: now }
            : r,
        ),
      );
      // Ambil ulang data terbaru dari server
      setRefreshTick(t => t + 1);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setActionLoading(false);
    }
  };

  const handleReject = async () => {
    if (!selectedId) return;
    setActionLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/leave-requests/${selectedId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: 'include',
        body: JSON.stringify({
          status: "rejected",
          alasanPenolakan: rejectNote || "Ditolak",
          catatanAdmin: `Penolakan: ${rejectNote || "Ditolak"}`
        }),
      });
      if (!response.ok) {
        const err = await response.json() as { error?: string };
        throw new Error(err.error || "Gagal menolak");
      }
      setShowReject(false);
      // Update status pengajuan secara langsung tanpa menunggu refresh
      const now = new Date().toISOString();
      const alasanFinal = rejectNote || "Ditolak";
      setRequests(prev =>
        prev.map(r =>
          r.id === selectedId
            ? { ...r, status: "rejected" as const, alasanPenolakan: alasanFinal, catatanAdmin: `Penolakan: ${alasanFinal}`, updatedAt: now }
            : r,
        ),
      );
      setRejectNote("");
      // Ambil ulang data terbaru dari server
      setRefreshTick(t => t + 1);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setActionLoading(false);
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };

  const formatDateTime = (dateString: string) => {
    return new Date(dateString).toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiCard label="Menunggu Persetujuan" value={0} icon={Clock} tone="amber" />
          <KpiCard label="Dissetujui" value={0} icon={CheckCircle2} tone="green" />
          <KpiCard label="Ditolak" value={0} icon={XCircle} tone="red" />
          <KpiCard label="Total Pengajuan" value={0} icon={ClipboardCheck} tone="blue" />
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 animate-pulse">
          <Card className="lg:col-span-2">
            <CardHeader title="Daftar Pengajuan" icon={ClipboardCheck} iconColor="blue" />
            <CardBody>
              <div className="divide-y divide-slate-100">
                {[...Array(5)].map((_, i) => (
                  <div key={i} className="flex w-full items-center gap-3 px-5 py-3">
                    <div className="h-9 w-9 rounded-xl bg-slate-200" />
                    <div className="flex-1 space-y-1">
                      <div className="h-4 w-3/4 rounded bg-slate-200" />
                      <div className="h-3 w-1/2 rounded bg-slate-200" />
                    </div>
                  </div>
                ))}
              </div>
            </CardBody>
          </Card>
          <Card className="lg:col-span-1">
            <CardHeader title="Detail Pengajuan" icon={FileText} iconColor="blue" />
            <CardBody>
              <div className="h-64 rounded bg-slate-100" />
            </CardBody>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {showApprove && selected && (
        <Modal onClose={() => setShowApprove(false)}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100">
              <CheckCircle2 className="h-9 w-9 text-emerald-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              Setujui Pengajuan?
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Pengajuan {selected.jenis} oleh {selected.employee?.name} akan disetujui dan
              tercatat di kehadiran.
            </p>
            <div className="mt-5 flex gap-2">
              <button
                onClick={() => setShowApprove(false)}
                disabled={actionLoading}
                className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-600 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                onClick={handleApprove}
                disabled={actionLoading}
                className="flex-1 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {actionLoading ? "Memproses..." : "Ya, Setujui"}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {showReject && selected && (
        <Modal onClose={() => setShowReject(false)}>
          <div>
            <div className="mb-3 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                <X className="h-5 w-5" />
              </div>
              <h3 className="text-lg font-extrabold text-slate-900">
                Tolak Pengajuan
              </h3>
            </div>
            <Field label="Alasan Penolakan" required hint="Maks. 500 karakter">
              <TextArea
                rows={4}
                placeholder="Jelaskan alasan penolakan..."
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
              />
            </Field>
            <div className="mt-4 flex gap-2">
              <button
                onClick={() => setShowReject(false)}
                disabled={actionLoading}
                className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-600 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                onClick={handleReject}
                disabled={actionLoading}
                className="flex-1 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {actionLoading ? "Memproses..." : "Tolak Pengajuan"}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Menunggu Persetujuan" value={pendingCount} icon={Clock} tone="amber" />
        <KpiCard label="Dissetujui" value={approvedCount} icon={CheckCircle2} tone="green" />
        <KpiCard label="Ditolak" value={rejectedCount} icon={XCircle} tone="red" />
        <KpiCard label="Total Pengajuan" value={total} icon={ClipboardCheck} tone="blue" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* List - wider */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="Daftar Pengajuan"
            icon={ClipboardCheck}
            iconColor="blue"
            action={
              <SelectInput
                className="w-40"
                value={jenisFilter}
                onChange={(value) => {
                  setJenisFilter(value);
                  setPage(1);
                }}
                options={[
                  { value: "all", label: "Semua Jenis" },
                  { value: "izin", label: "Izin" },
                  { value: "sakit", label: "Sakit" },
                  { value: "cuti", label: "Cuti" },
                ]}
              />
            }
          />
          <CardBody className="p-0">
            <div className="divide-y divide-slate-100">
              {requests.length === 0 ? (
                <div className="px-5 py-8 text-center text-slate-500">
                  Tidak ada pengajuan yang menunggu persetujuan
                </div>
              ) : (
                requests.map((request) => (
                  <button
                    key={request.id}
                    onClick={() => setSelectedId(request.id)}
                    className={cn(
                      "flex w-full items-center gap-3 px-5 py-3 text-left transition-colors",
                      selectedId === request.id ? "bg-blue-50" : "hover:bg-slate-50",
                    )}
                  >
                    <div
                      className={cn(
                        "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
                        request.jenis === "izin"
                          ? "bg-amber-100 text-amber-700"
                          : request.jenis === "sakit"
                            ? "bg-sky-100 text-sky-700"
                            : "bg-blue-100 text-blue-700",
                      )}
                    >
                      {request.jenis === "izin" ? (
                        <ClipboardCheck className="h-4 w-4" />
                      ) : request.jenis === "sakit" ? (
                        <FileText className="h-4 w-4" />
                      ) : (
                        <Briefcase className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-slate-900">
                        {request.employee?.name || "--"}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        Pengajuan {request.jenis} &middot; {formatDate(request.tanggalMulai)}
                      </p>
                    </div>
                    <StatusBadge status={request.status} />
                  </button>
                ))
              )}
            </div>
            
            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3">
                <div className="text-xs text-slate-500">
                  Menampilkan {requests.length} dari {total} pengajuan
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setPage(p => Math.max(1, p - 1))}
                    disabled={page === 1}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 disabled:opacity-50"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="text-xs text-slate-600">
                    Halaman {page} dari {totalPages}
                  </span>
                  <button
                    onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                    disabled={page === totalPages}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 disabled:opacity-50"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </CardBody>
        </Card>

        {/* Detail */}
        <Card className="lg:col-span-1">
          <CardHeader title="Detail Pengajuan" icon={FileText} iconColor="blue" />
          <CardBody className="space-y-3">
            {selected ? (
              <>
                <InfoRow 
                  label="Nama Karyawan" 
                  value={selected.employee?.name || "--"} 
                  icon={User} 
                />
                <div className="border-t border-slate-100" />
                <InfoRow label="NIP" value={selected.employee?.nip || "--"} icon={User} />
                <InfoRow label="Jabatan" value={getJabatanLabel(selected.employee?.jabatan || "")} icon={Briefcase} />
                <div className="border-t border-slate-100" />
                <InfoRow label="Jenis" value={<span className="capitalize">{selected.jenis}</span>} icon={ClipboardCheck} />
                <div className="border-t border-slate-100" />
                <InfoRow label="Periode" value={`${formatDate(selected.tanggalMulai)} - ${formatDate(selected.tanggalSelesai)}`} icon={CalendarDays} />
                <div className="border-t border-slate-100" />
                <InfoRow label="Durasi" value={`${selected.durasiHari} hari kerja`} icon={Clock} />
                <div className="border-t border-slate-100" />
                <InfoRow label="Tanggal Pengajuan" value={formatDateTime(selected.createdAt)} icon={CalendarDays} />
                <div className="border-t border-slate-100" />
                {selected.jenis === "cuti" && selected.employee && (
                  <>
                    <InfoRow label="Sisa Kuota Cuti" value={`${selected.employee.sisaCuti} hari`} icon={Briefcase} />
                    <div className="border-t border-slate-100" />
                  </>
                )}
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs font-bold text-slate-600">Alasan</p>
                  <p className="mt-1 text-sm text-slate-700">{selected.alasan}</p>
                </div>
                {selected.status === "rejected" && selected.alasanPenolakan && (
                  <div className="rounded-xl bg-rose-50 p-3">
                    <p className="text-xs font-bold text-rose-700">Alasan Penolakan</p>
                    <p className="mt-1 text-sm text-rose-800">{selected.alasanPenolakan}</p>
                  </div>
                )}
                {selected.status === "approved" && selected.catatanAdmin && (
                  <div className="rounded-xl bg-emerald-50 p-3">
                    <p className="text-xs font-bold text-emerald-700">Catatan Admin</p>
                    <p className="mt-1 text-sm text-emerald-800">{selected.catatanAdmin}</p>
                  </div>
                )}
                {selected.jenis === "sakit" && selected.lampiranUrl && (
                  <div className="rounded-xl border border-slate-200 p-3">
                    <FileText className="mx-auto h-5 w-5 text-slate-400" />
                    <p className="mt-1 text-xs font-bold text-slate-600">Lampiran: {selected.lampiranUrl}</p>
                  </div>
                )}
                {selected.status === "pending" && (
                  <div className="flex gap-2 pt-2">
                    <button
                      onClick={() => setShowReject(true)}
                      disabled={actionLoading}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-2.5 text-sm font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                    >
                      <X className="h-4 w-4" /> Tolak
                    </button>
                    <button
                      onClick={() => setShowApprove(true)}
                      disabled={actionLoading}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Check className="h-4 w-4" /> Setujui
                    </button>
                  </div>
                )}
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

/* =============== Koreksi Absensi =============== */

export function KoreksiAbsensi() {
  const [showSuccess, setShowSuccess] = React.useState(false);
  const [koreksiType, setKoreksiType] = React.useState("koreksi-masuk");
  const [waktuKoreksi, setWaktuKoreksi] = React.useState({
    masuk: "08:00",
    pulang: "17:00",
    pulangLembur: "",
  });
  const [selectedEmployeeId, setSelectedEmployeeId] = React.useState("");
  const [selectedEmployeeJabatan, setSelectedEmployeeJabatan] = React.useState("");
  const [tanggalAbsen, setTanggalAbsen] = React.useState(new Date().toISOString().split('T')[0]);
  const [alasanKoreksi, setAlasanKoreksi] = React.useState("");
  const [employees, setEmployees] = React.useState<Array<{id: string; name: string; nip: string; jabatan: string}>>([]);
  const [isLoadingEmployees, setIsLoadingEmployees] = React.useState(true);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState("");

  // Load employees on component mount
  React.useEffect(() => {
    async function loadEmployees() {
      try {
        const response = await fetch('/api/admin/employees?pageSize=100');
        if (response.ok) {
          const data = await response.json() as { data: Array<{ id: string; name: string; nip: string; jabatan: string }> };
          setEmployees(data.data || []);
        }
      } catch (error) {
        console.error('Failed to load employees:', error);
      } finally {
        setIsLoadingEmployees(false);
      }
    }
    loadEmployees();
  }, []);

  // Update jabatan when employee selection changes
  React.useEffect(() => {
    const employee = employees.find(e => e.id === selectedEmployeeId);
    if (employee) {
      setSelectedEmployeeJabatan(getJabatanLabel(employee.jabatan));
    } else {
      setSelectedEmployeeJabatan("");
    }
  }, [selectedEmployeeId, employees]);

  // Pemetaan jenis koreksi ke field waktu yang harus ditampilkan.
  // - Waktu Masuk muncul pada: koreksi-masuk & koreksi-keduanya
  // - Waktu Pulang muncul pada: koreksi-pulang & koreksi-keduanya
  // - Waktu Pulang Lembur muncul pada: koreksi-pulang-lembur
  const tampilkanWaktuMasuk = ["koreksi-masuk", "koreksi-keduanya"].includes(koreksiType);
  const tampilkanWaktuPulang = ["koreksi-pulang", "koreksi-keduanya"].includes(koreksiType);
  const tampilkanWaktuPulangLembur = ["koreksi-pulang-lembur"].includes(koreksiType);

  const handleJenisKoreksiChange = (value: string) => {
    setKoreksiType(value);
    // Kosongkan nilai waktu sebelumnya agar nilai dari jenis koreksi lama
    // tidak ikut tersimpan ketika Admin mengganti jenis koreksi.
    setWaktuKoreksi({ masuk: "", pulang: "", pulangLembur: "" });
  };

  return (
    <div className="space-y-6">
      {showSuccess && (
        <Modal onClose={() => setShowSuccess(false)}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100">
              <CheckCircle2 className="h-9 w-9 text-emerald-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              Koreksi Berhasil Disimpan!
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Data koreksi absensi telah disimpan ke database.
            </p>
            <button
              onClick={() => setShowSuccess(false)}
              className="mt-5 w-full rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-2.5 text-sm font-bold text-white shadow-glow"
            >
              Selesai
            </button>
          </div>
        </Modal>
      )}

      <div className="mx-auto max-w-4xl">
        <div className="mb-5 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
          <div className="text-sm">
            <p className="font-bold text-amber-900">Catatan Koreksi Absensi</p>
            <p className="mt-0.5 text-xs text-amber-800">
              Koreksi hanya dilakukan oleh Admin. Data koreksi disimpan ke database koreksi absensi
              dan akan mengupdate data kehadiran karyawan saat disetujui.
            </p>
          </div>
        </div>

        <Card>
          <CardHeader title="Form Koreksi Absensi" icon={PencilLine} iconColor="blue" />
          <CardBody>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setErrorMessage("");
                setIsSubmitting(true);

                // Validate required fields
                if (!selectedEmployeeId) {
                  setErrorMessage("Silakan pilih karyawan");
                  setIsSubmitting(false);
                  return;
                }
                if (!waktuKoreksi.masuk && ["koreksi-masuk", "koreksi-keduanya"].includes(koreksiType)) {
                  setErrorMessage("Waktu masuk harus diisi");
                  setIsSubmitting(false);
                  return;
                }
                if (!waktuKoreksi.pulang && ["koreksi-pulang", "koreksi-keduanya"].includes(koreksiType)) {
                  setErrorMessage("Waktu pulang harus diisi");
                  setIsSubmitting(false);
                  return;
                }
                if (!waktuKoreksi.pulangLembur && ["koreksi-pulang-lembur"].includes(koreksiType)) {
                  setErrorMessage("Waktu pulang lembur harus diisi");
                  setIsSubmitting(false);
                  return;
                }

                try {
                  const response = await fetch('/api/attendance-corrections', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'include',
                    body: JSON.stringify({
                      employeeId: selectedEmployeeId,
                      tanggal: tanggalAbsen,
                      jenisKoreksi: koreksiType,
                      deskripsi: alasanKoreksi || `Koreksi admin: ${koreksiType}`,
                      jamMasukBaru: waktuKoreksi.masuk || null,
                      jamPulangBaru: waktuKoreksi.pulang || null,
                      jamPulangLemburBaru: waktuKoreksi.pulangLembur || null,
                    }),
                  });

                  const result = await response.json() as { error?: string };

                  if (!response.ok) {
                    throw new Error(result.error || 'Gagal menyimpan koreksi');
                  }

                  setShowSuccess(true);
                } catch (error) {
                  setErrorMessage(error instanceof Error ? error.message : 'Terjadi kesalahan');
                } finally {
                  setIsSubmitting(false);
                }
              }}
              className="space-y-5"
            >
              {errorMessage && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                  {errorMessage}
                </div>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Nama Karyawan" required>
                  <SelectInput
                    placeholder="Pilih karyawan"
                    value={selectedEmployeeId}
                    onChange={(value) => setSelectedEmployeeId(value)}
                    options={isLoadingEmployees
                      ? [{ value: "", label: "Memuat karyawan..." }]
                      : employees.map(emp => ({
                          value: emp.id,
                          label: `${emp.name} - ${emp.nip}`
                        }))
                    }
                    disabled={isLoadingEmployees}
                  />
                </Field>
                <Field label="Posisi / Jabatan">
                  <TextInput icon={Briefcase} value={selectedEmployeeJabatan} readOnly />
                </Field>
                <Field label="Tanggal Absen" required>
                  <TextInput icon={CalendarDays} type="date" value={tanggalAbsen} onChange={(e) => setTanggalAbsen(e.target.value)} />
                </Field>
                <Field label="Jenis Koreksi" required>
                  <SelectInput
                    value={koreksiType}
                    onChange={handleJenisKoreksiChange}
                    options={[
                      { value: "koreksi-masuk", label: "Koreksi Absen Masuk" },
                      { value: "koreksi-pulang", label: "Koreksi Absen Pulang" },
                      { value: "koreksi-keduanya", label: "Koreksi Absen Keduanya" },
                      { value: "koreksi-pulang-lembur", label: "Koreksi Absen Pulang Lembur" },
                    ]}
                  />
                </Field>
              </div>

              {/* Field waktu ditampilkan sesuai Jenis Koreksi yang dipilih. */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {tampilkanWaktuMasuk && (
                  <Field label="Waktu Masuk Seharusnya" required hint="Format 24 jam (HH:MM)">
                    <TextInput
                      icon={Clock}
                      type="text"
                      name="waktuMasukSeharusnya"
                      value={waktuKoreksi.masuk}
                      onChange={(event) =>
                        setWaktuKoreksi((prev) => ({ ...prev, masuk: event.target.value }))
                      }
                      placeholder="HH:MM"
                      maxLength={5}
                      pattern="^([01]?\d|2[0-3]):[0-5]\d$"
                      required
                    />
                  </Field>
                )}
                {tampilkanWaktuPulang && (
                  <Field label="Waktu Pulang Seharusnya" required hint="Format 24 jam (HH:MM)">
                    <TextInput
                      icon={Clock}
                      type="text"
                      name="waktuPulangSeharusnya"
                      value={waktuKoreksi.pulang}
                      onChange={(event) =>
                        setWaktuKoreksi((prev) => ({ ...prev, pulang: event.target.value }))
                      }
                      placeholder="HH:MM"
                      maxLength={5}
                      pattern="^([01]?\d|2[0-3]):[0-5]\d$"
                      required
                    />
                  </Field>
                )}
                {tampilkanWaktuPulangLembur && (
                  <Field label="Waktu Pulang Lembur Seharusnya" required hint="Format 24 jam (HH:MM)">
                    <TextInput
                      icon={Clock}
                      type="text"
                      name="waktuPulangLemburSeharusnya"
                      value={waktuKoreksi.pulangLembur}
                      onChange={(event) =>
                        setWaktuKoreksi((prev) => ({ ...prev, pulangLembur: event.target.value }))
                      }
                      placeholder="HH:MM"
                      maxLength={5}
                      pattern="^([01]?\d|2[0-3]):[0-5]\d$"
                      required
                    />
                  </Field>
                )}
              </div>

              <Field label="Alasan Koreksi" required hint="Maks. 500 karakter">
                <TextArea
                  rows={4}
                  placeholder="Jelaskan alasan koreksi absensi..."
                  value={alasanKoreksi}
                  onChange={(e) => setAlasanKoreksi(e.target.value)}
                />
              </Field>

              <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-600 hover:bg-slate-50"
                >
                  Batal
                </button>
                <PrimaryButton icon={CheckCircle2} type="submit" className="sm:w-auto">
                  Simpan Koreksi
                </PrimaryButton>
              </div>
            </form>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
