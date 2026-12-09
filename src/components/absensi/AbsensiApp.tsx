"use client";

import * as React from "react";
import { AppShell } from "./AppShell";
import { LoginScreen } from "./LoginScreen";
import { canAccessScreen, getDashboardForRole, type Role, type ScreenId } from "./navigation";
import { IdleTimeoutModal } from "./shared/IdleTimeoutModal";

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
  isActive?: boolean;
  fotoUrl?: string | null;
}

// Timeout configuration (must match server-side settings)
const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
const ABSOLUTE_TIMEOUT_MS = 8 * 60 * 60 * 1000; // 8 hours
const WARNING_THRESHOLD_MS = 5 * 60 * 1000; // 5 minutes before idle timeout

// Session info from server
interface SessionInfo {
  userId: string;
  sessionId?: string;
  expiresAt?: string;
  absoluteExpiresAt?: string;
  message?: string;
}

async function checkSession(): Promise<{ isLoggedIn: boolean; role?: Role; user?: User; sessionInfo?: SessionInfo }> {
  try {
    const response = await fetch('/api/auth/me', {
      method: 'GET',
      credentials: 'include',
    });

    if (response.ok) {
      const data = await response.json() as {
        user: { role: Role; id: string; name: string; email: string; fotoUrl?: string | null };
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
  extras?: { employeeId?: string; holidayId?: string; scheduleId?: string; locationId?: string; quizId?: string },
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
  const [activeScreen, setActiveScreen] = React.useState<ScreenId>("dashboard-karyawan");
  const [editingEmployeeId, setEditingEmployeeId] = React.useState<string | null>(null);
  const [editingScheduleId, setEditingScheduleId] = React.useState<string | null>(null);
  const [editingHolidayId, setEditingHolidayId] = React.useState<string | null>(null);
  const [editingQuizId, setEditingQuizId] = React.useState<string | null>(null);

  // Idle timeout state
  const [showIdleWarning, setShowIdleWarning] = React.useState(false);
  const [secondsRemaining, setSecondsRemaining] = React.useState(30); // 30 seconds initial
  const [idleTimer, setIdleTimer] = React.useState<NodeJS.Timeout | null>(null);

  // BroadcastChannel ref for cross-tab session synchronization. The ref is
  // ALWAYS nulled in every effect cleanup that closes the channel, so a
  // truthiness check can never point at a stale (already-closed) channel.
  const broadcastChannelRef = React.useRef<BroadcastChannel | null>(null);

  // Prevent multiple logout calls. Once logout is triggered, we don't call
  // it again even if the timer or activity endpoint reports the session as
  // expired again. Reset when the modal closes.
  const hasLoggedOutRef = React.useRef(false);

  // Safe cross-tab notify. A closed/unavailable channel is a no-op, not an
  // error: the `!channel.closed` guard plus a catch limited to
  // `InvalidStateError` means postMessage can never throw after close, while
  // any other exception is rethrown so it is not silently masked. Declared
  // before handleLogout, which uses it.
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

  // Logout handler — harus dideklarasikan sebelum startIdleTimer karena
  // timer memanggilnya saat sesi habis.
  const handleLogout = () => {
    logoutSession().then(() => {
      setIsLoggedIn(false);
      setRole("karyawan");
      setUser(null);

      // Notify other tabs (no-op if the channel is closed/unavailable).
      notifyOtherTabs({ type: 'logout' });

      if (idleTimer) {
        clearInterval(idleTimer);
        setIdleTimer(null);
      }
    });
  };
  // Ref stabil agar closure timer tidak bergantung pada instance
  // handleLogout yang diganti tiap render. Di-update via effect, bukan
  // saat render (aturan react-hooks/refs).
  const handleLogoutRef = React.useRef<() => void>(() => {});

  // Timestamp of the last successful POST /api/auth/activity report. Used to
  // throttle genuine-activity reports (one per 30 seconds) so a stream of
  // events doesn't flood the server.
  const lastActivityReportRef = React.useRef<number>(0);
  const ACTIVITY_REPORT_INTERVAL_MS = 30 * 1000;

  // Start idle timer based on server's expiration time
  const startIdleTimer = React.useCallback((expiresAt?: string) => {
    if (idleTimer) {
      clearInterval(idleTimer);
    }

    const calculateRemainingTime = () => {
      if (!expiresAt) {
        return IDLE_TIMEOUT_MS / 1000;
      }

      const expiryDate = new Date(expiresAt);
      const now = new Date();
      const remaining = Math.max(0, Math.floor((expiryDate.getTime() - now.getTime()) / 1000));

      if (remaining <= 0) {
        setShowIdleWarning(true);
        setSecondsRemaining(0);
        if (!hasLoggedOutRef.current) {
          hasLoggedOutRef.current = true;
          handleLogoutRef.current();
        }
        return 0;
      }

      return remaining;
    };

    const initialRemaining = calculateRemainingTime();
    setSecondsRemaining(initialRemaining);

    // Show warning modal when approaching deadline or already expired
    if (initialRemaining <= 0) {
      setShowIdleWarning(true);
    } else if (initialRemaining <= WARNING_THRESHOLD_MS / 1000) {
      setShowIdleWarning(true);
    } else {
      setShowIdleWarning(false);
    }

    // Set up interval to check remaining time
    const timer = setInterval(() => {
      const remaining = calculateRemainingTime();
      setSecondsRemaining(remaining);

      // Session has expired - log out
      if (remaining <= 0) {
        if (!hasLoggedOutRef.current) {
          hasLoggedOutRef.current = true;
          handleLogoutRef.current();
        }
        return;
      }

      // Show warning when approaching deadline (within 5 minutes)
      if (remaining <= WARNING_THRESHOLD_MS / 1000 && !showIdleWarning) {
        setShowIdleWarning(true);
      } else if (remaining > WARNING_THRESHOLD_MS / 1000 && showIdleWarning) {
        setShowIdleWarning(false);
      }
    }, 1000);

    setIdleTimer(timer);
  }, [idleTimer, showIdleWarning]);

  // Report genuine user activity to the server. This is the ONLY mechanism
  // that extends the idle timeout (POST /api/auth/activity ->
  // lastActivity + expiresAt, never the 8-hour absolute limit). Throttled to
  // one call per 30 seconds so a stream of events does not flood it; the
  // heartbeat and /api/auth/me remain CHECK-ONLY and never extend the
  // timeout.
  const reportUserActivity = React.useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && now - lastActivityReportRef.current < ACTIVITY_REPORT_INTERVAL_MS) {
      return;
    }
    lastActivityReportRef.current = now;
    try {
      const response = await fetch('/api/auth/activity', {
        method: 'POST',
        credentials: 'include',
      });
      if (!response.ok) {
        // Session is no longer valid (expired / taken over / inactive).
        handleLogoutRef.current();
        return;
      }
      const data = await response.json() as {
        ok?: boolean;
        sessionInfo?: { sessionId?: string; expiresAt?: string };
      };
      // Reschedule the local countdown from the server's refreshed expiry.
      if (data.ok && data.sessionInfo?.expiresAt) {
        startIdleTimer(data.sessionInfo.expiresAt);
      }
    } catch {
      // Network error: keep the current countdown running. It expires
      // naturally, and the 30-second check-only heartbeat will surface any
      // server-side session change.
    }
  }, [startIdleTimer]);

  // Genuine user interaction (mouse/keyboard/scroll/touch) — reported to the
  // server through the throttled reportUserActivity above.
  const resetInactivity = React.useCallback(() => {
    void reportUserActivity(false);
  }, [reportUserActivity]);

  const handleLogin = (selectedRole: Role, userData?: { id: string; name: string; email: string; role: Role }) => {
    // Reset logout flag on login
    hasLoggedOutRef.current = false;

    const dashboard = selectedRole === "admin" ? "dashboard-admin" : "dashboard-karyawan";
    setRole(selectedRole);
    if (userData) {
      setUser(userData);
    }
    setActiveScreen(dashboard);
    setIsLoggedIn(true);

    // Seed entry history saat ini dengan state dashboard (replace, bukan
    // push), supaya tombol Back sudah berfungsi dari layar pertama.
    replaceCurrentHistoryState(buildHistoryState(dashboard));

    // Start idle timer after login
    setTimeout(() => {
      checkSession().then(session => {
        if (session.sessionInfo?.expiresAt) {
          startIdleTimer(session.sessionInfo.expiresAt);
        }
      });
    }, 1000);
  };

  // "Tetap Masuk": validate session first, then report this deliberate
  // action as genuine activity. This ensures we only show the modal while
  // the session is truly valid, and we properly handle expiration.
  // (force = bypass throttle) which refreshes lastActivity + expiresAt
  // server-side, restarts the local countdown from the fresh expiry, and
  // hides the warning. It NEVER extends the 8-hour absolute limit.
  const handleStayLoggedIn = async () => {
    // First validate the session is still valid
    const session = await checkSession();
    if (!session.isLoggedIn) {
      // Session has expired - log out properly
      handleLogout();
      return;
    }
    setShowIdleWarning(false);
    void reportUserActivity(true);
  };

  // Sinkronkan ref dengan instance handleLogout terbaru setelah setiap render,
  // agar interval timer selalu memanggil versi logout yang terkini.
  React.useEffect(() => {
    handleLogoutRef.current = handleLogout;
  });

  const handleNavigate = (s: ScreenId, extras?: { employeeId?: string; holidayId?: string; scheduleId?: string; locationId?: string; quizId?: string }) => {
    // Tolak navigasi ke halaman milik role lain, termasuk jika dipanggil dari UI.
    if (!canAccessScreen(role, s)) {
      setActiveScreen(getDashboardForRole(role));
      return;
    }

    // Set editing IDs BEFORE navigating to ensure data is available when the edit form renders
    if (extras?.employeeId && s === "edit-data-karyawan") {
      setEditingEmployeeId(extras.employeeId);
    }
    if (extras?.scheduleId && s === "edit-jadwal-kerja-custom") {
      setEditingScheduleId(extras.scheduleId);
    }
    if (extras?.holidayId && s === "edit-hari-libur") {
      setEditingHolidayId(extras.holidayId);
    }
    if (extras?.quizId && s === "edit-pertanyaan") {
      setEditingQuizId(extras.quizId);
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
        // Reset logout flag on session restore (page refresh)
        hasLoggedOutRef.current = false;

        const dashboard = getDashboardForRole(session.role);
        setRole(session.role);
        setUser(session.user);
        setActiveScreen(dashboard);
        // Seed entry history saat ini (tanpa menambah entry), supaya tombol
        // Back/Forward langsung berfungsi dari layar pertama.
        replaceCurrentHistoryState(buildHistoryState(dashboard));
        if (session.sessionInfo?.expiresAt) {
          startIdleTimer(session.sessionInfo.expiresAt);
        }
      }
    };
    doCheckSession();

    return () => {
      if (idleTimer) {
        clearInterval(idleTimer);
      }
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

    broadcastChannelRef.current = new BroadcastChannel('auth-session');

    broadcastChannelRef.current.onmessage = (event) => {
      if (event.data.type === 'logout') {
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
      const st = (event.state as { absensi?: AbsensiHistoryState } | null)?.absensi;
      // Layar tidak dikenal (mis. dari sesi akun dengan role berbeda yang
      // masih tersisa di history) dinormalisasi ke dashboard role saat ini.
      const screen: ScreenId =
        st && canAccessScreen(role, st.screen) ? st.screen : getDashboardForRole(role);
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

  // Set up global event listeners for activity
  React.useEffect(() => {
    const events = ['mousedown', 'keydown', 'scroll', 'touch'];
    events.forEach(event => {
      document.addEventListener(event, resetInactivity, true);
    });

    return () => {
      events.forEach(event => {
        document.removeEventListener(event, resetInactivity, true);
      });
    };
  }, [resetInactivity]);

  // Heartbeat timer — CHECK-ONLY session validation every 30 seconds. It
  // never extends the idle timeout (only POST /api/auth/activity driven by
  // genuine user interaction may do that); it merely resyncs the local
  // countdown from the server's expiresAt and detects idle/absolute expiry
  // or takeover so the user is logged out and other tabs are notified.
  React.useEffect(() => {
    if (!isLoggedIn) return;

    const heartbeatInterval = setInterval(() => {
      checkSession().then(session => {
        if (!session.isLoggedIn) {
          // Session expired
          setShowIdleWarning(false);
          setIsLoggedIn(false);
          setRole("karyawan");
          setUser(null);

          // Notify other tabs (no-op if the channel is closed/unavailable).
          notifyOtherTabs({ type: 'logout' });
        } else if (session.sessionInfo?.expiresAt) {
          startIdleTimer(session.sessionInfo.expiresAt);
        }
      });
    }, 30000); // 30 seconds

    return () => clearInterval(heartbeatInterval);
  }, [isLoggedIn, startIdleTimer, notifyOtherTabs]);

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

  // Mapping kode jabatan ke nama lengkap
  const getJabatanLabel = (jabatan: string): string => {
    const labels: Record<string, string> = {
      takmir: 'Takmir',
      imam: 'Imam Masjid',
      ga: 'General Affair',
      finance: 'Finance Controller',
      program: 'Program Development',
    };
    return labels[jabatan] || jabatan;
  };

  const userName = role === "admin" ? user?.name || "Admin" : user?.name || "Karyawan";
  const userRoleLabel = role === "admin" ? "Administrator" : (user?.jabatan ? getJabatanLabel(user.jabatan) : "Karyawan");
  const fotoUrl = user?.fotoUrl || null;

  // Sync foto profile update (Profil Saya) into global user state so the
  // top-right header avatar reflects the new photo immediately.
  const handleProfileUpdate = (updated: { fotoUrl?: string | null }) => {
    setUser((prev) => {
      if (!prev) return prev;
      return { ...prev, fotoUrl: updated.fotoUrl !== undefined ? updated.fotoUrl : prev.fotoUrl };
    });
  };

  return (
  <>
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

    {/* Idle Timeout Warning Modal */}
    <IdleTimeoutModal
      open={showIdleWarning}
      remainingSeconds={secondsRemaining}
      onStayAwake={handleStayLoggedIn}
      onLogout={handleLogout}
      onClose={() => setShowIdleWarning(false)}
    />
  </>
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
  onNavigate: (s: ScreenId, extras?: { employeeId?: string; holidayId?: string; scheduleId?: string; locationId?: string; quizId?: string }) => void;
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