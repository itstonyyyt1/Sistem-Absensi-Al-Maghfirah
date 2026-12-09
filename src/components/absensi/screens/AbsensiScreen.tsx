"use client";

import * as React from "react";
import {
  User,
  Briefcase,
  Clock,
  CalendarCheck,
  FileText,
  CheckCircle2,
  MapPin,
  X,
  PartyPopper,
  Info,
  LocateFixed,
  Loader2,
  AlertCircle,
  AlertTriangle,
} from "lucide-react";
import {
  Card,
  CardBody,
  CardHeader,
  PrimaryButton,
  InfoRow,
} from "../shared/ui";
import { Field, TextArea } from "../shared/form";
import { LeafletMap, type GpsLocationPoint } from "../shared/LeafletMap";
import { attendanceApi, meApi, gpsApi } from "../shared/api";
import { cn, formatTimeInJakarta } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";

// Client-side Jakarta time helper functions
// Jakarta is UTC+7
function getCurrentTimeInJakarta(): string {
  const now = new Date();
  const utcHours = now.getUTCHours();
  const utcMinutes = now.getUTCMinutes();
  
  let jakartaHours = utcHours + 7;
  let jakartaMinutes = utcMinutes;
  
  if (jakartaHours >= 24) {
    jakartaHours -= 24;
  }
  
  return `${String(jakartaHours).padStart(2, '0')}:${String(jakartaMinutes).padStart(2, '0')}`;
}

// Helper for GPS detection time display (includes seconds)
function getCurrentJakartaTimeWithSeconds(): string {
  const now = new Date();
  const utcHours = now.getUTCHours();
  const utcMinutes = now.getUTCMinutes();
  const utcSeconds = now.getUTCSeconds();
  
  let jakartaHours = utcHours + 7;
  let jakartaMinutes = utcMinutes;
  let jakartaSeconds = utcSeconds;
  
  if (jakartaHours >= 24) {
    jakartaHours -= 24;
  }
  
  return `${String(jakartaHours).padStart(2, '0')}:${String(jakartaMinutes).padStart(2, '0')}:${String(jakartaSeconds).padStart(2, '0')}`;
}

function getCurrentMinutesInJakarta(): number {
  const now = new Date();
  const utcHours = now.getUTCHours();
  const utcMinutes = now.getUTCMinutes();
  
  const jakartaHours = utcHours >= 17 ? utcHours - 17 : utcHours + 7;
  return jakartaHours * 60 + utcMinutes;
}

function isTimeAfterOrEqualInJakarta(hour: number, minute: number): boolean {
  const currentMinutes = getCurrentMinutesInJakarta();
  const targetMinutes = hour * 60 + minute;
  return currentMinutes >= targetMinutes;
}

