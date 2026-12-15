"use client";

import * as React from "react";
import {
  User,
  Briefcase,
  CalendarDays,
  Upload,
  CheckCircle2,
  Calendar,
  Umbrella,
  Cross,
  ClipboardList,
  AlertCircle,
} from "lucide-react";
import {
  Card,
  CardBody,
  CardHeader,
  PrimaryButton,
} from "../shared/ui";
import { Field, TextInput, TextArea, SelectInput } from "../shared/form";
import { Modal } from "./AbsensiScreen";
import { meApi, leaveRequestApi } from "../shared/api";
import type { ScreenId } from "../navigation";

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

async function uploadFile(file: File): Promise<string> {
  // Client-side validation
  if (file.size > MAX_FILE_SIZE) {
    throw new Error('Ukuran file melebihi batas 5 MB');
  }
  if (!ALLOWED_MIME_TYPES.includes(file.type)) {
    throw new Error('Tipe file tidak didukung. Hanya PDF, JPEG, dan PNG yang diizinkan.');
  }

  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch('/api/uploads', {
    method: 'POST',
    credentials: 'include',
    body: formData,
  });

  if (!response.ok) {
    const error = await response.json() as { error?: string };
    throw new Error(error.error || 'Gagal mengunggah file');
  }

  const result = await response.json() as { data: { url: string } };
  return result.data.url;
}

type PengajuanJenis = "izin" | "sakit" | "cuti" | "perjalanan";

interface PengajuanScreenProps {
  jenis: PengajuanJenis;
  onNavigate?: (s: ScreenId) => void;
}

const META: Record<
  PengajuanJenis,
  { label: string; icon: typeof ClipboardList; tone: "amber" | "blue" | "green" | "slate" }
> = {
  izin: { label: "Pengajuan Izin", icon: ClipboardList, tone: "amber" },
  sakit: { label: "Pengajuan Sakit", icon: Cross, tone: "blue" },
  cuti: { label: "Pengajuan Cuti", icon: Umbrella, tone: "green" },
  perjalanan: { label: "Pengajuan Perjalanan Dinas", icon: Briefcase, tone: "slate" },
};

/** Mapping kode jabatan ke nama lengkap */
function getJabatanLabel(jabatan: string): string {
  const labels: Record<string, string> = {
    takmir: "Takmir",
    imam: "Imam Masjid",
    ga: "General Affair",
    finance: "Finance Controller",
    program: "Program Development",
  };
  return labels[jabatan] || jabatan;
}

/** Format date to Indonesian locale (e.g., "09 November 2026") */
function formatDateIndo(date: Date): string {
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(date);
}

