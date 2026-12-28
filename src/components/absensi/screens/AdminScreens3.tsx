"use client";

import * as React from "react";
import {
  CalendarRange,
  Plus,
  PencilLine,
  Trash2,
  CheckCircle2,
  FileText,
  Download,
  Filter,
  Search,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Navigation,
  CalendarDays,
  Clock,
  User,
  Mail,
  Phone,
  Lock,
  Eye,
  EyeOff,
  ShieldCheck,
  Settings,
  Briefcase,
  CalendarCheck,
  ClipboardList,
  Loader2,
} from "lucide-react";
import type { StatusType } from "../shared/ui";
import {
  Card,
  CardBody,
  CardHeader,
  KpiCard,
  OutlineActionButton,
  BlueButton,
  PrimaryButton,
  InfoRow,
  StatusBadge,
} from "../shared/ui";
import { Field, TextInput, TextArea, SelectInput } from "../shared/form";
import { Modal } from "./AbsensiScreen";
import type { LaporanRow, DetailLaporanRow } from "../shared/data";
import { holidayApi, scheduleApi, employeeApi, gpsApi, reportApi, routineHolidayApi } from "../shared/api";
import { generateLaporanRekapPdf, generateDetailLaporanPdf } from "@/services/pdf-generator.service";
import { LeafletMap } from "../shared/LeafletMap";
import type { ScreenId } from "../navigation";
import { cn, formatTimeInJakarta, normalizeScheduleTime, getCurrentYearInJakarta, getAvailableReportYears, getHolidayTimeStatus } from "@/lib/utils";

/* =============== Manajemen Hari Libur - List =============== */

