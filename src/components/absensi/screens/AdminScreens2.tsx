"use client";

import * as React from "react";
import {
  Users,
  UserPlus,
  Search,
  PencilLine,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Database,
  Briefcase,
  User,
  Lock,
  Mail,
  Phone,
  MapPin,
  CalendarDays,
  CheckCircle2,
  Plus,
  BookOpen,
  HelpCircle,
  BarChart3,
  TrendingUp,
  Percent,
  Award,
  Info,
  X,
  Loader2,
} from "lucide-react";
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
import { cn } from "@/lib/utils";
import type { ScreenId } from "../navigation";

// Type definitions
interface Employee {
  id: string;
  nip: string;
  name: string;
  email: string;
  role: string;
  jabatan: string | null;
  telepon?: string | null;
  jenisKelamin?: string | null;
  tempatLahir?: string | null;
  tanggalLahir?: Date | null;
  agama?: string;
  alamat?: string | null;
  avatarColor?: string | null;
  sisaCuti: number;
  isActive: boolean;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface EmployeeListResponse {
  data: Employee[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

// Helper function to get jabatan label
function getJabatanLabel(jabatan: string | null | undefined): string {
  if (!jabatan) return '-';
  const labels: Record<string, string> = {
    GA: 'General Affair',
    TK: 'Takmir',
    IM: 'Imam Masjid',
    FC: 'Finance Controller',
    PD: 'Program Development',
  };
  return labels[jabatan] || jabatan;
}

/* =============== Data Karyawan - List =============== */

export function DataKaryawanList({ onNavigate }: { onNavigate?: (s: ScreenId, extras?: { employeeId?: string }) => void }) {
  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [showDelete, setShowDelete] = React.useState<string | null>(null);
  const [searchTerm, setSearchTerm] = React.useState('');
  const [selectedJabatan, setSelectedJabatan] = React.useState<string>('');
  const [jabatans, setJabatans] = React.useState<JabatanOption[]>([]);
  const [currentPage, setCurrentPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState<number>(10);
  const [totalData, setTotalData] = React.useState(0);

  // Fetch jabatans from API
  React.useEffect(() => {
    const fetchJabatans = async () => {
      try {
        const response = await fetch('/api/admin/jabatans');
        if (response.ok) {
          const data = await response.json() as JabatanOption[];
          setJabatans(data);
        }
      } catch {
        // If API fails, use default options
        setJabatans([
          { id: '1', kode: 'GA', nama: 'General Affair' },
          { id: '2', kode: 'TK', nama: 'Takmir' },
          { id: '3', kode: 'IM', nama: 'Imam Masjid' },
          { id: '4', kode: 'FC', nama: 'Finance Controller' },
          { id: '5', kode: 'PD', nama: 'Program Development' },
        ]);
      }
    };
    fetchJabatans();
  }, []);

  // Fetch employees from API
  React.useEffect(() => {
    const fetchEmployees = async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (searchTerm) params.append('search', searchTerm);
        if (selectedJabatan) params.append('jabatan', selectedJabatan);
        params.append('page', currentPage.toString());
        params.append('pageSize', pageSize.toString());

        const response = await fetch(`/api/admin/employees?${params}`);
        if (!response.ok) {
          throw new Error('Gagal mengambil data karyawan');
        }
        const data: EmployeeListResponse = await response.json();
        setEmployees(data.data);
        setTotalData(data.total);
      } catch (err: any) {
        setError(err.message || 'Gagal mengambil data karyawan');
      } finally {
        setLoading(false);
      }
    };

    fetchEmployees();
  }, [searchTerm, selectedJabatan, currentPage, pageSize]);

  const handleDelete = async () => {
    if (!showDelete) return;
    
    try {
      const response = await fetch(`/api/admin/employees/${showDelete}?hard=true`, {
        method: 'DELETE',
      });
      
      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        throw new Error(errorData?.error || 'Gagal menghapus karyawan');
      }
      
      // Refresh data
      fetchEmployees();
    } catch (err: any) {
      setError(err.message || 'Gagal menghapus karyawan');
    } finally {
      setShowDelete(null);
    }
  };

  const fetchEmployees = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (searchTerm) params.append('search', searchTerm);
      if (selectedJabatan) params.append('jabatan', selectedJabatan);
      params.append('page', currentPage.toString());
      params.append('pageSize', pageSize.toString());

      const response = await fetch(`/api/admin/employees?${params}`);
      if (!response.ok) {
        throw new Error('Gagal mengambil data karyawan');
      }
      const data: EmployeeListResponse = await response.json();
      setEmployees(data.data);
      setTotalData(data.total);
    } catch (err: any) {
      setError(err.message || 'Gagal mengambil data karyawan');
    } finally {
      setLoading(false);
    }
  };

  const totalPages = Math.ceil(totalData / pageSize);

  return (
    <div className="space-y-6">
      {/* Error Modal */}
      {error && (
        <Modal onClose={() => setError(null)}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-rose-100">
              <X className="h-9 w-9 text-rose-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              Terjadi Kesalahan
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              {error}
            </p>
            <button
              onClick={() => setError(null)}
              className="mt-5 w-full rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-700"
            >
              Tutup
            </button>
          </div>
        </Modal>
      )}

      {showDelete && (
        <Modal onClose={() => setShowDelete(null)}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-rose-100">
              <Trash2 className="h-9 w-9 text-rose-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              Hapus Data Karyawan?
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Anda akan menghapus permanen data karyawan{" "}
              <b className="text-slate-700">
                {employees.find((k) => k.id === showDelete)?.name || '...'}
              </b>
              . Data yang dihapus tidak dapat dikembalikan.
            </p>
            <div className="mt-5 flex gap-2">
              <button
                onClick={() => setShowDelete(null)}
                className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-600"
              >
                Batal
              </button>
              <button
                onClick={handleDelete}
                className="flex-1 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-700"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Stats */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <KpiCard label="Total Karyawan" value={totalData} icon={Users} tone="blue" />
        <KpiCard label="Karyawan Aktif" value={employees.filter(e => e.isActive).length} icon={UserPlus} tone="green" />
      </div>

      {/* Filter + Table */}
      <Card>
        <CardHeader
          title="Daftar Karyawan"
          icon={Database}
          iconColor="blue"
          action={
            <span className="text-xs text-slate-500">
              Menampilkan <b className="text-slate-700">{employees.length > 0 ? (currentPage - 1) * pageSize + 1 : 0} - {employees.length > 0 ? (currentPage - 1) * pageSize + employees.length : 0}</b> dari{" "}
              <b className="text-slate-700">{totalData} data</b>
            </span>
          }
        />
        <CardBody className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                Pencarian
              </label>
              <TextInput 
                icon={Search} 
                placeholder="Cari nama, NIP, atau email..." 
                value={searchTerm}
                onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }}
              />
            </div>
            <div className="sm:w-56">
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                Jabatan
              </label>
              <SelectInput
                placeholder="Semua Jabatan"
                value={selectedJabatan}
                onChange={(e) => { setSelectedJabatan(e as string); setCurrentPage(1); }}
                options={[
                  ...jabatans.map(j => ({ value: j.kode, label: j.nama })),
                ]}
              />
            </div>
            <button
              onClick={() => onNavigate?.("tambah-data-karyawan")}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              Tambah Karyawan
            </button>
          </div>

          {/* Loading and Error States */}
          {loading && (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
              <span className="ml-2 text-slate-500">Memuat data karyawan...</span>
            </div>
          )}

          {error && !loading && (
            <div className="rounded-lg bg-rose-50 p-4 text-rose-700">
              {error}
            </div>
          )}

          {!loading && !error && (
            <>
              {/* Empty State */}
              {employees.length === 0 && (
                <div className="text-center py-8">
                  <Users className="h-12 w-12 mx-auto text-slate-300" />
                  <p className="mt-2 text-slate-500">Tidak ada data karyawan yang ditemukan</p>
                </div>
              )}

              {/* Table */}
              {employees.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-blue-600 text-left text-xs font-bold uppercase tracking-wider text-white">
                        <th className="px-3 py-2.5">No</th>
                        <th className="px-3 py-2.5">Nama Lengkap</th>
                        <th className="px-3 py-2.5">NIP</th>
                        <th className="px-3 py-2.5">Jabatan</th>
                        <th className="px-3 py-2.5">Email</th>
                        <th className="px-3 py-2.5 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {employees.map((k, i) => (
                        <tr key={k.id} className="hover:bg-slate-50">
                          <td className="px-3 py-3 font-medium text-slate-500">
                            {(currentPage - 1) * pageSize + i + 1}
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-2.5">
                              <div
                                className={cn(
                                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-white",
                                  k.avatarColor || "from-slate-500 to-gray-600",
                                )}
                              >
                                <User className="h-4 w-4" />
                              </div>
                              <span className="font-bold text-slate-900">{k.name}</span>
                            </div>
                          </td>
                          <td className="px-3 py-3 text-slate-600 font-mono">{k.nip}</td>
                          <td className="px-3 py-3 text-slate-600">{getJabatanLabel(k.jabatan)}</td>
                          <td className="px-3 py-3 text-slate-600">{k.email}</td>
                          <td className="px-3 py-3">
                            <div className="flex items-center justify-end gap-2">
                              <OutlineActionButton
                                icon={PencilLine}
                                tone="green"
                                onClick={() => onNavigate?.("edit-data-karyawan", { employeeId: k.id })}
                              >
                                Edit
                              </OutlineActionButton>
                              <OutlineActionButton
                                icon={Trash2}
                                tone="red"
                                onClick={() => setShowDelete(k.id)}
                              >
                                Hapus
                              </OutlineActionButton>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {/* Pagination */}
          {!loading && !error && employees.length > 0 && (
            <div className="flex flex-col gap-3 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500">Tampilkan</span>
                <SelectInput
                  className="w-20"
                  options={[
                    { value: "5", label: "5" },
                    { value: "10", label: "10" },
                    { value: "20", label: "20" },
                  ]}
                  defaultValue={pageSize.toString()}
                  onChange={(value) => {
                    const newSize = parseInt(value);
                    setPageSize(newSize);
                    setCurrentPage(1);
                  }}
                />
                <span className="text-slate-500">data per halaman</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                  disabled={currentPage === 1}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-slate-50"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                  const pageNum = i + 1;
                  return (
                    <button
                      key={pageNum}
                      onClick={() => setCurrentPage(pageNum)}
                      className={cn(
                        "flex h-8 w-8 items-center justify-center rounded-lg text-sm font-bold",
                        pageNum === currentPage
                          ? "bg-blue-600 text-white"
                          : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                      )}
                    >
                      {pageNum}
                    </button>
                  );
                })}
                {totalPages > 5 && currentPage < totalPages - 2 && (
                  <>
                    <span className="px-1 text-slate-400">...</span>
                    <button
                      onClick={() => setCurrentPage(totalPages)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    >
                      {totalPages}
                    </button>
                  </>
                )}
                <button
                  onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
                  disabled={currentPage === totalPages}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-slate-50"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

/* =============== Tambah/Edit Data Karyawan (shared form) =============== */

// Type definitions
interface Employee {
  id: string;
  nip: string;
  name: string;
  email: string;
  role: string;
  jabatan: string | null;
  telepon?: string | null;
  jenisKelamin?: string | null;
  tempatLahir?: string | null;
  tanggalLahir?: Date | null;
  agama?: string;
  alamat?: string | null;
  avatarColor?: string | null;
  sisaCuti: number;
  isActive: boolean;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

// Interface for jabatan from API
interface JabatanOption {
  id: string;
  kode: string;
  nama: string;
}

const GENDER_OPTIONS = ['Laki-laki', 'Perempuan'] as const;
const AGAMA_OPTIONS = ['Islam', 'Kristen', 'Katolik', 'Hindu', 'Buddha', 'Konghucu'] as const;

const GENDER_VALUES: Record<string, string> = {
  'L': 'Laki-laki',
  'P': 'Perempuan',
};

export function DataKaryawanForm({ mode, employeeId, onNavigate }: { mode: "tambah" | "edit", employeeId?: string, onNavigate?: (s: ScreenId, extras?: { employeeId?: string }) => void }) {
  const [showSuccess, setShowSuccess] = React.useState(false);
  const [showError, setShowError] = React.useState(false);
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [employee, setEmployee] = React.useState<Employee | null>(null);
  const [jabatans, setJabatans] = React.useState<JabatanOption[]>([]);
  const isEdit = mode === "edit";

  // Form state
  const [nama, setNama] = React.useState('');
  const [nip, setNip] = React.useState('');
  const [jabatan, setJabatan] = React.useState<string>('TK');
  const [email, setEmail] = React.useState('');
  const [telepon, setTelepon] = React.useState('');
  const [jenisKelamin, setJenisKelamin] = React.useState<string>('Laki-laki');
  const [tempatLahir, setTempatLahir] = React.useState('');
  const [tanggalLahir, setTanggalLahir] = React.useState('');
  const [agama, setAgama] = React.useState<string>('Islam');
  const [alamat, setAlamat] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');

  // Fetch jabatans from API
  React.useEffect(() => {
    const fetchJabatans = async () => {
      try {
        const response = await fetch('/api/admin/jabatans');
        if (response.ok) {
          const data = await response.json() as JabatanOption[];
          setJabatans(data);
        }
      } catch {
        // If API fails, use default options
        setJabatans([
          { id: '1', kode: 'GA', nama: 'General Affair' },
          { id: '2', kode: 'TK', nama: 'Takmir' },
          { id: '3', kode: 'IM', nama: 'Imam Masjid' },
          { id: '4', kode: 'FC', nama: 'Finance Controller' },
          { id: '5', kode: 'PD', nama: 'Program Development' },
        ]);
      }
    };
    fetchJabatans();
  }, []);

  // Fetch employee data for edit mode
  React.useEffect(() => {
    if (isEdit && employeeId) {
      const fetchEmployee = async () => {
        try {
          const response = await fetch(`/api/admin/employees/${employeeId}`);
          if (!response.ok) throw new Error('Gagal mengambil data karyawan');
          const data = await response.json() as { data: Employee };
          const emp = data.data;
          setEmployee(emp);
          setNama(emp.name);
          setNip(emp.nip);
          const validJabatan = jabatans.some(j => j.kode === emp.jabatan) ? emp.jabatan : (jabatans[0]?.kode || 'TK');
          setJabatan(validJabatan || 'TK');
          setEmail(emp.email);
          setTelepon(emp.telepon || '');
          setJenisKelamin(emp.jenisKelamin || 'Laki-laki');
          setTempatLahir(emp.tempatLahir || '');
          setTanggalLahir(emp.tanggalLahir ? new Date(emp.tanggalLahir).toISOString().split('T')[0] : '');
          setAgama(emp.agama || 'Islam');
          setAlamat(emp.alamat || '');
        } catch (err: any) {
          setError(err.message);
          setShowError(true);
        }
      };
      fetchEmployee();
    }
  }, [isEdit, employeeId, jabatans]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!isEdit && password !== confirmPassword) {
      alert('Password tidak cocok');
      return;
    }

    setLoading(true);
    try {
      const formData = {
        name: nama,
        nip: nip,
        jabatan: jabatan,
        email: email,
        telepon: telepon,
        jenisKelamin: jenisKelamin || null,
        tempatLahir: tempatLahir || null,
        tanggalLahir: tanggalLahir || null,
        agama: agama,
        alamat: alamat || null,
        ...(isEdit ? {} : { password: password }),
      };

      const response = await fetch(
        isEdit 
          ? `/api/admin/employees/${employeeId}` 
          : `/api/admin/employees`, 
        {
          method: isEdit ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(formData),
        }
      );

      if (!response.ok) {
        let errorMessage = 'Gagal menyimpan data karyawan';
        try {
          const errorData = await response.json() as { error?: string };
          errorMessage = errorData.error || errorMessage;
        } catch {
          errorMessage = `Server error (${response.status}): ${response.statusText}`;
        }
        throw new Error(errorMessage);
      }

      // Tampilkan modal sukses setelah data tersimpan.
      // Pada mode "tambah", pengalihan ke halaman Lihat Data Karyawan
      // terjadi saat modal ditutup.
      setShowSuccess(true);
    } catch (err: any) {
      setError(err.message);
      setShowError(true);
    } finally {
      setLoading(false);
    }
  };

  const getGenderValue = (g: string) => GENDER_VALUES[g] || g;

  // Tutup modal sukses. Pada mode "tambah", admin dialihkan ke halaman
  // Lihat Data Karyawan setelah menekan OK (atau menutup modal lewat
  // tombol X / klik background).
  const handleSuccessClose = () => {
    setShowSuccess(false);
    if (!isEdit) {
      onNavigate?.("data-karyawan");
    }
  };

  // Placeholder: halaman Edit Data Karyawan dibuka tanpa memilih data mana
  // yang ingin diedit (mis. langsung dari menu sidebar).
  if (isEdit && !employeeId) {
    return (
      <div className="space-y-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-blue-100">
            <PencilLine className="h-8 w-8 text-blue-600" />
          </div>
          <h3 className="mt-4 text-lg font-extrabold text-slate-900">
            Pilih Karyawan untuk Diedit
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            Silakan pilih karyawan dari daftar terlebih dahulu melalui halaman Lihat Data Karyawan.
          </p>
          <button
            onClick={() => onNavigate?.("data-karyawan")}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700"
          >
            Ke Daftar Karyawan
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Success Modal */}
      {showSuccess && (
        <Modal onClose={handleSuccessClose}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100">
              <CheckCircle2 className="h-9 w-9 text-emerald-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              {isEdit ? "Data Berhasil Diperbarui!" : "Karyawan Berhasil Ditambahkan!"}
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              {isEdit
                ? "Data karyawan telah diperbarui."
                : "Password default: NIP karyawan. Disarankan mengganti password setelah login pertama."}
            </p>
            <button
              onClick={handleSuccessClose}
              className="mt-5 w-full rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-2.5 text-sm font-bold text-white shadow-glow"
            >
              {isEdit ? "Selesai" : "OK"}
            </button>
          </div>
        </Modal>
      )}

      {/* Error Modal */}
      {showError && (
        <Modal onClose={() => setShowError(false)}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-rose-100">
              <X className="h-9 w-9 text-rose-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              Terjadi Kesalahan
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              {error}
            </p>
            <button
              onClick={() => setShowError(false)}
              className="mt-5 w-full rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-700"
            >
              Tutup
            </button>
          </div>
        </Modal>
      )}

      <div className="mx-auto max-w-4xl">
        {isEdit && employee && (
          <div className="mb-5 flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4">
            <div className={cn(
              "flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br text-white",
              employee.avatarColor || "from-slate-500 to-gray-600"
            )}>
              <User className="h-7 w-7" />
            </div>
            <div>
              <p className="text-lg font-extrabold text-slate-900">{employee.name}</p>
              <p className="text-sm text-slate-500">{employee.nip} &middot; {getJabatanLabel(employee.jabatan)}</p>
            </div>
          </div>
        )}

        {loading && (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-blue-600 mr-2" />
            <span className="text-slate-500">Menyimpan...</span>
          </div>
        )}

        <Card>
          <CardHeader
            title={isEdit ? "Edit Data Karyawan" : "Form Tambah Karyawan"}
            icon={isEdit ? PencilLine : UserPlus}
            iconColor="blue"
          />
          <CardBody>
            <form onSubmit={handleSubmit} className="space-y-6">
              {/* Data Pribadi */}
              <div>
                <h4 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-700">
                  <User className="h-4 w-4 text-blue-600" />
                  Data Pribadi
                </h4>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Nama Lengkap" required>
                    <TextInput 
                      icon={User} 
                      value={nama} 
                      onChange={(e) => setNama(e.target.value)} 
                      placeholder="Masukkan nama lengkap" 
                      required 
                    />
                  </Field>
                  <Field label="NIP" required hint="Unik, tidak boleh duplikat">
                    <TextInput 
                      icon={Briefcase} 
                      value={nip} 
                      onChange={(e) => setNip(e.target.value)} 
                      placeholder="Masukan NIP Karyawan" 
                      required 
                      readOnly={isEdit}
                    />
                  </Field>
                  <Field label="Jenis Kelamin" required>
                    <SelectInput
                      value={jenisKelamin}
                      onChange={(e) => setJenisKelamin(e as string)}
                      options={[
                        { value: "Laki-laki", label: "Laki-laki" },
                        { value: "Perempuan", label: "Perempuan" },
                      ]}
                    />
                  </Field>
                  <Field label="Agama" required>
                    <SelectInput
                      value={agama}
                      onChange={(e) => setAgama(e as string)}
                      options={[
                        { value: "Islam", label: "Islam" },
                        { value: "Kristen", label: "Kristen" },
                        { value: "Katolik", label: "Katolik" },
                        { value: "Hindu", label: "Hindu" },
                        { value: "Buddha", label: "Buddha" },
                        { value: "Konghucu", label: "Konghucu" },
                      ]}
                    />
                  </Field>
                  <Field label="Tempat Lahir" required>
                    <TextInput 
                      icon={MapPin} 
                      value={tempatLahir} 
                      onChange={(e) => setTempatLahir(e.target.value)} 
                      placeholder="Kota kelahiran" 
                      required 
                    />
                  </Field>
                  <Field label="Tanggal Lahir" required>
                    <TextInput 
                      icon={CalendarDays} 
                      type="date" 
                      value={tanggalLahir} 
                      onChange={(e) => setTanggalLahir(e.target.value)} 
                      required 
                    />
                  </Field>
                </div>
              </div>

              {/* Data Kepegawaian */}
              <div>
                <h4 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-700">
                  <Briefcase className="h-4 w-4 text-blue-600" />
                  Data Kepegawaian
                </h4>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Jabatan" required>
                    <SelectInput
                      value={jabatan}
                      onChange={(e) => setJabatan(e as string)}
                      options={jabatans.map(j => ({ value: j.kode, label: j.nama }))}
                    />
                  </Field>
                </div>
              </div>

              {/* Kontak & Akun */}
              <div>
                <h4 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-700">
                  <Mail className="h-4 w-4 text-blue-600" />
                  Kontak &amp; Akun
                </h4>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Email" required hint="Unik, format valid">
                    <TextInput 
                      icon={Mail} 
                      type="email" 
                      value={email} 
                      onChange={(e) => setEmail(e.target.value)} 
                      placeholder="nama@almaghfirah.or.id" 
                      required 
                    />
                  </Field>
                  <Field label="No. Telepon" required>
                    <TextInput 
                      icon={Phone} 
                      value={telepon} 
                      onChange={(e) => setTelepon(e.target.value)} 
                      placeholder="08xx xxxx xxxx" 
                      required 
                    />
                  </Field>
                  {!isEdit && (
                    <>
                      <Field label="Password" required hint="Default = NIP karyawan">
                        <TextInput 
                          icon={Lock} 
                          type="password" 
                          value={password} 
                          onChange={(e) => setPassword(e.target.value)} 
                          placeholder="Password default" 
                          required 
                        />
                      </Field>
                      <Field label="Konfirmasi Password" required>
                        <TextInput 
                          icon={Lock} 
                          type="password" 
                          value={confirmPassword} 
                          onChange={(e) => setConfirmPassword(e.target.value)} 
                          placeholder="Ulangi password" 
                          required 
                        />
                      </Field>
                    </>
                  )}
                  <div className="sm:col-span-2">
                    <Field label="Alamat" required>
                      <TextInput 
                        icon={MapPin} 
                        value={alamat} 
                        onChange={(e) => setAlamat(e.target.value)} 
                        placeholder="Alamat lengkap" 
                        required 
                      />
                    </Field>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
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
                  {isEdit ? "Simpan Perubahan" : "Simpan Data Karyawan"}
                </PrimaryButton>
              </div>
            </form>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

/* =============== Types =============== */

interface Quiz {
  id: string;
  pertanyaan: string;
  opsiA: string;
  opsiB: string;
  opsiC: string;
  opsiD: string;
  kunci: "A" | "B" | "C" | "D";
  status: "aktif" | "tidak_aktif";
  pembahasan: string;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface QuizListResponse {
  data: Quiz[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

interface QuizStats {
  totalQuizzes: number;
  activeQuizzes: number;
  inactiveQuizzes: number;
  totalSubmissions: number;
  correctAnswers: number;
  wrongAnswers: number;
}

/* =============== Manajemen Kuis - List =============== */

export function ManajemenKuisList({ onNavigate }: { onNavigate?: (s: ScreenId, extras?: { quizId?: string }) => void }) {
  const [quizzes, setQuizzes] = React.useState<Quiz[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [showDelete, setShowDelete] = React.useState<string | null>(null);
  const [searchTerm, setSearchTerm] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'all' | 'aktif' | 'tidak_aktif'>('all');
  const [currentPage, setCurrentPage] = React.useState(1);
  const [pageSize] = React.useState<number>(10);
  const [totalSubmissions, setTotalSubmissions] = React.useState<number>(0);

  const fetchQuizzes = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.append('page', currentPage.toString());
      params.append('pageSize', pageSize.toString());
      if (searchTerm) params.append('search', searchTerm);
      if (statusFilter !== 'all') params.append('status', statusFilter);

      const response = await fetch(`/api/admin/quizzes?${params}`);
      if (!response.ok) throw new Error('Gagal mengambil data kuis');
      const data: QuizListResponse = await response.json();
      setQuizzes(data.data);
    } catch (err: any) {
      setError(err.message || 'Gagal mengambil data kuis');
    } finally {
      setLoading(false);
    }
  };

  const fetchStats = async () => {
    try {
      const response = await fetch('/api/admin/quizzes/stats');
      if (!response.ok) return;
      const data = await response.json() as { data: { totalSubmissions?: number } };
      setTotalSubmissions(data.data?.totalSubmissions ?? 0);
    } catch {
      // Statistik adalah nilai sekunder; abaikan jika gagal.
    }
  };

  React.useEffect(() => {
    fetchQuizzes();
    fetchStats();
  }, [currentPage, searchTerm, statusFilter]);

  const handleDelete = async () => {
    if (!showDelete) return;

    try {
      const response = await fetch(`/api/admin/quizzes/${showDelete}`, {
        method: 'DELETE',
      });

      if (!response.ok) throw new Error('Gagal menghapus kuis');

      fetchQuizzes();
    } catch (err: any) {
      setError(err.message || 'Gagal menghapus kuis');
    } finally {
      setShowDelete(null);
    }
  };

  const totalPages = Math.ceil(quizzes.length / pageSize);

  return (
    <div className="space-y-6">
      {/* Error Modal */}
      {error && (
        <Modal onClose={() => setError(null)}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-rose-100">
              <X className="h-9 w-9 text-rose-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              Terjadi Kesalahan
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              {error}
            </p>
            <button
              onClick={() => setError(null)}
              className="mt-5 w-full rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-700"
            >
              Tutup
            </button>
          </div>
        </Modal>
      )}

      {showDelete && (
        <Modal onClose={() => setShowDelete(null)}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-rose-100">
              <Trash2 className="h-9 w-9 text-rose-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              Hapus Pertanyaan?
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Pertanyaan akan dihapus (soft delete). Jawaban historis tetap menampilkan teks soal (snapshot disimpan).
            </p>
            <div className="mt-5 flex gap-2">
              <button
                onClick={() => setShowDelete(null)}
                className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-600"
              >
                Batal
              </button>
              <button
                onClick={handleDelete}
                className="flex-1 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-700"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Total Soal" value={quizzes.length} icon={BookOpen} tone="blue" />
        <KpiCard label="Soal Aktif" value={quizzes.filter(q => q.status === 'aktif').length} icon={CheckCircle2} tone="green" />
        <KpiCard label="Soal Nonaktif" value={quizzes.filter(q => q.status === 'tidak_aktif').length} icon={Info} tone="amber" />
        <KpiCard label="Total Pengerjaan" value={totalSubmissions} icon={TrendingUp} tone="blue" />
      </div>

      <Card>
        <CardHeader
          title="Daftar Pertanyaan Kuis"
          icon={HelpCircle}
          iconColor="blue"
          action={
            <button
              onClick={() => onNavigate?.("tambah-pertanyaan")}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              Tambah Pertanyaan
            </button>
          }
        />
        <CardBody className="space-y-3">
          {/* Filter */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                Pencarian
              </label>
              <TextInput
                icon={Search}
                placeholder="Cari pertanyaan..."
                value={searchTerm}
                onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }}
              />
            </div>
            <div className="sm:w-40">
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                Status
              </label>
              <SelectInput
                placeholder="Semua Status"
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e as 'all' | 'aktif' | 'tidak_aktif'); setCurrentPage(1); }}
                options={[
                  { value: "all", label: "Semua" },
                  { value: "aktif", label: "Aktif" },
                  { value: "tidak_aktif", label: "Nonaktif" },
                ]}
              />
            </div>
          </div>

          {/* Loading and Error States */}
          {loading && (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
              <span className="ml-2 text-slate-500">Memuat data kuis...</span>
            </div>
          )}

          {!loading && !error && (
            <>
              {/* Empty State */}
              {quizzes.length === 0 && (
                <div className="text-center py-8">
                  <HelpCircle className="h-12 w-12 mx-auto text-slate-300" />
                  <p className="mt-2 text-slate-500">Tidak ada data kuis yang ditemukan</p>
                </div>
              )}

              {/* Table */}
              {quizzes.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-blue-600 text-left text-xs font-bold uppercase tracking-wider text-white">
                        <th className="px-3 py-2.5">No</th>
                        <th className="px-3 py-2.5">Pertanyaan</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="px-3 py-2.5 text-right">Kunci</th>
                        <th className="px-3 py-2.5">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {quizzes.map((q, i) => (
                        <tr key={q.id} className="hover:bg-slate-50">
                          <td className="px-3 py-3 font-medium text-slate-500">
                            {(currentPage - 1) * pageSize + i + 1}
                          </td>
                          <td className="px-3 py-3">
                            <p className="text-sm font-bold text-slate-900 line-clamp-2">
                              {q.pertanyaan}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <StatusBadge
                              status={q.status}
                            />
                          </td>
                          <td className="px-3 py-3 text-center">
                            <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-slate-100 text-xs font-bold text-slate-600">
                              {q.kunci}
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-2">
                              {[
                                { icon: PencilLine, label: "Edit", onClick: () => onNavigate?.("edit-pertanyaan", { quizId: q.id }) },
                                { icon: Trash2, label: "Hapus", onClick: () => setShowDelete(q.id), tone: "red" },
                              ].map((action) => (
                                <button
                                  key={action.label}
                                  onClick={action.onClick}
                                  className={cn(
                                    "flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium transition-colors",
                                    action.tone === "red"
                                      ? "text-rose-600 hover:bg-rose-50"
                                      : "text-blue-600 hover:bg-blue-50"
                                  )}
                                >
                                  <action.icon className="h-3.5 w-3.5" />
                                  {action.label}
                                </button>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

/* =============== Tambah Pertanyaan Kuis =============== */

interface TambahPertanyaanKuisProps {
  mode?: "create" | "edit";
  quizId?: string;
  onNavigate?: (s: ScreenId, extras?: { quizId?: string }) => void;
}

export function TambahPertanyaanKuis({ mode = "create", quizId, onNavigate }: TambahPertanyaanKuisProps) {
  const isEdit = mode === "edit";
  const [showSuccess, setShowSuccess] = React.useState(false);
  const [showError, setShowError] = React.useState(false);
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [kunci, setKunci] = React.useState<"A" | "B" | "C" | "D">("A");
  const [pertanyaan, setPertanyaan] = React.useState('');
  const [opsiA, setOpsiA] = React.useState('');
  const [opsiB, setOpsiB] = React.useState('');
  const [opsiC, setOpsiC] = React.useState('');
  const [opsiD, setOpsiD] = React.useState('');
  const [pembahasan, setPembahasan] = React.useState('');
  const [status, setStatus] = React.useState<"aktif" | "tidak_aktif">("aktif");
  const [existingQuiz, setExistingQuiz] = React.useState<Quiz | null>(null);

  // Fetch existing quiz data for edit mode
  React.useEffect(() => {
    if (isEdit && quizId) {
      const fetchQuiz = async () => {
        try {
          const response = await fetch(`/api/admin/quizzes/${quizId}`);
          if (!response.ok) throw new Error('Gagal mengambil data kuis');
          const data = await response.json() as { data: Quiz };
          const quiz = data.data;
          setExistingQuiz(quiz);
          setPertanyaan(quiz.pertanyaan);
          setOpsiA(quiz.opsiA);
          setOpsiB(quiz.opsiB);
          setOpsiC(quiz.opsiC);
          setOpsiD(quiz.opsiD);
          setKunci(quiz.kunci);
          setPembahasan(quiz.pembahasan || '');
          setStatus(quiz.status);
        } catch (err: any) {
          setError(err.message);
          setShowError(true);
        }
      };
      fetchQuiz();
    }
  }, [isEdit, quizId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const formData = {
        pertanyaan,
        opsiA,
        opsiB,
        opsiC,
        opsiD,
        kunci,
        pembahasan,
        status,
      };

      const response = await fetch(
        isEdit
          ? `/api/admin/quizzes/${quizId}`
          : '/api/admin/quizzes',
        {
          method: isEdit ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(formData),
        }
      );

      if (!response.ok) {
        const errorData = await response.json() as { error?: string };
        throw new Error(errorData.error || 'Gagal menyimpan kuis');
      }

      // Tampilkan modal sukses setelah kuis tersimpan.
      // Pengalihan ke halaman Lihat Pertanyaan terjadi saat admin
      // menekan tombol Selesai (atau menutup modal).
      setShowSuccess(true);
    } catch (err: any) {
      setError(err.message || 'Gagal menyimpan kuis');
      setShowError(true);
    } finally {
      setLoading(false);
    }
  };

  const handleBatal = () => {
    if (isEdit && onNavigate) {
      onNavigate("manajemen-kuis");
    }
  };

  if (isEdit && !quizId) {
    return (
      <div className="space-y-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-blue-100">
            <PencilLine className="h-8 w-8 text-blue-600" />
          </div>
          <h3 className="mt-4 text-lg font-extrabold text-slate-900">
            Pilih Pertanyaan untuk Diedit
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            Silakan pilih pertanyaan dari daftar terlebih dahulu melalui halaman Lihat Pertanyaan.
          </p>
          <button
            onClick={() => onNavigate?.("manajemen-kuis")}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700"
          >
            Ke Daftar Pertanyaan
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Error Modal */}
      {showError && (
        <Modal onClose={() => setShowError(false)}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-rose-100">
              <X className="h-9 w-9 text-rose-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              Terjadi Kesalahan
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              {error}
            </p>
            <button
              onClick={() => setShowError(false)}
              className="mt-5 w-full rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-700"
            >
              Tutup
            </button>
          </div>
        </Modal>
      )}

      {showSuccess && (
        <Modal onClose={() => {
          setShowSuccess(false);
          onNavigate?.("manajemen-kuis");
        }}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100">
              <CheckCircle2 className="h-9 w-9 text-emerald-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              {isEdit ? "Kuis Berhasil Diperbarui!" : "Pertanyaan Berhasil Disimpan!"}
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              {isEdit
                ? "Data kuis telah diperbarui."
                : "Pertanyaan baru telah ditambahkan ke bank soal kuis."}
            </p>
            <button
              onClick={() => {
                setShowSuccess(false);
                onNavigate?.("manajemen-kuis");
              }}
              className="mt-5 w-full rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-2.5 text-sm font-bold text-white shadow-glow"
            >
              Selesai
            </button>
          </div>
        </Modal>
      )}

      <div className="mx-auto max-w-3xl">
        <Card>
          <CardHeader title={isEdit ? "Edit Kuis" : "Tambah Pertanyaan Kuis"} icon={BookOpen} iconColor="blue" />
          <CardBody>
            <form onSubmit={handleSubmit} className="space-y-5">
              <Field label="Pertanyaan" required hint="Maks. 500 karakter">
                <TextArea
                  rows={3}
                  placeholder="Tulis pertanyaan kuis Sejarah Islam..."
                  value={pertanyaan}
                  onChange={(e) => setPertanyaan(e.target.value)}
                  required
                />
              </Field>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Opsi A" required>
                  <TextInput
                    value={opsiA}
                    onChange={(e) => setOpsiA(e.target.value)}
                    placeholder="Teks opsi A"
                    required
                  />
                </Field>
                <Field label="Opsi B" required>
                  <TextInput
                    value={opsiB}
                    onChange={(e) => setOpsiB(e.target.value)}
                    placeholder="Teks opsi B"
                    required
                  />
                </Field>
                <Field label="Opsi C" required>
                  <TextInput
                    value={opsiC}
                    onChange={(e) => setOpsiC(e.target.value)}
                    placeholder="Teks opsi C"
                    required
                  />
                </Field>
                <Field label="Opsi D" required>
                  <TextInput
                    value={opsiD}
                    onChange={(e) => setOpsiD(e.target.value)}
                    placeholder="Teks opsi D"
                    required
                  />
                </Field>
              </div>

              <Field label="Kunci Jawaban" required>
                <div className="grid grid-cols-4 gap-2">
                  {["A", "B", "C", "D"].map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setKunci(k as "A" | "B" | "C" | "D")}
                      className={cn(
                        "flex h-11 items-center justify-center rounded-xl border text-sm font-bold transition-colors",
                        kunci === k
                          ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                      )}
                    >
                      {k}
                    </button>
                  ))}
                </div>
              </Field>

              <Field label="Status" required>
                <SelectInput
                  value={status}
                  onChange={(e) => setStatus(e as "aktif" | "tidak_aktif")}
                  options={[
                    { value: "aktif", label: "Aktif" },
                    { value: "tidak_aktif", label: "Tidak Aktif" },
                  ]}
                  placeholder="Pilih status"
                />
              </Field>

              <Field label="Pembahasan" required hint="Maks. 1000 karakter">
                <TextArea
                  rows={4}
                  placeholder="Jelaskan pembahasan jawaban benar..."
                  value={pembahasan}
                  onChange={(e) => setPembahasan(e.target.value)}
                />
              </Field>

              <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={handleBatal}
                  disabled={loading}
                  className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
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
                    ? (isEdit ? "Menyimpan..." : "Menyimpan...")
                    : (isEdit ? "Simpan Perubahan" : "Simpan Pertanyaan")}
                </PrimaryButton>
              </div>
            </form>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

/* =============== Statistik Hasil Kuis =============== */

interface QuizStats {
  totalQuizzes: number;
  activeQuizzes: number;
  inactiveQuizzes: number;
  totalSubmissions: number;
  correctAnswers: number;
  wrongAnswers: number;
}

interface QuizSubmission {
  id: string;
  nama: string;
  tanggal: string;
  soal: string;
  jawaban: string;
  isBenar: boolean;
}

export function StatistikKuis() {
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [stats, setStats] = React.useState<QuizStats | null>(null);
  const [submissions, setSubmissions] = React.useState<QuizSubmission[]>([]);
  const [currentPage, setCurrentPage] = React.useState(1);
  const [pageSize] = React.useState(10);

  React.useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      setError(null);
      try {
        const [statsRes, submissionsRes] = await Promise.all([
          fetch('/api/admin/quizzes/stats'),
          fetch('/api/admin/quiz-submissions'),
        ]);

        if (!statsRes.ok) throw new Error('Gagal mengambil statistik');
        if (!submissionsRes.ok) throw new Error('Gagal mengambil riwayat pengajuan');

        const statsData = await statsRes.json() as { data: QuizStats };
        const submissionsData = await submissionsRes.json() as { data: QuizSubmission[] };

        setStats(statsData.data);
        setSubmissions(submissionsData.data);
      } catch (err: any) {
        setError(err.message || 'Gagal memuat data');
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [currentPage, pageSize]);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-center">
        <X className="mx-auto mb-2 h-6 w-6 text-rose-600" />
        <p className="text-sm text-rose-700">{error}</p>
      </div>
    );
  }

  const statsData = stats!;
  const totalSubmissions = statsData.totalSubmissions;
  const correctCount = statsData.correctAnswers;
  const wrongCount = statsData.wrongAnswers;
  const persentase = totalSubmissions > 0 ? ((correctCount / totalSubmissions) * 100).toFixed(1) : '0';

  return (
    <div className="space-y-6">
      {/* Summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Total Soal" value={statsData.totalQuizzes} icon={BookOpen} tone="blue" />
        <KpiCard label="Soal Aktif" value={statsData.activeQuizzes} icon={CheckCircle2} tone="green" />
        <KpiCard label="Total Pengerjaan" value={statsData.totalSubmissions} icon={TrendingUp} tone="blue" />
        <KpiCard label="Benar" value={correctCount} icon={CheckCircle2} tone="green" />
      </div>

      {/* Chart + insight */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Statistik Kinerja Kuis" icon={BarChart3} iconColor="blue" />
          <CardBody>
            <div className="space-y-3">
              <div className="rounded-lg bg-slate-50 p-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-slate-700">Persentase Jawaban Benar</span>
                  <span className="font-bold text-emerald-600">{persentase}%</span>
                </div>
                <div className="mt-2 h-3 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-emerald-500"
                    style={{ width: `${persentase}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="rounded-lg bg-rose-50 p-3">
                  <div className="text-xs text-rose-600">Jawaban Salah</div>
                  <div className="mt-1 text-xl font-bold text-rose-700">{wrongCount}</div>
                </div>
                <div className="rounded-lg bg-emerald-50 p-3">
                  <div className="text-xs text-emerald-600">Soal Tidak Aktif</div>
                  <div className="mt-1 text-xl font-bold text-emerald-700">{statsData.inactiveQuizzes}</div>
                </div>
              </div>
            </div>
          </CardBody>
        </Card>

        <Card className="lg:col-span-1">
          <CardHeader title="Insight" icon={Award} iconColor="green" />
          <CardBody className="space-y-3 text-sm">
            <div className="rounded-xl bg-emerald-50 p-3">
              <div className="flex items-center gap-2 font-bold text-emerald-800">
                <Award className="h-4 w-4" />
                Tingkat Kesalahan
              </div>
              <p className="mt-1 text-xs text-emerald-700">
                {totalSubmissions > 0 ? ((wrongCount / totalSubmissions) * 100).toFixed(1) : 0}% dari semua pengerjaan
              </p>
            </div>
            <div className="rounded-xl bg-rose-50 p-3">
              <div className="flex items-center gap-2 font-bold text-rose-800">
                <Info className="h-4 w-4" />
                Status Soal
              </div>
              <p className="mt-1 text-xs text-rose-700">
                {statsData.activeQuizzes} soal aktif • {statsData.inactiveQuizzes} soal tidak aktif
              </p>
            </div>
          </CardBody>
        </Card>
      </div>

      {/* Detail table */}
      <Card>
        <CardHeader
          title="Detail Pengerjaan Kuis"
          icon={BookOpen}
          iconColor="blue"
          action={
            <span className="text-xs text-slate-500">
              Menampilkan <b className="text-slate-700">{submissions.length}</b> data
            </span>
          }
        />
        <CardBody className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-blue-600 text-left text-xs font-bold uppercase tracking-wider text-white">
                  <th className="px-3 py-2.5">No</th>
                  <th className="px-3 py-2.5">Karyawan</th>
                  <th className="px-3 py-2.5">Tanggal</th>
                  <th className="px-3 py-2.5">Soal</th>
                  <th className="px-3 py-2.5">Jawaban</th>
                  <th className="px-3 py-2.5 text-right">Hasil</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {submissions.map((s, i) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="px-3 py-3 font-medium text-slate-500">
                      {(currentPage - 1) * pageSize + i + 1}
                    </td>
                    <td className="px-3 py-3 font-bold text-slate-900">{s.nama}</td>
                    <td className="px-3 py-3 text-slate-600">{s.tanggal}</td>
                    <td className="px-3 py-3 max-w-xs truncate text-slate-600">{s.soal}</td>
                    <td className="px-3 py-3">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-slate-100 text-xs font-bold text-slate-600">
                        {s.jawaban}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold",
                          s.isBenar
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-rose-100 text-rose-700",
                        )}
                      >
                        {s.isBenar ? "Benar" : "Salah"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}

/* =============== Tambah Jabatan =============== */

interface Jabatan {
  id: string;
  kode: string;
  nama: string;
  createdAt: Date;
  updatedAt: Date;
}

export function TambahJabatan() {
  const [jabatans, setJabatans] = React.useState<Jabatan[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [showDelete, setShowDelete] = React.useState<string | null>(null);
  const [showSuccess, setShowSuccess] = React.useState(false);
  const [showError, setShowError] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState('');

  // Form state
  const [kode, setKode] = React.useState('');
  const [nama, setNama] = React.useState('');
  const [loadingSubmit, setLoadingSubmit] = React.useState(false);

  // Fetch jabatans
  React.useEffect(() => {
    const fetchJabatans = async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch('/api/admin/jabatans');
        if (!response.ok) {
          throw new Error('Gagal mengambil data jabatan');
        }
        const data = await response.json() as Jabatan[];
        setJabatans(data);
      } catch (err: any) {
        setError(err.message || 'Gagal mengambil data jabatan');
      } finally {
        setLoading(false);
      }
    };

    fetchJabatans();
  }, []);

  const handleDelete = async () => {
    if (!showDelete) return;

    try {
      const response = await fetch(`/api/admin/jabatans/${showDelete}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        const data = await response.json() as { error?: string };
        throw new Error(data.error || 'Gagal menghapus jabatan');
      }

      // Refresh data
      const newData = jabatans.filter(j => j.id !== showDelete);
      setJabatans(newData);
      setShowDelete(null);
    } catch (err: any) {
      setErrorMessage(err.message || 'Gagal menghapus jabatan');
      setShowError(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!kode.trim() || !nama.trim()) {
      setErrorMessage('Kode dan nama jabatan tidak boleh kosong');
      setShowError(true);
      return;
    }

    setLoadingSubmit(true);
    try {
      const response = await fetch('/api/admin/jabatans', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ kode: kode.trim(), nama: nama.trim() }),
      });

      if (!response.ok) {
        const data = await response.json() as { error?: string };
        throw new Error(data.error || 'Gagal menambahkan jabatan');
      }

      const result = await response.json() as { data: Jabatan };
      setJabatans([...jabatans, result.data]);
      setKode('');
      setNama('');
      setShowSuccess(true);
    } catch (err: any) {
      setErrorMessage(err.message || 'Gagal menambahkan jabatan');
      setShowError(true);
    } finally {
      setLoadingSubmit(false);
    }
  };

  const handleDeleteClick = (id: string) => {
    const jabatan = jabatans.find(j => j.id === id);
    if (jabatan) {
      setShowDelete(id);
    }
  };

  return (
    <div className="space-y-6">
      {/* Error Modal */}
      {showError && (
        <Modal onClose={() => { setShowError(false); setErrorMessage(''); }}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-rose-100">
              <X className="h-9 w-9 text-rose-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              Terjadi Kesalahan
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              {errorMessage}
            </p>
            <button
              onClick={() => { setShowError(false); setErrorMessage(''); }}
              className="mt-5 w-full rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-700"
            >
              Tutup
            </button>
          </div>
        </Modal>
      )}

      {/* Delete Confirm Modal */}
      {showDelete && (
        <Modal onClose={() => setShowDelete(null)}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-rose-100">
              <Trash2 className="h-9 w-9 text-rose-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              Hapus Jabatan?
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Anda akan menghapus permanen jabatan{" "}
              <b className="text-slate-700">
                {jabatans.find((j) => j.id === showDelete)?.kode || '...'}
              </b>
              . <b className="text-rose-600">Pastikan tidak ada karyawan yang menggunakan jabatan ini.</b>
            </p>
            <div className="mt-5 flex gap-2">
              <button
                onClick={() => setShowDelete(null)}
                className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                onClick={handleDelete}
                className="flex-1 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-700"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Success Modal */}
      {showSuccess && (
        <Modal onClose={() => setShowSuccess(false)}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100">
              <CheckCircle2 className="h-9 w-9 text-emerald-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              Berhasil!
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Jabatan baru berhasil ditambahkan.
            </p>
            <button
              onClick={() => setShowSuccess(false)}
              className="mt-5 w-full rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700"
            >
              Tutup
            </button>
          </div>
        </Modal>
      )}

      {/* Stats */}
      <KpiCard label="Total Jabatan" value={jabatans.length} icon={Database} tone="blue" />

      {/* Form Card */}
      <Card>
        <CardHeader
          title="Tambah Jabatan Baru"
          icon={UserPlus}
          iconColor="blue"
        />
        <CardBody>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Kode Jabatan" required hint="Kode Unik bisa berupa singkatan contoh: GA">
                <TextInput
                  icon={User}
                  value={kode}
                  onChange={(e) => setKode(e.target.value)}
                  placeholder="kode-jabatan"
                  required
                  disabled={loadingSubmit}
                />
              </Field>
              <Field label="Nama Jabatan" required>
                <TextInput
                  icon={Briefcase}
                  value={nama}
                  onChange={(e) => setNama(e.target.value)}
                  placeholder="Nama lengkap jabatan"
                  required
                  disabled={loadingSubmit}
                />
              </Field>
            </div>
            <PrimaryButton
              icon={Plus}
              type="submit"
              disabled={loadingSubmit || loading}
            >
              {loadingSubmit ? "Menyimpan..." : "Tambah Jabatan"}
            </PrimaryButton>
          </form>
        </CardBody>
      </Card>

      {/* List Card */}
      <Card>
        <CardHeader
          title="Daftar Jabatan"
          icon={Database}
          iconColor="blue"
        />
        <CardBody>
          {loading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
            </div>
          ) : jabatans.length === 0 ? (
            <div className="text-center py-8">
              <p className="text-slate-500">Belum ada jabatan yang ditambahkan.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-blue-600 text-left text-xs font-bold uppercase tracking-wider text-white">
                    <th className="px-3 py-2.5">No</th>
                    <th className="px-3 py-2.5">Kode</th>
                    <th className="px-3 py-2.5">Nama</th>
                    <th className="px-3 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {jabatans.map((jabatan, i) => (
                    <tr key={jabatan.id} className="hover:bg-slate-50">
                      <td className="px-3 py-3 font-medium text-slate-500">
                        {i + 1}
                      </td>
                      <td className="px-3 py-3 font-mono font-bold text-slate-900">{jabatan.kode}</td>
                      <td className="px-3 py-3 font-medium text-slate-700">{jabatan.nama}</td>
                      <td className="px-3 py-3 text-right">
                        <button
                          onClick={() => handleDeleteClick(jabatan.id)}
                          className="rounded-lg bg-rose-100 px-3 py-1.5 text-sm font-medium text-rose-700 hover:bg-rose-200"
                        >
                          Hapus
                        </button>
                      </td>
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

