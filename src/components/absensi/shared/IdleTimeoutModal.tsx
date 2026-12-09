"use client";

import * as React from "react";
import { Clock, LogOut, RefreshCw } from "lucide-react";

interface IdleTimeoutModalProps {
  open: boolean;
  remainingSeconds: number;
  onStayAwake: () => void;
  onLogout: () => void;
  onClose: () => void;
}

export function IdleTimeoutModal({
  open,
  remainingSeconds,
  onStayAwake,
  onLogout,
  onClose,
}: IdleTimeoutModalProps) {
  // Prevent multiple logout calls - the modal may re-render with remainingSeconds <= 0
  // before the logout completes. Once logout is triggered, we don't call it again.
  const hasLoggedOutRef = React.useRef(false);

  // Format remaining time
  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    if (mins > 0) {
      return `${mins}m ${secs}s`;
    }
    return `${secs}s`;
  };

  // Play countdown sound
  const [audio, setAudio] = React.useState<HTMLAudioElement | null>(null);

  React.useEffect(() => {
    if (open && remainingSeconds <= 10 && remainingSeconds > 0) {
      const audioElement = new Audio("/beep.mp3"); // Optional: add a beep sound
      setAudio(audioElement);
      audioElement.volume = 0.5;
      audioElement.play().catch(() => {}); // Ignore autoplay errors
    }
    return () => {
      if (audio) {
        audio.pause();
        audio.currentTime = 0;
      }
    };
  }, [open, remainingSeconds, audio]);

  // Auto-logout when timer reaches 0
  React.useEffect(() => {
    if (open && remainingSeconds <= 0 && !hasLoggedOutRef.current) {
      hasLoggedOutRef.current = true;
      onLogout();
    }
    // Reset flag when modal closes
    if (!open) {
      hasLoggedOutRef.current = false;
    }
  }, [open, remainingSeconds, onLogout]);

  React.useEffect(() => {
    if (!open) {
      hasLoggedOutRef.current = false;
    }
  }, [open]);

  if (!open) return null;

  // When countdown reaches 0, session is expired - show expired state
  const sessionExpired = remainingSeconds <= 0;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-slate-900/70 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="text-center">
          {/* Countdown indicator */}
          <div className="mb-4 flex justify-center">
            <div className="relative h-20 w-20 animate-pulse">
              <div className="absolute inset-0 flex items-center justify-center">
                <Clock className="h-8 w-8 text-amber-500" />
              </div>
              <div
                className="absolute bottom-0 left-0 right-0 h-1.5 bg-amber-200"
                style={{
                  width: `${(remainingSeconds / 30) * 100}%`,
                }}
              />
            </div>
          </div>

          {/* Expired session state */}
          {sessionExpired ? (
            <div>
              <h3 className="text-xl font-extrabold text-slate-900">
                Sesi Telah Kadaluarsa
              </h3>
              <p className="mt-2 text-sm text-slate-500">
                Session Anda telah habis. Anda akan otomatis keluar.
              </p>
              <div className="mt-6 flex flex-col gap-3">
                <button
                  onClick={onLogout}
                  className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <LogOut className="h-4 w-4" />
                  Keluar Sekarang
                </button>
              </div>
            </div>
          ) : (
            <div>
              <h3 className="text-xl font-extrabold text-slate-900">
                Sesi Keluar Otomatis Dekat
              </h3>
              <p className="mt-2 text-sm text-slate-500">
                Anda akan keluar otomatis setelah{" "}
                <strong>{formatTime(remainingSeconds)}</strong>
                dari tidak aktif. Session Anda akan kadaluarsa setelah 8 jam total.
              </p>

              {/* Progress bar */}
              <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full transition-all duration-1000"
                  style={{
                    width: `${(remainingSeconds / 30) * 100}%`,
                    background:
                      remainingSeconds <= 5
                        ? "linear-gradient(90deg, #ef4444, #f97316)"
                        : "linear-gradient(90deg, #10b981, #22c55e)",
                  }}
                />
              </div>

              <div className="mt-6 flex flex-col gap-3">
                <button
                  onClick={onStayAwake}
                  className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <RefreshCw className="h-4 w-4" />
                  Tetap Masuk
                </button>

                <button
                  onClick={onLogout}
                  className="flex items-center justify-center gap-2 rounded-xl border border-rose-300 bg-white px-4 py-2.5 text-sm font-bold text-rose-700 hover:bg-rose-50 focus:outline-none focus:ring-2 focus:ring-rose-500"
                >
                  <LogOut className="h-4 w-4" />
                  Keluar Sekarang
                </button>

                <button
                  onClick={onClose}
                  className="text-xs text-slate-400 hover:text-slate-600"
                >
                  Tutup (sesi tetap kadaluarsa)
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}