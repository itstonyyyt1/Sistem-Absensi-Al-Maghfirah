"use client";

import * as React from "react";
import { AppShell } from "./AppShell";
import { LoginScreen } from "./LoginScreen";
import { canAccessScreen, getDashboardForRole, type Role, type ScreenId } from "./navigation";

import { DashboardKaryawan } from "./screens/DashboardKaryawan";
import { AbsensiScreen } from "./screens/AbsensiScreen";
import { PengajuanScreen } from "./screens/PengajuanScreen";
import { RiwayatKehadiran, RiwayatPengajuan } from "./screens/RiwayatScreens";
import { ProfilSaya, UbahPassword } from "./screens/ProfilScreens";
import { DashboardAdmin } from "./screens/DashboardAdmin";
import {
  MonitoringAbsensi,
  PersetujuanPengajuan,
  KoreksiAbsensi,
} from "./screens/AdminScreens1";
import {
  DataKaryawanList,
  DataKaryawanForm,
  ManajemenKuisList,
  TambahPertanyaanKuis,
  StatistikKuis,
  TambahJabatan,
} from "./screens/AdminScreens2";
import {
  HariLiburList,
  HariLiburForm,
  LaporanRekap,
  DetailLaporanPerkaryawan,
  GpsList,
  GpsForm,
  JadwalKerjaList,
  JadwalKerjaForm,
  PengaturanHariLiburRutin,
  PengaturanAkunAdmin,
  UbahPasswordAdmin,
} from "./screens/AdminScreens3";

interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  nip?: string;
  jabatan?: string;
}

interface AppNavigationState {
  absensiApp: true;
  sessionId: string;
  screen: ScreenId;
  boundary?: boolean;
  extras?: {
    employeeId?: string;
    holidayId?: string;
    scheduleId?: string;
    locationId?: string;
    quizId?: string;
  };
}

function isAppNavigationState(
  state: unknown,
): state is AppNavigationState {
  if (!state || typeof state !== "object") {
    return false;
  }

  const navigationState = state as Partial<AppNavigationState>;

  return (
    navigationState.absensiApp === true &&
    typeof navigationState.sessionId === "string" &&
    typeof navigationState.screen === "string"
  );
}

// Mapping kode jabatan ke nama lengkap
function getJabatanLabel(jabatan: string): string {
  const labels: Record<string, string> = {
    takmir: 'Takmir',
    imam: 'Imam Masjid',
    ga: 'General Affair',
    finance: 'Finance Controller',
    program: 'Program Development',
  };
  return labels[jabatan] || jabatan;
}

async function checkSession(): Promise<{ isLoggedIn: boolean; role?: Role; user?: User }> {
  try {
    const response = await fetch('/api/auth/me', {
      method: 'GET',
      credentials: 'include',
    });

    if (response.ok) {
      const data = await response.json() as { user: { role: Role; id: string; name: string; email: string } };
      return {
        isLoggedIn: true,
        role: data.user.role,
        user: data.user,
      };
    }
    return { isLoggedIn: false };
  } catch (error) {
    return { isLoggedIn: false };
  }
}

async function logoutSession(): Promise<void> {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
    });
  } catch (error) {
    // Ignore errors
  }
}

