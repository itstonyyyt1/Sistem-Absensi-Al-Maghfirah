"use client";

import * as React from "react";
import { AppShell } from "./AppShell";
import { LoginScreen } from "./LoginScreen";
import {
  canAccessScreen,
  getDashboardForRole,
  type Role,
  type ScreenId,
} from "./navigation";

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
import { PerintahPerjalananScreen } from "./screens/PerintahPerjalananScreen";

interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  nip?: string;
  jabatan?: string;
  isActive?: boolean;
  fotoUrl?: string | null;
}

// Session info from server
interface SessionInfo {
  userId: string;
  sessionId?: string;
  absoluteExpiresAt?: string;
  message?: string;
}

async function checkSession(): Promise<{
  isLoggedIn: boolean;
  role?: Role;
  user?: User;
  sessionInfo?: SessionInfo;
  /** true when the check itself failed (network/server), not the session */
  transient?: boolean;
}> {
  try {
    const response = await fetch("/api/auth/me", {
      method: "GET",
      credentials: "include",
    });

    if (response.ok) {
      const data = (await response.json()) as {
        user: {
          role: Role;
          id: string;
          name: string;
          email: string;
          fotoUrl?: string | null;
        };
        sessionInfo?: SessionInfo;
      };
      return {
        isLoggedIn: true,
        role: data.user.role,
        user: {
          id: data.user.id,
          name: data.user.name,
          email: data.user.email,
          role: data.user.role,
          fotoUrl: data.user.fotoUrl ?? null,
        },
        sessionInfo: data.sessionInfo,
      };
    }
    return { isLoggedIn: false, transient: response.status !== 401 };
  } catch (error) {
    return { isLoggedIn: false, transient: true };
  }
}

async function logoutSession(): Promise<void> {
  try {
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "include",
    });
  } catch (error) {
    // Ignore errors
  }
}

// --- Browser history (tombol Back/Forward) ---
// Aplikasi hanya menempati URL "/" (single-page shell). Agar tombol
// Back/Forward tetap berjalan di DALAM aplikasi tanpa mempollute URL bar
// (tidak ada route palsu, tidak ada 404 saat refresh), setiap navigasi
// client-side memanggil history.pushState dengan URL SAMA + state object.
// Handler "popstate" di component memulihkan layar berdasarkan state itu.
interface AbsensiHistoryState {
  screen: ScreenId;
  employeeId: string | null;
  scheduleId: string | null;
  holidayId: string | null;
  quizId: string | null;
}

function buildHistoryState(
  screen: ScreenId,
  extras?: {
    employeeId?: string;
    holidayId?: string;
    scheduleId?: string;
    locationId?: string;
    quizId?: string;
  },
): AbsensiHistoryState {
  return {
    screen,
    employeeId: extras?.employeeId ?? null,
    scheduleId: extras?.scheduleId ?? null,
    holidayId: extras?.holidayId ?? null,
    quizId: extras?.quizId ?? null,
  };
}

// Tulis ulang entry history saat ini (tanpa menambah entry baru).
function replaceCurrentHistoryState(state: AbsensiHistoryState | null) {
  if (typeof window !== "undefined") {
    window.history.replaceState(
      state === null ? null : { absensi: state },
      "",
      window.location.href,
    );
  }
}

