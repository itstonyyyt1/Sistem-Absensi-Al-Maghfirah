"use client";

import * as React from "react";
import {
  User,
  IdCard,
  Briefcase,
  MapPin,
  Phone,
  Mail,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  Camera,
  ShieldCheck,
  PencilLine,
} from "lucide-react";
import {
  Card,
  CardBody,
  CardHeader,
  InfoRow,
  OutlineActionButton,
  PrimaryButton,
  BlueButton,
  SectionPill,
} from "../shared/ui";
import { Field, TextInput } from "../shared/form";
import { Modal } from "./AbsensiScreen";

interface ProfilKaryawan {
  id: string;
  name: string;
  email: string;
  nip: string;
  jabatan: string;
  telepon?: string | null;
  alamat?: string | null;
  avatarColor?: string | null;
  fotoUrl?: string | null;
  tempatLahir?: string | null;
  tanggalLahir?: string | null;
  jenisKelamin?: string | null;
  agama?: string | null;
}

/**
 * Modal edit profil (dipisah menjadi komponen sendiri agar semua hooks
 * dipanggil di level atas komponen — melanggar Rules of Hooks jika
 * useState berada di dalam fungsi yang dipanggil kondisional).
 */
function EditProfilModal({
  profil,
  mode,
  onClose,
  onSaved,
}: {
  profil: ProfilKaryawan;
  mode: "pribadi" | "kontak";
  onClose: () => void;
  onSaved: (updated: ProfilKaryawan) => void;
}) {
  const [editName, setEditName] = React.useState(profil.name);
  const [editEmail, setEditEmail] = React.useState(profil.email);
  const [editTelepon, setEditTelepon] = React.useState(profil.telepon || "");
  const [editTempatLahir, setEditTempatLahir] = React.useState(
    profil.tempatLahir || ""
  );
  const [editTanggalLahir, setEditTanggalLahir] = React.useState(
    profil.tanggalLahir
      ? new Date(profil.tanggalLahir).toISOString().split("T")[0]
      : ""
  );
  const [editAlamat, setEditAlamat] = React.useState(profil.alamat || "");
  const [saving, setSaving] = React.useState(false);

  const handleSimpan = async () => {
    // Validasi dasar
    if (!editName.trim()) {
      alert("Nama tidak boleh kosong");
      return;
    }
    if (!editEmail.trim()) {
      alert("Email tidak boleh kosong");
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, unknown> =
        mode === "pribadi"
          ? {
              name: editName,
              email: editEmail,
              tempatLahir: editTempatLahir,
              tanggalLahir: editTanggalLahir || null,
            }
          : {
              telepon: editTelepon,
              alamat: editAlamat,
            };

      const response = await fetch("/api/auth/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorData = await response.json() as { error?: string };
        throw new Error(errorData.error || "Gagal memperbarui profil");
      }

      const data = await response.json() as { user: { id: string; name: string; email: string; nip: string; jabatan: string; telepon?: string | null; tempatLahir?: string | null; tanggalLahir?: string | null; alamat?: string | null; fotoUrl?: string | null; avatarColor?: string | null } };
      onSaved(data.user);
    } catch (err: any) {
      alert(err.message || "Gagal memperbarui profil");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <div>
        <h3 className="mb-4 text-lg font-extrabold text-slate-900">
          {mode === "pribadi" ? "Edit Data Pribadi" : "Edit Kontak & Alamat"}
        </h3>
        <div className="space-y-3">
          {mode === "pribadi" ? (
            <>
              <Field label="Nama Lengkap">
                <TextInput
                  icon={User}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                />
              </Field>
              <Field label="Email">
                <TextInput
                  icon={Mail}
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                />
              </Field>
              <Field label="Tempat Lahir">
                <TextInput
                  icon={MapPin}
                  value={editTempatLahir}
                  onChange={(e) => setEditTempatLahir(e.target.value)}
                />
              </Field>
              <Field label="Tanggal Lahir">
                <TextInput
                  type="date"
                  value={editTanggalLahir}
                  onChange={(e) => setEditTanggalLahir(e.target.value)}
                />
              </Field>
            </>
          ) : (
            <>
              <Field label="No. HP / WhatsApp">
                <TextInput
                  icon={Phone}
                  value={editTelepon}
                  onChange={(e) => setEditTelepon(e.target.value)}
                />
              </Field>
              <Field label="Alamat">
                <TextInput
                  icon={MapPin}
                  value={editAlamat}
                  onChange={(e) => setEditAlamat(e.target.value)}
                />
              </Field>
            </>
          )}
          <div className="flex gap-2 pt-2">
            <button
              onClick={onClose}
              disabled={saving}
              className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-600 disabled:opacity-50"
            >
              Batal
            </button>
            <BlueButton
              onClick={handleSimpan}
              disabled={saving}
              icon={CheckCircle2}
              className="flex-1 disabled:opacity-50"
            >
              {saving ? "Menyimpan..." : "Simpan"}
            </BlueButton>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function ProfilSaya({
  onProfileUpdated,
}: {
  onProfileUpdated?: (user: { fotoUrl?: string | null }) => void;
} = {}) {
  const [showEdit, setShowEdit] = React.useState<"pribadi" | "kontak" | null>(null);
  const [profil, setProfil] = React.useState<ProfilKaryawan | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [uploadingFoto, setUploadingFoto] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  // Fetch profil karyawan
  React.useEffect(() => {
    const fetchProfil = async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch("/api/auth/profile");
        if (!response.ok) {
          throw new Error("Gagal memuat profil");
        }
        const data = await response.json() as { user: { id: string; name: string; email: string; nip: string; jabatan: string; telepon?: string | null; tempatLahir?: string | null; tanggalLahir?: string | null; alamat?: string | null; fotoUrl?: string | null; avatarColor?: string | null } };
        setProfil(data.user);
      } catch (err: any) {
        setError(err.message || "Gagal memuat profil");
      } finally {
        setLoading(false);
      }
    };
    fetchProfil();
  }, []);

  const handleFotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      alert("Mohon pilih file gambar yang valid");
      return;
    }

    // Convert file to base64 data URL using Promise wrapper
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error("Gagal membaca file"));
      reader.readAsDataURL(file);
    });

    setUploadingFoto(true);
    try {
      const response = await fetch("/api/auth/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fotoUrl: base64 }),
      });

      if (!response.ok) {
        const errorData = await response.json() as { error?: string };
        throw new Error(errorData.error || "Gagal mengunggah foto");
      }

      const data = await response.json() as { user: { id: string; name: string; email: string; nip: string; jabatan: string; telepon?: string | null; tempatLahir?: string | null; tanggalLahir?: string | null; alamat?: string | null; fotoUrl?: string | null; avatarColor?: string | null } };
      setProfil(data.user);
      onProfileUpdated?.(data.user);
    } catch (err: any) {
      alert(err.message || "Gagal mengunggah foto");
    } finally {
      setUploadingFoto(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleEditClick = () => {
    setShowEdit("pribadi");
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="text-center">
          <div className="mb-2 h-8 w-8 animate-spin rounded-full border-2 border-blue-600 border-t-transparent"></div>
          <p className="text-sm text-slate-500">Memuat profil...</p>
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

  const formatTanggalLahir = (date: string | null | undefined) => {
    if (!date) return "-";
    return new Date(date).toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });
  };

  const avatarColor = profil.avatarColor || "#3B82F6";
  const fotoUrl = profil.fotoUrl;

  const hasPhoto = !!fotoUrl && fotoUrl.length > 20;

  return (
    <div className="space-y-6">
      {showEdit && (
        <EditProfilModal
          profil={profil}
          mode={showEdit}
          onClose={() => setShowEdit(null)}
          onSaved={(updated) => {
            setProfil(updated);
            setShowEdit(null);
          }}
        />
      )}

      {/* Profile summary */}
      <Card>
        <CardBody className="flex flex-col items-start gap-5 sm:flex-row sm:items-center">
          <div className="relative shrink-0">
            {hasPhoto ? (
              <img
                src={fotoUrl}
                alt={`${profil.name} profile`}
                className="h-24 w-24 rounded-full object-cover text-white shadow-md"
                style={{ backgroundColor: avatarColor }}
              />
            ) : (
              <div
                className="flex h-24 w-24 items-center justify-center rounded-full text-white shadow-md"
                style={{ backgroundColor: avatarColor }}
              >
                {profil.name ? profil.name.substring(0, 1).toUpperCase() : ""}
                <User className="h-10 w-10" />
              </div>
            )}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="absolute bottom-0 right-0 flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-emerald-500 text-white shadow-sm hover:bg-emerald-600"
              title="Ubah Foto Profil"
            >
              <Camera className="h-4 w-4" />
            </button>
            <input
              type="file"
              accept="image/*"
              ref={fileInputRef}
              onChange={handleFotoChange}
              disabled={uploadingFoto}
              className="hidden"
            />
          </div>
          <div className="flex-1">
            <h3 className="text-2xl font-extrabold text-slate-900">{profil.name}</h3>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-full bg-emerald-100 px-3 py-0.5 text-xs font-bold text-emerald-700">
                {profil.jabatan}
              </span>
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600">
                <Briefcase className="h-4 w-4 text-blue-600" />
                Yayasan Al-Maghfirah
              </span>
            </div>
          </div>
        </CardBody>
      </Card>

      {/* Tab pill */}
      <div className="flex flex-wrap gap-2">
        <SectionPill icon={User} tone="blue" active>
          Data Profil
        </SectionPill>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Data Pribadi */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="Data Pribadi"
            icon={IdCard}
            iconColor="blue"
            action={
              <OutlineActionButton
                icon={PencilLine}
                onClick={handleEditClick}
              >
                Edit Data
              </OutlineActionButton>
            }
          />
          <CardBody className="divide-y divide-slate-100">
            <InfoRow label="Nama Lengkap" value={profil.name} icon={User} />
            <InfoRow
              label="Tempat, Tanggal Lahir"
              value={`${(profil as any).tempatLahir || "-"}, ${formatTanggalLahir(profil.tanggalLahir)}`}
              icon={MapPin}
            />
            <InfoRow label="Jenis Kelamin" value={profil.jenisKelamin || "-"} icon={User} />
            <InfoRow label="Agama" value={profil.agama || "-"} icon={ShieldCheck} />
          </CardBody>
        </Card>

        {/* Data Kepegawaian */}
        <Card className="lg:col-span-1">
          <CardHeader title="Data Kepegawaian" icon={Briefcase} iconColor="blue" />
          <CardBody className="divide-y divide-slate-100">
            <InfoRow label="NIP / ID Karyawan" value={profil.nip} icon={IdCard} />
            <InfoRow label="Jabatan" value={profil.jabatan} icon={Briefcase} />
          </CardBody>
        </Card>
      </div>

      {/* Kontak & Alamat */}
      <Card>
        <CardHeader
          title="Kontak & Alamat"
          icon={MapPin}
          iconColor="blue"
          action={
            <OutlineActionButton
              icon={PencilLine}
              onClick={() => setShowEdit("kontak")}
            >
              Edit Data
            </OutlineActionButton>
          }
        />
        <CardBody className="divide-y divide-slate-100">
          <InfoRow label="No. HP / WhatsApp" value={profil.telepon || "-"} icon={Phone} />
          <InfoRow label="Email" value={profil.email} icon={Mail} />
          <InfoRow
            label="Alamat"
            value={(profil as any).alamat || "-"}
            icon={MapPin}
          />
        </CardBody>
      </Card>
    </div>
  );
}

