"use client";

import * as React from "react";
import {
  Plus,
  Check,
  X,
  Search,
  Plane,
  Truck,
  Ship,
  CalendarDays,
  MapPin,
  Users,
  Wallet,
  FileText,
  Eye,
  Ban,
  ChevronLeft,
  ChevronRight,
  Loader2,
  CircleAlert,
  Download,
} from "lucide-react";
import {
  Card,
  CardBody,
  CardHeader,
  OutlineActionButton,
  StatusBadge,
} from "../shared/ui";
import { Field, TextInput, SelectInput, TextArea } from "../shared/form";
import { Modal } from "./AbsensiScreen";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import {
  Command,
  CommandInput,
  CommandList,
  CommandGroup,
  CommandItem,
} from "@/components/ui/command";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  perintahPerjalananDinasApi,
  hitungJangkaWaktuHari,
  formatTanggalIndo,
  ringkasanPeserta,
  type AngkutanSppd,
  type EmployeeOption,
  type PerintahPerjalananDinas,
} from "../shared/perintah-api";

const ANGKUTAN_OPTIONS: { value: AngkutanSppd; label: string; icon: typeof Plane }[] = [
  { value: "udara", label: "Angkutan Udara", icon: Plane },
  { value: "darat", label: "Angkutan Darat", icon: Truck },
  { value: "laut", label: "Angkutan Laut", icon: Ship },
];

const PAGE_SIZE = 10;

/** Nama bulan pendek (index = nomor bulan): Jan, Feb, ... */
const NAMA_BULAN_PENDEK = [
  "",
  "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
  "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
];

/**
 * Tanggal ringkas zona Jakarta untuk sel tabel: "22–23 Des 2026" (tahun
 * diulang hanya jika berbeda) — agar kolom TANGGAL tidak melintir.
 */
function tanggalRingkas(mulai: string, selesai: string): string {
  // WIB = UTC+7 (tanpa DST) — geser 7 jam lalu baca komponen UTC-nya
  const j = (iso: string) => new Date(new Date(iso).getTime() + 7 * 3600 * 1000);
  const a = j(mulai);
  const b = j(selesai);
  const y1 = a.getUTCFullYear();
  const y2 = b.getUTCFullYear();
  const s1 = `${String(a.getUTCDate()).padStart(2, "0")} ${NAMA_BULAN_PENDEK[a.getUTCMonth() + 1]} ${y1}`;
  const s2 = `${String(b.getUTCDate()).padStart(2, "0")} ${NAMA_BULAN_PENDEK[b.getUTCMonth() + 1]}${y2 === y1 ? "" : ` ${y2}`}`;
  return s1 === s2 ? s1 : `${s1}–${s2}`;
}

/* ─────────────────────────────────────────────────────────────────────────
 * Form pengisian
 * ───────────────────────────────────────────────────────────────────────── */

