"use client";

import * as React from "react";
import { Home, LogOut, User, Lock, Settings, ChevronRight, ChevronDown, PanelLeftOpen, PanelLeftClose } from "lucide-react";
import { MobileSidebarToggle } from "./Sidebar";
import { getBreadcrumb, type Role, type ScreenId } from "./navigation";
import { cn } from "@/lib/utils";

interface TopHeaderProps {
  role: Role;
  screenId: ScreenId;
  userName: string;
  userRole: string;
  fotoUrl: string | null;
  onOpenMobileSidebar: () => void;
  navCollapsed: boolean;
  onToggleNav: () => void;
  onNavigate: (screen: ScreenId) => void;
  onLogout: () => void;
}

export function TopHeader({
  role,
  screenId,
  userName,
  userRole,
  fotoUrl,
  onOpenMobileSidebar,
  navCollapsed,
  onToggleNav,
  onNavigate,
  onLogout,
}: TopHeaderProps) {
  const { crumbs, pageTitle, pageSubtitle, pageIcon } = getBreadcrumb(role, screenId, userName);
  const PageIcon = pageIcon;
  const [profileMenuOpen, setProfileMenuOpen] = React.useState(false);
  const profileMenuRef = React.useRef<HTMLDivElement>(null);

  // Tutup dropdown ketika pengguna mengklik area di luar menu profil.
  React.useEffect(() => {
    if (!profileMenuOpen) return;
    const onClickOutside = (event: MouseEvent | TouchEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setProfileMenuOpen(false);
    };
    document.addEventListener("mousedown", onClickOutside);
    document.addEventListener("touchstart", onClickOutside);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("mousedown", onClickOutside);
      document.removeEventListener("touchstart", onClickOutside);
      document.removeEventListener("keydown", onEscape);
    };
  }, [profileMenuOpen]);

  // Get initials for avatar fallback
  const getInitials = (name: string) => {
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  // Role-based gradient classes
  const avatarGradient = role === "admin"
    ? "bg-gradient-to-br from-emerald-500 to-green-600"
    : "bg-gradient-to-br from-blue-500 to-indigo-600";

  const headerGradient = role === "admin"
    ? "bg-gradient-to-br from-emerald-500 via-green-500 to-emerald-600"
    : "bg-gradient-to-br from-blue-500 via-indigo-500 to-blue-600";

  const badgeColor = role === "admin"
    ? "bg-emerald-100 text-emerald-700 border-emerald-200"
    : "bg-blue-100 text-blue-700 border-blue-200";

  const avatarInitials = getInitials(userName);

  const renderAvatar = (size: "sm" | "lg", extraClass: string = "") => {
    if (fotoUrl) {
      return (
        <img
          src={fotoUrl}
          alt={`Avatar ${userName}`}
          className={cn(
            size === "sm" ? "h-9 w-9" : "h-12 w-12",
            "object-cover rounded-full",
            extraClass
          )}
        />
      );
    }
    return (
      <div className={cn(
        size === "sm" ? "h-9 w-9" : "h-12 w-12",
        "flex items-center justify-center rounded-full text-white shadow-sm",
        avatarGradient,
        extraClass
      )}>
        <span className={size === "sm" ? "text-sm font-bold" : "text-base font-bold"}>
          {avatarInitials}
        </span>
      </div>
    );
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/80">
      {/* Top utility bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <MobileSidebarToggle onClick={onOpenMobileSidebar} />
          {/* Kontrol toggle sidebar untuk desktop. Selalu tersedia di header
              agar pengguna bisa membuka kembali menu meski sidebar tersembunyi. */}
          <button
            type="button"
            onClick={onToggleNav}
            aria-label={navCollapsed ? "Tampilkan menu navigasi" : "Sembunyikan menu navigasi"}
            aria-pressed={!navCollapsed}
            title={navCollapsed ? "Tampilkan menu" : "Sembunyikan menu"}
            className="hidden h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 lg:flex"
          >
            {navCollapsed ? (
              <PanelLeftOpen className="h-5 w-5" />
            ) : (
              <PanelLeftClose className="h-5 w-5" />
            )}
          </button>
          <nav className="hidden items-center gap-1.5 text-sm sm:flex">
            <Home className="h-4 w-4 text-blue-600" />
            <span className="text-slate-400">/</span>
            {crumbs.map((c, i) => (
              <React.Fragment key={i}>
                <span
                  className={cn(
                    "font-semibold",
                    i === crumbs.length - 1 ? "text-slate-900" : "text-slate-500",
                  )}
                >
                  {c}
                </span>
                {i < crumbs.length - 1 && <span className="text-slate-400">/</span>}
              </React.Fragment>
            ))}
          </nav>
        </div>
        <div className="relative flex items-center gap-2 sm:gap-3" ref={profileMenuRef}>
          <div
            className="flex items-center gap-2.5 rounded-full border border-transparent p-1 pr-2"
            aria-label={`Akun aktif: ${userName}, ${userRole}`}
            title="Akun yang sedang login"
          >
            <button
              type="button"
              onClick={() => setProfileMenuOpen((open) => !open)}
              className="flex items-center gap-2.5 rounded-full"
              aria-haspopup="true"
              aria-expanded={profileMenuOpen}
            >
              {renderAvatar("sm")}
              <div className="hidden text-left sm:block">
                <p className="text-sm font-bold leading-tight text-slate-900">{userName}</p>
                <p className="text-[11px] font-medium leading-tight text-slate-500">{userRole}</p>
              </div>
              {/* Indikator dropdown: chevron memberi tahu area ini dapat
                  dibuka (Profil Saya / Pengaturan Akun, Ubah Password, Logout).
                  Berotasi saat menu terbuka. */}
              <ChevronDown
                className={cn(
                  "h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200",
                  profileMenuOpen && "rotate-180 text-slate-600"
                )}
                aria-hidden="true"
              />
            </button>
          </div>

          {profileMenuOpen && (
            <div
              role="menu"
              aria-label="Menu profil"
              className="absolute right-0 top-full z-50 mt-2 w-56 rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden"
            >
              {/* Profile header with gradient */}
              <div className={cn(
                "relative px-4 py-4 text-white",
                headerGradient
              )}>
                <div className="flex items-center gap-3 relative z-10">
                  {renderAvatar("lg")}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold leading-tight truncate">{userName}</p>
                    <span className={cn(
                      "inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold mt-1",
                      badgeColor
                    )}>
                      {userRole}
                    </span>
                  </div>
                </div>
                {/* Decorative circles */}
                <div className="absolute top-[-20px] right-[-20px] h-24 w-24 rounded-full bg-white/10" />
                <div className="absolute bottom-[-30px] left-[-30px] h-32 w-32 rounded-full bg-white/5" />
              </div>

              {/* Menu items */}
              <div className="p-2 space-y-1">
                {role === "karyawan" ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onNavigate("profil-saya");
                      }}
                      className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus:bg-slate-100 focus:outline-none"
                    >
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                        <User className="h-4 w-4" />
                      </div>
                      <span className="flex-1 text-left">Profil Saya</span>
                      <ChevronRight className="h-4 w-4 text-slate-400" />
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onNavigate("ubah-password");
                      }}
                      className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus:bg-slate-100 focus:outline-none"
                    >
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                        <Lock className="h-4 w-4" />
                      </div>
                      <span className="flex-1 text-left">Ubah Password</span>
                      <ChevronRight className="h-4 w-4 text-slate-400" />
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onNavigate("pengaturan-akun-admin");
                      }}
                      className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus:bg-slate-100 focus:outline-none"
                    >
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                        <Settings className="h-4 w-4" />
                      </div>
                      <span className="flex-1 text-left">Pengaturan Akun Admin</span>
                      <ChevronRight className="h-4 w-4 text-slate-400" />
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onNavigate("ubah-password-admin");
                      }}
                      className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus:bg-slate-100 focus:outline-none"
                    >
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                        <Lock className="h-4 w-4" />
                      </div>
                      <span className="flex-1 text-left">Ubah Password Admin</span>
                      <ChevronRight className="h-4 w-4 text-slate-400" />
                    </button>
                  </>
                )}

                {/* Divider */}
                <div className="my-1 border-t border-slate-100" />

                {/* Logout button - pink background with red text */}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    onLogout();
                  }}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold text-rose-600 bg-rose-50 transition-colors hover:bg-rose-100 focus:bg-rose-100 focus:outline-none"
                >
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-100 text-rose-600">
                    <LogOut className="h-4 w-4" />
                  </div>
                  <span className="flex-1 text-left">Logout</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Page title */}
      <div className="flex items-center gap-3 px-4 pb-4 pt-1 sm:px-6 lg:px-8">
        <div
          className={cn(
            "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border",
            role === "admin"
              ? "border-blue-100 bg-blue-50 text-blue-600"
              : "border-emerald-100 bg-emerald-50 text-emerald-600",
          )}
        >
          <PageIcon className="h-6 w-6" />
        </div>
        <div className="min-w-0">
          <h2 className="truncate text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
            {pageTitle}
          </h2>
          {pageSubtitle && (
            <p className="truncate text-sm text-slate-500">{pageSubtitle}</p>
          )}
        </div>
      </div>
    </header>
  );
}