export default function AbsensiPage() {
  const [isLoggedIn, setIsLoggedIn] = React.useState<boolean | null>(null);
  const [role, setRole] = React.useState<Role>("karyawan");
  const [user, setUser] = React.useState<User | null>(null);
  const [activeScreen, setActiveScreen] = React.useState<ScreenId>("dashboard-karyawan");
  const [editingEmployeeId, setEditingEmployeeId] = React.useState<string | null>(null);
  const [editingScheduleId, setEditingScheduleId] = React.useState<string | null>(null);
  const [editingHolidayId, setEditingHolidayId] = React.useState<string | null>(null);
  const [editingQuizId, setEditingQuizId] = React.useState<string | null>(null);
  const isNavigationInitialized = React.useRef(false);
  const navigationSessionId = React.useRef<string | null>(null);

  const createNavigationState = (
  screen: ScreenId,
  extras?: AppNavigationState["extras"],
  boundary = false,
  ): AppNavigationState => ({
  absensiApp: true,
  sessionId: navigationSessionId.current ?? "",
  screen,
  extras,
  boundary,
  });

const restoreNavigationState = (navigationState: AppNavigationState) => {
  if (!canAccessScreen(role, navigationState.screen)) {
    setActiveScreen(getDashboardForRole(role));
    return;
  }

  setEditingEmployeeId(navigationState.extras?.employeeId ?? null);
  setEditingScheduleId(navigationState.extras?.scheduleId ?? null);
  setEditingHolidayId(navigationState.extras?.holidayId ?? null);
  setEditingQuizId(navigationState.extras?.quizId ?? null);

  setActiveScreen(navigationState.screen);

  const main = document.querySelector("main");
  if (main) {
    main.scrollTo({ top: 0, behavior: "auto" });
  }
};

  // Check session on mount
  React.useEffect(() => {
    const doCheckSession = async () => {
      const session = await checkSession();
      setIsLoggedIn(session.isLoggedIn);
      if (session.isLoggedIn && session.role && session.user) {
        setRole(session.role);
        setUser(session.user);
        setActiveScreen(getDashboardForRole(session.role));
      }
    };
    doCheckSession();
  }, []);

// Browser Back dan Forward navigation
React.useEffect(() => {
  if (!isLoggedIn) return;

  if (!navigationSessionId.current) {
    navigationSessionId.current = crypto.randomUUID();
  }

  // Siapkan batas awal riwayat aplikasi
  if (!isNavigationInitialized.current) {
    const dashboard = getDashboardForRole(role);

    window.history.replaceState(
      createNavigationState(dashboard, undefined, true),
      "",
      window.location.href,
    );

    window.history.pushState(
      createNavigationState(activeScreen),
      "",
      window.location.href,
    );

    isNavigationInitialized.current = true;
  }

  const handlePopState = (event: PopStateEvent) => {
    // Jika riwayat bukan milik aplikasi, tahan pengguna di aplikasi
    if (
      !isAppNavigationState(event.state) ||
      event.state.sessionId !== navigationSessionId.current
    ) {
      window.history.pushState(
      createNavigationState(activeScreen),
      "",
      window.location.href,
    );
    return;
    }

    // Jangan biarkan Back melewati batas awal aplikasi
    if (event.state.boundary) {
      window.history.go(1);
      return;
    }

    // Pulihkan halaman yang sebelumnya dibuka
    restoreNavigationState(event.state);
  };

  window.addEventListener("popstate", handlePopState);

  return () => {
    window.removeEventListener("popstate", handlePopState);
  };
}, [isLoggedIn, role, activeScreen]);


  const handleLogin = (selectedRole: Role, userData?: { id: string; name: string; email: string; role: Role }) => {
    setRole(selectedRole);
    if (userData) {
      setUser(userData);
    }
    setActiveScreen(
      selectedRole === "admin" ? "dashboard-admin" : "dashboard-karyawan",
    );
    setIsLoggedIn(true);
  };


const handleLogout = async () => {
  await logoutSession();

  // Akhiri penanda sesi navigasi saat ini.
  navigationSessionId.current = null;
  isNavigationInitialized.current = false;

  // Tandai pengguna sudah keluar.
  setIsLoggedIn(false);
  setRole("karyawan");
  setUser(null);

  // Hapus penanda riwayat pada halaman saat ini.
  window.history.replaceState(null, "", window.location.href);

  // Kembalikan halaman ke kondisi awal.
  setActiveScreen("dashboard-karyawan");
  setEditingEmployeeId(null);
  setEditingScheduleId(null);
  setEditingHolidayId(null);
  setEditingQuizId(null);
};



const handleNavigate = (
  s: ScreenId,
  extras?: {
    employeeId?: string;
    holidayId?: string;
    scheduleId?: string;
    locationId?: string;
    quizId?: string;
  },
) => {
  // Tolak navigasi ke halaman milik role lain.
  if (!canAccessScreen(role, s)) {
    const dashboard = getDashboardForRole(role);
    setActiveScreen(dashboard);
    return;
  }

  // Simpan ID data yang diperlukan halaman edit.
  setEditingEmployeeId(extras?.employeeId ?? null);
  setEditingScheduleId(extras?.scheduleId ?? null);
  setEditingHolidayId(extras?.holidayId ?? null);
  setEditingQuizId(extras?.quizId ?? null);

  // Catat halaman baru ke riwayat browser.
  if (isNavigationInitialized.current) {
    window.history.pushState(
      createNavigationState(s, extras),
      "",
      window.location.href,
    );
  }

  setActiveScreen(s);

  // Scroll konten utama ke atas.
  const main = document.querySelector("main");
  if (main) {
    main.scrollTo({ top: 0, behavior: "smooth" });
  }
};



  // Show loading state while checking session
  if (isLoggedIn === null) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-slate-100">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-emerald-500 border-t-transparent"></div>
      </div>
    );
  }

  if (!isLoggedIn) {
    return <LoginScreen onLogin={handleLogin} />;
  }

  const userName = role === "admin" ? user?.name || "Admin" : user?.name || "Karyawan";
  const userRoleLabel = role === "admin" ? "Administrator" : (user?.jabatan ? getJabatanLabel(user.jabatan) : "Karyawan");

  return (
  <AppShell
      role={role}
      activeScreen={activeScreen}
      userName={userName}
      userRoleLabel={userRoleLabel}
      onNavigate={handleNavigate}
      onLogout={handleLogout}
      editingEmployeeId={editingEmployeeId}
      editingScheduleId={editingScheduleId}
      editingHolidayId={editingHolidayId}
      editingQuizId={editingQuizId}
    >
      <ScreenRenderer
        role={role}
        activeScreen={activeScreen}
        onNavigate={handleNavigate}
        editingEmployeeId={editingEmployeeId}
        editingScheduleId={editingScheduleId}
        editingHolidayId={editingHolidayId}
        editingQuizId={editingQuizId}
      />
    </AppShell>
  );
}

