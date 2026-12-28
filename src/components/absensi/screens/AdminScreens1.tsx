"use client";

import * as React from "react";
import {
  Users,
  Ban,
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
  ExternalLink,
  History,
  Trash2,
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
import type { LeaveRequestListItem } from "@/validations/leave.validation";
import { Modal } from "./AbsensiScreen";
import { PENGAJUAN_LIST } from "../shared/data";
import { cn, attendanceDateToJakartaString, formatTimeInJakarta, getCurrentDateInJakarta, getDayIndexInJakarta, getJakartaDayBounds } from "@/lib/utils";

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
  const [selectedDate, setSelectedDate] = React.useState(() => getCurrentDateInJakarta());
  const [statusFilter, setStatusFilter] = React.useState<string>('all');
  const [error, setError] = React.useState<string | null>(null);

  // Fetch data from API
  const fetchData = React.useCallback(async () => {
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
  }, [selectedDate, statusFilter]);

  React.useEffect(() => {
    fetchData();
  }, [fetchData]);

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
            <BlueButton icon={Search} onClick={fetchData} disabled={loading}>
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

/* Baris terpadu: cuti/izin/sakit ATAU perjalanan dinas, keduanya
   di-merge server-side oleh /api/admin/leave-requests. */
type UnifiedRequestRow = LeaveRequestListItem;

export function PersetujuanPengajuan() {
  const [requests, setRequests] = React.useState<UnifiedRequestRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [showApprove, setShowApprove] = React.useState(false);
  const [showReject, setShowReject] = React.useState(false);
  const [showCancel, setShowCancel] = React.useState(false);
  const [showDelete, setShowDelete] = React.useState(false);
  const [rejectNote, setRejectNote] = React.useState("");
  const [cancelReason, setCancelReason] = React.useState("");
  const [actionLoading, setActionLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [jenisFilter, setJenisFilter] = React.useState<string>("all");
  const [page, setPage] = React.useState(1);
  const [totalPages, setTotalPages] = React.useState(1);
  const [total, setTotal] = React.useState(0);
  const [refreshTick, setRefreshTick] = React.useState(0);

  const selected = requests.find((r) => r.id === selectedId);

  // Fetch unified requests (cuti/izin/sakit + perjalanan dinas)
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

        const data = await response.json() as { data: UnifiedRequestRow[]; totalPages: number; total: number };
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

  // Calculate stats from actual data (unified, all request types)
  const pendingCount = requests.filter(r => r.status === "pending").length;
  const approvedCount = requests.filter(r => r.status === "approved" || r.status === "disetujui").length;
  const rejectedCount = requests.filter(r => r.status === "rejected" || r.status === "ditolak").length;
  const dibatalkanCount = requests.filter(r => r.status === "dibatalkan").length;

  const isTravel = selected?.jenis === "perjalanan-dinas";

  const handleApprove = async () => {
    if (!selectedId) return;
    setActionLoading(true);
    setError(null);
    const target = selected;
    const isTravelRow = target?.jenis === "perjalanan-dinas";
    try {
      const response = await fetch(
        isTravelRow
          ? `/api/admin/perjalanan-dinas/${selectedId}`
          : `/api/admin/leave-requests/${selectedId}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          credentials: 'include',
          body: JSON.stringify({
            status: isTravelRow ? "disetujui" : "approved",
            catatanAdmin: "Disetujui",
          }),
        },
      );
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
            ? { ...r, status: (isTravelRow ? "disetujui" : "approved") as string, catatanAdmin: "Disetujui", approvedAt: now as any, updatedAt: now as any }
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
    const target = selected;
    const isTravelRow = target?.jenis === "perjalanan-dinas";
    try {
      const alasanFinal = rejectNote || "Ditolak";
      const response = await fetch(
        isTravelRow
          ? `/api/admin/perjalanan-dinas/${selectedId}`
          : `/api/admin/leave-requests/${selectedId}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          credentials: 'include',
          body: JSON.stringify({
            status: isTravelRow ? "ditolak" : "rejected",
            // For travel: send alasanPenolakan as the structured rejection reason; leave catatanAdmin blank
            // For leave: the DB only has catatanAdmin; store the plain rejection reason there
            // (no "Penolakan:" prefix — the UI already shows it under the "Alasan Penolakan" heading)
            ...(isTravelRow
              ? { alasanPenolakan: alasanFinal, catatanAdmin: "" }
              : { catatanAdmin: alasanFinal }),
          }),
        },
      );
      if (!response.ok) {
        const err = await response.json() as { error?: string };
        throw new Error(err.error || "Gagal menolak");
      }
      setShowReject(false);
      // Update status pengajuan secara langsung tanpa menunggu refresh
      const now = new Date().toISOString();
      setRequests(prev =>
        prev.map(r =>
          r.id === selectedId
            ? {
                ...r,
                status: (isTravelRow ? "ditolak" : "rejected") as string,
                ...(isTravelRow
                  ? { alasanPenolakan: alasanFinal, catatanAdmin: "" }
                  : { catatanAdmin: alasanFinal }),
                updatedAt: now as any,
              }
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

  const handleCancel = async () => {
    if (!selectedId) return;
    setActionLoading(true);
    setError(null);
    const target = selected;
    const isTravelRow = target?.jenis === "perjalanan-dinas";
    try {
      const response = await fetch(
        isTravelRow
          ? `/api/admin/perjalanan-dinas/${selectedId}`
          : `/api/admin/leave-requests/${selectedId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: 'include',
          body: JSON.stringify({
            status: "dibatalkan",
            alasanPembatalan: cancelReason,
          }),
        },
      );
      if (!response.ok) {
        const err = await response.json() as { error?: string };
        throw new Error(err.error || "Gagal membatalkan persetujuan");
      }
      setShowCancel(false);
      // Update status pengajuan secara langsung tanpa menunggu refresh
      const now = new Date();
      setRequests(prev =>
        prev.map(r =>
          r.id === selectedId
            ? {
                ...r,
                status: "dibatalkan" as string,
                alasanPembatalan: cancelReason,
                dibatalkanOleh: "Admin", // Will be refreshed from server
                dibatalkanPada: now,
                updatedAt: now,
              }
            : r,
        ),
      );
      setCancelReason("");
      // Ambil ulang data terbaru dari server
      setRefreshTick(t => t + 1);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setActionLoading(false);
    }
  };

  // Hapus pengajuan (soft delete) — hanya untuk pengajuan pending non-SPPD (cuti/izin/sakit).
  // SPPD disimpan di tabel terpisah sehingga endpoint ini memang tidak bisa menghapusnya.
  const handleDelete = async () => {
    if (!selectedId || !selected) return;
    setActionLoading(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/admin/leave-requests/${selectedId}`,
        {
          method: "DELETE",
          credentials: 'include',
        },
      );
      if (!response.ok) {
        const err = await response.json() as { error?: string };
        throw new Error(err.error || "Gagal menghapus pengajuan");
      }
      setShowDelete(false);
      // Hapus dari daftar lokal tanpa menunggu refresh
      setRequests(prev => prev.filter(r => r.id !== selectedId));
      setTotal(t => Math.max(0, t - 1));
      setSelectedId(null);
      // Ambil ulang data terbaru dari server
      setRefreshTick(t => t + 1);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setActionLoading(false);
    }
  };

  const formatDate = (dateString: string | Date) => {
    return new Date(dateString).toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };

  const formatDateTime = (dateString: string | Date) => {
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
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          <KpiCard label="Menunggu Persetujuan" value={0} icon={Clock} tone="amber" />
          <KpiCard label="Dissetujui" value={0} icon={CheckCircle2} tone="green" />
          <KpiCard label="Ditolak" value={0} icon={XCircle} tone="red" />
          <KpiCard label="Dibatalkan" value={0} icon={Ban} tone="slate" />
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
              Setujui {isTravel ? "Perjalanan Dinas" : "Pengajuan"}?
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              {isTravel ? (
                <>Pengajuan perjalanan dinas ke {selected.tujuan} oleh {selected.employee?.name} akan disetujui. Hari kerja dalam periode akan ditandai sebagai perjalanan dinas di absensi.</>
              ) : (
                <>Pengajuan {selected.jenis} oleh {selected.employee?.name} akan disetujui dan
                tercatat di kehadiran.</>
              )}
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
                Tolak {isTravel ? "Perjalanan Dinas" : "Pengajuan"}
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

      {showCancel && selected && (
        <Modal onClose={() => setShowCancel(false)}>
          <div>
            <div className="mb-3 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <h3 className="text-lg font-extrabold text-slate-900">
                Batalkan Persetujuan {isTravel ? "Perjalanan Dinas" : "Pengajuan"}
              </h3>
            </div>
            <div className="mb-4 p-3 rounded-xl bg-amber-50 border border-amber-200">
              <p className="text-sm font-semibold text-amber-900">⚠️ Peringatan</p>
              <p className="mt-1 text-sm text-amber-800">
                {isTravel ? (
                  <>
                    Pembatalan persetujuan perjalanan dinas akan menghapus status perjalanan dinas dari absensi karyawan pada tanggal pembatalan ke depan.
                    Karyawan <strong>harus melakukan check-in/check-out</strong> pada hari kerja mulai tanggal pembatalan.
                    Hari-hari sebelum tanggal pembatalan tetap terhitung sebagai perjalanan dinas.
                  </>
                ) : (
                  <>
                    Pembatalan persetujuan pengajuan {selected.jenis} akan mengembalikan kewajiban absensi karyawan pada tanggal pembatalan ke depan.
                    Jika jenisnya <strong>Cuti</strong>, sisa kuota cuti karyawan akan <strong>dipulihkan sepenuhnya</strong> ke sebelum disetujui.
                    Hari-hari sebelum tanggal pembatalan tetap terhitung sebagai {selected.jenis}.
                  </>
                )}
              </p>
            </div>
            <Field label="Alasan Pembatalan" required hint="Maks. 500 karakter">
              <TextArea
                rows={4}
                placeholder="Jelaskan alasan pembatalan persetujuan..."
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
              />
            </Field>
            <div className="mt-4 flex gap-2">
              <button
                onClick={() => setShowCancel(false)}
                disabled={actionLoading}
                className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-600 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                onClick={handleCancel}
                disabled={actionLoading || !cancelReason.trim()}
                className="flex-1 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {actionLoading ? "Memproses..." : "Ya, Batalkan Persetujuan"}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {showDelete && selected && (
        <Modal onClose={() => setShowDelete(false)}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-rose-100">
              <Trash2 className="h-9 w-9 text-rose-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              Hapus Pengajuan {selected.jenis === "cuti" ? "Cuti" : selected.jenis === "izin" ? "Izin" : "Sakit"}?
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Anda akan menghapus pengajuan {selected.jenis} oleh{" "}
              <b className="text-slate-700">{selected.employee?.name || "..."}</b>.
              Data yang dihapus tidak dapat dikembalikan.
            </p>
            <div className="mt-5 flex gap-2">
              <button
                onClick={() => setShowDelete(false)}
                disabled={actionLoading}
                className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-600 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                onClick={handleDelete}
                disabled={actionLoading}
                className="flex-1 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {actionLoading ? "Memproses..." : "Ya, Hapus"}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <KpiCard label="Menunggu Persetujuan" value={pendingCount} icon={Clock} tone="amber" />
        <KpiCard label="Dissetujui" value={approvedCount} icon={CheckCircle2} tone="green" />
        <KpiCard label="Ditolak" value={rejectedCount} icon={XCircle} tone="red" />
        <KpiCard label="Dibatalkan" value={dibatalkanCount} icon={Ban} tone="slate" />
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
              <div className="w-full sm:w-auto">
                <SelectInput
                  className="w-full sm:w-40"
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
                    { value: "perjalanan-dinas", label: "Perjalanan Dinas" },
                  ]}
                />
              </div>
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
                            : request.jenis === "perjalanan-dinas"
                              ? "bg-violet-100 text-violet-700"
                              : "bg-blue-100 text-blue-700",
                      )}
                    >
                      {request.jenis === "izin" ? (
                        <ClipboardCheck className="h-4 w-4" />
                      ) : request.jenis === "sakit" ? (
                        <FileText className="h-4 w-4" />
                      ) : request.jenis === "perjalanan-dinas" ? (
                        <MapPin className="h-4 w-4" />
                      ) : (
                        <Briefcase className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-slate-900">
                        {request.employee?.name || "--"}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {request.jenis === "perjalanan-dinas" ? (
                          <>
                            Perjalanan Dinas ke {request.tujuan || "-"} &middot;{" "}
                            {formatDate(request.tanggalMulai)}
                          </>
                        ) : (
                          <>Pengajuan {request.jenis} &middot; {formatDate(request.tanggalMulai)}</>
                        )}
                      </p>
                    </div>
                    <StatusBadge status={request.status as StatusType} />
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
                {isTravel && (
                  <>
                    <InfoRow label="Tujuan" value={selected.tujuan || "-"} icon={MapPin} />
                    <div className="border-t border-slate-100" />
                  </>
                )}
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
                {(() => {
                  // Single unified admin note block:
                  // - For rejected/ditolak: show rejection reason from alasanPenolakan (travel) or catatanAdmin (leave)
                  // - For approved/disetujui: show catatanAdmin ("Disetujui" or custom note)
                  // - For other statuses: don't show
                  if (selected.status === "rejected" || selected.status === "ditolak") {
                    const rawReason = selected.jenis === "perjalanan-dinas"
                      ? selected.alasanPenolakan
                      : selected.catatanAdmin;
                    // Normalisasi data lama: baris cuti/izin yang ditolak sebelum perbaikan
                    // menyimpan alasannya di catatanAdmin dengan prefix "Penolakan: " —
                    // buang prefix-nya karena heading di atas sudah "Alasan Penolakan".
                    const reason = (rawReason || "").replace(/^Penolakan:\s*/i, "");
                    if (reason) {
                      return (
                        <div className="rounded-xl bg-rose-50 p-3">
                          <p className="text-xs font-bold text-rose-700">Alasan Penolakan</p>
                          <p className="mt-1 text-sm text-rose-800">{reason}</p>
                        </div>
                      );
                    }
                  } else if (selected.status === "approved" || selected.status === "disetujui") {
                    if (selected.catatanAdmin) {
                      return (
                        <div className="rounded-xl bg-emerald-50 p-3">
                          <p className="text-xs font-bold text-emerald-700">Catatan Admin</p>
                          <p className="mt-1 text-sm text-emerald-800">{selected.catatanAdmin}</p>
                        </div>
                      );
                    }
                  }
                  return null;
                })()}
                {(() => {
                  if (!selected.lampiranUrl) return null;
                  const isLegacyBlob = selected.lampiranUrl.startsWith('blob:');
                  const downloadUrl = isLegacyBlob ? null : selected.lampiranUrl;
                  const label = selected.jenis === "sakit" ? "Lampiran Surat Dokter" : "Lampiran Dokumen Perjalanan Dinas";
                  return (
                    <div className="rounded-xl border border-slate-200 p-3">
                      <FileText className="mx-auto h-5 w-5 text-slate-400" />
                      {downloadUrl ? (
                        <a
                          href={downloadUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 flex items-center justify-center gap-1.5 text-xs font-medium text-blue-600 hover:underline"
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span>Lihat {label}</span>
                        </a>
                      ) : (
                        <p className="mt-1 text-xs text-slate-400 italic">Lampiran tidak tersedia (data lama)</p>
                      )}
                    </div>
                  );
                })()}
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
                {selected.status === "pending" && !isTravel && (
                  <div className="flex gap-2 pt-1">
                    <button
                      onClick={() => setShowDelete(true)}
                      disabled={actionLoading}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" /> Hapus Pengajuan
                    </button>
                  </div>
                )}
                {(selected.status === "approved" || selected.status === "disetujui") && (
                  <div className="flex gap-2 pt-2">
                    <button
                      onClick={() => setShowCancel(true)}
                      disabled={actionLoading}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-3 py-2.5 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      <AlertTriangle className="h-4 w-4" /> Batalkan Persetujuan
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

// Label tampilan untuk nilai jenisKoreksi yang tersimpan di database
// (menggunakan underscore — server menormalisasi "koreksi-masuk" → "koreksi_masuk").
const JENIS_KOREKSI_LABELS: Record<string, string> = {
  koreksi_masuk: "Koreksi Masuk",
  koreksi_pulang: "Koreksi Pulang",
  koreksi_keduanya: "Koreksi Keduanya",
  koreksi_pulang_lembur: "Koreksi Pulang Lembur",
};

export function KoreksiAbsensi() {
  const [showSuccess, setShowSuccess] = React.useState(false);
  const [koreksiType, setKoreksiType] = React.useState("koreksi-masuk");
  const [waktuKoreksi, setWaktuKoreksi] = React.useState({
    masuk: "08:00",
    pulang: "17:00",
    pulangLembur: "",
  });
  // Nilai awal form — dipakai untuk reset oleh tombol Batal dan setelah simpan sukses.
  const initialWaktuKoreksi = { masuk: "08:00", pulang: "17:00", pulangLembur: "" };
  const [selectedEmployeeId, setSelectedEmployeeId] = React.useState("");
  const [selectedEmployeeJabatan, setSelectedEmployeeJabatan] = React.useState("");
  const [tanggalAbsen, setTanggalAbsen] = React.useState(getCurrentDateInJakarta());
  const [alasanKoreksi, setAlasanKoreksi] = React.useState("");
  const [employees, setEmployees] = React.useState<Array<{id: string; name: string; nip: string; jabatan: string}>>([]);
  const [isLoadingEmployees, setIsLoadingEmployees] = React.useState(true);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState("");
  const [availableDates, setAvailableDates] = React.useState<string[]>([]);
  // Tanggal-tanggal yang absensinya sudah memiliki jamPulang (dipakai untuk
  // menentukan apakah field "Waktu Pulang" wajib ditampil/diisi pada koreksi
  // pulang lembur).
  const [tanggalPulangSudahAda, setTanggalPulangSudahAda] = React.useState<string[]>([]);
  const [routineHolidayDays, setRoutineHolidayDays] = React.useState<string[]>([]);
  const [specificHolidays, setSpecificHolidays] = React.useState<
    Array<{ nama: string; tanggalMulai: string; tanggalSelesai: string; jenis: string }>
  >([]);
  const [isLoadingAvailableDates, setIsLoadingAvailableDates] = React.useState(false);
  const [correctionErrorDates, setCorrectionErrorDates] = React.useState<string[] | null>(null);

  /* ============ Riwayat Koreksi Absensi ============ */
  // Riwayat koreksi dimuat dari GET /api/attendance-corrections (paginasi
  // 10 per halaman). Server mendukung filter status & jenisKoreksi; filter
  // karyawan & tanggal diterapkan di sisi klien terhadap halaman yang
  // sedang dimuat.
  interface RiwayatKoreksiRow {
    id: string;
    tanggal: string;
    jenisKoreksi: string;
    deskripsi: string;
    status: string;
    createdAt: string;
    alasanPembatalan?: string | null;
    dibatalkanPada?: string | null;
    employee: { name: string; nip: string; jabatan: string | null } | null;
  }
  const [riwayatKoreksi, setRiwayatKoreksi] = React.useState<RiwayatKoreksiRow[]>([]);
  const [riwayatTotal, setRiwayatTotal] = React.useState(0);
  const [riwayatPage, setRiwayatPage] = React.useState(1);
  const [riwayatTotalPages, setRiwayatTotalPages] = React.useState(1);
  const [riwayatLoading, setRiwayatLoading] = React.useState(true);
  const [riwayatError, setRiwayatError] = React.useState("");
  const RIWAYAT_LIMIT = 10;
  // Pemicu reload: dinaikkan setelah koreksi baru tersimpan / koreksi
  // berhasil dibatalkan, agar daftar selalu menampilkan data terbaru.
  const [riwayatRefresh, setRiwayatRefresh] = React.useState(0);
  const refreshRiwayatKoreksi = () => setRiwayatRefresh((prev) => prev + 1);

  // Seluruh filter riwayat diterapkan di server; perubahan filter
  // mengembalikan daftar ke halaman 1.
  const [filterRiwayatEmployeeId, setFilterRiwayatEmployeeId] = React.useState("");
  const [filterRiwayatTanggal, setFilterRiwayatTanggal] = React.useState("");
  const [filterRiwayatJenis, setFilterRiwayatJenis] = React.useState("");
  const [filterRiwayatStatus, setFilterRiwayatStatus] = React.useState("");

  // Baris koreksi yang sedang dikonfirmasi pembatalannya (status approved).
  const [cancelTarget, setCancelTarget] = React.useState<{ id: string; label: string } | null>(null);
  const [cancelAlasan, setCancelAlasan] = React.useState("");
  const [cancelBusy, setCancelBusy] = React.useState(false);
  const [cancelError, setCancelError] = React.useState("");

  const loadRiwayatKoreksi = React.useCallback(
    (
      page: number,
      filters: {
        employeeId: string;
        tanggal: string;
        jenis: string;
        status: string;
      }
    ) => {
      setRiwayatLoading(true);
      setRiwayatError("");
      const params = new URLSearchParams({
        page: String(page),
        limit: String(RIWAYAT_LIMIT),
      });
      if (filters.employeeId) params.set("employeeId", filters.employeeId);
      if (filters.tanggal) params.set("tanggal", filters.tanggal);
      if (filters.jenis) params.set("jenisKoreksi", filters.jenis);
      if (filters.status) params.set("status", filters.status);
      fetch(`/api/attendance-corrections?${params.toString()}`, {
        credentials: "include",
      })
        .then(async (response) => {
          const result = await response.json() as {
            error?: string;
            data?: RiwayatKoreksiRow[];
            total?: number;
            page?: number;
            totalPages?: number;
          };
          if (!response.ok) {
            throw new Error(result.error || "Gagal memuat riwayat koreksi");
          }
          setRiwayatKoreksi(result.data ?? []);
          setRiwayatTotal(result.total ?? 0);
          setRiwayatPage(result.page ?? page);
          setRiwayatTotalPages(result.totalPages ?? 1);
        })
        .catch((error) => {
          setRiwayatError(
            error instanceof Error ? error.message : "Gagal memuat riwayat koreksi"
          );
        })
        .finally(() => setRiwayatLoading(false));
    },
    []
  );

  // Muat ulang ke halaman 1 saat filter (server-side) berubah, atau saat
  // pemicu refresh naik (setelah simpan koreksi / pembatalan sukses).
  React.useEffect(() => {
    loadRiwayatKoreksi(1, {
      employeeId: filterRiwayatEmployeeId,
      tanggal: filterRiwayatTanggal,
      jenis: filterRiwayatJenis,
      status: filterRiwayatStatus,
    });
  }, [
    loadRiwayatKoreksi,
    filterRiwayatEmployeeId,
    filterRiwayatTanggal,
    filterRiwayatJenis,
    filterRiwayatStatus,
    riwayatRefresh,
  ]);

  const resetFiltersRiwayat = () => {
    setFilterRiwayatEmployeeId("");
    setFilterRiwayatTanggal("");
    setFilterRiwayatJenis("");
    setFilterRiwayatStatus("");
  };

  // Tanggal maksimal untuk filter tanggal = hari ini (zona Asia/Jakarta).
  const tanggalMaksFilterRiwayat = getCurrentDateInJakarta();

  const goToRiwayatPage = (page: number) => {
    loadRiwayatKoreksi(page, {
      employeeId: filterRiwayatEmployeeId,
      tanggal: filterRiwayatTanggal,
      jenis: filterRiwayatJenis,
      status: filterRiwayatStatus,
    });
  };

  const bukaKonfirmasiBatalkan = (row: RiwayatKoreksiRow) => {
    setCancelTarget({
      id: row.id,
      label: `${row.employee?.name ?? "Karyawan tidak diketahui"} · ${
        attendanceDateToJakartaString(row.tanggal)
      }`,
    });
    setCancelAlasan("");
    setCancelError("");
  };

  const handleKonfirmasiBatalkan = async () => {
    if (!cancelTarget) return;
    const alasan = cancelAlasan.trim();
    if (!alasan) {
      setCancelError("Alasan pembatalan wajib diisi");
      return;
    }
    if (alasan.length > 500) {
      setCancelError("Alasan pembatalan maksimal 500 karakter");
      return;
    }
    setCancelBusy(true);
    setCancelError("");
    try {
      const response = await fetch(
        `/api/attendance-corrections/${cancelTarget.id}/cancel`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ alasanPembatalan: alasan }),
        }
      );
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        throw new Error(result.error || "Gagal membatalkan koreksi");
      }
      setCancelTarget(null);
      setCancelAlasan("");
      // Muat ulang daftar agar status koreksi terbaru tampil.
      refreshRiwayatKoreksi();
    } catch (error) {
      setCancelError(error instanceof Error ? error.message : "Gagal membatalkan koreksi");
    } finally {
      setCancelBusy(false);
    }
  };

  // Tanggal maksimal input Tanggal Absen = hari ini (zona Asia/Jakarta).
  const tanggalMaksAbsen = getCurrentDateInJakarta();

  const resetForm = () => {
    setKoreksiType("koreksi-masuk");
    setWaktuKoreksi(initialWaktuKoreksi);
    setTanggalAbsen(getCurrentDateInJakarta());
    setAlasanKoreksi("");
    setErrorMessage("");
    setCorrectionErrorDates(null);
  };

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

  // Muat tanggal yang punya data absensi untuk karyawan terpilih (panduan koreksi)
  // beserta daftar hari libur rutin DAN hari libur spesifik (nasional/khusus/
  // cuti bersama), agar admin tahu tanggal mana yang masih bisa diproses.
  // Kegagalan fetch tidak memblokir form — hanya membuat hint tidak tampil.
  React.useEffect(() => {
    if (!selectedEmployeeId) {
      setAvailableDates([]);
      setTanggalPulangSudahAda([]);
      return;
    }
    let cancelled = false;
    setIsLoadingAvailableDates(true);
    // Tiga jenis hari libur non-rutin di-fetch terpisah: saat difilter,
    // API mengembalikan hingga 200 baris per jenis (tanpa paginasi).
    const NON_ROUTINE_JENIS = ["nasional", "khusus", "collective_leave"];
    Promise.allSettled([
      fetch(`/api/attendance/history?employeeId=${encodeURIComponent(selectedEmployeeId)}&limit=100`)
        .then((response) => response.json()),
      fetch('/api/admin/routine-holidays')
        .then((response) => response.json()),
      ...NON_ROUTINE_JENIS.map((jenis) =>
        fetch(`/api/admin/holidays?jenis=${jenis}`)
          .then((response) => response.json()),
      ),
    ]).then((results) => {
      if (cancelled) return;
      const [historyResult, holidaysResult, ...specificResults] = results;
      const dates = new Set<string>();
      const pulangDates = new Set<string>();
      if (historyResult.status === 'fulfilled') {
        const rows = historyResult.value?.data;
        if (Array.isArray(rows)) {
          for (const row of rows) {
            if (typeof row?.tanggal === 'string' || row?.tanggal instanceof Date) {
              const d = new Date(row.tanggal);
              // Convention: tanggal disimpan sebagai 17:00 UTC hari D-1 (= 00:00 WIB hari D)
              const wib = new Date(d.getTime() + 7 * 60 * 60 * 1000);
              const yyyy = wib.getUTCFullYear();
              const mm = String(wib.getUTCMonth() + 1).padStart(2, '0');
              const dd = String(wib.getUTCDate()).padStart(2, '0');
              const key = `${yyyy}-${mm}-${dd}`;
              dates.add(key);
              if (row.jamPulang) pulangDates.add(key);
            }
          }
        }
        setAvailableDates(Array.from(dates).sort());
        setTanggalPulangSudahAda(Array.from(pulangDates).sort());
      }
      if (holidaysResult.status === 'fulfilled') {
        const namaHari = holidaysResult.value?.data?.namaHari;
        if (Array.isArray(namaHari)) setRoutineHolidayDays(namaHari);
      }
      // Gabungkan seluruh hari libur spesifik dari ketiga jenis.
      const merged: Array<{ nama: string; tanggalMulai: string; tanggalSelesai: string; jenis: string }> = [];
      for (const result of specificResults) {
        if (result.status !== 'fulfilled') continue;
        const rows = result.value?.data;
        if (!Array.isArray(rows)) continue;
        for (const row of rows) {
          if (row?.jenis === 'rutin') continue; // defensif
          merged.push({
            nama: row.nama,
            tanggalMulai: row.tanggalMulai,
            tanggalSelesai: row.tanggalSelesai,
            jenis: row.jenis,
          });
        }
      }
      setSpecificHolidays(merged);
      setIsLoadingAvailableDates(false);
    });
    return () => { cancelled = true; };
  }, [selectedEmployeeId]);

  // Pemetaan jenis koreksi ke field waktu yang harus ditampilkan.
  // - Waktu Masuk muncul pada: koreksi-masuk & koreksi-keduanya
  // - Waktu Pulang muncul pada: koreksi-pulang, koreksi-keduanya; untuk
  //   koreksi-pulang-lembur hanya bila tanggal terpilih BELUM punya jamPulang
  //   (jika sudah ada, nilai yang ada dipertahankan oleh server)
  // - Waktu Pulang Lembur muncul pada: koreksi-pulang-lembur (selalu)
  const tanggalTerpilihPulangSudahAda = tanggalPulangSudahAda.includes(tanggalAbsen);
  const lemburButuhIsiJamPulang =
    koreksiType === "koreksi-pulang-lembur" && !tanggalTerpilihPulangSudahAda;
  const tampilkanWaktuMasuk = ["koreksi-masuk", "koreksi-keduanya"].includes(koreksiType);
  const tampilkanWaktuPulang =
    ["koreksi-pulang", "koreksi-keduanya"].includes(koreksiType) || lemburButuhIsiJamPulang;
  const tampilkanWaktuPulangLembur = ["koreksi-pulang-lembur"].includes(koreksiType);

  // Error per-field: jam pulang lembur melebihi batas maksimal 20:00 WIB.
  // Format HH:MM sudah zero-padded, jadi perbandingan string sudah sesuai.
  const lemburMaksimal = "20:00";
  const isPulangLemburTerlaluLambat =
    tampilkanWaktuPulangLembur &&
    waktuKoreksi.pulangLembur !== "" &&
    waktuKoreksi.pulangLembur > lemburMaksimal;

  // Deteksi apakah tanggal terpilih jatuh pada hari libur rutin (dihitung dalam zona WIB).
  // `tanggalAbsen` adalah tanggal kalender "YYYY-MM-DD", jadi langsung pakai
  // `getDayIndexInJakarta` (sumber tunggal yang sama dengan sisi server) agar
  // weekday-nya sesuai hari kalender tanggal terpilih, bukan instans D-1.
  const hariWibTerpilih = getDayIndexInJakarta(tanggalAbsen || undefined);
  const DAY_NAMES_WIB = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  const namaHariWib = hariWibTerpilih >= 0 ? DAY_NAMES_WIB[hariWibTerpilih] : "";
  const isRoutineHoliday = namaHariWib !== "" && routineHolidayDays.includes(namaHariWib);
  const hasDataForSelectedDate = availableDates.includes(tanggalAbsen);

  // Deteksi apakah tanggal terpilih jatuh di dalam rentang hari libur spesifik
  // (nasional / khusus / cuti bersama). Aturan overlap disamakan dengan sisi
  // server (`isHoliday`): batas hari WIB dayStart..dayEndExclusive harus
  // beririsan dengan [tanggalMulai, tanggalSelesai] yang disimpan sebagai
  // tengah-malam UTC.
  const selectedDayDate = tanggalAbsen ? new Date(`${tanggalAbsen}T00:00:00Z`) : null;
  const selectedBounds = selectedDayDate ? getJakartaDayBounds(selectedDayDate) : null;
  const matchingSpecificHoliday = selectedBounds
    ? specificHolidays.find((h) => {
        const start = new Date(h.tanggalMulai).getTime();
        const end = new Date(h.tanggalSelesai).getTime();
        // Mirip isHoliday: tanggalMulai < dayEndExclusive AND tanggalSelesai >= dayStart
        return start < selectedBounds.dayEndExclusive.getTime() && end >= selectedBounds.dayStart.getTime();
      })
    : undefined;
  const isSpecificHoliday = Boolean(matchingSpecificHoliday);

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

      {cancelTarget && (
        <Modal onClose={() => !cancelBusy && setCancelTarget(null)}>
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-rose-100">
                <Ban className="h-6 w-6 text-rose-600" />
              </div>
              <div>
                <h3 className="text-lg font-extrabold text-slate-900">
                  Batalkan Koreksi?
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  {cancelTarget.label}. Data absensi akan dikembalikan ke nilai
                  sebelum koreksi diterapkan.
                </p>
              </div>
            </div>

            <Field label="Alasan Pembatalan" required hint="Wajib diisi · Maks. 500 karakter">
              <TextArea
                rows={3}
                placeholder="Jelaskan alasan pembatalan koreksi..."
                value={cancelAlasan}
                onChange={(e) => setCancelAlasan(e.target.value)}
              />
            </Field>

            {cancelError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                {cancelError}
              </div>
            )}

            <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                disabled={cancelBusy}
                className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                Kembali
              </button>
              <button
                type="button"
                onClick={handleKonfirmasiBatalkan}
                disabled={cancelBusy || cancelAlasan.trim().length === 0}
                className="rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-bold text-white shadow-glow transition-colors hover:bg-rose-700 disabled:opacity-50"
              >
                {cancelBusy ? "Memproses..." : "Batalkan Koreksi"}
              </button>
            </div>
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
                setCorrectionErrorDates(null);
                setIsSubmitting(true);

                // Hari libur rutin tidak bisa dikoreksi — blokir langsung di form
                if (isRoutineHoliday) {
                  setErrorMessage(
                    `Tanggal tersebut adalah hari libur rutin (${namaHariWib}) sehingga tidak dapat dikoreksi.`
                  );
                  setIsSubmitting(false);
                  return;
                }

                // Hari libur spesifik (nasional/khusus/cuti bersama) juga bukan
                // hari kerja — blokir langsung di form.
                if (isSpecificHoliday && matchingSpecificHoliday) {
                  setErrorMessage(
                    `Tanggal tersebut jatuh pada hari libur "${matchingSpecificHoliday.nama}" sehingga tidak dapat dikoreksi.`
                  );
                  setIsSubmitting(false);
                  return;
                }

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
                if (
                  !waktuKoreksi.pulang &&
                  (["koreksi-pulang", "koreksi-keduanya"].includes(koreksiType) || lemburButuhIsiJamPulang)
                ) {
                  setErrorMessage("Waktu pulang harus diisi");
                  setIsSubmitting(false);
                  return;
                }
                if (!waktuKoreksi.pulangLembur && ["koreksi-pulang-lembur"].includes(koreksiType)) {
                  setErrorMessage("Waktu pulang lembur harus diisi");
                  setIsSubmitting(false);
                  return;
                }
                if (isPulangLemburTerlaluLambat) {
                  setErrorMessage(`Jam pulang lembur maksimal ${lemburMaksimal} WIB`);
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
                      // Untuk koreksi pulang lembur, bila tanggal terpilih sudah
                      // punya jamPulang field-nya disembunyikan dan nilai lama
                      // (bisa tersisa dari tanggal lain) JANGAN dikirim — server
                      // mempertahankan jamPulang yang ada.
                      jamPulangBaru:
                        koreksiType === "koreksi-pulang-lembur" && tanggalTerpilihPulangSudahAda
                          ? null
                          : waktuKoreksi.pulang || null,
                      jamPulangLemburBaru: waktuKoreksi.pulangLembur || null,
                    }),
                  });

                  const result = await response.json() as {
                    error?: string;
                    availableDates?: string[];
                  };

                  if (!response.ok) {
                    // Jika server mengirim daftar tanggal tersedia, tampilkan sebagai panduan
                    if (Array.isArray(result.availableDates) && result.availableDates.length > 0) {
                      setCorrectionErrorDates(result.availableDates);
                    }
                    throw new Error(result.error || 'Gagal menyimpan koreksi');
                  }

                  setShowSuccess(true);
                  resetForm();
                  // Koreksi baru tersimpan — muat ulang daftar riwayat.
                  refreshRiwayatKoreksi();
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
                  <p>{errorMessage}</p>
                  {correctionErrorDates && correctionErrorDates.length > 0 && (
                    <div className="mt-2 border-t border-rose-200 pt-2">
                      <p className="font-bold">Tanggal yang memiliki data absensi:</p>
                      <ul className="mt-1 list-inside list-disc text-xs">
                        {correctionErrorDates.map((date) => (
                          <li key={date}>{date}</li>
                        ))}
                      </ul>
                    </div>
                  )}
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
                <div>
                  <Field label="Tanggal Absen" required>
                    <TextInput icon={CalendarDays} type="date" value={tanggalAbsen} onChange={(e) => setTanggalAbsen(e.target.value)} max={tanggalMaksAbsen} />
                  </Field>
                  {selectedEmployeeId && (
                    <div className="mt-2 space-y-1.5 text-xs">
                      {isLoadingAvailableDates ? (
                        <p className="text-slate-400">Memuat tanggal yang memiliki data absensi...</p>
                      ) : isRoutineHoliday ? (
                        <p className="font-semibold text-rose-600">
                          Tanggal terpilih jatuh pada hari libur rutin ({namaHariWib}) sehingga tidak dapat dikoreksi.
                        </p>
                      ) : isSpecificHoliday && matchingSpecificHoliday ? (
                        <p className="font-semibold text-rose-600">
                          Tanggal terpilih jatuh pada hari libur "{matchingSpecificHoliday.nama}" sehingga tidak dapat dikoreksi.
                        </p>
                      ) : !hasDataForSelectedDate && availableDates.length > 0 ? (
                        <p className="font-semibold text-amber-600">
                          Belum ada data absen pada tanggal ini — baris baru akan dibuat saat koreksi diterapkan.
                        </p>
                      ) : null}
                      {availableDates.length > 0 && (
                        <p className="text-slate-500">
                          Data tersedia: {availableDates.slice(0, 5).join(", ")}
                          {availableDates.length > 5 && ` (+${availableDates.length - 5} lainnya)`}
                        </p>
                      )}
                    </div>
                  )}
                </div>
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
                  <Field label="Waktu Pulang Lembur Seharusnya" required hint={`Format 24 jam (HH:MM) · Maksimal ${lemburMaksimal} WIB`}>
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
                    {isPulangLemburTerlaluLambat && (
                      <p className="text-xs font-semibold text-rose-600">
                        Jam pulang lembur maksimal {lemburMaksimal} WIB
                      </p>
                    )}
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
                  onClick={() => resetForm()}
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

        {/* ============ Riwayat Koreksi Absensi ============ */}
        <div className="mt-8">
          <Card>
            <CardHeader
              title="Riwayat Koreksi"
              subtitle="Daftar koreksi absensi beserta statusnya"
              icon={History}
              iconColor="slate"
            />
            <CardBody>
              {/* Filter: seluruhnya diterapkan di server. */}
              <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Karyawan">
                  <SelectInput
                    placeholder="Semua karyawan"
                    value={filterRiwayatEmployeeId}
                    onChange={(value) => setFilterRiwayatEmployeeId(value)}
                    options={isLoadingEmployees
                      ? [{ value: "", label: "Memuat karyawan..." }]
                      : [
                          { value: "", label: "Semua karyawan" },
                          ...employees.map(emp => ({
                            value: emp.id,
                            label: `${emp.name} - ${emp.nip}`
                          }))
                        ]}
                    disabled={isLoadingEmployees}
                  />
                </Field>
                <Field label="Tanggal">
                  <TextInput
                    icon={CalendarDays}
                    type="date"
                    value={filterRiwayatTanggal}
                    onChange={(e) => setFilterRiwayatTanggal(e.target.value)}
                    max={tanggalMaksFilterRiwayat}
                  />
                </Field>
                <Field label="Jenis">
                  <SelectInput
                    placeholder="Semua jenis"
                    value={filterRiwayatJenis}
                    onChange={(value) => setFilterRiwayatJenis(value)}
                    options={[
                      { value: "", label: "Semua jenis" },
                      ...Object.entries(JENIS_KOREKSI_LABELS).map(([value, label]) => ({
                        value,
                        label,
                      })),
                    ]}
                  />
                </Field>
                <Field label="Status">
                  <SelectInput
                    placeholder="Semua status"
                    value={filterRiwayatStatus}
                    onChange={(value) => setFilterRiwayatStatus(value)}
                    options={[
                      { value: "", label: "Semua status" },
                      { value: "pending", label: "Menunggu" },
                      { value: "approved", label: "Disetujui" },
                      { value: "rejected", label: "Ditolak" },
                      { value: "dibatalkan", label: "Dibatalkan" },
                    ]}
                  />
                </Field>
              </div>

              {riwayatError && (
                <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                  {riwayatError}
                </div>
              )}

              {riwayatLoading ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  Memuat riwayat koreksi...
                </div>
              ) : riwayatKoreksi.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  {filterRiwayatEmployeeId || filterRiwayatTanggal || filterRiwayatJenis || filterRiwayatStatus
                    ? "Tidak ada koreksi yang cocok dengan filter"
                    : "Belum ada koreksi absensi"}
                </div>
              ) : (
                <div className="space-y-3">
                  {riwayatKoreksi.map((row) => (
                    <div
                      key={row.id}
                      className="rounded-xl border border-slate-200 bg-white p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900">
                            {row.employee?.name ?? "Karyawan tidak diketahui"}
                            {row.employee?.nip && (
                              <span className="ml-2 font-medium text-slate-500">
                                NIP {row.employee.nip}
                              </span>
                            )}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {attendanceDateToJakartaString(row.tanggal)} ·{" "}
                            {JENIS_KOREKSI_LABELS[row.jenisKoreksi] ?? row.jenisKoreksi}
                          </p>
                        </div>
                        <StatusBadge status={row.status as StatusType} />
                      </div>

                      {row.deskripsi && (
                        <p className="mt-2 text-xs text-slate-600">
                          <span className="font-semibold text-slate-700">Alasan: </span>
                          {row.deskripsi}
                        </p>
                      )}
                      {row.status === "dibatalkan" && row.alasanPembatalan && (
                        <p className="mt-1 text-xs text-slate-500">
                          <span className="font-semibold text-slate-600">
                            Dibatalkan:{" "}
                          </span>
                          {row.alasanPembatalan}
                          {row.dibatalkanPada && ` pada ${formatTimeInJakarta(row.dibatalkanPada)}`}
                        </p>
                      )}

                      {row.status === "approved" && (
                        <div className="mt-3 flex justify-end">
                          <OutlineActionButton
                            tone="red"
                            icon={Ban}
                            onClick={() => bukaKonfirmasiBatalkan(row)}
                          >
                            Batalkan
                          </OutlineActionButton>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Paginasi */}
              {riwayatTotalPages > 1 && !riwayatLoading && (
                <div className="mt-4 flex items-center justify-between">
                  <p className="text-xs text-slate-500">
                    Hal. {riwayatPage} dari {riwayatTotalPages} · {riwayatTotal} koreksi
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => goToRiwayatPage(riwayatPage - 1)}
                      disabled={riwayatPage <= 1}
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => goToRiwayatPage(riwayatPage + 1)}
                      disabled={riwayatPage >= riwayatTotalPages}
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}

              {(filterRiwayatEmployeeId ||
                filterRiwayatTanggal ||
                filterRiwayatJenis ||
                filterRiwayatStatus) && (
                <div className="mt-4 flex justify-end">
                  <OutlineActionButton tone="blue" icon={Filter} onClick={resetFiltersRiwayat}>
                    Reset Filter
                  </OutlineActionButton>
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