export default function AbsensiApp() {
  const [isLoggedIn, setIsLoggedIn] = React.useState<boolean | null>(null);
  const [role, setRole] = React.useState<Role>("karyawan");
  const [user, setUser] = React.useState<User | null>(null);
  const [activeScreen, setActiveScreen] =
    React.useState<ScreenId>("dashboard-karyawan");
  const [editingEmployeeId, setEditingEmployeeId] = React.useState<
    string | null
  >(null);
  const [editingScheduleId, setEditingScheduleId] = React.useState<
    string | null
  >(null);
  const [editingHolidayId, setEditingHolidayId] = React.useState<string | null>(
    null,
  );
  const [editingQuizId, setEditingQuizId] = React.useState<string | null>(null);

  // BroadcastChannel ref for cross-tab session synchronization. The ref is
  // ALWAYS nulled in every effect cleanup that closes the channel, so a
  // truthiness check can never point at a stale (already-closed) channel.
  const broadcastChannelRef = React.useRef<BroadcastChannel | null>(null);

  // Safe cross-tab notify. A closed/unavailable channel is a no-op, not an
  // error: the `!channel.closed` guard plus a catch limited to
  // `InvalidStateError` means postMessage can never throw after close, while
  // any other exception is rethrown so it is not silently masked.
  const notifyOtherTabs = React.useCallback((message: { type: string }) => {
    const channel = broadcastChannelRef.current;
    if (!channel) return;
    try {
      channel.postMessage(message);
    } catch (err) {
      // postMessage throws InvalidStateError once the channel is closed.
      // A closed/unavailable channel is a no-op, not an app error.
      if (err instanceof DOMException && err.name === "InvalidStateError") {
        return;
      }
      // Rethrow anything else so unrelated errors are not masked.
      throw err;
    }
  }, []);

  // Logout handler
  const handleLogout = () => {
    logoutSession().then(() => {
      setIsLoggedIn(false);
      setRole("karyawan");
      setUser(null);

      // Notify other tabs (no-op if the channel is closed/unavailable).
      notifyOtherTabs({ type: "logout" });
    });
  };

  const handleLogin = (
    selectedRole: Role,
    userData?: { id: string; name: string; email: string; role: Role },
  ) => {
    const dashboard =
      selectedRole === "admin" ? "dashboard-admin" : "dashboard-karyawan";
    setRole(selectedRole);
    if (userData) {
      setUser(userData);
    }
    setActiveScreen(dashboard);
    setIsLoggedIn(true);

    // Seed entry history saat ini dengan state dashboard (replace, bukan
    // push), supaya tombol Back sudah berfungsi dari layar pertama.
    replaceCurrentHistoryState(buildHistoryState(dashboard));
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
    // Tolak navigasi ke halaman milik role lain, termasuk jika dipanggil dari UI.
    if (!canAccessScreen(role, s)) {
      setActiveScreen(getDashboardForRole(role));
      return;
    }

    // Set editing IDs BEFORE navigating to ensure data is available when the edit form renders
    if (s === "edit-data-karyawan") {
      setEditingEmployeeId(extras?.employeeId ?? null);
    }
    if (s === "edit-jadwal-kerja-custom") {
      setEditingScheduleId(extras?.scheduleId ?? null);
    }
    if (s === "edit-hari-libur") {
      setEditingHolidayId(extras?.holidayId ?? null);
    }
    if (s === "edit-pertanyaan") {
      setEditingQuizId(extras?.quizId ?? null);
    }

    // Tambah entry history dengan URL yang sama (URL bar tetap "/" — tidak
    // ada route palsu, jadi refresh tidak akan 404). State menyimpan
    // layar + id editing yang aktif, dipakai handler "popstate".
    window.history.pushState(
      { absensi: buildHistoryState(s, extras) },
      "",
      window.location.pathname,
    );

    setActiveScreen(s);
    // Scroll main content to top
    if (typeof window !== "undefined") {
      const main = document.querySelector("main");
      if (main) main.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  // Check session on mount
  React.useEffect(() => {
    const doCheckSession = async () => {
      const session = await checkSession();
      setIsLoggedIn(session.isLoggedIn);
      if (session.isLoggedIn && session.role && session.user) {
        const dashboard = getDashboardForRole(session.role);
        setRole(session.role);
        setUser(session.user);
        setActiveScreen(dashboard);
        // Seed entry history saat ini (tanpa menambah entry), supaya tombol
        // Back/Forward langsung berfungsi dari layar pertama.
        replaceCurrentHistoryState(buildHistoryState(dashboard));
      }
    };
    doCheckSession();

    return () => {
      if (broadcastChannelRef.current) {
        broadcastChannelRef.current.close();
        // Null the ref so no async callback can reach a stale, closed channel.
        broadcastChannelRef.current = null;
      }
    };
  }, []);

  // Initialize broadcast channel for cross-tab sync
  React.useEffect(() => {
    if (!isLoggedIn) return;

    broadcastChannelRef.current = new BroadcastChannel("auth-session");

    broadcastChannelRef.current.onmessage = (event) => {
      if (event.data.type === "logout") {
        setIsLoggedIn(false);
        setRole("karyawan");
        setUser(null);
        setActiveScreen("dashboard-karyawan");
      }
    };

    return () => {
      if (broadcastChannelRef.current) {
        broadcastChannelRef.current.close();
        // Null the ref so no async callback can reach a stale, closed channel.
        broadcastChannelRef.current = null;
      }
    };
  }, [isLoggedIn]);

  // Tombol Back/Forward browser: pulihkan layar aplikasi dari state history
  // yang ditulis oleh handleNavigate (pushState URL sama + state object).
  // Tanpa handler ini, entry history yang dibuat pushState tidak
  // mengembalikan apa-apa ke React, jadi Back terasa "tidak berfungsi"
  // atau keluar dari website.
  React.useEffect(() => {
    if (!isLoggedIn) return;

    const onPopState = (event: PopStateEvent) => {
      const st = (event.state as { absensi?: AbsensiHistoryState } | null)
        ?.absensi;
      // Layar tidak dikenal (mis. dari sesi akun dengan role berbeda yang
      // masih tersisa di history) dinormalisasi ke dashboard role saat ini.
      const screen: ScreenId =
        st && canAccessScreen(role, st.screen)
          ? st.screen
          : getDashboardForRole(role);
      setActiveScreen(screen);
      setEditingEmployeeId(st?.employeeId ?? null);
      setEditingScheduleId(st?.scheduleId ?? null);
      setEditingHolidayId(st?.holidayId ?? null);
      setEditingQuizId(st?.quizId ?? null);

      // Sinkron dengan perilaku handleNavigate: scroll konten ke atas.
      const main = document.querySelector("main");
      if (main) main.scrollTo({ top: 0, behavior: "smooth" });
    };

    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [isLoggedIn, role]);

  // Saat sesi berakhir lewat jalur apa pun — logout manual (handleLogout),
  // sesi habis karena idle/absolute (timer), atau logout dari tab lain
  // (BroadcastChannel) — bersihkan state history aplikasi. Tanpa ini, login
  // berikutnya masih bisa "Back" ke layar sesi lama. Dipusatkan di effect
  // ini karena jalur logout tidak selalu lewat handleLogout.
  React.useEffect(() => {
    if (!isLoggedIn) {
      replaceCurrentHistoryState(null);
    }
  }, [isLoggedIn]);

  // Heartbeat timer — CHECK-ONLY session validation every 30 seconds. It
  // validates the session against the absolute timeout and detects expiry
  // or takeover so the user is logged out and other tabs are notified.
  React.useEffect(() => {
    if (!isLoggedIn) return;

    const heartbeatInterval = setInterval(() => {
      checkSession().then((session) => {
        if (!session.isLoggedIn && !session.transient) {
          // Session expired
          setIsLoggedIn(false);
          setRole("karyawan");
          setUser(null);

          // Notify other tabs (no-op if the channel is closed/unavailable).
          notifyOtherTabs({ type: "logout" });
        }
      });
    }, 30000); // 30 seconds

    return () => clearInterval(heartbeatInterval);
  }, [isLoggedIn, notifyOtherTabs]);

  // Show loading state while checking session.
  // The heading and description are server-rendered (this is the initial HTML
  // a search engine sees on "/" without executing JS). They are also shown to
  // users during the brief session check, so crawler content is identical to
  // user content.
  if (isLoggedIn === null) {
    return (
      <div className="flex h-screen w-full flex-col items-center justify-center gap-4 bg-slate-100">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-emerald-500 border-t-transparent"></div>
        <div className="px-6 text-center">
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
            Sistem Absensi Yayasan Al-Maghfirah
          </h1>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-600">
            Platform absensi karyawan Yayasan Al-Maghfirah: pencatatan kehadiran
            harian berbasis GPS, lembur, pengajuan izin, sakit, cuti, dan
            perjalanan dinas, serta rekap laporan kehadiran.
          </p>
        </div>
      </div>
    );
  }

  if (!isLoggedIn) {
    return <LoginScreen onLogin={handleLogin} />;
  }

  // Mapping kode jabatan ke nama lengkap
  const getJabatanLabel = (jabatan: string): string => {
    const labels: Record<string, string> = {
      takmir: "Takmir",
      imam: "Imam Masjid",
      ga: "General Affair",
      finance: "Finance Controller",
      program: "Program Development",
    };
    return labels[jabatan] || jabatan;
  };

  const userName =
    role === "admin" ? user?.name || "Admin" : user?.name || "Karyawan";
  const userRoleLabel =
    role === "admin"
      ? "Administrator"
      : user?.jabatan
        ? getJabatanLabel(user.jabatan)
        : "Karyawan";
  const fotoUrl = user?.fotoUrl || null;

  // Sync foto profile update (Profil Saya) into global user state so the
  // top-right header avatar reflects the new photo immediately.
  const handleProfileUpdate = (updated: { fotoUrl?: string | null }) => {
    setUser((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        fotoUrl: updated.fotoUrl !== undefined ? updated.fotoUrl : prev.fotoUrl,
      };
    });
  };

  return (
    <AppShell
      role={role}
      activeScreen={activeScreen}
      userName={userName}
      userRoleLabel={userRoleLabel}
      fotoUrl={fotoUrl}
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
        onProfileUpdate={handleProfileUpdate}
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
  onProfileUpdate,
}: {
  role: Role;
  activeScreen: ScreenId;
  onNavigate: (
    s: ScreenId,
    extras?: {
      employeeId?: string;
      holidayId?: string;
      scheduleId?: string;
      locationId?: string;
      quizId?: string;
    },
  ) => void;
  editingEmployeeId: string | null;
  editingScheduleId: string | null;
  editingHolidayId: string | null;
  editingQuizId: string | null;
  onProfileUpdate?: (updated: { fotoUrl?: string | null }) => void;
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
    case "absensi-pulang-lembur":
      return <AbsensiScreen jenis="pulang-lembur" />;
    case "pengajuan-izin":
      return <PengajuanScreen jenis="izin" onNavigate={onNavigate} />;
    case "pengajuan-sakit":
      return <PengajuanScreen jenis="sakit" onNavigate={onNavigate} />;
    case "pengajuan-cuti":
      return <PengajuanScreen jenis="cuti" onNavigate={onNavigate} />;
    case "riwayat-kehadiran":
      return <RiwayatKehadiran />;
    case "riwayat-pengajuan":
      return <RiwayatPengajuan />;
    case "profil-saya":
      return <ProfilSaya onProfileUpdated={onProfileUpdate} />;
    case "ubah-password":
      return <UbahPassword />;

    // Admin screens
    case "dashboard-admin":
      return <DashboardAdmin onNavigate={onNavigate} />;
    case "monitoring-absensi":
      return <MonitoringAbsensi />;
    case "persetujuan-pengajuan":
      return <PersetujuanPengajuan />;
    case "perintah-perjalanan-dinas":
      return <PerintahPerjalananScreen />;
    case "koreksi-absensi":
      return <KoreksiAbsensi />;
    case "data-karyawan":
      return <DataKaryawanList onNavigate={onNavigate} />;
    case "tambah-data-karyawan":
      return <DataKaryawanForm mode="tambah" onNavigate={onNavigate} />;
    case "edit-data-karyawan":
      return (
        <DataKaryawanForm
          mode="edit"
          employeeId={editingEmployeeId || undefined}
          onNavigate={onNavigate}
        />
      );
    case "tambah-jabatan":
      return <TambahJabatan />;
    case "manajemen-kuis":
      return <ManajemenKuisList onNavigate={onNavigate} />;
    case "tambah-pertanyaan":
      return <TambahPertanyaanKuis onNavigate={onNavigate} />;
    case "edit-pertanyaan":
      return (
        <TambahPertanyaanKuis
          mode="edit"
          quizId={editingQuizId || undefined}
          onNavigate={onNavigate}
        />
      );
    case "statistik-kuis":
      return <StatistikKuis />;
    case "manajemen-hari-libur":
      return <HariLiburList onNavigate={onNavigate} />;
    case "tambah-hari-libur":
      return <HariLiburForm mode="tambah" onNavigate={onNavigate} />;
    case "edit-hari-libur":
      return (
        <HariLiburForm
          mode="edit"
          holidayId={editingHolidayId || undefined}
          onNavigate={onNavigate}
        />
      );
    case "laporan-rekap":
      return <LaporanRekap onNavigate={onNavigate} />;
    case "detail-laporan":
      return <DetailLaporanPerkaryawan onNavigate={onNavigate} />;
    case "daftar-jadwal-kerja-custom":
      return <JadwalKerjaList onNavigate={onNavigate} />;
    case "tambah-jadwal-kerja-custom":
      return <JadwalKerjaForm mode="tambah" onNavigate={onNavigate} />;
    case "edit-jadwal-kerja-custom":
      return (
        <JadwalKerjaForm
          mode="edit"
          scheduleId={editingScheduleId || undefined}
          onNavigate={onNavigate}
        />
      );
    case "jadwal-kerja-default":
      return <JadwalKerjaForm mode="default" />;
    case "pengaturan-hari-libur-rutin":
      return <PengaturanHariLiburRutin onNavigate={onNavigate} />;
    case "pengaturan-lokasi-gps":
      return <GpsList onNavigate={onNavigate} />;
    case "tambah-lokasi-gps":
      return <GpsForm onNavigate={onNavigate} />;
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