function PerintahPerjalananForm({ onCreated }: { onCreated: () => void }) {
  const { toast } = useToast();

  // Sumber data multi-pilih karyawan (hanya yang aktif)
  const [employees, setEmployees] = React.useState<EmployeeOption[]>([]);
  const [empLoading, setEmpLoading] = React.useState(true);
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);

  // State form
  const [keperluan, setKeperluan] = React.useState("");
  const [angkutan, setAngkutan] = React.useState<AngkutanSppd | "">("");
  const [tempatBerangkat, setTempatBerangkat] = React.useState("");
  const [tujuan, setTujuan] = React.useState("");
  const [tanggalMulai, setTanggalMulai] = React.useState("");
  const [tanggalSelesai, setTanggalSelesai] = React.useState("");
  const [pembebananAnggaran, setPembebananAnggaran] = React.useState("");
  const [keteranganLain, setKeteranganLain] = React.useState("");

  const [serverError, setServerError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [success, setSuccess] = React.useState(false);

  React.useEffect(() => {
    setEmpLoading(true);
    perintahPerjalananDinasApi
      .getActiveEmployees()
      .then((data) => setEmployees(data))
      .catch(() => {})
      .finally(() => setEmpLoading(false));
  }, []);

  // Urutan chip mengikuti urutan pemilihan (bukan urutan list karyawan)
  const selectedEmployees = React.useMemo(
    () =>
      selectedIds
        .map((id) => employees.find((e) => e.id === id))
        .filter((e): e is EmployeeOption => e !== undefined),
    [employees, selectedIds]
  );

  const toggleEmployee = (id: string) => {
    setSuccess(false);
    setFieldErrors((prev) => ({ ...prev, peserta: "" }));
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  // Jangka waktu (hari inklusif) — dihitung di klien dengan fungsi pure
  const jangkaWaktu = hitungJangkaWaktuHari(tanggalMulai, tanggalSelesai);

  // Validasi klien — pesan selaras createPerintahPerjalananDinasSchema (server)
  const validateForm = (): Record<string, string> => {
    const errs: Record<string, string> = {};
    if (!keperluan.trim()) errs.keperluan = "Keperluan wajib diisi";
    if (!angkutan) errs.angkutan = "Angkutan wajib dipilih";
    if (!tempatBerangkat.trim())
      errs.tempatBerangkat = "Tempat berangkat wajib diisi";
    if (!tujuan.trim()) errs.tujuan = "Tujuan wajib diisi";
    if (!tanggalMulai) errs.tanggalMulai = "Tanggal mulai wajib diisi";
    if (!tanggalSelesai) errs.tanggalSelesai = "Tanggal selesai wajib diisi";
    if (
      tanggalMulai &&
      tanggalSelesai &&
      hitungJangkaWaktuHari(tanggalMulai, tanggalSelesai) === null
    ) {
      errs.tanggalMulai = "Tanggal mulai tidak boleh melebihi tanggal selesai";
    }
    if (!pembebananAnggaran.trim())
      errs.pembebananAnggaran = "Pembebanan anggaran wajib diisi";
    if (selectedIds.length < 1)
      errs.peserta = "Pilih minimal satu karyawan";
    return errs;
  };

  const err = (key: string) =>
    fieldErrors[key] ? (
      <p className="text-xs font-semibold text-rose-600">{fieldErrors[key]}</p>
    ) : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuccess(false);
    setServerError(null);

    const errs = validateForm();
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setIsSubmitting(true);
    try {
      // Server melakukan `new Date(v)` — kirim ISO string (sama dengan Pola
      // PengajuanScreen: new Date(value).toISOString())
      await perintahPerjalananDinasApi.create({
        keperluan: keperluan.trim(),
        angkutan: angkutan as AngkutanSppd,
        tempatBerangkat: tempatBerangkat.trim(),
        tujuan: tujuan.trim(),
        tanggalMulai: new Date(tanggalMulai).toISOString(),
        tanggalSelesai: new Date(tanggalSelesai).toISOString(),
        pembebananAnggaran: pembebananAnggaran.trim(),
        keteranganLain:
          keteranganLain.trim() ? keteranganLain.trim() : undefined,
        peserta: selectedIds,
      });
      setSuccess(true);
      // Reset form
      setKeperluan("");
      setAngkutan("");
      setTempatBerangkat("");
      setTujuan("");
      setTanggalMulai("");
      setTanggalSelesai("");
      setPembebananAnggaran("");
      setKeteranganLain("");
      setSelectedIds([]);
      toast({
        title: "Berhasil",
        description: "Perintah perjalanan dinas berhasil dibuat.",
      });
      onCreated();
    } catch (error) {
      // Respons error server selalu bentuk { error: string }
      const message =
        error instanceof Error
          ? error.message
          : "Gagal membuat perintah perjalanan dinas";
      setServerError(message);
      toast({
        title: "Gagal membuat perintah",
        description: message,
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Formulir Perintah"
        subtitle="Isi data perintah perjalanan dinas baru. Nomor surat dibuat otomatis oleh sistem."
        icon={Plus}
        iconColor="blue"
      />
      <CardBody>
        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          {serverError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm">
              <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span className="font-medium text-rose-700">{serverError}</span>
            </div>
          )}
          {success && (
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span className="font-medium text-emerald-700">
                Perintah perjalanan dinas berhasil dibuat. Lihat di daftar
                perintah di bawah.
              </span>
            </div>
          )}

          {/* Karyawan (multi-pilih) */}
          <Field label="Karyawan" required hint="Pilih satu atau lebih karyawan aktif sebagai peserta.">
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "flex min-h-[48px] w-full flex-wrap items-center gap-1.5 rounded-xl border bg-white px-3 py-2 text-left text-sm transition-colors focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500",
                    fieldErrors.peserta ? "border-rose-300" : "border-slate-300"
                  )}
                >
                  {selectedEmployees.length === 0 ? (
                    <span className="flex items-center gap-2 text-slate-400">
                      <Users className="h-4 w-4" />
                      {empLoading ? "Memuat karyawan..." : "Pilih karyawan..."}
                    </span>
                  ) : (
                    selectedEmployees.map((e) => (
                      <span
                        key={e.id}
                        className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700"
                      >
                        {e.name}
                        <X
                          className="h-3 w-3 cursor-pointer hover:text-emerald-900"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            toggleEmployee(e.id);
                          }}
                        />
                      </span>
                    ))
                  )}
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-72 p-0" align="start">
                <Command shouldFilter>
                  <CommandInput placeholder="Cari karyawan..." />
                  <CommandList>
                    <CommandGroup heading="Karyawan aktif">
                      {employees.map((emp) => (
                        <CommandItem
                          key={emp.id}
                          value={`${emp.name} ${emp.nip}`}
                          onSelect={() => toggleEmployee(emp.id)}
                        >
                          <Check
                            className={cn(
                              "h-4 w-4",
                              selectedIds.includes(emp.id)
                                ? "text-emerald-600"
                                : "opacity-0"
                            )}
                          />
                          <span className="font-medium">{emp.name}</span>
                          <span className="ml-auto text-xs text-slate-400">
                            {emp.nip}
                          </span>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            {err("peserta")}
          </Field>

          {/* Keperluan */}
          <Field label="Keperluan Perjalanan Dinas" required>
            <TextInput
              value={keperluan}
              onChange={(e) => {
                setKeperluan(e.target.value);
                setFieldErrors((p) => ({ ...p, keperluan: "" }));
              }}
              placeholder="Contoh: Rapat koordinasi program BP..."
              required
            />
            {err("keperluan")}
          </Field>

          {/* Angkutan */}
          <Field label="Angkutan yang Dipergunakan" required>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {ANGKUTAN_OPTIONS.map((o) => {
                const Icon = o.icon;
                const active = angkutan === o.value;
                return (
                  <label
                    key={o.value}
                    className={cn(
                      "flex cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 py-3 text-sm font-semibold transition-colors",
                      active
                        ? "border-blue-500 bg-blue-50 text-blue-700"
                        : "border-slate-300 bg-white text-slate-600 hover:border-slate-400"
                    )}
                  >
                    <input
                      type="radio"
                      name="angkutan"
                      value={o.value}
                      checked={active}
                      onChange={() => {
                        setAngkutan(o.value);
                        setFieldErrors((p) => ({ ...p, angkutan: "" }));
                      }}
                      className="h-4 w-4 accent-blue-600"
                    />
                    <Icon className="h-4 w-4" />
                    {o.label}
                  </label>
                );
              })}
            </div>
            {err("angkutan")}
          </Field>

          {/* Tempat berangkat & tujuan */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Tempat Berangkat" required>
              <TextInput
                icon={MapPin}
                value={tempatBerangkat}
                onChange={(e) => {
                  setTempatBerangkat(e.target.value);
                  setFieldErrors((p) => ({ ...p, tempatBerangkat: "" }));
                }}
                placeholder="Contoh: Jakarta"
                required
              />
              {err("tempatBerangkat")}
            </Field>
            <Field label="Tujuan" required>
              <TextInput
                icon={MapPin}
                value={tujuan}
                onChange={(e) => {
                  setTujuan(e.target.value);
                  setFieldErrors((p) => ({ ...p, tujuan: "" }));
                }}
                placeholder="Contoh: Surabaya"
                required
              />
              {err("tujuan")}
            </Field>
          </div>

          {/* Tanggal */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Tanggal Mulai" required>
              <TextInput
                icon={CalendarDays}
                type="date"
                value={tanggalMulai}
                onChange={(e) => {
                  setTanggalMulai(e.target.value);
                  setFieldErrors((p) => ({ ...p, tanggalMulai: "" }));
                }}
                required
              />
              {err("tanggalMulai")}
            </Field>
            <Field label="Tanggal Selesai" required>
              <TextInput
                icon={CalendarDays}
                type="date"
                value={tanggalSelesai}
                onChange={(e) => {
                  setTanggalSelesai(e.target.value);
                  setFieldErrors((p) => ({
                    ...p,
                    tanggalSelesai: "",
                    tanggalMulai: "",
                  }));
                }}
                required
              />
              {err("tanggalSelesai")}
            </Field>
          </div>

          {/* Jangka waktu (read-only) */}
          <Field
            label="Jangka Waktu"
            hint="Hitung otomatis (hari inklusif) dari tanggal mulai s/d selesai."
          >
            <TextInput
              icon={CalendarDays}
              readOnly
              value={
                jangkaWaktu !== null
                  ? `${jangkaWaktu} hari`
                  : "Isi Tanggal Mulai & Selesai Terlebih Dahulu"
              }
            />
          </Field>

          {/* Pembebanan anggaran */}
          <Field label="Pembebanan Anggaran" required>
            <TextInput
              icon={Wallet}
              value={pembebananAnggaran}
              onChange={(e) => {
                setPembebananAnggaran(e.target.value);
                setFieldErrors((p) => ({ ...p, pembebananAnggaran: "" }));
              }}
              placeholder="Isi Anggaran yang di gunakan"
              required
            />
            {err("pembebananAnggaran")}
          </Field>

          {/* Keterangan lain-lain (opsional) */}
          <Field label="Keterangan Lain-Lain" hint="Opsional.">
            <TextArea
              rows={3}
              value={keteranganLain}
              onChange={(e) => setKeteranganLain(e.target.value)}
              placeholder="Keterangan tambahan (bila ada)"
            />
          </Field>

          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3.5 text-base font-bold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                Memproses...
              </>
            ) : (
              <>
                <FileText className="h-5 w-5" />
                Buat Perintah Perjalanan Dinas
              </>
            )}
          </button>
        </form>
      </CardBody>
    </Card>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
 * Dialog pembatalan
 * ───────────────────────────────────────────────────────────────────────── */

function BatalkanPerintahDialog({
  perintah,
  onDone,
  onCancel,
}: {
  perintah: PerintahPerjalananDinas;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { toast } = useToast();
  const [alasan, setAlasan] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const submit = async () => {
    const t = alasan.trim();
    if (!t) {
      setError("Alasan pembatalan wajib diisi");
      return;
    }
    if (t.length > 500) {
      setError("Alasan pembatalan terlalu panjang (maksimal 500 karakter)");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await perintahPerjalananDinasApi.cancel(perintah.id, t);
      toast({
        title: "Perintah dibatalkan",
        description: `Perintah ${perintah.nomorSurat} berhasil dibatalkan.`,
      });
      onDone();
    } catch (e) {
      const message =
        e instanceof Error
          ? e.message
          : "Gagal membatalkan perintah perjalanan dinas";
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal onClose={onCancel}>
      <div className="text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-rose-100">
          <Ban className="h-9 w-9 text-rose-600" />
        </div>
        <h3 className="mt-4 text-xl font-extrabold text-slate-900">
          Batalkan Perintah?
        </h3>
        <p className="mt-1 text-sm text-slate-500">
          {perintah.nomorSurat} — {perintah.tujuan} (
          {formatTanggalIndo(perintah.tanggalMulai)} s/d{" "}
          {formatTanggalIndo(perintah.tanggalSelesai)}). Pembatalan tidak
          dapat diurungkan.
        </p>

        <div className="mt-4 text-left">
          <label className="block text-sm font-bold text-slate-800">
            Alasan Pembatalan{" "}
            <span className="text-rose-500">*</span>{" "}
            <span className="font-normal text-slate-400">
              ({alasan.length}/500)
            </span>
          </label>
          <TextArea
            rows={3}
            value={alasan}
            onChange={(e) => {
              setAlasan(e.target.value);
              setError(null);
            }}
            placeholder="Tuliskan alasan pembatalan (wajib)"
            className="mt-1.5"
          />
          {error && (
            <p className="mt-1.5 text-xs font-semibold text-rose-600">
              {error}
            </p>
          )}
        </div>

        <div className="mt-5 flex gap-2">
          <button
            onClick={onCancel}
            disabled={submitting}
            className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-600 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            onClick={submit}
            disabled={submitting}
            className="flex-1 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? "Memproses..." : "Ya, Batalkan"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
 * Dialog pratinjau surat (lihat tanpa unduh)
 * ───────────────────────────────────────────────────────────────────────── */

function LihatSuratDialog({
  perintah,
  onClose,
}: {
  perintah: PerintahPerjalananDinas;
  onClose: () => void;
}) {
  const [blobUrl, setBlobUrl] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  // Buat PDF di browser (pdfmake), tampilkan lewat iframe blob: — pola yang
  // sama dengan "Lihat lampiran" di halaman pengajuan, tanpa mengunduh.
  React.useEffect(() => {
    let disposed = false;
    let objectUrl: string | null = null;
    import("@/services/sppd-pdf.service")
      .then(async ({ mapFromPerintah, getSppdPdfBlob }) => {
        const blob = await getSppdPdfBlob(mapFromPerintah(perintah));
        objectUrl = URL.createObjectURL(blob);
        if (!disposed) setBlobUrl(objectUrl);
      })
      .catch((e) => {
        if (!disposed)
          setError(
            e instanceof Error ? e.message : "Gagal menampilkan pratinjau surat"
          );
      });
    return () => {
      disposed = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [perintah]);

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative z-10 flex h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-card">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-100">
              <FileText className="h-5 w-5 text-blue-600" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-extrabold text-slate-800">
                Surat SPPD {perintah.nomorSurat}
              </p>
              <p className="truncate text-xs text-slate-400">
                {perintah.keperluan} — {tanggalRingkas(perintah.tanggalMulai, perintah.tanggalSelesai)}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            title="Tutup pratinjau"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 bg-slate-100">
          {error ? (
            <div className="flex h-full items-center justify-center p-4">
              <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
                <CircleAlert className="h-4 w-4" />
                {error}
              </div>
            </div>
          ) : blobUrl ? (
            <iframe
              src={blobUrl}
              title={`Pratinjau Surat SPPD ${perintah.nomorSurat}`}
              className="h-full w-full border-0"
            />
          ) : (
            <div className="flex h-full items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
              <span className="ml-2.5 text-sm font-medium text-slate-500">
                Menyusun pratinjau PDF...
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
 * Daftar perintah
 * ───────────────────────────────────────────────────────────────────────── */

function PerintahPerjalananList({ refreshKey }: { refreshKey: number }) {
  const [items, setItems] = React.useState<PerintahPerjalananDinas[]>([]);
  const [total, setTotal] = React.useState(0);
  const [totalPages, setTotalPages] = React.useState(1);
  const [page, setPage] = React.useState(1);
  const [statusFilter, setStatusFilter] = React.useState<string>("");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [cancelTarget, setCancelTarget] =
    React.useState<PerintahPerjalananDinas | null>(null);
  const [previewTarget, setPreviewTarget] =
    React.useState<PerintahPerjalananDinas | null>(null);
  const [downloadingId, setDownloadingId] =
    React.useState<string | null>(null);
  const { toast } = useToast();

  // Unduh surat SPPD secara eksplisit (bukan otomatis) oleh admin.
  const handleDownload = React.useCallback(
    async (perintah: PerintahPerjalananDinas) => {
      setDownloadingId(perintah.id);
      try {
        const { mapFromPerintah, downloadSppdPdf } = await import(
          "@/services/sppd-pdf.service"
        );
        await downloadSppdPdf(mapFromPerintah(perintah));
      } catch (e) {
        toast({
          title: "Gagal mengunduh surat",
          description:
            e instanceof Error ? e.message : "Gagal membuat surat SPPD",
          variant: "destructive",
        });
      } finally {
        setDownloadingId(null);
      }
    },
    [toast]
  );

  const load = React.useCallback(
    async (nextPage: number, status: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await perintahPerjalananDinasApi.list(
          status === "" ? undefined : (status as "aktif" | "dibatalkan"),
          nextPage,
          PAGE_SIZE
        );
        setItems(res.data);
        setTotal(res.total);
        setTotalPages(Math.max(1, res.totalPages));
      } catch (e) {
        setError(
          e instanceof Error ? e.message : "Gagal mengambil daftar perintah"
        );
      } finally {
        setLoading(false);
      }
    },
    []
  );

  React.useEffect(() => {
    load(page, statusFilter);
  }, [page, statusFilter, refreshKey, load]);

  const rangeStart = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(total, rangeStart + PAGE_SIZE - 1);

  return (
    <Card>
      <CardHeader
        title="Daftar Perintah Perjalanan Dinas"
        subtitle="Pantau perintah SPPD yang telah dibuat, batalkan bila diperlukan, dan unduh suratnya."
        icon={FileText}
        iconColor="blue"
      />
      <CardBody className="p-0">
        {/* Filter status */}
        <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 text-slate-400" />
            <span className="text-sm font-bold text-slate-700">
              Filter Status
            </span>
          </div>
          <div className="w-full sm:w-56">
            <SelectInput
              options={[
                { value: "", label: "Semua Status" },
                { value: "aktif", label: "Aktif" },
                { value: "dibatalkan", label: "Dibatalkan" },
              ]}
              value={statusFilter}
              onChange={(v) => {
                setStatusFilter(v);
                setPage(1);
              }}
            />
          </div>
        </div>

        {error && (
          <div className="px-5 py-4">
            <div className="rounded-lg bg-rose-50 p-4 text-sm font-medium text-rose-700">
              {error}
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3">Nomor Surat</th>
                <th className="px-4 py-3">Karyawan</th>
                <th className="px-4 py-3">Tujuan</th>
                <th className="px-4 py-3">Tanggal</th>
                <th className="px-4 py-3">Jangka Waktu</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center">
                    <Loader2 className="mx-auto h-6 w-6 animate-spin text-blue-600" />
                    <p className="mt-2 text-xs text-slate-500">
                      Memuat data...
                    </p>
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-10 text-center text-slate-500"
                  >
                    Tidak ada data perintah perjalanan dinas
                  </td>
                </tr>
              ) : (
                items.map((p) => (
                  <tr
                    key={p.id}
                    className="border-b border-slate-100 last:border-0 hover:bg-slate-50/50"
                  >
                    <td className="px-4 py-3 font-bold text-slate-900">
                      <div className="text-slate-900">{p.nomorSurat}</div>
                      <div className="mt-0.5 max-w-52 truncate text-xs font-medium text-slate-500">
                        {p.keperluan}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <div className="font-semibold text-slate-800">
                        {ringkasanPeserta(p.peserta)}
                      </div>
                      <div className="text-xs text-slate-400">
                        {p.peserta.length} peserta
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <div className="font-medium text-slate-800">
                        {p.tujuan}
                      </div>
                      <div className="text-xs text-slate-400">
                        dari {p.tempatBerangkat}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                      <span
                        className="font-medium text-slate-800"
                        title={`${formatTanggalIndo(p.tanggalMulai)} s/d ${formatTanggalIndo(p.tanggalSelesai)}`}
                      >
                        {tanggalRingkas(p.tanggalMulai, p.tanggalSelesai)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span className="inline-flex whitespace-nowrap rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-bold text-blue-700">
                        {p.durasiHari} hari
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        status={p.status === "aktif" ? "aktif" : "dibatalkan"}
                      />
                      {p.status === "dibatalkan" &&
                        p.alasanPembatalan && (
                          <p className="mt-1 max-w-44 truncate text-xs text-slate-400" title={p.alasanPembatalan}>
                            {p.alasanPembatalan}
                          </p>
                        )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <OutlineActionButton
                          icon={Eye}
                          tone="green"
                          onClick={() => setPreviewTarget(p)}
                          title="Lihat surat perintah SPPD tanpa mengunduh"
                        >
                          Lihat Surat
                        </OutlineActionButton>
                        <OutlineActionButton
                          icon={Download}
                          tone="blue"
                          onClick={() => handleDownload(p)}
                          disabled={downloadingId === p.id}
                          title="Unduh surat perintah SPPD (PDF)"
                        >
                          {downloadingId === p.id
                            ? "Mengunduh..."
                            : "Unduh Surat"}
                        </OutlineActionButton>
                        {p.status === "aktif" && (
                          <OutlineActionButton
                            icon={Ban}
                            tone="red"
                            onClick={() => setCancelTarget(p)}
                          >
                            Batalkan
                          </OutlineActionButton>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Paginasi (server-side) */}
        {!error && (
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3">
            <span className="text-xs text-slate-500">
              Menampilkan {total === 0 ? 0 : rangeStart}-
              {total === 0 ? 0 : rangeEnd} dari {total} perintah
            </span>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1 || loading}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 disabled:cursor-not-allowed disabled:opacity-40"
                title="Halaman sebelumnya"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-1 text-sm font-bold text-slate-700">
                {page} / {totalPages}
              </span>
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages || loading}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 disabled:cursor-not-allowed disabled:opacity-40"
                title="Halaman berikutnya"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </CardBody>

      {cancelTarget && (
        <BatalkanPerintahDialog
          perintah={cancelTarget}
          onCancel={() => setCancelTarget(null)}
          onDone={() => {
            setCancelTarget(null);
            load(page, statusFilter);
          }}
        />
      )}

      {previewTarget && (
        <LihatSuratDialog
          perintah={previewTarget}
          onClose={() => setPreviewTarget(null)}
        />
      )}
    </Card>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
 * Layar utama: form + daftar
 * ───────────────────────────────────────────────────────────────────────── */

export function PerintahPerjalananScreen() {
  const [refreshKey, setRefreshKey] = React.useState(0);

  return (
    <div className="space-y-6">
      <PerintahPerjalananForm onCreated={() => setRefreshKey((k) => k + 1)} />
      <PerintahPerjalananList refreshKey={refreshKey} />
    </div>
  );
}