export function HariLiburList({
  onNavigate,
}: {
  onNavigate?: (s: ScreenId, extras?: { holidayId?: string }) => void;
}) {
  const [showDelete, setShowDelete] = React.useState<number | null>(null);
  const [deleteImpact, setDeleteImpact] = React.useState<{ count: number; details: any[] } | null>(null);
  const [holidays, setHolidays] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [jenisFilter, setJenisFilter] = React.useState<
    "rutin" | "nasional" | "khusus" | "collective_leave" | undefined
  >(undefined);
  const [yearFilter, setYearFilter] = React.useState<string>(
    String(new Date().getFullYear()),
  );

  const jenisColor = (j: string) =>
    j === "rutin"
      ? "bg-slate-100 text-slate-700"
      : j === "nasional"
        ? "bg-blue-100 text-blue-700"
        : j === "collective_leave"
          ? "bg-emerald-100 text-emerald-700"
          : "bg-teal-100 text-teal-700";

  const jenisLabel = (j: string) => {
    // Display 'collective_leave' as "Nasional" per requirement
    if (j === "collective_leave") return "Nasional";
    return j === "rutin"
      ? "Rutin"
      : j === "nasional"
        ? "Nasional"
        : "Khusus";
  };

  const fetchHolidays = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await holidayApi.getAll(jenisFilter, yearFilter || undefined);
      setHolidays(result.data);
    } catch (err: any) {
      setError(err.message || "Gagal memuat data hari libur");
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await holidayApi.delete(id.toString());
      await fetchHolidays();
    } catch (err: any) {
      // error handling
    }
  };

  const handleDeleteClick = async (id: number) => {
    try {
      // Fetch attendance impact before showing delete confirmation
      const response = await fetch(`/api/admin/holidays/${id}/impact`);
      if (response.ok) {
        const impact = await response.json();
        setDeleteImpact(impact);
      } else {
        setDeleteImpact({ count: 0, details: [] });
      }
      setShowDelete(id);
    } catch (err: any) {
      console.error('Failed to check delete impact:', err);
      setDeleteImpact({ count: 0, details: [] });
      setShowDelete(id);
    }
  };

  const stats = React.useMemo(() => {
    const stats = { nasional: 0, khusus: 0, rutin: 0 };
    holidays.forEach((h) => {
      // Combine 'nasional' and 'collective_leave' for "Libur Nasional" display (cuti bersama)
      if (h.jenis === "nasional" || h.jenis === "collective_leave") stats.nasional++;
      if (h.jenis === "khusus") stats.khusus++;
      if (h.jenis === "rutin") stats.rutin++;
    });
    return stats;
  }, [holidays]);

  React.useEffect(() => {
    fetchHolidays();
  }, [jenisFilter, yearFilter]);

  return (
    <div className="space-y-6">
      {showDelete !== null && (
        <Modal onClose={() => { setShowDelete(null); setDeleteImpact(null); }}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-rose-100">
              <Trash2 className="h-9 w-9 text-rose-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              Hapus Hari Libur?
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Hari libur akan dihapus dari sistem.
            </p>
            {deleteImpact && deleteImpact.count > 0 && (
              <div className="mt-4 p-4 bg-amber-50 border border-amber-200 rounded-xl text-left">
                <div className="flex items-center gap-2 text-amber-800 mb-2">
                  <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                  </svg>
                  <span className="font-bold">Perhatian: Ada Data Kehadiran Terkait</span>
                </div>
                <p className="text-sm text-amber-700 mb-2">
                  Jika hari libur dihapus, tanggal tersebut akan kembali dihitung sebagai hari kerja dalam laporan.
                </p>
                <p className="text-sm font-semibold text-amber-800">
                  Data kehadiran karyawan tetap tersimpan dan tidak akan terhapus.
                </p>
              </div>
            )}
            <div className="mt-5 flex gap-2">
              <button
                onClick={() => { setShowDelete(null); setDeleteImpact(null); }}
                className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-600"
              >
                Batal
              </button>
              <button
                onClick={() => {
                  handleDelete(showDelete);
                  setShowDelete(null);
                  setDeleteImpact(null);
                }}
                className="flex-1 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-700"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </Modal>
      )}

      {loading && (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
        </div>
      )}

      {error && (
        <div className="rounded-lg bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      {!loading && !error && (
        <>
          {/* Stats */}
          <div className="grid grid-cols-3 gap-3">
            <KpiCard
              label="Libur Nasional"
              value={stats.nasional}
              icon={CalendarRange}
              tone="blue"
            />
            <KpiCard
              label="Libur Khusus"
              value={stats.khusus}
              icon={CalendarRange}
              tone="teal"
            />
            <KpiCard
              label="Libur Rutin"
              value={stats.rutin}
              icon={CalendarRange}
              tone="slate"
            />
          </div>

          <Card>
            <CardHeader
              title="Daftar Hari Libur"
              subtitle="Daftar hari libur yang diinput manual"
              icon={CalendarRange}
              iconColor="blue"
              action={
                <div className="flex flex-wrap gap-2 items-center w-full sm:w-auto">
                  <SelectInput
                    className="w-full sm:w-40"
                    value={jenisFilter}
                    onChange={(val) => setJenisFilter(val as any)}
                    placeholder="Semua Jenis"
                    options={[
                      { value: "", label: "Semua" },
                      { value: "rutin", label: "Rutin" },
                      { value: "nasional", label: "Nasional" },
                      { value: "collective_leave", label: "Cuti Bersama" },
                      { value: "khusus", label: "Khusus" },
                    ]}
                  />
                  <SelectInput
                    className="w-full sm:w-32"
                    value={yearFilter}
                    onChange={(val) => setYearFilter(val)}
                    placeholder="Tahun"
                    options={[
                      ...Array.from({ length: 4 }, (_, i) => {
                        const y = new Date().getFullYear() + i;
                        return { value: String(y), label: String(y) };
                      }),
                      { value: "", label: "Semua" },
                    ]}
                  />
                  <button
                    onClick={() => onNavigate?.("tambah-hari-libur")}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-blue-700 w-full sm:w-auto"
                  >
                    <Plus className="h-4 w-4" />
                    Tambah Libur
                  </button>
                </div>
              }
            />
            <CardBody className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-blue-600 text-left text-xs font-bold uppercase tracking-wider text-white">
                      <th className="px-3 py-2.5">No</th>
                      <th className="px-3 py-2.5">Nama Hari Libur</th>
                      <th className="px-3 py-2.5">Tanggal</th>
                      <th className="px-3 py-2.5">Jenis</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5">Keterangan</th>
                      <th className="px-3 py-2.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {holidays.map((h, i) => {
                      const timeStatus = getHolidayTimeStatus(h.tanggalMulai, h.tanggalSelesai);
                      const statusColor = timeStatus === 'Mendatang' ? 'bg-blue-100 text-blue-700' :
                                         timeStatus === 'Berlangsung' ? 'bg-emerald-100 text-emerald-700' :
                                         'bg-slate-100 text-slate-700';
                      return (
                      <tr key={h.id} className="hover:bg-slate-50">
                        <td className="px-3 py-3 font-medium text-slate-500">
                          {i + 1}
                        </td>
                        <td className="px-3 py-3 font-bold text-slate-900">
                          {h.nama}
                        </td>
                        <td className="px-3 py-3 text-slate-600">
                          {typeof h.tanggalMulai === "string"
                            ? new Date(h.tanggalMulai).toLocaleDateString(
                                "id-ID",
                              )
                            : new Date(h.tanggalMulai).toLocaleDateString(
                                "id-ID",
                              )}
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className={cn(
                              "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold capitalize",
                              jenisColor(h.jenis),
                            )}
                          >
                            {jenisLabel(h.jenis)}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold", statusColor)}>
                            {timeStatus}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-slate-600">
                          {h.keterangan || "-"}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center justify-end gap-2">
                            {h.jenis === "rutin" ? (
                              <>
                                <OutlineActionButton
                                  icon={PencilLine}
                                  tone="green"
                                  onClick={() =>
                                    onNavigate?.("pengaturan-hari-libur-rutin")
                                  }
                                >
                                  Edit
                                </OutlineActionButton>
                              </>
                            ) : (
                              <>
                                <OutlineActionButton
                                  icon={PencilLine}
                                  tone="green"
                                  onClick={() =>
                                    onNavigate?.("edit-hari-libur", {
                                      holidayId: h.id,
                                    })
                                  }
                                >
                                  Edit
                                </OutlineActionButton>
                                <OutlineActionButton
                                  icon={Trash2}
                                  tone="red"
                                  onClick={() => handleDeleteClick(h.id)}
                                >
                                  Hapus
                                </OutlineActionButton>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                    {holidays.length === 0 && (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-3 py-3 text-center text-slate-500"
                        >
                          Tidak ada data hari libur
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </CardBody>
          </Card>
        </>
      )}
    </div>
  );
}

/* =============== Tambah/Edit Hari Libur =============== */

export function HariLiburForm({
  mode,
  onNavigate,
  holidayId,
}: {
  mode: "tambah" | "edit";
  onNavigate?: (s: ScreenId, extras?: { holidayId?: string }) => void;
  holidayId?: string;
}) {
  const [showSuccess, setShowSuccess] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const isEdit = mode === "edit" && !!holidayId;

  // Form state
  const [nama, setNama] = React.useState("");
  const [jenis, setJenis] = React.useState<"rutin" | "nasional" | "khusus" | "collective_leave">(
    "nasional",
  );
  const [tanggalMulai, setTanggalMulai] = React.useState("");
  const [tanggalSelesai, setTanggalSelesai] = React.useState("");
  const [keterangan, setKeterangan] = React.useState("");

  // Fetch holiday data when editing
  React.useEffect(() => {
    if (mode === "edit" && holidayId) {
      let cancelled = false;
      setLoading(true);
      holidayApi
        .getById(holidayId)
        .then((holiday) => {
          if (cancelled || !holiday) return;
          setNama(holiday.nama || "");
          setJenis(holiday.jenis || "nasional");
          setKeterangan(holiday.keterangan || "");
          if (holiday.tanggalMulai) {
            const date = new Date(holiday.tanggalMulai);
            setTanggalMulai(date.toISOString().split("T")[0]);
          }
          if (holiday.tanggalSelesai) {
            const date = new Date(holiday.tanggalSelesai);
            setTanggalSelesai(date.toISOString().split("T")[0]);
          }
        })
        .catch((err: any) => {
          console.error("Gagal memuat data hari libur:", err);
          if (!cancelled) {
            setError(err?.message || "Gagal memuat data hari libur.");
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }
  }, [mode, holidayId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      if (isEdit) {
        // Update existing holiday
        await holidayApi.update(holidayId!, {
          nama,
          jenis,
          tanggalMulai: new Date(tanggalMulai),
          tanggalSelesai: new Date(tanggalSelesai),
          keterangan,
        });
      } else {
        await holidayApi.create({
          nama,
          jenis,
          tanggalMulai: new Date(tanggalMulai),
          tanggalSelesai: new Date(tanggalSelesai),
          keterangan,
        });
      }
      setShowSuccess(true);
    } catch (err: any) {
      setError(err.message || "Gagal menyimpan hari libur");
    } finally {
      setLoading(false);
    }
  };

  // Placeholder: halaman Edit Hari Libur dibuka tanpa memilih data mana yang
  // ingin diedit (mis. langsung dari menu sidebar).
  if (mode === "edit" && !holidayId) {
    return (
      <div className="space-y-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-blue-100">
            <PencilLine className="h-8 w-8 text-blue-600" />
          </div>
          <h3 className="mt-4 text-lg font-extrabold text-slate-900">
            Pilih Hari Libur untuk Diedit
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            Silakan pilih hari libur dari daftar terlebih dahulu melalui halaman Daftar Hari Libur.
          </p>
          <button
            onClick={() => onNavigate?.("manajemen-hari-libur")}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700"
          >
            Ke Daftar Hari Libur
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {showSuccess && (
        <Modal
          onClose={() => {
            setShowSuccess(false);
            onNavigate?.("manajemen-hari-libur");
          }}
        >
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100">
              <CheckCircle2 className="h-9 w-9 text-emerald-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              {isEdit ? "Hari Libur Diperbarui!" : "Hari Libur Ditambahkan!"}
            </h3>
            <button
              onClick={() => {
                setShowSuccess(false);
                onNavigate?.("manajemen-hari-libur");
              }}
              className="mt-5 w-full rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-2.5 text-sm font-bold text-white shadow-glow"
            >
              Selesai
            </button>
          </div>
        </Modal>
      )}

      {error && (
        <div className="rounded-lg bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      <div className="mx-auto max-w-2xl">
        <Card>
          <CardHeader
            title={isEdit ? "Edit Hari Libur" : "Tambah Hari Libur"}
            icon={CalendarRange}
            iconColor="blue"
          />
          <CardBody>
            <form onSubmit={handleSubmit} className="space-y-5">
              <Field label="Nama Hari Libur" required>
                <TextInput
                  icon={CalendarRange}
                  value={nama}
                  onChange={(e) => setNama(e.target.value)}
                  placeholder="Contoh: Hari Raya Idul Fitri"
                  required
                />
              </Field>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Jenis Libur" required>
                  <SelectInput
                    value={jenis}
                    onChange={(value) => setJenis(value as any)}
                    options={[
                      { value: "rutin", label: "Rutin (Setiap pekan)" },
                      { value: "nasional", label: "Nasional" },
                      { value: "collective_leave", label: "Cuti Bersama" },
                      { value: "khusus", label: "Khusus Yayasan" },
                    ]}
                  />
                </Field>
                <Field label="Tanggal Mulai" required>
                  <TextInput
                    icon={CalendarDays}
                    type="date"
                    value={tanggalMulai}
                    onChange={(e) => setTanggalMulai(e.target.value)}
                    required
                  />
                </Field>
              </div>

              <Field
                label="Tanggal Selesai"
                required
                hint="Untuk rutin: pilih hari dalam minggu"
              >
                <TextInput
                  icon={CalendarDays}
                  type="date"
                  value={tanggalSelesai}
                  onChange={(e) => setTanggalSelesai(e.target.value)}
                  required
                />
              </Field>

              <Field label="Keterangan" hint="Opsional">
                <TextArea
                  rows={3}
                  value={keterangan}
                  onChange={(e) => setKeterangan(e.target.value)}
                  placeholder="Tambahkan keterangan hari libur..."
                />
              </Field>

              <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-600 hover:bg-slate-50"
                  onClick={() => onNavigate?.("manajemen-hari-libur")}
                >
                  Batal
                </button>
                <PrimaryButton
                  icon={CheckCircle2}
                  type="submit"
                  className="sm:w-auto"
                  disabled={loading}
                >
                  {loading
                    ? "Menyimpan..."
                    : isEdit
                      ? "Simpan Perubahan"
                      : "Tambah Hari Libur"}
                </PrimaryButton>
              </div>
            </form>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

/* =============== Laporan Rekap Kehadiran Bulanan =============== */

export function LaporanRekap({
  onNavigate,
}: {
  onNavigate?: (s: ScreenId) => void;
}) {
  const [data, setData] = React.useState<LaporanRow[]>([]);
  const [selectedBulan, setSelectedBulan] = React.useState<string>(
    (new Date().getMonth() + 1).toString(),
  );
  const [selectedTahun, setSelectedTahun] = React.useState<string>(
    String(getCurrentYearInJakarta()),
  );
  const [periode, setPeriode] = React.useState<"bulanan" | "tahunan">("bulanan");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [totalKaryawan, setTotalKaryawan] = React.useState(0);
  const [hariKerja, setHariKerja] = React.useState<number | null>(null);

  const fetchData = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await reportApi.getRekap({
        bulan: parseInt(selectedBulan),
        tahun: parseInt(selectedTahun),
        periode,
      });
      setData(result.data);
      setTotalKaryawan(result.totalKaryawan);
      setHariKerja(result.hariKerja ?? null);
    } catch (err: any) {
      setError(err.message || "Gagal memuat laporan rekap");
    } finally {
      setLoading(false);
    }
  }, [selectedBulan, selectedTahun, periode]);

  // Muat ulang data saat pertama kali dibuka dan saat filter berubah
  // (termasuk peralihan Periode Bulanan/Tahunan, agar rekap tahunan
  // memuat data Januari - Desember, bukan hanya bulan berjalan).
  React.useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleExportPdf = async () => {
    if (data.length === 0) return;
    generateLaporanRekapPdf(data, {
      bulan: parseInt(selectedBulan),
      tahun: parseInt(selectedTahun),
      periode,
      totalKaryawan,
      hariKerja: hariKerja ?? undefined,
    });
  };

  const getBulanNama = (b: string) => {
    const names = [
      "Januari",
      "Februari",
      "Maret",
      "April",
      "Mei",
      "Juni",
      "Juli",
      "Agustus",
      "September",
      "Oktober",
      "November",
      "Desember",
    ];
    return names[parseInt(b) - 1];
  };

  return (
    <div className="space-y-6">
      {/* Report type selector - same as Detail Laporan page */}
      <Card>
        <CardBody>
          <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:gap-8">
            {/* Jenis Laporan - simple vertical card selector */}
            <div className="lg:w-80 lg:shrink-0 lg:border-r lg:border-slate-200 lg:pr-8">
              <div className="mb-3 flex items-center gap-2">
                <ClipboardList className="h-4 w-4 text-emerald-600" />
                <p className="text-sm font-bold text-slate-700">
                  Pilih Jenis Laporan
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {/* Kehadiran Bulanan - selected (current page) */}
                <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-emerald-500 bg-emerald-50 p-5 text-center">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-emerald-600">
                    <CalendarDays className="h-6 w-6" />
                  </div>
                  <span className="text-sm font-bold leading-tight text-slate-900">
                    Kehadiran Bulanan
                  </span>
                </div>
                {/* Detail Laporan - click to navigate */}
                <button
                  onClick={() => onNavigate?.("detail-laporan")}
                  className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-center transition-colors hover:border-slate-300"
                >
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-50 text-slate-400">
                    <FileText className="h-6 w-6" />
                  </div>
                  <span className="text-sm font-bold leading-tight text-slate-500">
                    Detail Laporan
                  </span>
                </button>
              </div>
            </div>

            {/* Filter Laporan */}
            <div className="flex-1">
              <div className="mb-3 flex items-center gap-2">
                <Filter className="h-4 w-4 text-blue-600" />
                <p className="text-sm font-bold text-slate-700">
                  Filter Laporan
                </p>
              </div>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Periode
                  </label>
                  <div className="flex overflow-hidden rounded-xl border border-slate-200 bg-slate-100 p-1">
                    <button
                      onClick={() => setPeriode("bulanan")}
                      className={cn(
                        "rounded-lg px-4 py-2 text-xs font-bold transition-colors",
                        periode === "bulanan"
                          ? "bg-white text-emerald-600 shadow-sm"
                          : "text-slate-500 hover:text-slate-700",
                      )}
                    >
                      Bulanan
                    </button>
                    <button
                      onClick={() => setPeriode("tahunan")}
                      className={cn(
                        "rounded-lg px-4 py-2 text-xs font-bold transition-colors",
                        periode === "tahunan"
                          ? "bg-white text-emerald-600 shadow-sm"
                          : "text-slate-500 hover:text-slate-700",
                      )}
                    >
                      Tahunan
                    </button>
                  </div>
                </div>
                {periode === "bulanan" && (
                  <div className="flex-1">
                    <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                      Bulan
                    </label>
                    <SelectInput
                      value={selectedBulan}
                      onChange={(v) => setSelectedBulan(v)}
                      options={[
                        { value: "1", label: "Januari" },
                        { value: "2", label: "Februari" },
                        { value: "3", label: "Maret" },
                        { value: "4", label: "April" },
                        { value: "5", label: "Mei" },
                        { value: "6", label: "Juni" },
                        { value: "7", label: "Juli" },
                        { value: "8", label: "Agustus" },
                        { value: "9", label: "September" },
                        { value: "10", label: "Oktober" },
                        { value: "11", label: "November" },
                        { value: "12", label: "Desember" },
                      ]}
                    />
                  </div>
                )}
                <div className="flex-1">
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                    Tahun
                  </label>
                  <SelectInput
                    value={selectedTahun}
                    onChange={(v) => setSelectedTahun(v)}
                    options={getAvailableReportYears().map((y) => ({ value: String(y), label: String(y) }))}
                  />
                </div>
              </div>
              <div className="mt-3 flex justify-center gap-3">
                <button
                  onClick={fetchData}
                  disabled={loading}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
                >
                  {loading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                  Tampilkan
                </button>
                <button
                  onClick={handleExportPdf}
                  disabled={loading || data.length === 0}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 bg-white px-5 py-2.5 text-sm font-bold text-rose-600 transition-colors hover:bg-rose-50 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  Ekspor PDF
                </button>
              </div>
            </div>
          </div>
        </CardBody>
      </Card>

      {error && (
        <div className="rounded-xl bg-rose-50 p-4 text-sm font-bold text-rose-600 border border-rose-100">
          {error}
        </div>
      )}

      {/* Report header */}
      <Card>
        <CardBody>
          <div className="flex flex-col items-center text-center">
            <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-green-600 text-white shadow-sm">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <h2 className="text-lg font-extrabold text-slate-900">
              Yayasan Al-Maghfirah
            </h2>
            <p className="text-sm font-semibold text-slate-600">
              Laporan Rekap Kehadiran Karyawan
            </p>
            <p className="text-xs text-slate-500">
              Periode: {periode === "tahunan" ? `Januari - Desember ${selectedTahun}` : `${getBulanNama(selectedBulan)} ${selectedTahun}`}
            </p>
          </div>
        </CardBody>
      </Card>

      {/* Table */}
      <Card>
        <CardHeader
          title="Rekap Kehadiran"
          icon={FileText}
          iconColor="blue"
          action={
            <span className="text-xs text-slate-500">
              Total Karyawan: <b className="text-slate-700">{totalKaryawan} karyawan</b> | Hari Kerja: {hariKerja != null ? <b className="text-blue-700">{hariKerja}</b> : <b className="text-slate-300">0</b>} hari
            </span>
          }
        />
        <CardBody className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-blue-600 text-left text-xs font-bold uppercase tracking-wider text-white">
                  <th className="px-3 py-2.5">No</th>
                  <th className="px-3 py-2.5">Nama</th>
                  <th className="px-3 py-2.5">NIP</th>
                  <th className="px-3 py-2.5">Jabatan</th>
                  <th className="px-3 py-2.5 text-center">Hadir</th>
                  <th className="px-3 py-2.5 text-center">Terlambat</th>
                  <th className="px-3 py-2.5 text-center">T. Hadir</th>
                  <th className="px-3 py-2.5 text-center">Izin</th>
                  <th className="px-3 py-2.5 text-center">Sakit</th>
                  <th className="px-3 py-2.5 text-center">Cuti</th>
                  <th className="px-3 py-2.5 text-center">P. Dinas</th>
                  <th className="px-3 py-2.5 text-center">Lembur</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.length > 0 ? (
                  data.map((l, i) => (
                    <tr key={l.id} className="hover:bg-slate-50">
                      <td className="px-3 py-3 font-medium text-slate-500">
                        {i + 1}
                      </td>
                      <td className="px-3 py-3 font-bold text-slate-900">
                        {l.nama}
                      </td>
                      <td className="px-3 py-3 text-slate-600">{l.nip}</td>
                      <td className="px-3 py-3 text-slate-600">{l.jabatan}</td>
                      <td className="px-3 py-3 text-center font-bold text-emerald-700">
                        {l.hadir}
                      </td>
                      <td className="px-3 py-3 text-center font-bold text-amber-700">
                        {l.terlambat}
                      </td>
                      <td className="px-3 py-3 text-center font-bold text-rose-700">
                        {l.tidakHadir}
                      </td>
                      <td className="px-3 py-3 text-center text-slate-700">
                        {l.izin}
                      </td>
                      <td className="px-3 py-3 text-center text-slate-700">
                        {l.sakit}
                      </td>
                      <td className="px-3 py-3 text-center text-slate-700">
                        {l.cuti}
                      </td>
                      <td className="px-3 py-3 text-center font-bold text-violet-700">
                        {l.perjalananDinas ?? 0}
                      </td>
                      <td className="px-3 py-3 text-center font-bold text-blue-700">
                        {l.lembur}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan={12}
                      className="px-3 py-10 text-center text-slate-500"
                    >
                      {loading
                        ? "Memuat data..."
                        : "Tidak ada data untuk periode ini"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3">
            <span className="text-xs text-slate-500">
              Dicetak: {new Date().toLocaleDateString("id-ID")}
            </span>
            <div className="flex items-center gap-1.5">
              <button className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-sm font-bold text-white">
                1
              </button>
              <button className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500">
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}

/* =============== Pengaturan Lokasi GPS =============== */

export function GpsList({
  onNavigate,
}: {
  onNavigate?: (s: ScreenId, extras?: { locationId?: string }) => void;
}) {
  const [showDelete, setShowDelete] = React.useState<number | null>(null);
  const [gpsLocations, setGpsLocations] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const fetchLocations = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await gpsApi.getAll();
      setGpsLocations(result.data || []);
    } catch (err: any) {
      setError(err.message || "Gagal memuat data lokasi GPS");
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await gpsApi.delete(id.toString());
      await fetchLocations();
    } catch (err: any) {
      setError(err.message || "Gagal menghapus lokasi GPS");
    }
  };

  React.useEffect(() => {
    fetchLocations();
  }, []);

  const handleEdit = (locationId: string) => {
    // onNavigate?.("edit-lokasi-gps", { locationId });
  };

  const handleDeleteClick = (id: number) => {
    setShowDelete(id);
  };

  return (
    <div className="space-y-6">
      {showDelete !== null && (
        <Modal onClose={() => setShowDelete(null)}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-rose-100">
              <Trash2 className="h-9 w-9 text-rose-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              Hapus Titik GPS?
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Titik GPS akan dihapus. Data absensi historis tetap menyimpan
              snapshot koordinat.
            </p>
            <div className="mt-5 flex gap-2">
              <button
                onClick={() => setShowDelete(null)}
                className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-600"
              >
                Batal
              </button>
              <button
                onClick={() => {
                  handleDelete(showDelete.toString());
                  setShowDelete(null);
                }}
                className="flex-1 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-700"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </Modal>
      )}

      {loading && (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
        </div>
      )}

      {error && (
        <div className="rounded-lg bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      {!loading && !error && (
        <Card>
          <CardHeader
            title="Daftar Titik Lokasi GPS"
            icon={MapPin}
            iconColor="green"
            action={
              <button
                onClick={() => onNavigate?.("tambah-lokasi-gps")}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-blue-700"
              >
                <Plus className="h-4 w-4" />
                Tambah Lokasi
              </button>
            }
          />
          <CardBody className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-blue-600 text-left text-xs font-bold uppercase tracking-wider text-white">
                    <th className="px-3 py-2.5">No</th>
                    <th className="px-3 py-2.5">Nama Lokasi</th>
                    <th className="px-3 py-2.5">Latitude</th>
                    <th className="px-3 py-2.5">Longitude</th>
                    <th className="px-3 py-2.5">Radius</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {gpsLocations.map((g, i) => (
                    <tr key={g.id} className="hover:bg-slate-50">
                      <td className="px-3 py-3 font-medium text-slate-500">
                        {i + 1}
                      </td>
                      <td className="px-3 py-3 font-bold text-slate-900">
                        {g.nama}
                      </td>
                      <td className="px-3 py-3 text-slate-600">
                        {g.latitude.toFixed(6)}
                      </td>
                      <td className="px-3 py-3 text-slate-600">
                        {g.longitude.toFixed(6)}
                      </td>
                      <td className="px-3 py-3 text-slate-600">{g.radius} m</td>
                      <td className="px-3 py-3">
                        <StatusBadge
                          status={g.isActive ? "approved" : "rejected"}
                        />
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center justify-end gap-2">
                          <OutlineActionButton
                            icon={Trash2}
                            tone="red"
                            onClick={() => handleDeleteClick(g.id)}
                          >
                            Hapus
                          </OutlineActionButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {gpsLocations.length === 0 && (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-3 py-3 text-center text-slate-500"
                      >
                        Tidak ada data lokasi GPS
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardBody>
        </Card>
      )}
    </div>
  );
}

export function GpsForm({
  onNavigate,
}: {
  onNavigate?: (s: ScreenId) => void;
}) {
  const [showSuccess, setShowSuccess] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [coords, setCoords] = React.useState<{
    lat: string;
    lng: string;
  } | null>(null);
  const [detecting, setDetecting] = React.useState(false);
  const [detectError, setDetectError] = React.useState<string | null>(null);

  // Form state
  const [nama, setNama] = React.useState("");
  const [radius, setRadius] = React.useState("100");
  const [latitude, setLatitude] = React.useState("");
  const [longitude, setLongitude] = React.useState("");

  const detectLocation = () => {
    setDetecting(true);
    setDetectError(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setDetectError("Geolokasi tidak didukung browser ini.");
      setDetecting(false);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(7);
        const lng = pos.coords.longitude.toFixed(7);
        setCoords({ lat, lng });
        setLatitude(lat);
        setLongitude(lng);
        setDetecting(false);
      },
      (err) => {
        setDetectError(
          err.code === err.PERMISSION_DENIED
            ? "Akses lokasi ditolak. Izinkan akses lokasi pada browser."
            : "Gagal mendeteksi lokasi. Pastikan GPS aktif.",
        );
        setDetecting(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const radiusNum = parseInt(radius, 10);
      if (isNaN(radiusNum) || radiusNum < 10 || radiusNum > 10000) {
        setError("Radius harus antara 10 dan 10000 meter.");
        return;
      }
      const data = {
        nama,
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude),
        radius: radiusNum,
        isActive: true,
      };

      await gpsApi.create(data);
      setShowSuccess(true);
    } catch (err: any) {
      setError(err.message || "Gagal menyimpan lokasi GPS");
    } finally {
      setLoading(false);
    }
  };

  const handleMapClick = (lat: number, lng: number) => {
    setLatitude(lat.toFixed(7));
    setLongitude(lng.toFixed(7));
    setCoords({ lat: lat.toFixed(7), lng: lng.toFixed(7) });
  };

  const currentLatitude = coords?.lat ?? latitude;
  const currentLongitude = coords?.lng ?? longitude;

  return (
    <div className="space-y-6">
      {showSuccess && (
        <Modal
          onClose={() => {
            setShowSuccess(false);
            onNavigate?.("pengaturan-lokasi-gps");
          }}
        >
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100">
              <CheckCircle2 className="h-9 w-9 text-emerald-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              Lokasi Ditambahkan!
            </h3>
            <button
              onClick={() => {
                setShowSuccess(false);
                onNavigate?.("pengaturan-lokasi-gps");
              }}
              className="mt-5 w-full rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-2.5 text-sm font-bold text-white shadow-glow"
            >
              Selesai
            </button>
          </div>
        </Modal>
      )}

      {error && (
        <div className="rounded-lg bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      <div className="mx-auto max-w-4xl">
        <Card>
          <CardHeader
            title="Tambah Lokasi GPS"
            icon={MapPin}
            iconColor="green"
          />
          <CardBody>
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Deteksi Lokasi Terkini */}
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-emerald-600 shadow-sm">
                      <Navigation className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        Deteksi Lokasi Terkini
                      </p>
                      <p className="text-xs text-slate-600">
                        Ambil koordinat GPS perangkat secara otomatis tanpa
                        input manual.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={detectLocation}
                    disabled={detecting}
                    className={cn(
                      "inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold transition-colors",
                      detecting
                        ? "cursor-not-allowed bg-slate-300 text-slate-500"
                        : "bg-emerald-600 text-white hover:bg-emerald-700",
                    )}
                  >
                    <Navigation className="h-4 w-4" />
                    {detecting ? "Mendeteksi..." : "Deteksi Lokasi"}
                  </button>
                </div>
                {detectError && (
                  <p className="mt-3 rounded-lg bg-rose-100 px-3 py-2 text-xs font-semibold text-rose-700">
                    {detectError}
                  </p>
                )}
                {coords && (
                  <p className="mt-3 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-emerald-700">
                    Lokasi terdeteksi - Latitude: {coords.lat}, Longitude:{" "}
                    {coords.lng}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Nama Lokasi" required>
                  <TextInput
                    icon={MapPin}
                    value={nama}
                    onChange={(e) => setNama(e.target.value)}
                    placeholder="Contoh: Kantor Pusat"
                    required
                  />
                </Field>
                <Field
                  label="Radius (meter)"
                  required
                  hint="Default: 100m, Rentang: 10-10000"
                >
                  <TextInput
                    icon={Navigation}
                    type="number"
                    value={radius}
                    onChange={(e) => setRadius(e.target.value)}
                    required
                  />
                </Field>
                <Field label="Latitude" required hint="Rentang -90 hingga 90">
                  <TextInput
                    icon={Navigation}
                    value={latitude}
                    onChange={(e) => setLatitude(e.target.value)}
                    placeholder="Contoh: -6.2087634"
                    required
                  />
                </Field>
                <Field
                  label="Longitude"
                  required
                  hint="Rentang -180 hingga 180"
                >
                  <TextInput
                    icon={Navigation}
                    value={longitude}
                    onChange={(e) => setLongitude(e.target.value)}
                    placeholder="Contoh: 106.8455984"
                    required
                  />
                </Field>
              </div>

              {/* Leaflet Map */}
              {currentLatitude && currentLongitude && (
                <Field label="Peta Lokasi">
                  <LeafletMap
                    latitude={parseFloat(currentLatitude)}
                    longitude={parseFloat(currentLongitude)}
                    radius={parseInt(radius, 10) || 100}
                    onMapClick={handleMapClick}
                    readonly={false}
                    height="280px"
                  />
                </Field>
              )}

              <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-600 hover:bg-slate-50"
                  onClick={() => onNavigate?.("pengaturan-lokasi-gps")}
                >
                  Batal
                </button>
                <PrimaryButton
                  icon={CheckCircle2}
                  type="submit"
                  className="sm:w-auto"
                  disabled={loading}
                >
                  {loading ? "Menyimpan..." : "Tambah Lokasi"}
                </PrimaryButton>
              </div>
            </form>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

/* =============== Daftar Jadwal Kerja =============== */

export function JadwalKerjaList({
  onNavigate,
}: {
  onNavigate?: (s: ScreenId, extras?: { scheduleId?: string }) => void;
}) {
  const [schedules, setSchedules] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [employeeList, setEmployeeList] = React.useState<any[]>([]);
  const [defaultSchedule, setDefaultSchedule] = React.useState<any>(null);
  const [showDeleteModal, setShowDeleteModal] = React.useState<string | null>(
    null,
  );

  const fetchSchedules = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await scheduleApi.getAll();
      // Filter to show only custom schedules (isDefault: false)
      const customSchedules = (result.data || []).filter(s => !s.isDefault);
      setSchedules(customSchedules);
      // Store default schedule separately
      setDefaultSchedule(result.default || null);
    } catch (err: any) {
      setError(err.message || "Gagal memuat data jadwal kerja");
    } finally {
      setLoading(false);
    }
  };

  const fetchEmployees = async () => {
    try {
      const result = await employeeApi.getAll();
      setEmployeeList(result.data || []);
    } catch (err: any) {
      // fallback to empty list
    }
  };

  const getEmployeeInfo = (schedule: any) => {
    // First check if schedule has employee data included (from API with include)
    if (schedule.employees) {
      return {
        nama: schedule.employees.name || "-",
        nip: schedule.employees.nip || "-",
        jabatan: schedule.employees.jabatan || "-",
      };
    }
    // Otherwise lookup from employee list
    if (schedule.employeeId) {
      const emp = employeeList.find((e) => e.id === schedule.employeeId);
      return (
        emp || {
          nama: schedule.namaJadwal || "Unknown",
          nip: "-",
          jabatan: "-",
        }
      );
    }
    return {
      nama: schedule.namaJadwal || "Default Schedule",
      nip: "-",
      jabatan: "Default",
    };
  };

  const handleDelete = async (scheduleId: string) => {
    try {
      await scheduleApi.delete(scheduleId);
      fetchSchedules();
      setShowDeleteModal(null);
    } catch (err: any) {
      setError(err.message || "Gagal menghapus jadwal kerja");
    }
  };

  React.useEffect(() => {
    fetchSchedules();
    fetchEmployees();
  }, []);

  return (
    <div className="space-y-6">
      {loading && (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
        </div>
      )}

      {error && (
        <div className="rounded-lg bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      {!loading && !error && (
        <Card>
          <CardHeader
            title="Daftar Jadwal Kerja Custom"
            icon={Clock}
            iconColor="blue"
            action={
              <button
                onClick={() => onNavigate?.("tambah-jadwal-kerja-custom")}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-blue-700"
              >
                <Plus className="h-4 w-4" />
                Tambah Jadwal Custom
              </button>
            }
          />
          <CardBody className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-blue-600 text-left text-xs font-bold uppercase tracking-wider text-white">
                    <th className="px-3 py-2.5">No</th>
                    <th className="px-3 py-2.5">Nama</th>
                    <th className="px-3 py-2.5">NIP</th>
                    <th className="px-3 py-2.5">Jabatan</th>
                    <th className="px-3 py-2.5">Jam Masuk</th>
                    <th className="px-3 py-2.5">Jam Pulang</th>
                    <th className="px-3 py-2.5">Hari Kerja</th>
                    <th className="px-3 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {schedules.map((j, i) => {
                    // Get employee data - relation is 'employees' in schema
                    const emp = j.employees || {
                      name: "-",
                      nip: "-",
                      jabatan: "-",
                    };

                    return (
                      <tr key={j.id} className="hover:bg-slate-50">
                        <td className="px-3 py-3 font-medium text-slate-500">
                          {i + 1}
                        </td>
                        <td className="px-3 py-3 font-bold text-slate-900">
                          {emp.name || "-"}
                        </td>
                        <td className="px-3 py-3 text-slate-600">
                          {emp.nip || "-"}
                        </td>
                        <td className="px-3 py-3 text-slate-600">
                          {emp.jabatan || "-"}
                        </td>
                        <td className="px-3 py-3 font-medium text-slate-700">
                          {normalizeScheduleTime(j.jamMasuk)}
                        </td>
                        <td className="px-3 py-3 font-medium text-slate-700">
                          {normalizeScheduleTime(j.jamPulang)}
                        </td>
                        <td className="px-3 py-3 text-slate-600">
                          {j.hariKerja || "-"}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center justify-end gap-2">
                            <OutlineActionButton
                              icon={PencilLine}
                              tone="green"
                              onClick={() =>
                                onNavigate?.("edit-jadwal-kerja-custom", {
                                  scheduleId: j.id,
                                })
                              }
                            >
                              Edit
                            </OutlineActionButton>
                            <OutlineActionButton
                              icon={Trash2}
                              tone="red"
                              onClick={() => setShowDeleteModal(j.id)}
                              className="ml-2"
                            >
                              Hapus
                            </OutlineActionButton>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {schedules.length === 0 && (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-3 py-3 text-center text-slate-500"
                      >
                        {defaultSchedule
                          ? "Tidak ada jadwal kerja khusus. Semua karyawan menggunakan jadwal default."
                          : "Tidak ada jadwal kerja custom. Buat jadwal pertama!"}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardBody>
        </Card>
      )}
      {showDeleteModal && (
        <Modal onClose={() => setShowDeleteModal(null)}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-rose-100">
              <Trash2 className="h-9 w-9 text-rose-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              Yakin hapus jadwal kerja ini?
            </h3>
            <p className="mt-2 text-sm text-slate-500">
              Aksi ini tidak dapat dibatalkan.
            </p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
              <button
                onClick={() => setShowDeleteModal(null)}
                className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                onClick={async () => {
                  const schedule = schedules.find(
                    (s) => s.id === showDeleteModal,
                  );
                  if (schedule) {
                    try {
                      await scheduleApi.delete(schedule.id);
                      fetchSchedules();
                    } catch (err: any) {
                      setError(err.message || "Gagal menghapus jadwal kerja");
                    }
                  }
                  setShowDeleteModal(null);
                }}
                className="rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-rose-700"
              >
                Hapus
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

export function JadwalKerjaForm({
  mode,
  onNavigate,
  scheduleId,
}: {
  mode: "tambah" | "default" | "edit";
  onNavigate?: (s: ScreenId) => void;
  scheduleId?: string;
}) {
  const [showSuccess, setShowSuccess] = React.useState(false);
  const [submitLoading, setSubmitLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [isEdit, setIsEdit] = React.useState(mode === "edit" || !!scheduleId);
  const isDefault = mode === "default";
  const [defaultScheduleId, setDefaultScheduleId] = React.useState<string | null>(null);

  // Form state
  const [employees, setEmployees] = React.useState<
    { id: string; nama: string; nip: string }[]
  >([]);
  const [selectedEmployee, setSelectedEmployee] = React.useState<string>("");
  const [namaJadwal, setNamaJadwal] = React.useState("");
  const [jamMasuk, setJamMasuk] = React.useState("08:00");
  const [jamPulang, setJamPulang] = React.useState("17:00");
  const [hariKerja, setHariKerja] = React.useState("Senin - Jumat");
  const [toleransiTerlambat, setToleransiTerlambat] = React.useState(15);
  const [checkedHari, setCheckedHari] = React.useState<{
    [key: number]: boolean;
  }>({
    1: true,
    2: true,
    3: true,
    4: true,
    5: true,
    6: false,
    7: false,
  });

  // Fetch employees from API
  React.useEffect(() => {
    const fetchEmployees = async () => {
      try {
        const result = await employeeApi.getAll();
        setEmployees(
          result.data?.map((e: any) => ({
            id: e.id,
            nama: e.name || e.nama || "-",
            nip: e.nip || "-",
          })) || [],
        );
      } catch (err: any) {
        setError(err.message || "Gagal memuat data karyawan");
      }
    };
    if (!isDefault) {
      fetchEmployees();
    }
  }, [isDefault]);

  // Fetch default schedule ID when in default mode
  React.useEffect(() => {
    if (isDefault) {
      scheduleApi.getAll()
        .then((result: any) => {
          if (result.default) {
            setDefaultScheduleId(result.default.id);
            // Load default schedule values (normalize ISO timestamps to HH:mm)
            setJamMasuk(normalizeScheduleTime(result.default.jamMasuk));
            setJamPulang(normalizeScheduleTime(result.default.jamPulang));
            setHariKerja(result.default.hariKerja || "Senin - Jumat");
            setToleransiTerlambat(result.default.toleransiTerlambat || 15);
            // Set checked hari based on hariKerja
            const hariParts = result.default.hariKerja?.split(" - ") || ["Senin", "Jumat"];
            const hariMap: { [key: string]: number } = {
              Senin: 1, Selasa: 2, Rabu: 3, Kamis: 4,
              Jumat: 5, Sabtu: 6, Minggu: 7,
            };
            const newChecked = { 1: false, 2: false, 3: false, 4: false, 5: false, 6: false, 7: false };
            hariParts.forEach((hari: string) => {
              const dayIndex = hariMap[hari];
              if (dayIndex) newChecked[dayIndex] = true;
            });
            setCheckedHari(newChecked);
          }
        })
        .catch((err: any) => {
          setError(err.message || "Gagal memuat data jadwal default");
        });
    }
  }, [isDefault]);

  // Fetch schedule for editing (with loading state)
  React.useEffect(() => {
    if (isEdit && scheduleId) {
      scheduleApi
        .getById(scheduleId)
        .then((schedule: any) => {
          if (schedule) {
            setNamaJadwal(schedule.namaJadwal || "");
            setJamMasuk(normalizeScheduleTime(schedule.jamMasuk));
            setJamPulang(normalizeScheduleTime(schedule.jamPulang));
            setHariKerja(schedule.hariKerja || "Senin - Jumat");
            setToleransiTerlambat(schedule.toleransiTerlambat || 15);
            // Get employee ID from schedule
            setSelectedEmployee(
              schedule.employees?.id || schedule.employeeId || "",
            );
            // Set checked hari based on hariKerja
            const hariParts = schedule.hariKerja?.split(" - ") || [
              "Senin",
              "Jumat",
            ];
            const hariMap: { [key: string]: number } = {
              Senin: 1,
              Selasa: 2,
              Rabu: 3,
              Kamis: 4,
              Jumat: 5,
              Sabtu: 6,
              Minggu: 7,
            };
            const newChecked = {
              1: false,
              2: false,
              3: false,
              4: false,
              5: false,
              6: false,
              7: false,
            };
            hariParts.forEach((hari: string) => {
              const dayIndex = hariMap[hari];
              if (dayIndex) newChecked[dayIndex] = true;
            });
            setCheckedHari(newChecked);
          }
        })
        .catch((err: any) => {
          setError(err.message || "Gagal memuat data jadwal kerja");
        });
    }
  }, [isEdit, scheduleId]);

  // Sync hariKerja display with checkedHari
  React.useEffect(() => {
    const hariNames = [
      "Senin",
      "Selasa",
      "Rabu",
      "Kamis",
      "Jumat",
      "Sabtu",
      "Minggu",
    ];
    const activeDays = Object.entries(checkedHari)
      .filter(([_, v]) => v)
      .map(([k]) => hariNames[parseInt(k) - 1]);
    setHariKerja(activeDays.join(" - ") || "Senin - Jumat");
  }, [checkedHari]);

  const handleHariChange = (dayIndex: number) => {
    setCheckedHari((prev) => ({
      ...prev,
      [dayIndex]: !prev[dayIndex],
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitLoading(true);
    setError(null);

    try {
      if (isDefault) {
        // Persist the full default-schedule form. The server auto-creates
        // the default row when missing, so the ID is normally available;
        // only a failed load leaves it null.
        if (!defaultScheduleId) {
          throw new Error("Gagal memuat ID jadwal default");
        }
        await scheduleApi.setDefault(defaultScheduleId, true, {
          jamMasuk,
          jamPulang,
          hariKerja,
          toleransiTerlambat,
        });
      } else if (isEdit && scheduleId) {
        // Edit existing schedule
        await scheduleApi.update(scheduleId, {
          namaJadwal,
          jamMasuk,
          jamPulang,
          hariKerja,
          toleransiTerlambat,
          employeeId: selectedEmployee || undefined,
        });
      } else {
        if (!selectedEmployee || !namaJadwal.trim()) {
          throw new Error("Nama jadwal dan karyawan harus diisi");
        }

        await scheduleApi.create({
          employeeId: selectedEmployee,
          namaJadwal,
          jamMasuk,
          jamPulang,
          hariKerja,
          toleransiTerlambat,
        });
      }
      setShowSuccess(true);
    } catch (err: any) {
      setError(err.message || "Gagal menyimpan jadwal kerja");
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleHariClick = (hariIndex: number) => {
    handleHariChange(hariIndex);
  };

  // Placeholder: halaman Edit Jadwal Kerja Custom dibuka tanpa memilih data
  // mana yang ingin diedit (mis. langsung dari menu sidebar).
  if (mode === "edit" && !scheduleId) {
    return (
      <div className="space-y-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-blue-100">
            <PencilLine className="h-8 w-8 text-blue-600" />
          </div>
          <h3 className="mt-4 text-lg font-extrabold text-slate-900">
            Pilih Jadwal untuk Diedit
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            Silakan pilih jadwal kerja dari daftar terlebih dahulu melalui halaman Daftar Jadwal Kerja Custom.
          </p>
          <button
            onClick={() => onNavigate?.("daftar-jadwal-kerja-custom")}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700"
          >
            Ke Daftar Jadwal Kerja
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {showSuccess && (
        <Modal
          onClose={() => {
            setShowSuccess(false);
            onNavigate?.("daftar-jadwal-kerja-custom");
          }}
        >
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100">
              <CheckCircle2 className="h-9 w-9 text-emerald-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              {isDefault
                ? "Jadwal Default Disimpan!"
                : isEdit
                  ? "Jadwal Kerja Diperbarui!"
                  : "Jadwal Kerja Disimpan!"}
            </h3>
            <button
              onClick={() => {
                setShowSuccess(false);
                onNavigate?.("daftar-jadwal-kerja-custom");
              }}
              className="mt-5 w-full rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-2.5 text-sm font-bold text-white shadow-glow"
            >
              Selesai
            </button>
          </div>
        </Modal>
      )}

      {error && (
        <div className="rounded-lg bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      <div className="mx-auto max-w-2xl">
        <Card>
          <CardHeader
            title={
              isDefault
                ? "Set Default Schedule"
                : isEdit
                  ? "Edit Jadwal Kerja"
                  : "Tambah Jadwal Kerja"
            }
            icon={Clock}
            iconColor="blue"
          />
          <CardBody>
            <form onSubmit={handleSubmit} className="space-y-5">
              {!isDefault && (
                <>
                  <Field label="Nama Jadwal" required>
                    <TextInput
                      icon={User}
                      value={namaJadwal}
                      onChange={(e) => setNamaJadwal(e.target.value)}
                      placeholder="Contoh: Jadwal Reguler"
                      required
                    />
                  </Field>

                  <Field label="Karyawan" required>
                    <SelectInput
                      value={selectedEmployee}
                      onChange={(value) => setSelectedEmployee(value)}
                      placeholder="Pilih karyawan"
                      options={employees.map((emp) => ({
                        value: emp.id,
                        label: `${emp.nama} - ${emp.nip}`,
                      }))}
                      required
                    />
                  </Field>
                </>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Jam Masuk" required>
                  <TextInput
                    icon={Clock}
                    type="time"
                    value={jamMasuk}
                    onChange={(e) => setJamMasuk(e.target.value)}
                    required
                  />
                </Field>
                <Field label="Jam Pulang" required>
                  <TextInput
                    icon={Clock}
                    type="time"
                    value={jamPulang}
                    onChange={(e) => setJamPulang(e.target.value)}
                    required
                  />
                </Field>
              </div>

              {isDefault ? (
                <div className="rounded-xl bg-blue-50 p-3 text-sm">
                  <p className="font-bold text-blue-800">Hari Kerja Default</p>
                  <p className="mt-1 text-xs text-blue-700">
                    Senin, Selasa, Rabu, Kamis, Jumat (dapat diubah Admin).
                    Sabtu &amp; Minggu = Hari Libur Rutin.
                  </p>
                </div>
              ) : (
                <Field label="Hari Kerja" required>
                  <div className="grid grid-cols-7 gap-1.5">
                    {["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"].map(
                      (h, i) => (
                        <button
                          key={h}
                          type="button"
                          onClick={() => handleHariClick(i + 1)}
                          className={cn(
                            "flex h-10 items-center justify-center rounded-lg border text-xs font-bold transition-colors",
                            checkedHari[i + 1]
                              ? "bg-emerald-500 text-white border-emerald-500"
                              : "border-slate-200 bg-white text-slate-500 hover:bg-slate-100",
                          )}
                        >
                          {h}
                        </button>
                      ),
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Pilih:{" "}
                    {Object.entries(checkedHari)
                      .filter(([_, v]) => v)
                      .map(
                        ([k]) =>
                          ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"][
                            parseInt(k) - 1
                          ],
                      )
                      .join(", ") || "Tidak ada hari"}
                  </p>
                  <p className="text-xs text-slate-400">
                    Hari kerja: {hariKerja}
                  </p>
                </Field>
              )}

              <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-600 hover:bg-slate-50"
                  onClick={() => onNavigate?.("daftar-jadwal-kerja-custom")}
                >
                  Batal
                </button>
                <PrimaryButton
                  icon={CheckCircle2}
                  type="submit"
                  className="sm:w-auto"
                  disabled={submitLoading}
                >
                  {submitLoading ? "Menyimpan..." : "Simpan"}
                </PrimaryButton>
              </div>
            </form>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

/* =============== Pengaturan Hari Libur Rutin =============== */

const DAYS_OF_WEEK = [
  { value: 'Minggu', label: 'Min', shortLabel: 'Min' },
  { value: 'Senin', label: 'Sen', shortLabel: 'Sen' },
  { value: 'Selasa', label: 'Sel', shortLabel: 'Sel' },
  { value: 'Rabu', label: 'Rab', shortLabel: 'Rab' },
  { value: 'Kamis', label: 'Kam', shortLabel: 'Kam' },
  { value: 'Jumat', label: 'Jum', shortLabel: 'Jum' },
  { value: 'Sabtu', label: 'Sab', shortLabel: 'Sab' },
];

export function PengaturanHariLiburRutin({ onNavigate }: { onNavigate?: (s: ScreenId) => void }) {
  const [showSuccess, setShowSuccess] = React.useState(false);
  const [checkedHari, setCheckedHari] = React.useState<Record<number, boolean>>({});
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Day names mapping for converting API response to indices
  const DAY_TO_INDEX: Record<string, number> = {
    'Minggu': 0,
    'Senin': 1,
    'Selasa': 2,
    'Rabu': 3,
    'Kamis': 4,
    'Jumat': 5,
    'Sabtu': 6,
  };

  // Fetch current routine holiday configuration
  React.useEffect(() => {
    const fetchConfig = async () => {
      setLoading(true);
      setError(null);
      try {
        const result = await routineHolidayApi.getConfig();
        // namaHari is already an array from the API (parsed by getRoutineHolidayConfig)
        const hariArray: string[] = result.data.namaHari || [];
        const hariIndices: number[] = hariArray
          .map((h: string) => DAY_TO_INDEX[h])
          .filter((idx): idx is number => idx !== undefined);
        const newState: Record<number, boolean> = {};
        hariIndices.forEach((dayIndex: number) => {
          newState[dayIndex] = true;
        });
        setCheckedHari(newState);
      } catch (err: any) {
        setError(err.message || "Gagal memuat konfigurasi hari libur rutin");
      } finally {
        setLoading(false);
      }
    };
    fetchConfig();
  }, []);

  const handleToggle = (dayIndex: number) => {
    setCheckedHari((prev) => ({
      ...prev,
      [dayIndex]: !prev[dayIndex],
    }));
  };

  const handleSelectAll = () => {
    const allSelected = Object.values(checkedHari).every(Boolean);
    const newState: Record<number, boolean> = {};
    if (allSelected) {
      // Uncheck all
      DAYS_OF_WEEK.forEach((_, i) => {
        newState[i] = false;
      });
    } else {
      // Select all
      DAYS_OF_WEEK.forEach((_, i) => {
        newState[i] = true;
      });
    }
    setCheckedHari(newState);
  };

  const handleSimpan = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const selectedDays = DAYS_OF_WEEK
        .map((day, index) => (checkedHari[index] ? day.value : null))
        .filter((d): d is string => d !== null);

      console.log('[PengaturanHariLiburRutin] Saving days:', selectedDays);

      await routineHolidayApi.updateConfig({ days: selectedDays });
      console.log('[PengaturanHariLiburRutin] Success');
      setShowSuccess(true);
    } catch (err: any) {
      console.error('[PengaturanHariLiburRutin] Error:', err);
      setError(err.message || "Gagal menyimpan konfigurasi");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="text-center">
          <div className="mb-2 h-8 w-8 animate-spin rounded-full border-2 border-blue-600 border-t-transparent"></div>
          <p className="text-sm text-slate-500">Memuat konfigurasi hari libur rutin...</p>
        </div>
      </div>
    );
  }

  const activeCount = Object.values(checkedHari).filter(Boolean).length;

  return (
    <div className="space-y-6">
      {/* Back button */}
      {onNavigate && (
        <button
          onClick={() => onNavigate('manajemen-hari-libur')}
          className="flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200"
        >
          <ChevronLeft className="h-4 w-4" />
          Kembali
        </button>
      )}

      {showSuccess && (
        <Modal onClose={() => setShowSuccess(false)}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100">
              <CheckCircle2 className="h-9 w-9 text-emerald-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              Hari Libur Rutin Tersimpan!
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              {activeCount} hari telah diatur sebagai hari libur rutin.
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

      {error && (
        <div className="rounded-lg bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      <div className="mx-auto max-w-2xl">
        <Card>
          <CardHeader
            title="Pengaturan Hari Libur Rutin"
            icon={CalendarRange}
            iconColor="blue"
          />
          <CardBody>
            <form onSubmit={handleSimpan} className="space-y-6">
              <div>
                <p className="mb-4 text-sm text-slate-600">
                  Pilih hari-hari yang tidak wajib absen. Karyawan tidak akan diminta
                  melakukan absen pada hari-hari yang dipilih.
                </p>

                <div className="mb-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={activeCount > 0}
                      onChange={handleSelectAll}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <label className="text-sm font-medium text-slate-700">
                      Semua hari ({activeCount} pilihan)
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-7 gap-3">
                  {DAYS_OF_WEEK.map((day, index) => (
                    <button
                      key={day.value}
                      type="button"
                      onClick={() => handleToggle(index)}
                      className={`rounded-lg border p-3 text-center transition-all ${
                        checkedHari[index]
                          ? 'border-blue-500 bg-blue-50 text-blue-700'
                          : 'border-slate-200 bg-white text-slate-400 hover:border-slate-300'
                      }`}
                    >
                      <div className="text-lg font-bold">{day.shortLabel}</div>
                      <div className="text-xs">{day.label}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col justify-end gap-3 pt-2 sm:flex-row sm:justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="relative inline-flex items-center justify-center rounded-xl bg-gradient-to-r from-blue-600 to-cyan-600 px-5 py-3 text-sm font-bold text-white shadow-glow transition-all disabled:opacity-50 disabled:cursor-not-allowed hover:scale-[1.02]"
                >
                  {saving ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Menyimpan...
                    </>
                  ) : (
                    'Simpan Pengaturan'
                  )}
                </button>
              </div>
            </form>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

/* =============== Pengaturan Akun Admin & Ubah Password Admin =============== */

interface AdminProfil {
  id: string;
  name: string;
  email: string;
  nip: string;
  jabatan: { kode: string; nama: string } | null;
  telepon?: string | null;
  avatarColor?: string | null;
}

export function PengaturanAkunAdmin() {
  const [showSuccess, setShowSuccess] = React.useState(false);
  const [profil, setProfil] = React.useState<AdminProfil | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Fetch admin profile
  React.useEffect(() => {
    const fetchProfil = async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch("/api/admin/profile");
        if (!response.ok) {
          throw new Error("Gagal memuat profil");
        }
        const data = await response.json() as { data: AdminProfil };
        setProfil(data.data);
      } catch (err: any) {
        setError(err.message || "Gagal memuat profil");
      } finally {
        setLoading(false);
      }
    };
    fetchProfil();
  }, []);

  const handleSimpan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profil) return;

    try {
      const response = await fetch("/api/admin/profile", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: profil.name,
          email: profil.email,
          telepon: profil.telepon,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json() as { error?: string };
        throw new Error(errorData.error || "Gagal memperbarui profil");
      }

      const data = await response.json() as { data: AdminProfil };
      setProfil(data.data);
      setShowSuccess(true);
    } catch (err: any) {
      setError(err.message || "Gagal memperbarui profil");
    }
  };

  const avatarColor = profil?.avatarColor || "#3B82F6";

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="text-center">
          <div className="mb-2 h-8 w-8 animate-spin rounded-full border-2 border-blue-600 border-t-transparent"></div>
          <p className="text-sm text-slate-500">Memuat profil admin...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg bg-rose-50 p-4 text-sm text-rose-700">
        {error}
      </div>
    );
  }

  if (!profil) {
    return (
      <div className="rounded-lg bg-slate-100 p-4 text-sm text-slate-600">
        Tidak ada data profil
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {showSuccess && (
        <Modal onClose={() => setShowSuccess(false)}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100">
              <CheckCircle2 className="h-9 w-9 text-emerald-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              Profil Admin Diperbarui!
            </h3>
            <button
              onClick={() => setShowSuccess(false)}
              className="mt-5 w-full rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-2.5 text-sm font-bold text-white shadow-glow"
            >
              Selesai
            </button>
          </div>
        </Modal>
      )}

      <div className="mx-auto max-w-3xl">
        <Card>
          <CardHeader
            title="Pengaturan Akun Admin"
            icon={Settings}
            iconColor="blue"
          />
          <CardBody>
            <form onSubmit={handleSimpan} className="space-y-5">
              <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div
                  className="flex h-16 w-16 items-center justify-center rounded-full text-white shadow-md"
                  style={{ backgroundColor: avatarColor }}
                >
                  <User className="h-7 w-7" />
                </div>
                <div>
                  <p className="text-lg font-extrabold text-slate-900">
                    {profil.name}
                  </p>
                  <p className="text-sm text-slate-500">{profil.jabatan?.nama}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Nama Lengkap" required>
                  <TextInput
                    icon={User}
                    value={profil.name}
                    onChange={(e) => setProfil({ ...profil, name: e.target.value })}
                    required
                  />
                </Field>
                <Field label="Email" required hint="Unik, format valid">
                  <TextInput
                    icon={Mail}
                    type="email"
                    value={profil.email}
                    onChange={(e) => setProfil({ ...profil, email: e.target.value })}
                    required
                  />
                </Field>
                <Field label="No. Telepon">
                  <TextInput
                    icon={Phone}
                    value={profil.telepon || ""}
                    onChange={(e) => setProfil({ ...profil, telepon: e.target.value || null })}
                  />
                </Field>
              </div>

              <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-600 hover:bg-slate-50"
                  onClick={() => setShowSuccess(false)}
                >
                  Batal
                </button>
                <PrimaryButton
                  icon={CheckCircle2}
                  type="submit"
                  className="sm:w-auto"
                >
                  Simpan Perubahan
                </PrimaryButton>
              </div>
            </form>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

export function UbahPasswordAdmin() {
  const [showOld, setShowOld] = React.useState(false);
  const [showNew, setShowNew] = React.useState(false);
  const [showConfirm, setShowConfirm] = React.useState(false);
  const [showSuccess, setShowSuccess] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  const [oldPassword, setOldPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/auth/password", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          currentPassword: oldPassword,
          newPassword: newPassword,
          confirmPassword: confirmPassword,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json() as { error?: string };
        throw new Error(errorData.error || "Gagal mengubah password");
      }

      setShowSuccess(true);
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err: any) {
      setError(err.message || "Gagal mengubah password");
    } finally {
      setLoading(false);
    }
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
              Password Admin Berhasil Diubah!
            </h3>
            <button
              onClick={() => setShowSuccess(false)}
              className="mt-5 w-full rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-2.5 text-sm font-bold text-white shadow-glow"
            >
              Selesai
            </button>
          </div>
        </Modal>
      )}

      {error && (
        <div className="rounded-lg bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      <div className="mx-auto max-w-2xl">
        <div className="mb-5 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <ShieldCheck className="h-5 w-5 shrink-0 text-amber-600" />
          <div className="text-sm">
            <p className="font-bold text-amber-900">
              Tips Keamanan Password Admin
            </p>
            <ul className="mt-1 space-y-0.5 text-xs text-amber-800">
              <li>&bull; Minimal 8 karakter, kombinasi huruf dan angka</li>
              <li>&bull; Admin wajib ganti password secara berkala</li>
              <li>&bull; Aktivitas perubahan tercatat di audit log</li>
            </ul>
          </div>
        </div>

        <Card>
          <CardHeader
            title="Ubah Password Admin"
            icon={Lock}
            iconColor="blue"
          />
          <CardBody>
            <form onSubmit={handleSubmit} className="space-y-5">
              <Field label="Password Lama" required>
                <div className="relative">
                  <TextInput
                    icon={Lock}
                    type={showOld ? "text" : "password"}
                    placeholder="Masukkan password lama"
                    required
                    value={oldPassword}
                    onChange={(e) => setOldPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowOld((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showOld ? (
                      <EyeOff className="h-5 w-5" />
                    ) : (
                      <Eye className="h-5 w-5" />
                    )}
                  </button>
                </div>
              </Field>

              <Field
                label="Password Baru"
                required
                hint="Min. 8 karakter, kombinasi huruf & angka"
              >
                <div className="relative">
                  <TextInput
                    icon={Lock}
                    type={showNew ? "text" : "password"}
                    placeholder="Masukkan password baru"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showNew ? (
                      <EyeOff className="h-5 w-5" />
                    ) : (
                      <Eye className="h-5 w-5" />
                    )}
                  </button>
                </div>
              </Field>

              <Field label="Konfirmasi Password Baru" required>
                <div className="relative">
                  <TextInput
                    icon={Lock}
                    type={showConfirm ? "text" : "password"}
                    placeholder="Ulangi password baru"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showConfirm ? (
                      <EyeOff className="h-5 w-5" />
                    ) : (
                      <Eye className="h-5 w-5" />
                    )}
                  </button>
                </div>
              </Field>

              <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-600 hover:bg-slate-50"
                  disabled={loading}
                  onClick={() => setShowSuccess(false)}
                >
                  Batal
                </button>
                <PrimaryButton
                  icon={CheckCircle2}
                  type="submit"
                  className="sm:w-auto"
                  disabled={loading}
                >
                  {loading ? "Menyimpan..." : "Simpan Password Baru"}
                </PrimaryButton>
              </div>
            </form>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

/* =============== Detail Laporan Perkaryawan =============== */

/**
 * Badge status khusus halaman Detail Laporan.
 * Warna tiap status dibuat saling berbeda agar keterangan seperti
 * "Libur Rutin" dan "Terlambat" tidak terlihat sama.
 */
const DETAIL_STATUS_COLOR: Record<
  StatusType,
  { label: string; cls: string; textCls: string }
> = {
  hadir: {
    label: "Hadir",
    cls: "bg-emerald-100 text-emerald-700",
    textCls: "text-slate-500",
  },
  terlambat: {
    label: "Terlambat",
    cls: "bg-violet-100 text-violet-700",
    textCls: "text-violet-600 font-semibold",
  },
  lembur: {
    label: "Lembur",
    cls: "bg-indigo-100 text-indigo-700",
    textCls: "text-indigo-600 font-semibold",
  },
  libur: {
    label: "Libur",
    cls: "bg-slate-100 text-slate-600",
    textCls: "text-slate-500",
  },
  "libur-rutin": {
    label: "Libur Rutin",
    cls: "bg-amber-100 text-amber-700",
    textCls: "text-amber-600 font-semibold",
  },
  izin: {
    label: "Izin",
    cls: "bg-blue-100 text-blue-700",
    textCls: "text-blue-600 font-semibold",
  },
  sakit: {
    label: "Sakit",
    cls: "bg-sky-100 text-sky-700",
    textCls: "text-sky-600 font-semibold",
  },
  cuti: {
    label: "Cuti",
    cls: "bg-teal-100 text-teal-700",
    textCls: "text-teal-600 font-semibold",
  },
  "tidak-hadir": {
    label: "Tidak Hadir",
    cls: "bg-rose-100 text-rose-700",
    textCls: "text-rose-600 font-semibold",
  },
  "perjalanan-dinas": {
    label: "Perjalanan Dinas",
    cls: "bg-violet-100 text-violet-700",
    textCls: "text-violet-600 font-semibold",
  },
  disetujui: {
    label: "Disetujui",
    cls: "bg-emerald-100 text-emerald-700",
    textCls: "text-slate-500",
  },
  ditolak: {
    label: "Ditolak",
    cls: "bg-rose-100 text-rose-700",
    textCls: "text-slate-500",
  },
  pending: {
    label: "Menunggu",
    cls: "bg-blue-100 text-blue-700",
    textCls: "text-slate-500",
  },
  approved: {
    label: "Disetujui",
    cls: "bg-emerald-100 text-emerald-700",
    textCls: "text-slate-500",
  },
  rejected: {
    label: "Ditolak",
    cls: "bg-rose-100 text-rose-700",
    textCls: "text-slate-500",
  },
  dibatalkan: {
    label: "Dibatalkan",
    cls: "bg-slate-100 text-slate-600",
    textCls: "text-slate-500",
  },
  aktif: {
    label: "Aktif",
    cls: "bg-emerald-100 text-emerald-700",
    textCls: "text-slate-500",
  },
  tidak_aktif: {
    label: "Nonaktif",
    cls: "bg-slate-100 text-slate-600",
    textCls: "text-slate-500",
  },
};

/**
 * Status dasar hari kerja: hadir tepat waktu ("hadir") atau masuk
 * terlambat ("terlambat"). Pada Detail Laporan keduanya tampil dengan
 * badge "Hadir"; perbedaan terlihat di keterangan di bawah badge
 * ("Tepat Waktu" vs "Terlambat").
 */
function detailPresentation(
  status: StatusType,
  lembur: string | null | undefined,
  keterangan: string,
): { label: string; cls: string; text: string | null } {
  if (status === "hadir" || status === "terlambat") {
    const label = lembur ? "Hadir, Lembur" : "Hadir";
    const text = status === "terlambat" ? "Terlambat" : "Tepat Waktu";
    return {
      label,
      cls: "bg-emerald-100 text-emerald-700",
      text,
    };
  }
  const m = DETAIL_STATUS_COLOR[status];
  return { label: m?.label ?? status, cls: m?.cls ?? "bg-gray-100 text-gray-700", text: keterangan || null };
}

function DetailStatusBadge({
  status,
  lembur,
  keterangan = "",
}: {
  status: StatusType;
  lembur?: string | null;
  keterangan?: string;
}) {
  const p = detailPresentation(status, lembur, keterangan);
  return (
    <div className="flex flex-col gap-1">
      <span
        className={cn(
          "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold",
          p.cls,
        )}
      >
        {p.label}
      </span>
      {p.text ? (
        <span
          className={cn(
            "text-xs",
            status === "terlambat"
              ? "text-violet-600 font-semibold"
              : status === "hadir"
                ? "text-emerald-600 font-semibold"
                : DETAIL_STATUS_COLOR[status]?.textCls ?? "text-slate-500",
          )}
        >
          {p.text}
        </span>
      ) : null}
    </div>
  );
}

export function DetailLaporanPerkaryawan({
  onNavigate,
}: {
  onNavigate?: (s: ScreenId) => void;
}) {
  const [employees, setEmployees] = React.useState<{
    id: string;
    nama: string;
    nip: string;
    jabatan: string;
  }[]>([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = React.useState<string>("");
  const [selectedBulan, setSelectedBulan] = React.useState<string>(
    (new Date().getMonth() + 1).toString(),
  );
  const [selectedTahun, setSelectedTahun] = React.useState<string>(
    String(getCurrentYearInJakarta()),
  );
  const [periode, setPeriode] = React.useState<"bulanan" | "tahunan">("bulanan");
  const [data, setData] = React.useState<DetailLaporanRow[]>([]);
  const [totalHari, setTotalHari] = React.useState<number>(0);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const fetchEmployees = async () => {
    try {
      const result = await reportApi.getEmployees();
      setEmployees(result.data);
      if (result.data.length > 0 && !selectedEmployeeId) {
        setSelectedEmployeeId(result.data[0].id);
      }
    } catch (err: any) {
      setError(err.message || "Gagal memuat daftar karyawan");
    }
  };

  const fetchDetail = async () => {
    if (!selectedEmployeeId) return;
    setLoading(true);
    setError(null);
    try {
      const result = await reportApi.getDetail({
        employeeId: selectedEmployeeId,
        bulan: parseInt(selectedBulan),
        tahun: parseInt(selectedTahun),
        periode,
      });
      setData(result.data);
      setTotalHari(result.totalHari);
    } catch (err: any) {
      setError(err.message || "Gagal memuat detail laporan karyawan");
    } finally {
      setLoading(false);
    }
  };

  React.useEffect(() => {
    fetchEmployees();
  }, []);

  React.useEffect(() => {
    fetchDetail();
  }, [selectedEmployeeId, selectedBulan, selectedTahun, periode]);

  const handleExportPdf = async () => {
    if (data.length === 0) return;
    const karyawan = employees.find((e) => e.id === selectedEmployeeId);
    generateDetailLaporanPdf(data, {
      employeeId: selectedEmployeeId,
      nama: karyawan?.nama || "-",
      nip: karyawan?.nip || "-",
      jabatan: karyawan?.jabatan || "-",
      bulan: parseInt(selectedBulan),
      tahun: parseInt(selectedTahun),
      periode,
      totalHari,
    });
  };

  const getBulanNama = (b: string) => {
    const names = [
      "Januari",
      "Februari",
      "Maret",
      "April",
      "Mei",
      "Juni",
      "Juli",
      "Agustus",
      "September",
      "Oktober",
      "November",
      "Desember",
    ];
    return names[parseInt(b) - 1];
  };

  const karyawan = employees.find((e) => e.id === selectedEmployeeId);

  return (
    <div className="space-y-6">
      {/* Report type + filter card */}
      <Card>
        <CardBody>
          <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:gap-8">
            {/* Jenis Laporan - simple vertical card selector */}
            <div className="lg:w-80 lg:shrink-0 lg:border-r lg:border-slate-200 lg:pr-8">
              <div className="mb-3 flex items-center gap-2">
                <ClipboardList className="h-4 w-4 text-emerald-600" />
                <p className="text-sm font-bold text-slate-700">
                  Pilih Jenis Laporan
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {/* Kehadiran Bulanan - click to navigate */}
                <button
                  onClick={() => onNavigate?.("laporan-rekap")}
                  className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-center transition-colors hover:border-slate-300"
                >
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-50 text-slate-400">
                    <CalendarDays className="h-6 w-6" />
                  </div>
                  <span className="text-sm font-bold leading-tight text-slate-500">
                    Kehadiran Bulanan
                  </span>
                </button>
                {/* Detail Laporan - selected (current page) */}
                <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-emerald-500 bg-emerald-50 p-5 text-center">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-emerald-600">
                    <FileText className="h-6 w-6" />
                  </div>
                  <span className="text-sm font-bold leading-tight text-slate-900">
                    Detail Laporan
                  </span>
                </div>
              </div>
            </div>

            {/* Filter Laporan */}
            <div className="flex-1">
              <div className="mb-3 flex items-center gap-2">
                <Filter className="h-4 w-4 text-blue-600" />
                <p className="text-sm font-bold text-slate-700">
                  Filter Laporan
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Field label="Karyawan">
                    <SelectInput
                      value={selectedEmployeeId}
                      onChange={(v) => setSelectedEmployeeId(v)}
                      options={employees.map((e) => ({
                        value: e.id,
                        label: `${e.nama} - ${e.nip}`,
                      }))}
                    />
                  </Field>
                </div>
                <Field label="Periode">
                  <div className="flex overflow-hidden rounded-xl border border-slate-200 bg-slate-100 p-1">
                    <button
                      onClick={() => setPeriode("bulanan")}
                      className={cn(
                        "flex-1 rounded-lg px-4 py-2 text-xs font-bold transition-colors",
                        periode === "bulanan"
                          ? "bg-white text-emerald-600 shadow-sm"
                          : "text-slate-500 hover:text-slate-700",
                      )}
                    >
                      Bulanan
                    </button>
                    <button
                      onClick={() => setPeriode("tahunan")}
                      className={cn(
                        "flex-1 rounded-lg px-4 py-2 text-xs font-bold transition-colors",
                        periode === "tahunan"
                          ? "bg-white text-emerald-600 shadow-sm"
                          : "text-slate-500 hover:text-slate-700",
                      )}
                    >
                      Tahunan
                    </button>
                  </div>
                </Field>
                <Field label="Tahun" required>
                  <SelectInput
                    value={selectedTahun}
                    onChange={(v) => setSelectedTahun(v)}
                    options={getAvailableReportYears().map((y) => ({ value: String(y), label: String(y) }))}
                  />
                </Field>
                {periode === "bulanan" && (
                  <div className="sm:col-span-2">
                    <Field label="Bulan" required>
                      <SelectInput
                        value={selectedBulan}
                        onChange={(v) => setSelectedBulan(v)}
                        options={[
                          { value: "1", label: "Januari" },
                          { value: "2", label: "Februari" },
                          { value: "3", label: "Maret" },
                          { value: "4", label: "April" },
                          { value: "5", label: "Mei" },
                          { value: "6", label: "Juni" },
                          { value: "7", label: "Juli" },
                          { value: "8", label: "Agustus" },
                          { value: "9", label: "September" },
                          { value: "10", label: "Oktober" },
                          { value: "11", label: "November" },
                          { value: "12", label: "Desember" },
                        ]}
                      />
                    </Field>
                  </div>
                )}
              </div>
              <div className="mt-4 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={fetchDetail}
                  disabled={loading}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
                >
                  {loading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                  Tampilkan
                </button>
                <button
                  onClick={handleExportPdf}
                  disabled={loading || data.length === 0}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 bg-white px-5 py-2.5 text-sm font-bold text-rose-600 transition-colors hover:bg-rose-50 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  Ekspor PDF
                </button>
              </div>
            </div>
          </div>
        </CardBody>
      </Card>

      {error && (
        <div className="rounded-xl bg-rose-50 p-4 text-sm font-bold text-rose-600 border border-rose-100">
          {error}
        </div>
      )}

      {/* Detail table card */}
      <Card>
        <CardHeader
          title={
            periode === "tahunan"
              ? `Rincian Kehadiran - Januari - Desember ${selectedTahun}`
              : `Rincian Kehadiran - ${getBulanNama(selectedBulan)} ${selectedTahun}`
          }
          subtitle={
            karyawan ? `${karyawan.nama} - ${karyawan.nip} - ${karyawan.jabatan}` : "-"
          }
          icon={CalendarCheck}
          iconColor="green"
          action={
            <span />
          }
        />
        <CardBody className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-blue-600 text-left text-xs font-bold uppercase tracking-wider text-white">
                  <th className="px-3 py-2.5">No</th>
                  <th className="px-3 py-2.5">Nama Karyawan</th>
                  <th className="px-3 py-2.5">Tanggal</th>
                  <th className="px-3 py-2.5">Jam Masuk</th>
                  <th className="px-3 py-2.5">Jam Pulang</th>
                  <th className="px-3 py-2.5">Pulang Lembur</th>
                  <th className="px-3 py-2.5">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.length > 0 ? (
                  (() => {
                    let lastMonth = "";
                    return data.map((r, i) => {
                      // Extract month from "DD Mon YYYY" string format (e.g., "01 Jan 2026")
                      const currentMonth = r.tanggal.split(" ")[1];
                      const showDivider = i > 0 && currentMonth !== lastMonth;
                      lastMonth = currentMonth;

                      return (
                        <React.Fragment key={`${r.id}-${r.tanggal}-${i}`}>
                          {showDivider && (
                            <tr className="bg-slate-100">
                              <td colSpan={7} className="px-3 py-2 text-xs font-bold text-slate-600">
                                {r.tanggal.split(" ").slice(1).join(" ")}
                              </td>
                            </tr>
                          )}
                          <tr
                            className={cn(
                              "hover:bg-slate-50",
                              r.status === "libur" && "bg-emerald-50/40",
                            )}
                          >
                            <td className="px-3 py-3 font-medium text-slate-500">
                              {i + 1}
                            </td>
                            <td className="px-3 py-3 font-bold text-slate-900">
                              {r.nama}
                            </td>
                            <td className="px-3 py-3">
                              <div className="font-semibold text-slate-900">
                                {r.hari}
                              </div>
                              <div className="text-xs text-slate-500">{r.tanggal}</div>
                            </td>
                            <td className="px-3 py-3 font-medium text-slate-700">
                              {r.jamMasuk ? (
                                formatTimeInJakarta(r.jamMasuk)
                              ) : (
                                <span className="text-slate-300">&ndash;</span>
                              )}
                            </td>
                            <td className="px-3 py-3 font-medium text-slate-700">
                              {r.jamPulang ? (
                                formatTimeInJakarta(r.jamPulang)
                              ) : (
                                <span className="text-slate-300">&ndash;</span>
                              )}
                            </td>
                            <td className="px-3 py-3 font-medium text-slate-700">
                              {r.jamPulangLembur ? (
                                formatTimeInJakarta(r.jamPulangLembur)
                              ) : (
                                <span className="text-slate-300">&ndash;</span>
                              )}
                            </td>
                            <td className="px-3 py-3">
                              <DetailStatusBadge
                                status={r.status}
                                lembur={r.jamPulangLembur}
                                keterangan={r.keterangan}
                              />
                            </td>
                          </tr>
                        </React.Fragment>
                      );
                    });
                  })()
                ) : (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-3 py-10 text-center text-slate-500"
                    >
                      {loading
                        ? "Memuat data..."
                        : "Tidak ada data untuk karyawan dan periode ini"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col gap-3 border-t border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500">Total Hari</span>
              <span className="text-sm font-medium text-slate-900">{totalHari}</span>
              <span className="text-slate-500">hari</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-sm font-bold text-white">
                1
              </button>
              <button className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-sm font-bold text-slate-600 hover:bg-slate-50">
                2
              </button>
              <button className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-sm font-bold text-slate-600 hover:bg-slate-50">
                3
              </button>
              <span className="px-1 text-slate-400">...</span>
              <button className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-sm font-bold text-slate-600">
                5
              </button>
              <button className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500">
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