function calcCalendarDays(start: string | null, end: string | null): number {
  if (!start || !end) return 0;
  const s = new Date(start);
  const e = new Date(end);
  const diff = Math.ceil((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  return Math.max(1, diff);
}

export function PengajuanScreen({ jenis, onNavigate }: PengajuanScreenProps) {
  const meta = META[jenis];
  const [showSuccess, setShowSuccess] = React.useState(false);
  const [showError, setShowError] = React.useState<string | null>(null);
  const MetaIcon = meta.icon;

  // ── User data (name, jabatan, and id) ───────────────────────────────────
  const [userName, setUserName] = React.useState<string>("");
  const [userJabatan, setUserJabatan] = React.useState<string>("");
  const [userId, setUserId] = React.useState<string>(""); // Added for employeeId
  const [isLoadingUser, setIsLoadingUser] = React.useState(true);

  // ── Form state ───────────────────────────────────────────────────
  const [izinTanggal, setIzinTanggal] = React.useState("");
  const [izinKeperluan, setIzinKeperluan] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [lampiranFile, setLampiranFile] = React.useState<File | null>(null);
  const [lampiranName, setLampiranName] = React.useState("");

  // Sick leave dates
  const [sakitMulai, setSakitMulai] = React.useState("");
  const [sakitSelesai, setSakitSelesai] = React.useState("");

  // Cuti state
  const [jenisCuti, setJenisCuti] = React.useState("tahunan");
  const [cutiMulai, setCutiMulai] = React.useState("");
  const [cutiSelesai, setCutiSelesai] = React.useState("");
  const [sisaCuti, setSisaCuti] = React.useState<number>(0);

  // Perjalanan dinas state
  const [perjalananTujuan, setPerjalananTujuan] = React.useState("");
  const [perjalananMulai, setPerjalananMulai] = React.useState("");
  const [perjalananSelesai, setPerjalananSelesai] = React.useState("");
  const [perjalananLampiran, setPerjalananLampiran] = React.useState<File | null>(null);
  const [perjalananLampiranName, setPerjalananLampiranName] = React.useState("");

  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const tanggalDibuat = React.useMemo(() => formatDateIndo(new Date()), []);

  React.useEffect(() => {
    meApi.get()
      .then((res) => {
        const rawJabatan = res.data?.jabatan || "";
        setUserName(res.data?.name || "");
        setUserJabatan(getJabatanLabel(rawJabatan));
        setUserId(res.data?.id || ""); // Added to capture employee ID
      })
      .catch(() => {})
      .finally(() => setIsLoadingUser(false));
  }, []);

  // Fetch leave balance when cuti screen is active
  React.useEffect(() => {
    if (jenis !== "cuti") return;
    leaveRequestApi.getBalance().then((res) => setSisaCuti(res.data?.sisaCuti ?? 0)).catch(() => setSisaCuti(0));
  }, [jenis]);

  // Required lampiran: wajib untuk semua pengajuan sakit (tanpa batasan hari)
  const requiredLampiran = jenis === "sakit";

  // Validation: Check if form is valid and can be submitted
  const validateForm = (): string | null => {
    if (jenis === "izin") {
      if (!izinTanggal) return "Tanggal izin harus diisi";
      if (!izinKeperluan) return "Keperluan izin harus dipilih";
      if (!reason.trim()) return "Alasan pengajuan harus diisi";
    }
    if (jenis === "sakit") {
      if (!sakitMulai) return "Tanggal mulai harus diisi";
      if (!sakitSelesai) return "Tanggal selesai harus diisi";
      if (calcCalendarDays(sakitMulai, sakitSelesai) < 1) return "Tanggal mulai tidak boleh lebih dari tanggal selesai";
      if (requiredLampiran && !lampiranFile) return "Lampiran surat dokter wajib diunggah";
      if (!reason.trim()) return "Alasan pengajuan harus diisi";
    }
    if (jenis === "cuti") {
      if (!cutiMulai) return "Tanggal mulai harus diisi";
      if (!cutiSelesai) return "Tanggal selesai harus diisi";
      if (calcCalendarDays(cutiMulai, cutiSelesai) < 1) return "Tanggal mulai tidak boleh lebih dari tanggal selesai";
      if (!jenisCuti) return "Jenis cuti harus dipilih";
      if (!reason.trim()) return "Alasan pengajuan harus diisi";
    }
    if (jenis === "perjalanan") {
      if (!perjalananTujuan.trim()) return "Tujuan perjalanan harus diisi";
      if (!perjalananMulai) return "Tanggal mulai harus diisi";
      if (!perjalananSelesai) return "Tanggal selesai harus diisi";
      if (calcCalendarDays(perjalananMulai, perjalananSelesai) < 1) return "Tanggal mulai tidak boleh lebih dari tanggal selesai";
      if (!reason.trim()) return "Alasan pengajuan harus diisi";
    }
    return null;
  };

  // Disable submit when cuti balance exhausted or user still loading or form not valid or already submitting
  const isCutiQuotaExhausted = jenis === "cuti" && sisaCuti <= 0;
  const isSubmitDisabled = isLoadingUser || isSubmitting || isCutiQuotaExhausted;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validate form first
    const validationError = validateForm();
    if (validationError) {
      setShowError(validationError);
      return;
    }

    setIsSubmitting(true);
    setShowError(null);

    try {
      // ── Perjalanan dinas: dedicated endpoint with its own payload ──
      if (jenis === "perjalanan") {
        const travelPayload: Record<string, unknown> = {
          tujuan: perjalananTujuan,
          alasan: reason,
          tanggalMulai: new Date(perjalananMulai).toISOString(),
          tanggalSelesai: new Date(perjalananSelesai).toISOString(),
        };
        if (perjalananLampiran) {
          travelPayload.lampiranUrl = await uploadFile(perjalananLampiran);
        }

        const travelResponse = await fetch('/api/perjalanan-dinas', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(travelPayload),
        });

        if (!travelResponse.ok) {
          const error = await travelResponse.json() as { error?: string };
          throw new Error(error.error || 'Gagal mengirim pengajuan');
        }

        setShowSuccess(true);
        setReason("");
        setPerjalananTujuan("");
        setPerjalananMulai("");
        setPerjalananSelesai("");
        setPerjalananLampiran(null);
        setPerjalananLampiranName("");
        return;
      }

      const requestData: any = {
        employeeId: userId, // Added employeeId from authenticated user
        jenis,
        alasan: reason,
      };

      if (jenis === "izin") {
        requestData.tanggalMulai = new Date(izinTanggal).toISOString();
        requestData.tanggalSelesai = new Date(izinTanggal).toISOString();
        requestData.izinKeperluan = izinKeperluan;
      }

      if (jenis === "sakit") {
        requestData.tanggalMulai = new Date(sakitMulai).toISOString();
        requestData.tanggalSelesai = new Date(sakitSelesai).toISOString();
        if (lampiranFile) {
          requestData.lampiranUrl = await uploadFile(lampiranFile);
        }
      }

      if (jenis === "cuti") {
        requestData.tanggalMulai = new Date(cutiMulai).toISOString();
        requestData.tanggalSelesai = new Date(cutiSelesai).toISOString();
      }

      const response = await fetch('/api/leave-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(requestData),
      });

      if (!response.ok) {
        const error = await response.json() as { error?: string };
        throw new Error(error.error || 'Gagal mengirim pengajuan');
      }

      setShowSuccess(true);
      // Reset form
      setReason("");
      setIzinTanggal("");
      setIzinKeperluan("");
      setSakitMulai("");
      setSakitSelesai("");
      setLampiranFile(null);
      setLampiranName("");
      setCutiMulai("");
      setCutiSelesai("");
    } catch (error: any) {
      setShowError(error.message || 'Terjadi kesalahan saat mengirim pengajuan');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoadingUser) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="text-sm text-slate-500">Memuat data karyawan…</div>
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
              Pengajuan Terkirim!
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Pengajuan {meta.label.toLowerCase()} Anda telah dikirim ke Admin untuk ditinjau. Status dapat dipantau di halaman Riwayat Pengajuan.
            </p>
            <button
              onClick={() => {
                setShowSuccess(false);
                onNavigate?.("riwayat-pengajuan");
              }}
              className="mt-5 w-full rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-2.5 text-sm font-bold text-white shadow-glow"
            >
              Selesai
            </button>
          </div>
        </Modal>
      )}

      {showError && (
        <Modal onClose={() => setShowError(null)}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-rose-100">
              <AlertCircle className="h-9 w-9 text-rose-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              Gagal Mengirim
            </h3>
            <p className="mt-2 text-sm text-slate-500">
              {showError}
            </p>
            <button
              onClick={() => setShowError(null)}
              className="mt-5 w-full rounded-xl bg-gradient-to-r from-rose-600 to-pink-600 px-4 py-2.5 text-sm font-bold text-white shadow-glow"
            >
              Tutup
            </button>
          </div>
        </Modal>
      )}

      <div className="mx-auto max-w-3xl">
        <Card>
          <CardHeader title={meta.label} icon={MetaIcon} iconColor={meta.tone} />
          <CardBody>
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Auto-filled info */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Nama">
                  <TextInput icon={User} defaultValue={userName} readOnly />
                </Field>
                <Field label="Posisi / Jabatan">
                  <TextInput icon={Briefcase} defaultValue={userJabatan} readOnly />
                </Field>
                <Field label="Tanggal Dibuat">
                  <TextInput
                    icon={Calendar}
                    defaultValue={tanggalDibuat}
                    readOnly
                  />
                </Field>
                <Field label="Jenis Pengajuan">
                  <div className="flex h-[46px] items-center rounded-xl border border-slate-200 bg-slate-50 px-4">
                    <MetaIcon className="h-5 w-5 text-slate-400" />
                    <span className="ml-2 text-sm font-bold capitalize text-slate-700">
                      {jenis}
                    </span>
                  </div>
                </Field>
              </div>

              {/* ── Izin fields ─────────────────────────────────────── */}
              {jenis === "izin" && (
                <>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field label="Tanggal Izin" required>
                      <TextInput
                        icon={CalendarDays}
                        type="date"
                        value={izinTanggal}
                        onChange={(e) => setIzinTanggal(e.target.value)}
                        required
                      />
                    </Field>
                    <Field label="Keperluan Izin" required>
                      <SelectInput
                        value={izinKeperluan}
                        onChange={setIzinKeperluan}
                        placeholder="Pilih keperluan"
                        required
                        options={[
                          { value: "keluarga", label: "Keluarga" },
                          { value: "pribadi", label: "Pribadi" },
                          { value: "mendesak", label: "Mendesak" },
                          { value: "lainnya", label: "Lainnya" },
                        ]}
                      />
                    </Field>
                  </div>
                  <Field label="Alasan" required hint="Maks. 500 karakter">
                    <TextArea
                      placeholder="Jelaskan alasan pengajuan izin..."
                      rows={4}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      required
                    />
                  </Field>
                </>
              )}

              {/* ── Sakit fields ────────────────────────────────────── */}
              {jenis === "sakit" && (
                <>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field label="Tanggal Mulai" required>
                      <TextInput
                        icon={CalendarDays}
                        type="date"
                        value={sakitMulai}
                        onChange={(e) => setSakitMulai(e.target.value)}
                        required
                      />
                    </Field>
                    <Field label="Tanggal Selesai" required>
                      <TextInput
                        icon={CalendarDays}
                        type="date"
                        value={sakitSelesai}
                        onChange={(e) => setSakitSelesai(e.target.value)}
                        required
                      />
                    </Field>
                  </div>

                  {/* Show duration info when both dates selected */}
                  {calcCalendarDays(sakitMulai, sakitSelesai) > 0 && (
                    <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-700">
                      Durasi:{" "}
                      <span className="font-bold">
                        {calcCalendarDays(sakitMulai, sakitSelesai)} hari
                      </span>
                      {requiredLampiran && (
                        <span className="ml-2 font-semibold text-red-600">
                          • Lampiran surat dokter WAJIB
                        </span>
                      )}
                    </div>
                  )}

                  <Field
                    label={`Upload Lampiran (Surat Dokter)`}
                    hint="PDF/JPG/PNG, maks 5 MB. Wajib diunggah untuk pengajuan sakit."
                  >
                    <label className="cursor-pointer">
                      <input
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0] ?? null;
                          if (file) {
                            if (file.size > MAX_FILE_SIZE) {
                              setShowError('Ukuran file melebihi batas 5 MB');
                              return;
                            }
                            if (!ALLOWED_MIME_TYPES.includes(file.type)) {
                              setShowError('Tipe file tidak didukung. Hanya PDF, JPEG, dan PNG yang diizinkan.');
                              return;
                            }
                          }
                          setLampiranFile(file);
                          setLampiranName(file?.name ?? "");
                        }}
                      />
                      <div
                        className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
                          requiredLampiran
                            ? "border-red-300 bg-red-50 hover:border-red-400"
                            : "border-slate-300 bg-slate-50 hover:border-emerald-400"
                        }`}
                      >
                        <Upload
                          className={`mx-auto h-7 w-7 ${
                            requiredLampiran && !lampiranFile
                              ? "text-red-400"
                              : "text-slate-400"
                          }`}
                        />
                        <p className="mt-1 text-sm font-semibold text-slate-600">
                          {lampiranName
                            ? lampiranName
                            : "Klik untuk upload atau drag & drop"}
                        </p>
                        <p className="text-xs text-slate-400">
                          PDF/JPG/PNG, maks 5 MB
                        </p>
                        {requiredLampiran && !lampiranFile && (
                          <p className="mt-1 text-xs font-bold text-red-500">
                            * Surat dokter wajib diunggah
                          </p>
                        )}
                      </div>
                    </label>
                  </Field>

                  <Field label="Alasan" required hint="Maks. 500 karakter">
                    <TextArea
                      placeholder="Jelaskan kondisi sakit..."
                      rows={4}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </Field>
                </>
              )}

              {/* ── Cuti fields ─────────────────────────────────────── */}
              {jenis === "cuti" && (
                <>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <Field label="Jenis Cuti" required>
                      <SelectInput
                        value={jenisCuti}
                        onChange={(value) => setJenisCuti(value)}
                        required
                        options={[
                          { value: "tahunan", label: "Cuti Tahunan" },
                          { value: "melahirkan", label: "Cuti Melahirkan" },
                          { value: "lainnya", label: "Lainnya" },
                        ]}
                      />
                    </Field>
                    <Field label="Tanggal Mulai" required>
                      <TextInput
                        icon={CalendarDays}
                        type="date"
                        value={cutiMulai}
                        onChange={(e) => setCutiMulai(e.target.value)}
                        required
                      />
                    </Field>
                    <Field label="Tanggal Selesai" required>
                      <TextInput
                        icon={CalendarDays}
                        type="date"
                        value={cutiSelesai}
                        onChange={(e) => setCutiSelesai(e.target.value)}
                        required
                      />
                    </Field>
                  </div>

                  {/* Kuota cuti info */}
                  <div
                    className={`rounded-xl border p-4 ${
                      sisaCuti <= 0
                        ? "border-red-200 bg-red-50"
                        : "border-emerald-200 bg-emerald-50"
                    }`}
                  >
                    <div
                      className={`flex items-center gap-2 text-sm font-bold ${
                        sisaCuti <= 0 ? "text-red-700" : "text-emerald-800"
                      }`}
                    >
                      {sisaCuti <= 0 ? (
                        <AlertCircle className="h-4 w-4" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4" />
                      )}
                      Informasi Kuota Cuti
                    </div>
                    {sisaCuti <= 0 ? (
                      <p className="mt-1 text-xs text-red-600">
                        Sisa kuota cuti tahunan Anda:{" "}
                        <span className="font-extrabold">0 hari</span>. Anda
                        tidak dapat mengajukan cuti sampai kuota baru tersedia.
                      </p>
                    ) : (
                      <p className="mt-1 text-xs text-emerald-700">
                        Sisa kuota cuti tahunan Anda:{" "}
                        <span className="font-extrabold">{sisaCuti} hari</span>{" "}
                        dari 12 hari/tahun.
                      </p>
                    )}
                  </div>

                  <Field label="Alasan" required hint="Maks. 500 karakter">
                    <TextArea
                      placeholder="Jelaskan alasan pengajuan cuti..."
                      rows={4}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      required
                    />
                  </Field>
                </>
              )}

              {/* ── Perjalanan dinas fields ─────────────────────────── */}
              {jenis === "perjalanan" && (
                <>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <Field label="Tujuan Perjalanan" required>
                      <TextInput
                        icon={Briefcase}
                        value={perjalananTujuan}
                        onChange={(e) => setPerjalananTujuan(e.target.value)}
                        placeholder="mis. Jakarta Pusat"
                        required
                      />
                    </Field>
                    <Field label="Tanggal Mulai" required>
                      <TextInput
                        icon={CalendarDays}
                        type="date"
                        value={perjalananMulai}
                        onChange={(e) => setPerjalananMulai(e.target.value)}
                        required
                      />
                    </Field>
                    <Field label="Tanggal Selesai" required>
                      <TextInput
                        icon={CalendarDays}
                        type="date"
                        value={perjalananSelesai}
                        onChange={(e) => setPerjalananSelesai(e.target.value)}
                        required
                      />
                    </Field>
                  </div>

                  {/* Show duration info when both dates selected */}
                  {calcCalendarDays(perjalananMulai, perjalananSelesai) > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                      Durasi:{" "}
                      <span className="font-bold">
                        {calcCalendarDays(perjalananMulai, perjalananSelesai)} hari
                      </span>
                      <span className="ml-2 text-slate-500">
                        • Pada hari yang disetujui, Anda dikecualikan dari absensi masuk/pulang.
                      </span>
                    </div>
                  )}

                  <Field
                    label="Upload Lampiran (Dokumen Pendukung)"
                    hint="PDF/JPG/PNG, maks 5 MB. Opsional."
                  >
                    <label className="cursor-pointer">
                      <input
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0] ?? null;
                          if (file) {
                            if (file.size > MAX_FILE_SIZE) {
                              setShowError('Ukuran file melebihi batas 5 MB');
                              return;
                            }
                            if (!ALLOWED_MIME_TYPES.includes(file.type)) {
                              setShowError('Tipe file tidak didukung. Hanya PDF, JPEG, dan PNG yang diizinkan.');
                              return;
                            }
                          }
                          setPerjalananLampiran(file);
                          setPerjalananLampiranName(file?.name ?? "");
                        }}
                      />
                      <div className="rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-5 text-center hover:border-emerald-400">
                        <Upload className="mx-auto h-7 w-7 text-slate-400" />
                        <p className="mt-1 text-sm font-semibold text-slate-600">
                          {perjalananLampiranName
                            ? perjalananLampiranName
                            : "Klik untuk upload atau drag & drop"}
                        </p>
                        <p className="text-xs text-slate-400">
                          PDF/JPG/PNG, maks 5 MB
                        </p>
                      </div>
                    </label>
                  </Field>

                  <Field label="Alasan" required hint="Maks. 500 karakter">
                    <TextArea
                      placeholder="Jelaskan alasan perjalanan dinas..."
                      rows={4}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      required
                    />
                  </Field>
                </>
              )}

              <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-600 hover:bg-slate-50"
                >
                  Batal
                </button>
                <PrimaryButton
                  icon={CheckCircle2}
                  type="submit"
                  className="sm:w-auto"
                  disabled={isSubmitDisabled}
                >
                  {isCutiQuotaExhausted
                    ? "Kuota Habis"
                    : "Kirim Pengajuan"}
                </PrimaryButton>
              </div>
            </form>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}