function isTimeInRangeInJakarta(startHour: number, startMinute: number, endHour: number, endMinute: number): boolean {
  const currentMinutes = getCurrentMinutesInJakarta();
  const startMinutes = startHour * 60 + startMinute;
  const endMinutes = endHour * 60 + endMinute;
  return currentMinutes >= startMinutes && currentMinutes <= endMinutes;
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

type AbsensiJenis = "masuk" | "pulang" | "masuk-lembur" | "pulang-lembur";

interface AbsensiScreenProps {
  jenis: AbsensiJenis;
}

const JENIS_META: Record<
  AbsensiJenis,
  { label: string; ctaLabel: string; showQuiz: boolean }
> = {
  masuk: { label: "Masuk", ctaLabel: "Kirim Absensi Masuk", showQuiz: false },
  pulang: { label: "Pulang", ctaLabel: "Kirim Absensi Pulang", showQuiz: true },
  "masuk-lembur": {
    label: "Masuk Lembur",
    ctaLabel: "Kirim Absensi Masuk Lembur",
    showQuiz: false,
  },
  "pulang-lembur": {
    label: "Pulang Lembur",
    ctaLabel: "Kirim Absensi Pulang Lembur",
    showQuiz: true,
  },
};

// Satu jenis absensi = satu waktu yang ditampilkan di bagian Informasi Absensi
const JENIS_WAKTU: Record<
  AbsensiJenis,
  { label: string; field: "jamMasuk" | "jamPulang" | "jamMasukLembur" | "jamPulangLembur" }
> = {
  masuk: { label: "Waktu Masuk", field: "jamMasuk" },
  pulang: { label: "Waktu Pulang", field: "jamPulang" },
  "masuk-lembur": { label: "Waktu Masuk Lembur", field: "jamMasukLembur" },
  "pulang-lembur": { label: "Waktu Pulang Lembur", field: "jamPulangLembur" },
};

// Tipe untuk quiz dari API (tanpa kunci/pembahasan untuk ditampilkan ke user)
interface QuizData {
  id: string;
  pertanyaan: string;
  opsiA: string;
  opsiB: string;
  opsiC: string;
  opsiD: string;
  kunci?: 'A' | 'B' | 'C' | 'D';
  pembahasan?: string;
}

interface AttendanceRecord {
  id: string;
  tanggal: string;
  jamMasuk: string;
  jamPulang: string;
  jamMasukLembur?: string;
  jamPulangLembur?: string;
  status: string;
  latMasuk?: number;
  longMasuk?: number;
}

export function AbsensiScreen({ jenis }: AbsensiScreenProps) {
  const meta = JENIS_META[jenis];
  
  // State for current user
  const [user, setUser] = React.useState<{
    name: string;
    nip?: string;
    jabatan?: string;
  }>({ name: "Loading...", nip: "", jabatan: "" });
  
  // State for today's attendance
  const [todayAttendance, setTodayAttendance] = React.useState<{
    data?: AttendanceRecord | null;
    isLoading: boolean;
    error: string | null;
  }>({ isLoading: true, error: null });
  
  // State for quiz from API
  const [quiz, setQuiz] = React.useState<QuizData | null>(null);
  const [loadingQuiz, setLoadingQuiz] = React.useState(false);
  
  const [catatan, setCatatan] = React.useState("");
  const [showResultModal, setShowResultModal] = React.useState(false);
  const [showQuizModal, setShowQuizModal] = React.useState(false);
  const [quizAnswer, setQuizAnswer] = React.useState<string | null>(null);
  const [quizResult, setQuizResult] = React.useState<{
    correct: boolean; 
    chosenLabel: string;
    correctLabel: string;
    pembahasan: string;
  } | null>(null);
  const [submitted, setSubmitted] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [checkInOutResult, setCheckInOutResult] = React.useState<any>(null);
  const [isOvertimeCheckOut, setIsOvertimeCheckOut] = React.useState(false);

  // Toast for notifications
  const { toast } = useToast();

  // State for time restriction popups
  const [showTimeRestrictionModal, setShowTimeRestrictionModal] = React.useState(false);
  const [timeRestrictionMessage, setTimeRestrictionMessage] = React.useState("");
  const [timeRestrictionTitle, setTimeRestrictionTitle] = React.useState("");

  const [detectStatus, setDetectStatus] = React.useState<
    "idle" | "loading" | "success"
  >("idle");
  const [detectInfo, setDetectInfo] = React.useState<{
    lat: string;
    lng: string;
    akurasi: number;
    waktu: string;
  } | null>(null);
  const [currentLocation, setCurrentLocation] = React.useState<{
    latitude: number;
    longitude: number;
    accuracy?: number;
  } | null>(null);
  
  const [gpsValidation, setGpsValidation] = React.useState<{
    isValid: boolean;
    distance: number;
    radius: number;
    location: { id: string; nama: string; latitude: number; longitude: number };
  } | null>(null);

  // Mode A: semua lokasi GPS aktif (koordinat + radius asli dari DB),
  // ditampilkan di peta. Urutan daftar tidak boleh dianggap sebagai
  // "lokasi pengguna".
  const [activeGpsLocations, setActiveGpsLocations] = React.useState<
    GpsLocationPoint[]
  >([]);

  const handleDeteksiLokasi = () => {
    if (detectStatus === "loading") return;
    setDetectStatus("loading");
    
    if (!navigator.geolocation) {
      toast({
        title: "GPS Tidak Didukung",
        description: "Browser Anda tidak mendukung geolokasi.",
      });
      // Fallback to default
      setDetectInfo({
        lat: "-6.8925",
        lng: "107.6097",
        akurasi: 5,
        waktu: getCurrentJakartaTimeWithSeconds().replace(":", ":"),
      });
      setCurrentLocation({ latitude: -6.8925, longitude: 107.6097, accuracy: 5 });
      setDetectStatus("success");
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude, accuracy } = position.coords;
        const waktu = getCurrentJakartaTimeWithSeconds().replace(":", ":");

        setCurrentLocation({ latitude, longitude, accuracy });
        setDetectInfo({
          lat: latitude.toFixed(6),
          lng: longitude.toFixed(6),
          akurasi: Math.round(accuracy),
          waktu,
        });
        
        // Validate position against admin's GPS locations
        try {
          const validation = await gpsApi.validate({
            latitude,
            longitude,
            accuracy: Math.round(accuracy),
          });
          setGpsValidation(validation);
        } catch (error) {
          console.error('GPS validation error:', error);
          // Mode A: jangan asumsikan radius mana pun — biarkan nilai 0 dan
          // tampilan akan menampilkan radius asli dari DB via peta/lokasi aktif.
          setGpsValidation({
            isValid: false,
            distance: 0,
            radius: 0,
            location: { id: '', nama: 'Validasi lokasi gagal', latitude: 0, longitude: 0 },
          });
        }
        
        setDetectStatus("success");
      },
      (error) => {
        console.error("Geolocation error:", error);
        toast({
          title: "Gagal Mendeteksi Lokasi",
          description: error.message || "Pastikan izin GPS/Lokasi aktif di browser Anda.",
        });
        // Fallback to default coordinates
        const lat = -6.8925;
        const lng = 107.6097;
        setCurrentLocation({ latitude: lat, longitude: lng, accuracy: 10 });
        setDetectInfo({
          lat: lat.toFixed(6),
          lng: lng.toFixed(6),
          akurasi: 10,
          waktu: getCurrentJakartaTimeWithSeconds().replace(":", ":"),
        });
        
        // Try to validate fallback position
        gpsApi.validate({ latitude: lat, longitude: lng, accuracy: 10 })
          .then(validation => setGpsValidation(validation))
          .catch(() => setGpsValidation({
            isValid: false,
            distance: 0,
            radius: 0,
            location: { id: '', nama: 'Validasi lokasi gagal', latitude: 0, longitude: 0 },
          }));
        
        setDetectStatus("success");
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      }
    );
  };

  // Fetch today's attendance and user profile on mount
  React.useEffect(() => {
    const fetchData = async () => {
      // Fetch user profile first
      try {
        const userData = await meApi.get();
        setUser({
          name: userData.data?.name || "Pengguna",
          nip: userData.data?.nip,
          jabatan: userData.data?.jabatan,
        });
      } catch (error) {
        console.error("Failed to fetch user profile:", error);
        setUser({ name: "Pengguna", nip: "", jabatan: "" });
      }
      
      // Fetch today's attendance
      try {
        const data = await attendanceApi.getToday();
        setTodayAttendance({ data: data.data, isLoading: false, error: null });
      } catch (error) {
        setTodayAttendance({ isLoading: false, error: "Gagal mengambil data absensi", data: null });
      }

      // Mode A: ambil semua lokasi GPS aktif agar peta menampilkan tiap
      // kandidat lokasi beserta radius aslinya dari database.
      try {
        const active = await gpsApi.getActive();
        setActiveGpsLocations(
          (active.data ?? []).map((loc: any) => ({
            id: String(loc.id ?? ""),
            nama: loc.nama ?? "",
            latitude: Number(loc.latitude),
            longitude: Number(loc.longitude),
            radius: Number(loc.radius ?? 100),
          }))
        );
      } catch (error) {
        console.error("Failed to fetch active GPS locations:", error);
      }
    };
    fetchData();
  }, []);

  const formatTime = (timeString?: string) => {
    return formatTimeInJakarta(timeString);
  };

  const formatDateTime = () => {
    const now = new Date();
    return now.toLocaleDateString("id-ID", {
      weekday: "long",
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };

  // Mode A: deskripsi konsisten untuk semua aliran absensi (masuk, pulang,
  // masuk lembur, pulang lembur) ketika posisi berada di luar SEMUA radius
  // resmi. Nilai radius/distance diambil dari server (radius asli DB), tidak
  // pernah dihardcode; jika validasi gagal total (radius 0), bagian jarak
  // dan radius dilewati agar tidak menampilkan angka fiktif.
  const getLokasiTidakValidDescription = (
    v: { distance: number; radius: number; location: { nama: string } }
  ): string => {
    let desc = `Anda berada di luar area absensi. Lokasi terdekat: ${v.location.nama || "tidak diketahui"}.`;
    if (v.distance > 0) desc += ` Jarak dari lokasi: ${v.distance.toFixed(0)} meter.`;
    if (v.radius > 0) desc += ` Radius yang diizinkan: ${v.radius} meter.`;
    return desc;
  };

  const hasCheckedIn = !!todayAttendance.data?.jamMasuk;
  const hasCheckedOut = !!todayAttendance.data?.jamPulang;
  const checkInRecord = todayAttendance.data;

  // Satu baris waktu sesuai jenis absensi aktif (nilai dari data server,
  // bukan waktu client); baris ini hanya tampil jika datanya tersedia
  const waktuJenis = JENIS_WAKTU[jenis];
  const waktuAktif = todayAttendance.data?.[waktuJenis.field];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Handle lembur flows
    if (jenis === "masuk-lembur") {
      // Check-in lembur flow
      
      // Time validation: only allowed 19:00-21:00 WIB
      if (!isTimeInRangeInJakarta(19, 0, 21, 0)) {
        const currentTime = getCurrentTimeInJakarta();
        setTimeRestrictionTitle("Absen Masuk Lembur Tidak Dapat Dilakukan");
        setTimeRestrictionMessage(`Absen masuk lembur hanya dapat dilakukan \nmulai pukul 19.00 WIB sampai 21.00 WIB. Waktu saat ini: ${currentTime} WIB.`);
        setShowTimeRestrictionModal(true);
        return;
      }
      
      if (currentLocation && gpsValidation && !gpsValidation.isValid) {
        toast({
          title: "Lokasi tidak valid",
          description: getLokasiTidakValidDescription(gpsValidation),
          variant: "destructive",
        });
        return;
      }

      try {
        setIsSubmitting(true);
        const response = await attendanceApi.checkInLembur({
          latitude: currentLocation?.latitude || -6.8925,
          longitude: currentLocation?.longitude || 107.6097,
          accuracy: currentLocation?.accuracy || 10,
        });
        
        setCheckInOutResult(response);
        
        if (response.data) {
          setTodayAttendance(prev => ({
            ...prev,
            data: response.data
          }));
        }
        
        setSubmitted(true);
        setShowResultModal(true);
      } catch (error: any) {
        console.error('Check-in lembur error:', error);
        toast({
          title: "Gagal Absensi Masuk Lembur",
          description: error.message || 'Terjadi kesalahan saat melakukan absensi masuk lembur',
        });
      } finally {
        setIsSubmitting(false);
      }
      return;
    }
    
    if (jenis === "pulang-lembur") {
      // Check-out lembur flow - need quiz first
      
      // Time validation: only allowed after 19:00 WIB
      if (!isTimeAfterOrEqualInJakarta(19, 0)) {
        const currentTime = getCurrentTimeInJakarta();
        setTimeRestrictionTitle("Absen Pulang Lembur Tidak Dapat Dilakukan");
        setTimeRestrictionMessage(`Absen pulang lembur hanya dapat dilakukan \n mulai pukul 19.00 WIB. Waktu saat ini: ${currentTime} WIB.`);
        setShowTimeRestrictionModal(true);
        return;
      }
      
      if (!quiz && !loadingQuiz) {
        try {
          const result = await attendanceApi.getCheckOut();
          if (result.data?.quiz) {
            setIsOvertimeCheckOut(true);
            setQuiz(result.data.quiz);
            setShowQuizModal(true);
            return;
          }
          // No quiz available - proceed with check-out lembur directly
          if (result.data?.checkInRecord) {
            if (!result.data.checkInRecord.jamMasukLembur) {
              toast({
                title: "Tidak dapat absen pulang lembur",
                description: "Anda belum melakukan absen masuk lembur",
                variant: "destructive",
              });
              return;
            }
            
            if (currentLocation && gpsValidation && !gpsValidation.isValid) {
              toast({
                title: "Lokasi tidak valid",
                description: getLokasiTidakValidDescription(gpsValidation),
                variant: "destructive",
              });
              return;
            }
            
            setLoadingQuiz(true);
            const response = await attendanceApi.checkOutLembur({
              latitude: currentLocation?.latitude || -6.8925,
              longitude: currentLocation?.longitude || 107.6097,
              accuracy: currentLocation?.accuracy || 10,
            });
            setLoadingQuiz(false);
            if (response.data) {
              setTodayAttendance(prev => ({
                ...prev,
                data: response.data
              }));
            }
            setCheckInOutResult(response);
            setSubmitted(true);
            setShowResultModal(true);
          }
          return;
        } catch (error) {
          console.error('Failed to get quiz:', error);
          toast({
            title: "Gagal",
            description: "Tidak dapat mengambil data kuis",
          });
        }
      }
      setShowQuizModal(true);
      return;
    }
    
    // Original check-in and check-out flows
    if (meta.showQuiz) {
      // Check-out flow: need quiz first
      
      // Time validation: only allowed after 17:00 WIB
      if (!isTimeAfterOrEqualInJakarta(17, 0)) {
        const currentTime = getCurrentTimeInJakarta();
        setTimeRestrictionTitle("Absen Pulang Tidak Dapat Dilakukan");
        setTimeRestrictionMessage(`Absen Pulang hanya dapat dilakukan \n setelah pukul 17.00 WIB. Waktu saat ini: ${currentTime} WIB.`);
        setShowTimeRestrictionModal(true);
        return;
      }
      
      if (!quiz && !loadingQuiz) {
        // Fetch quiz from API
        try {
          const result = await attendanceApi.getCheckOut();
          if (result.data?.quiz) {
            setQuiz(result.data.quiz);
            setShowQuizModal(true);
            return;
          }
          // No quiz available - proceed with check-out directly
          if (result.data?.checkInRecord) {
            // Validate GPS position before check-out
            if (currentLocation && gpsValidation && !gpsValidation.isValid) {
              toast({
                title: "Lokasi tidak valid",
                description: getLokasiTidakValidDescription(gpsValidation),
                variant: "destructive",
              });
              return;
            }
            
            setLoadingQuiz(true);
            const response = await attendanceApi.checkOut({
              latitude: currentLocation?.latitude || -6.8925,
              longitude: currentLocation?.longitude || 107.6097,
              accuracy: currentLocation?.accuracy || 10,
            });
            setLoadingQuiz(false);
            if (response.data) {
              setTodayAttendance(prev => ({
                ...prev,
                data: response.data
              }));
            }
            setCheckInOutResult(response);
            setSubmitted(true);
          }
          return;
        } catch (error) {
          console.error('Failed to get quiz:', error);
          toast({
            title: "Gagal",
            description: "Tidak dapat mengambil data kuis",
          });
        }
      }
      setShowQuizModal(true);
      return;
    }
    
    // Check-in flow: direct submission
    // First validate GPS position
    if (currentLocation && gpsValidation && !gpsValidation.isValid) {
      toast({
        title: "Lokasi tidak valid",
        description: getLokasiTidakValidDescription(gpsValidation),
        variant: "destructive",
      });
      return;
    }
    
    try {
      setIsSubmitting(true);
      const response = await attendanceApi.checkIn({
        latitude: currentLocation?.latitude || -6.8925,
        longitude: currentLocation?.longitude || 107.6097,
        accuracy: currentLocation?.accuracy || 10,
      });
      setCheckInOutResult(response);
      
      // Update today's attendance
      if (response.data) {
        setTodayAttendance(prev => ({
          ...prev,
          data: response.data
        }));
      }
      
      setSubmitted(true);
    } catch (error: any) {
      console.error('Check-in error:', error);
      toast({
        title: "Gagal Absensi Masuk",
        description: error.message || 'Terjadi kesalahan saat melakukan absensi masuk',
      });
      return;
    } finally {
      setIsSubmitting(false);
    }
    
    setShowResultModal(true);
  };

  const submitQuiz = async () => {
    if (!quiz) return;

    // Validate GPS position before check-out
    if (currentLocation && gpsValidation && !gpsValidation.isValid) {
      toast({
        title: "Lokasi tidak valid",
        description: getLokasiTidakValidDescription(gpsValidation),
        variant: "destructive",
      });
      return;
    }

    try {
      setIsSubmitting(true);
      // Call appropriate API based on overtime check-out flag
      const response = isOvertimeCheckOut
        ? await attendanceApi.checkOutLembur({
            latitude: currentLocation?.latitude || -6.8925,
            longitude: currentLocation?.longitude || 107.6097,
            accuracy: currentLocation?.accuracy || 10,
            quizId: quiz.id,
            quizAnswer: quizAnswer as 'A' | 'B' | 'C' | 'D',
          })
        : await attendanceApi.checkOut({
            latitude: currentLocation?.latitude || -6.8925,
            longitude: currentLocation?.longitude || 107.6097,
            accuracy: currentLocation?.accuracy || 10,
            quizId: quiz.id,
            quizAnswer: quizAnswer as 'A' | 'B' | 'C' | 'D',
          });
      
      if (quiz && quizAnswer) {
        const options = [
          { key: "A", label: quiz.opsiA },
          { key: "B", label: quiz.opsiB },
          { key: "C", label: quiz.opsiC },
          { key: "D", label: quiz.opsiD },
        ];
        const chosen = options.find((o) => o.key === quizAnswer)!;
        const isCorrect = response.data?.quizSubmission?.isBenar ?? false;
        const correctOption = isCorrect ? chosen : null;

        setQuizResult({
          correct: isCorrect,
          chosenLabel: chosen.label,
          correctLabel: isCorrect ? chosen.label : "",
          pembahasan: response.data?.quiz?.pembahasan || "",
        });
      }
      
      // Update today's attendance from response
      if (response.data?.attendance) {
        setTodayAttendance(prev => ({
          ...prev,
          data: response.data.attendance
        }));
      }
      
      setCheckInOutResult(response);
    } catch (error: any) {
      console.error('Quiz submission error:', error);
      toast({
        title: "Gagal Absensi Pulang",
        description: error.message || 'Terjadi kesalahan saat melakukan absensi pulang',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const finalizeSubmit = async () => {
    setIsOvertimeCheckOut(false);
    setQuizAnswer(null);
    setShowQuizModal(false);
    setQuizResult(null);
    setSubmitted(true);
    setShowResultModal(true);
  };

  const currentTime = getCurrentTimeInJakarta();

  return (
    <div className="space-y-6">
      {/* Submit result modal */}
      {showResultModal && (
        <Modal onClose={() => {
          setShowResultModal(false);
          setSubmitted(false);
          setCatatan("");
        }}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100">
              <CheckCircle2 className="h-9 w-9 text-emerald-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              Absensi Berhasil!
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Absensi {meta.label.toLowerCase()} Anda telah tercatat pada pukul{" "}
              <span className="font-bold text-emerald-700">{currentTime} WIB</span>.
            </p>
            <button
              onClick={() => {
                setShowResultModal(false);
                setSubmitted(false);
                setCatatan("");
              }}
              className="mt-5 w-full rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-2.5 text-sm font-bold text-white shadow-glow"
            >
              Selesai
            </button>
          </div>
        </Modal>
      )}

      {/* Quiz modal for absen pulang */}
      {showQuizModal && quiz && !quizResult && (
        <Modal onClose={() => setShowQuizModal(false)}>
          <div>
            <div className="mb-4 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-600">
                <PartyPopper className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Kuis Sejarah Islam
                </h3>
                <p className="text-xs text-slate-500">
                  Jawab sebelum absensi pulang disimpan.
                </p>
              </div>
            </div>
            <p className="mb-4 rounded-xl bg-slate-50 p-3 text-sm font-semibold text-slate-800">
              {quiz.pertanyaan}
            </p>
            <div className="grid grid-cols-1 gap-2">
              {[
                { key: "A", label: quiz.opsiA },
                { key: "B", label: quiz.opsiB },
                { key: "C", label: quiz.opsiC },
                { key: "D", label: quiz.opsiD },
              ].map((o) => (
                <button
                  key={o.key}
                  onClick={() => setQuizAnswer(o.key)}
                  className={cn(
                    "flex items-center gap-3 rounded-xl border px-4 py-2.5 text-left text-sm font-semibold transition-colors",
                    quizAnswer === o.key
                      ? "border-emerald-500 bg-emerald-50 text-emerald-900"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold",
                      quizAnswer === o.key
                        ? "bg-emerald-500 text-white"
                        : "bg-slate-100 text-slate-600",
                    )}
                  >
                    {o.key}
                  </span>
                  {o.label}
                </button>
              ))}
            </div>
            <button
              disabled={isSubmitting || !quizAnswer}
              onClick={submitQuiz}
              className={cn(
                "mt-4 w-full rounded-xl px-4 py-2.5 text-sm font-bold transition-colors",
                quizAnswer && !isSubmitting
                  ? "bg-emerald-600 text-white hover:bg-emerald-700"
                  : "cursor-not-allowed bg-slate-200 text-slate-400",
              )}
            >
              {isSubmitting ? "Mengirim..." : "Kirim Jawaban"}
            </button>
          </div>
        </Modal>
      )}

      {/* Quiz result modal */}
      {showQuizModal && quiz && quizResult && (
        <Modal onClose={finalizeSubmit}>
          <div className="text-center">
            <div
              className={cn(
                "mx-auto flex h-16 w-16 items-center justify-center rounded-full",
                quizResult.correct ? "bg-emerald-100" : "bg-amber-100",
              )}
            >
              {quizResult.correct ? (
                <CheckCircle2 className="h-9 w-9 text-emerald-600" />
              ) : (
                <Info className="h-9 w-9 text-amber-600" />
              )}
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              {quizResult.correct ? "Jawaban Benar!" : "Jawaban Kurang Tepat"}
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              {quizResult.correct
                ? "Kerja bagus! Terus tingkatkan wawasan."
                : "Tidak apa-apa, yang penting Anda tetap belajar."}
            </p>
            {!quizResult.correct && quizResult.correctLabel && (
              <div className="mt-3 rounded-xl bg-emerald-50 p-3 text-left text-xs">
                <p className="font-bold text-emerald-800">
                  Jawaban benar: {quizResult.correctLabel}
                </p>
              </div>
            )}
            {quizResult.pembahasan && (
              <div className="mt-3 rounded-xl bg-slate-50 p-3 text-left text-xs text-slate-600">
                <p className="font-bold text-slate-700">Pembahasan:</p>
                <p className="mt-1">{quizResult.pembahasan}</p>
              </div>
            )}
            <button
              onClick={finalizeSubmit}
              className="mt-5 w-full rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-2.5 text-sm font-bold text-white shadow-glow"
            >
              Lanjut Simpan Absensi
            </button>
          </div>
        </Modal>
      )}

      {/* Time restriction modal */}
      {showTimeRestrictionModal && (
        <Modal onClose={() => setShowTimeRestrictionModal(false)}>
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-amber-100">
              <AlertTriangle className="h-9 w-9 text-amber-600" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-slate-900">
              {timeRestrictionTitle}
            </h3>
            <p className="mt-2 text-sm text-slate-500 whitespace-pre-line">
              {timeRestrictionMessage}
            </p>
            <button
              onClick={() => setShowTimeRestrictionModal(false)}
              className="mt-5 w-full rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 px-4 py-2.5 text-sm font-bold text-white shadow-glow"
            >
              Baik, Mengerti
            </button>
          </div>
        </Modal>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Data Karyawan card */}
        <Card>
          <CardHeader title="Data Karyawan" icon={User} iconColor="blue" />
          <CardBody className="space-y-5">
            <div className="rounded-xl bg-slate-50 p-4">
              <InfoRow label="Nama" value={user.name} icon={User} />
              <div className="border-t border-slate-200" />
              {user.jabatan && <InfoRow label="Jabatan" value={getJabatanLabel(user.jabatan)} icon={Briefcase} />}
              {user.nip && <><div className="border-t border-slate-200" /><InfoRow label="NIP" value={user.nip} icon={User} /></>}
            </div>

            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Clock className="h-4 w-4 text-blue-600" />
              Informasi Absensi
            </div>
            <div className="rounded-xl bg-slate-50 p-4">
              <InfoRow
                label="Jenis Absensi"
                value={
                  <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                    {meta.label}
                  </span>
                }
                icon={Clock}
              />
              <div className="border-t border-slate-200" />
              <InfoRow
                label="Tanggal"
                value={formatDateTime()}
                icon={CalendarCheck}
              />
              <div className="border-t border-slate-200" />
              {waktuAktif && (
                <InfoRow
                  label={waktuJenis.label}
                  value={
                    <span className="font-extrabold text-emerald-700">
                      {formatTime(waktuAktif)} WIB
                    </span>
                  }
                  icon={Clock}
                />
              )}
              <div className="border-t border-slate-200" />
              <InfoRow
                label="Waktu Sekarang"
                value={
                  <span className="font-extrabold text-emerald-700">
                    {currentTime} WIB
                  </span>
                }
                icon={Clock}
              />
            </div>
          </CardBody>
        </Card>

        {/* GPS Location card */}
        <Card>
          <CardHeader
            title="Lokasi Absensi (GPS)"
            icon={MapPin}
            iconColor="green"
          />
          <CardBody className="space-y-4">
            <button
              type="button"
              onClick={handleDeteksiLokasi}
              disabled={detectStatus === "loading"}
              className={cn(
                "inline-flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold transition-colors",
                detectStatus === "loading"
                  ? "cursor-wait border-blue-200 bg-blue-50 text-blue-500"
                  : "border-blue-200 bg-white text-blue-700 hover:bg-blue-50",
              )}
            >
              {detectStatus === "loading" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <LocateFixed className="h-4 w-4" />
              )}
              {detectStatus === "loading"
                ? "Mendeteksi Lokasi..."
                : "Deteksi Lokasi"}
            </button>
            <LeafletMap
              latitude={currentLocation?.latitude ?? (detectInfo ? parseFloat(detectInfo.lat) : -6.8925)}
              longitude={currentLocation?.longitude ?? (detectInfo ? parseFloat(detectInfo.lng) : 107.6097)}
              locations={activeGpsLocations}
              readonly
            />
            {detectStatus === "success" && currentLocation && (
              <div className="flex items-start gap-3 rounded-xl bg-blue-50 p-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white">
                  <MapPin className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-blue-900">
                    Lokasi terkini terdeteksi
                  </p>
                  <p className="mt-0.5 text-xs text-blue-700">
                    {currentLocation.latitude.toFixed(6)}, {currentLocation.longitude.toFixed(6)} &middot; Akurasi:
                    &plusmn;{(currentLocation.accuracy || 5)} m
                  </p>
                </div>
              </div>
            )}
            {detectStatus === "success" && !currentLocation && detectInfo && (
              <div className="flex items-start gap-3 rounded-xl bg-blue-50 p-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white">
                  <MapPin className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-blue-900">
                    Lokasi terkini terdeteksi
                  </p>
                  <p className="mt-0.5 text-xs text-blue-700">
                    {detectInfo.lat}, {detectInfo.lng} &middot; Akurasi:
                    &plusmn;
                    {detectInfo.akurasi} m &middot; {detectInfo.waktu} WIB
                  </p>
                </div>
              </div>
            )}
            {detectStatus === "success" && gpsValidation && (
            <div className={`flex items-start gap-3 rounded-xl p-3 ${gpsValidation.isValid ? 'bg-emerald-50' : 'bg-amber-50'}`}>
              <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${gpsValidation.isValid ? 'bg-emerald-600 text-white' : 'bg-amber-600 text-white'}`}>
                {gpsValidation.isValid ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
              </div>
              <div>
                <p className={`text-sm font-bold ${gpsValidation.isValid ? 'text-emerald-900' : 'text-amber-900'}`}>
                  {gpsValidation.isValid ? 'Anda berada di dalam area absensi' : 'Anda berada di luar area absensi'}
                </p>
                {gpsValidation.isValid ? (
                  <p className="text-xs text-emerald-700">
                    {gpsValidation.location.nama || "Lokasi absensi aktif"} &middot; Jarak: {gpsValidation.distance.toFixed(0)} meter &middot; Radius: {gpsValidation.radius} meter
                  </p>
                ) : (
                  <>
                    {gpsValidation.radius > 0 ? (
                      <p className="text-xs text-amber-700">
                        Lokasi terdekat: {gpsValidation.location.nama || "tidak diketahui"} &middot; Jarak dari lokasi: {gpsValidation.distance.toFixed(0)} meter &middot; Radius yang diizinkan: {gpsValidation.radius} meter
                      </p>
                    ) : (
                      <p className="text-xs text-amber-700">
                        Validasi lokasi tidak tersedia &middot; Pastikan GPS aktif lalu deteksi ulang
                      </p>
                    )}
                    {typeof currentLocation?.accuracy === "number" && currentLocation.accuracy > 50 && (
                      <p className="mt-1 text-xs text-amber-700">
                        Akurasi GPS saat ini rendah (&plusmn;{Math.round(currentLocation.accuracy)} m).
                        Pastikan di area dengan sinyal lebih baik lalu deteksi ulang — radius tidak
                        diperbesar otomatis.
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
          </CardBody>
        </Card>
      </div>

      {/* Catatan + submit */}
      <Card>
        <CardHeader
          title="Catatan (Opsional)"
          icon={FileText}
          iconColor="blue"
        />
        <CardBody>
          <form onSubmit={handleSubmit} className="space-y-3">
            <Field label="Catatan Absensi">
              <TextArea
                placeholder="Tambahkan catatan jika diperlukan..."
                rows={3}
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
              />
            </Field>
            <div className="flex justify-end">
              <span className="text-xs text-slate-400">{catatan.length} / 200</span>
            </div>
            <PrimaryButton icon={CheckCircle2} type="submit">
              {meta.ctaLabel}
            </PrimaryButton>
          </form>
        </CardBody>
      </Card>
    </div>
  );
}

export function Modal({
  children,
  onClose,
}: {
  children: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-card">
        <button
          onClick={onClose}
          className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
        >
          <X className="h-4 w-4" />
        </button>
        {children}
      </div>
    </div>
  );
}