function ScreenRenderer({
  role,
  activeScreen,
  onNavigate,
  editingEmployeeId,
  editingScheduleId,
  editingHolidayId,
  editingQuizId,
}: {
  role: Role;
  activeScreen: ScreenId;
  onNavigate: (s: ScreenId, extras?: { employeeId?: string; holidayId?: string; scheduleId?: string; locationId?: string; quizId?: string }) => void;
  editingEmployeeId: string | null;
  editingScheduleId: string | null;
  editingHolidayId: string | null;
  editingQuizId: string | null;
}) {
  // Perlindungan tambahan: halaman yang tidak sesuai role tidak pernah dirender.
  if (!canAccessScreen(role, activeScreen)) {
    return role === "admin" ? (
      <DashboardAdmin onNavigate={onNavigate} />
    ) : (
      <DashboardKaryawan onNavigate={onNavigate} />
    );
  }

  // Karyawan screens
  switch (activeScreen) {
    case "dashboard-karyawan":
      return <DashboardKaryawan onNavigate={onNavigate} />;
    case "absensi-masuk":
      return <AbsensiScreen jenis="masuk" />;
    case "absensi-pulang":
      return <AbsensiScreen jenis="pulang" />;
    case "absensi-masuk-lembur":
      return <AbsensiScreen jenis="masuk-lembur" />;
    case "absensi-pulang-lembur":
      return <AbsensiScreen jenis="pulang-lembur" />;
    case "pengajuan-izin":
      return <PengajuanScreen jenis="izin" />;
    case "pengajuan-sakit":
      return <PengajuanScreen jenis="sakit" />;
    case "pengajuan-cuti":
      return <PengajuanScreen jenis="cuti" />;
    case "riwayat-kehadiran":
      return <RiwayatKehadiran />;
    case "riwayat-pengajuan":
      return <RiwayatPengajuan />;
    case "profil-saya":
      return <ProfilSaya />;
    case "ubah-password":
      return <UbahPassword />;

    // Admin screens
    case "dashboard-admin":
      return <DashboardAdmin onNavigate={onNavigate} />;
    case "monitoring-absensi":
      return <MonitoringAbsensi />;
    case "persetujuan-pengajuan":
      return <PersetujuanPengajuan />;
    case "koreksi-absensi":
      return <KoreksiAbsensi />;
    case "data-karyawan":
      return <DataKaryawanList onNavigate={onNavigate} />;
    case "tambah-data-karyawan":
      return <DataKaryawanForm mode="tambah" onNavigate={onNavigate} />;
    case "edit-data-karyawan":
      return <DataKaryawanForm mode="edit" employeeId={editingEmployeeId || undefined} />;
    case "tambah-jabatan":
      return <TambahJabatan />;
    case "manajemen-kuis":
      return <ManajemenKuisList onNavigate={onNavigate} />;
    case "tambah-pertanyaan":
      return <TambahPertanyaanKuis />;
    case "edit-pertanyaan":
      return <TambahPertanyaanKuis mode="edit" quizId={editingQuizId || undefined} />;
    case "statistik-kuis":
      return <StatistikKuis />;
    case "manajemen-hari-libur":
      return <HariLiburList onNavigate={onNavigate} />;
    case "tambah-hari-libur":
      return <HariLiburForm mode="tambah" />;
    case "edit-hari-libur":
      return <HariLiburForm mode="edit" holidayId={editingHolidayId || undefined} />;
    case "laporan-rekap":
      return <LaporanRekap onNavigate={onNavigate} />;
    case "detail-laporan":
      return <DetailLaporanPerkaryawan onNavigate={onNavigate} />;
    case "daftar-jadwal-kerja-custom":
      return <JadwalKerjaList onNavigate={onNavigate} />;
    case "tambah-jadwal-kerja-custom":
      return <JadwalKerjaForm mode="tambah" />;
    case "edit-jadwal-kerja-custom":
      return <JadwalKerjaForm mode="edit" scheduleId={editingScheduleId || undefined} />;
    case "jadwal-kerja-default":
      return <JadwalKerjaForm mode="default" />;
    case "pengaturan-hari-libur-rutin":
      return <PengaturanHariLiburRutin onNavigate={onNavigate} />;
    case "pengaturan-lokasi-gps":
      return <GpsList onNavigate={onNavigate} />;
    case "tambah-lokasi-gps":
      return <GpsForm />;
    case "pengaturan-akun-admin":
      return <PengaturanAkunAdmin />;
    case "ubah-password-admin":
      return <UbahPasswordAdmin />;
    default:
      return role === "admin" ? (
        <DashboardAdmin onNavigate={onNavigate} />
      ) : (
        <DashboardKaryawan onNavigate={onNavigate} />
      );
  }
}