export function UbahPassword() {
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

    // Frontend validation
    if (!oldPassword.trim()) {
      setError("Password lama tidak boleh kosong");
      return;
    }
    if (!newPassword.trim()) {
      setError("Password baru tidak boleh kosong");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Password baru tidak cocok dengan konfirmasi");
      return;
    }
    if (newPassword.length < 8) {
      setError("Password baru minimal 8 karakter");
      return;
    }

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
              Password Berhasil Diubah!
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Password akun Anda telah berhasil diperbarui. Sesi lain di perangkat
              lain tetap aktif.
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
        {/* Info banner */}
        <div className="mb-5 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <ShieldCheck className="h-5 w-5 shrink-0 text-amber-600" />
          <div className="text-sm">
            <p className="font-bold text-amber-900">Tips Keamanan Password</p>
            <ul className="mt-1 space-y-0.5 text-xs text-amber-800">
              <li>&bull; Minimal 8 karakter, kombinasi huruf dan angka</li>
              <li>&bull; Jangan gunakan password yang sama dengan akun lain</li>
              <li>&bull; Ganti password secara berkala setiap 3 bulan</li>
            </ul>
          </div>
        </div>

        <Card>
          <CardHeader title="Ubah Password" icon={Lock} iconColor="blue" />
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
                    {showOld ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
              </Field>

              <Field label="Password Baru" required hint="Min. 8 karakter, kombinasi huruf & angka">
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
                    {showNew ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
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
                    {showConfirm ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
              </Field>

              <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-600 hover:bg-slate-50"
                  disabled={loading}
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