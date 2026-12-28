import { getDb } from '@/lib/db';
import {
  CheckInInput,
  CheckOutInput,
  AttendanceHistoryQuery
} from '@/validations/attendance.validation';
import { validatePositionAgainstAnyLocation } from '@/services/gps.service';
import { isHoliday } from '@/services/holiday.service';
import { getWorkScheduleByEmployeeId, isWeekend, isNonWorkingDay } from '@/services/schedule.service';
import { isRoutineHoliday } from '@/services/routine-holiday.service';
import { isPesertaPerintahPerjalananAktif } from '@/services/perintah-perjalanan-dinas.service';
import {
  getCurrentTimeInJakarta,
  isTimeAfterOrEqualInJakarta,
  isTimeBeforeInJakarta,
  isTimeAfterInJakarta,
  getCurrentJakartaDateTime,
  getTodayStartInJakarta,
  getTomorrowEndInJakarta,
  getJakartaDayBounds,
  attendanceDateToJakartaString,
} from '@/lib/utils';

export type AttendanceStatus = 'hadir' | 'terlambat' | 'izin' | 'sakit' | 'cuti' | 'tidak-hadir' | 'lembur' | 'libur' | 'libur-rutin' | 'perjalanan-dinas';

/**
 * Get today's attendance for an employee
 * Uses Jakarta timezone to determine "today"
 */
export async function getTodayAttendance(employeeId: string) {
  const db = getDb();
  // Get today's start in Jakarta timezone (as UTC Date)
  const today = getTodayStartInJakarta();
  const tomorrow = getTomorrowEndInJakarta();

  return await db.attendances.findFirst({
    where: {
      employeeId,
      tanggal: {
        gte: today,
        lt: tomorrow,
      },
    },
    include: {
      gps_locations: true,
    },
  });
}

/**
 * Process check-in attendance
 * - Can check-in anytime before or at 08:00 WIB: status HADIR
 * - Can check-in after 08:00 WIB: status TERLAMBAT
 * - Check-in time validation uses Asia/Jakarta timezone
 */
export async function processCheckIn(
  employeeId: string,
  input: CheckInInput
) {
  const db = getDb();
  // Get today's date in Jakarta timezone
  const today = getTodayStartInJakarta();
  const tomorrow = getTomorrowEndInJakarta();

  // Check if already checked out today (no more check-ins allowed after check-out)
  const existingAttendance = await db.attendances.findFirst({
    where: {
      employeeId,
      tanggal: {
        gte: today,
        lt: tomorrow,
      },
      jamPulang: { not: null },
    },
  });

  if (existingAttendance) {
    throw new Error('Anda sudah melakukan check-out hari ini. Tidak bisa absen lagi.');
  }

  // Check if today is a non-working day (holiday or routine holiday)
  const isNonWorking = await isNonWorkingDay(today);
  if (isNonWorking) {
    // First check if it's a specific (national/special) holiday
    const specificHoliday = await isHoliday(today);
    if (specificHoliday.isHoliday) {
      throw new Error('Hari libur. Tidak bisa absen');
    }
    // Otherwise it's a routine holiday (configured non-working day)
    throw new Error('Hari libur rutin. Tidak bisa absen');
  }

  // Guard: Check if employee is on an approved business trip
  const activeTravel = await db.perjalanan_dinas_requests.findFirst({
    where: {
      employeeId,
      status: 'disetujui',
      tanggalMulai: { lte: today },
      tanggalSelesai: { gte: today },
      deletedAt: null,
    },
  });

  if (activeTravel) {
    throw new Error('Anda sedang dalam perjalanan dinas. Tidak perlu melakukan absensi.');
  }

  // Guard: peserta perintah perjalanan dinas aktif (SPPD) — bebas absen
  const sppdCheck = await isPesertaPerintahPerjalananAktif(employeeId, today);
  if (sppdCheck.terlibat) {
    throw new Error('Anda sedang dalam perjalanan dinas. Tidak perlu melakukan absensi.');
  }

  // Validate GPS position - get first active location and validate
  const gpsValidation = await validatePositionAgainstAnyLocation({
    latitude: input.latitude,
    longitude: input.longitude,
    accuracy: input.accuracy,
  });

  if (!gpsValidation) {
    throw new Error('Tidak ada lokasi GPS aktif yang tersedia');
  }

  if (!gpsValidation.isValid) {
    throw new Error('Lokasi Anda tidak valid. Anda berada di luar radius yang diizinkan');
  }

  // Get work schedule (default 08:00-17:00 or ustadz 11:00-20:00)
  const schedule = await getWorkScheduleByEmployeeId(employeeId);
  const jamMasuk = schedule?.jamMasuk || '08:00';

  // Get current server time in Jakarta timezone
  const currentTime = getCurrentTimeInJakarta(); // HH:MM:SS in Jakarta

  // Parse the scheduled jamMasuk time
  const [scheduledHour, scheduledMinute] = jamMasuk.split(':').map(Number);
  
  // Determine status based on Jakarta time
  // HADIR: check-in at or before scheduled time
  // TERLAMBAT: check-in after scheduled time
  let status: 'hadir' | 'terlambat' = 'hadir';

  // Check if late (using Jakarta time comparison)
  if (isTimeAfterInJakarta(scheduledHour, scheduledMinute)) {
    status = 'terlambat';
  }

  // Get current Jakarta datetime for storage
  const jakartaDateTime = getCurrentJakartaDateTime();

  // Find existing attendance record
  const attendance = await db.attendances.findFirst({
    where: {
      employeeId,
      tanggal: {
        gte: today,
        lt: tomorrow,
      },
    },
  });

  if (attendance) {
    // Opsi A: If attendance has exemption status (izin/sakit/cuti) but no jamMasuk and not admin-corrected,
    // check if the linked leave request was cancelled (dibatalkan) on or before this attendance date.
    // If cancelled, allow check-in (attendance obligation returns).
    if (
      !attendance.dikoreksi &&
      !attendance.jamMasuk &&
      (attendance.status === 'izin' || attendance.status === 'sakit' || attendance.status === 'cuti')
    ) {
      // Find linked leave request for this date
      const jakartaDateStr = attendanceDateToJakartaString(attendance.tanggal);
      const [year, month, day] = jakartaDateStr.split('-').map(Number);
      const dayStart = new Date(Date.UTC(year, month - 1, day - 1, 17, 0, 0, 0));
      const dayEndExclusive = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

      const leaveRequest = await db.leave_requests.findFirst({
        where: {
          employeeId,
          status: 'dibatalkan',
          deletedAt: null,
          tanggalMulai: { lt: dayEndExclusive },
          tanggalSelesai: { gte: dayStart },
          dibatalkanPada: { not: null, lte: dayEndExclusive },
        },
      });

      if (leaveRequest) {
        // Leave was cancelled on or before this date - allow check-in
        // Attendance obligation returns, fall through to normal check-in logic
      } else {
        // Leave is still approved - block check-in
        throw new Error(`Anda memiliki pengajuan ${attendance.status} yang disetujui untuk hari ini. Tidak perlu melakukan absensi.`);
      }
    }

    // Baris yang sudah dikoreksi admin tidak boleh ditimpa oleh
    // check-in ulang (jam/status koreksi harus tetap terjaga).
    if (attendance.dikoreksi) {
      throw new Error('Absensi hari ini telah dikoreksi admin. Jika ada ketidakcocokan, silakan hubungi admin.');
    }
    if (attendance.jamMasuk) {
      throw new Error('Anda sudah melakukan check-in hari ini');
    }
    if (attendance.jamPulang) {
      throw new Error('Anda sudah melakukan check-out hari ini. Tidak bisa absen lagi.');
    }
    // This is a record without jamMasuk (shouldn't happen) - allow update
  }

  // Create new attendance record or update existing
  let newAttendance;
  
  if (!attendance) {
    // Create new attendance record
    newAttendance = await db.attendances.create({
      data: {
        employeeId,
        tanggal: today,
        jamMasuk: jakartaDateTime,
        latMasuk: input.latitude,
        longMasuk: input.longitude,
        gpsLocationId: gpsValidation.location?.id,
        status,
        keterangan: status === 'terlambat' ? 'Terlambat' : undefined,
      },
    });
  } else {
    // Update existing record without jamMasuk
    newAttendance = await db.attendances.update({
      where: { id: attendance.id },
      data: {
        jamMasuk: jakartaDateTime,
        latMasuk: input.latitude,
        longMasuk: input.longitude,
        status,
        gpsLocationId: gpsValidation.location?.id,
      },
    });
  }

  return {
    success: true,
    attendance: newAttendance,
    message: status === 'hadir' 
      ? 'Check-in berhasil' 
      : `Check-in berhasil. Status: Terlambat (${currentTime} > ${jamMasuk})`,
    status,
  };
}

/**
 * Process check-out attendance (after check-in, before lembur check-out)
 * - Can only check-out after 17:00 WIB server time
 * - Uses Asia/Jakarta timezone for time validation
 */
export async function processCheckOut(
  employeeId: string,
  input: CheckOutInput
) {
  const db = getDb();
  // Get today's date in Jakarta timezone
  const today = getTodayStartInJakarta();
  const tomorrow = getTomorrowEndInJakarta();

  // Check if already checked out today
  const checkInRecord = await db.attendances.findFirst({
    where: {
      employeeId,
      tanggal: {
        gte: today,
        lt: tomorrow,
      },
      jamMasuk: { not: null },
    },
  });

  if (!checkInRecord) {
    throw new Error('Anda belum melakukan check-in. Silakan check-in terlebih dahulu');
  }

  // Check if already checked out (jamPulang terisi juga saat koreksi admin
  // sudah menuliskan jam pulang).
  if (checkInRecord.jamPulang) {
    if (checkInRecord.dikoreksi) {
      throw new Error('Jam pulang hari ini telah dikoreksi admin. Check-out manual tidak dapat mengubahnya. Hubungi admin bila ada ketidakcocokan.');
    }
    throw new Error('Anda sudah melakukan check-out hari ini');
  }

  // Validate that current server time is 17:00 WIB or later
  if (!isTimeAfterOrEqualInJakarta(17, 0)) {
    const currentTime = getCurrentTimeInJakarta();
    throw new Error(`Check-out hanya dapat dilakukan setelah pukul 17.00 WIB. Waktu saat ini: ${currentTime}`);
  }

  // Guard: Check if employee is on an approved business trip
  const activeTravel = await db.perjalanan_dinas_requests.findFirst({
    where: {
      employeeId,
      status: 'disetujui',
      tanggalMulai: { lte: today },
      tanggalSelesai: { gte: today },
      deletedAt: null,
    },
  });

  if (activeTravel) {
    throw new Error('Anda sedang dalam perjalanan dinas. Tidak perlu melakukan absensi.');
  }

  // Guard: peserta perintah perjalanan dinas aktif (SPPD) — bebas absen
  const sppdCheck = await isPesertaPerintahPerjalananAktif(employeeId, today);
  if (sppdCheck.terlibat) {
    throw new Error('Anda sedang dalam perjalanan dinas. Tidak perlu melakukan absensi.');
  }

  // Validate GPS position
  const gpsValidation = await validatePositionAgainstAnyLocation({
    latitude: input.latitude,
    longitude: input.longitude,
    accuracy: input.accuracy,
  });

  if (!gpsValidation) {
    throw new Error('Tidak ada lokasi GPS aktif yang tersedia');
  }

  if (!gpsValidation.isValid) {
    throw new Error('Lokasi Anda tidak valid. Anda berada di luar radius yang diizinkan');
  }

  // Fetch a random active quiz (without answer key) for the employee to answer
  let quiz: any = null;
  const existingQuiz = input.quizId
    ? await db.quizzes.findUnique({ where: { id: input.quizId } })
    : null;

  if (existingQuiz && existingQuiz.status === 'aktif' && !existingQuiz.deletedAt) {
    quiz = await db.quizzes.findUnique({
      where: { id: input.quizId },
      select: {
        id: true,
        pertanyaan: true,
        opsiA: true,
        opsiB: true,
        opsiC: true,
        opsiD: true,
        status: true,
        pembahasan: true,
      },
    });
  } else {
    quiz = await db.$queryRaw`SELECT id, pertanyaan, "opsiA", "opsiB", "opsiC", "opsiD", status, pembahasan FROM quizzes WHERE status = 'aktif' AND "deletedAt" IS NULL ORDER BY RANDOM() LIMIT 1`;
    quiz = quiz[0] ?? null;
  }

  // Submit quiz if answer provided
  let quizSubmission: any = null;
  if (input.quizAnswer && checkInRecord.id && quiz) {
    const quizWithKey = await db.quizzes.findUnique({
      where: { id: quiz.id },
    });

    if (quizWithKey) {
      quizSubmission = await db.quiz_submissions.create({
        data: {
          quizId: quiz.id,
          employeeId,
          attendanceId: checkInRecord.id,
          jawaban: input.quizAnswer,
          isBenar: input.quizAnswer === quizWithKey.kunci,
        },
      });
    }
  }

  // Get current Jakarta datetime for storage
  const jakartaDateTime = getCurrentJakartaDateTime();

  // Update attendance with check-out
  const updatedAttendance = await db.attendances.update({
    where: { id: checkInRecord.id },
    data: {
      jamPulang: jakartaDateTime,
      latPulang: input.latitude,
      longPulang: input.longitude,
      gpsLocationId: gpsValidation.location?.id,
    },
  });

  // Fetch the updated attendance with relations
  const fullAttendance = await db.attendances.findUnique({
    where: { id: checkInRecord.id },
    include: {
      gps_locations: true,
      quiz_submissions: true,
    },
  });

  return {
    success: true,
    attendance: fullAttendance,
    quizSubmission,
    quiz,
    message: 'Check-out berhasil',
  };
}

/**
 * Process check-out lembur (overtime check-out)
 * - The ONLY overtime attendance action (no separate lembur check-in)
 * - Can only check-out after 17:00 WIB
 * - Check-out after 20:00 WIB is still accepted, but recorded as 20:00 WIB maximum
 * - REQUIRES a valid same-day regular attendance record: the record must exist,
 *   have a non-null jamMasuk (regular check-in was performed), and its base
 *   status must be 'hadir' or 'terlambat'. Lembur never creates a new
 *   Attendance record and never changes the record's base status.
 * - Uses Asia/Jakarta timezone for time validation
 */
export async function processCheckOutLembur(
  employeeId: string,
  input: CheckOutInput
) {
  const db = getDb();
  // Get today's date in Jakarta timezone
  const today = getTodayStartInJakarta();
  const tomorrow = getTomorrowEndInJakarta();

  // Validate current time is after 17:00 WIB
  if (!isTimeAfterOrEqualInJakarta(17, 0)) {
    const currentTime = getCurrentTimeInJakarta();
    throw new Error(`Absen pulang lembur hanya dapat dilakukan mulai pukul 17.00 WIB. Waktu saat ini: ${currentTime}`);
  }

  const attendance = await db.attendances.findFirst({
    where: {
      employeeId,
      tanggal: {
        gte: today,
        lt: tomorrow,
      },
    },
  });

  // Guard: Check if employee is on an approved business trip
  const activeTravel = await db.perjalanan_dinas_requests.findFirst({
    where: {
      employeeId,
      status: 'disetujui',
      tanggalMulai: { lte: today },
      tanggalSelesai: { gte: today },
      deletedAt: null,
    },
  });

  if (activeTravel) {
    throw new Error('Anda sedang dalam perjalanan dinas. Tidak perlu melakukan absensi.');
  }

  // Guard: peserta perintah perjalanan dinas aktif (SPPD) — bebas absen
  const sppdCheck = await isPesertaPerintahPerjalananAktif(employeeId, today);
  if (sppdCheck.terlibat) {
    throw new Error('Anda sedang dalam perjalanan dinas. Tidak perlu melakukan absensi.');
  }

  // Fast-path duplicate check (a quick rejection for the common case; the
  // authoritative, atomic duplicate guard lives inside the transaction below)
  if (attendance?.jamPulangLembur) {
    throw new Error('Anda sudah melakukan absen pulang lembur hari ini');
  }

  // Business rule: lembur is only allowed on top of a valid same-day regular
  // attendance record — the record must exist, have jamMasuk filled (regular
  // check-in performed), and its base status must be 'hadir' or 'terlambat'.
  // Lembur therefore never creates a new attendance record (no "Hanya Lembur"
  // day), and holidays without a regular check-in are automatically rejected.
  if (
    !attendance ||
    !attendance.jamMasuk ||
    (attendance.status !== 'hadir' && attendance.status !== 'terlambat')
  ) {
    throw new Error(
      'Anda belum melakukan absensi reguler hari ini. Silakan lakukan absensi reguler sebelum melakukan lembur.'
    );
  }

  // Validate GPS position
  const gpsValidation = await validatePositionAgainstAnyLocation({
    latitude: input.latitude,
    longitude: input.longitude,
    accuracy: input.accuracy,
  });

  if (!gpsValidation) {
    throw new Error('Tidak ada lokasi GPS aktif yang tersedia');
  }

  if (!gpsValidation.isValid) {
    throw new Error('Lokasi Anda tidak valid. Anda berada di luar radius yang diizinkan');
  }

  // Always fetch quiz for employee (without kunci)
  let quiz: any = null;
  let quizForVerification: any = null;

  if (input.quizId) {
    quizForVerification = await db.quizzes.findUnique({
      where: { id: input.quizId },
    });
    if (quizForVerification) {
      quiz = await db.quizzes.findUnique({
        where: { id: input.quizId },
        select: {
          id: true,
          pertanyaan: true,
          opsiA: true,
          opsiB: true,
          opsiC: true,
          opsiD: true,
          status: true,
          pembahasan: true,
        },
      });
    }
  }

  if (!quiz) {
    const randomQuizRow: unknown[] = await db.$queryRaw`SELECT id, pertanyaan, "opsiA", "opsiB", "opsiC", "opsiD", status, pembahasan, kunci FROM quizzes WHERE status = 'aktif' AND "deletedAt" IS NULL ORDER BY RANDOM() LIMIT 1`;
    quizForVerification = randomQuizRow[0] ?? null;
    if (quizForVerification) {
      quiz = await db.quizzes.findUnique({
        where: { id: quizForVerification.id },
        select: {
          id: true,
          pertanyaan: true,
          opsiA: true,
          opsiB: true,
          opsiC: true,
          opsiD: true,
          status: true,
          pembahasan: true,
        },
      });
    }
  }

  // Determine the time to store:
  // - At or before 20:00 WIB: use actual time
  // - After 20:00 WIB: still accepted, but clamp to 20:00 WIB
  const now = new Date();
  // 20:00 WIB = 13:00 UTC (the stored jam* values are real UTC instants;
  // 13:00 UTC is the moment of 20:00 WIB on the same UTC day as `now`).
  const clampTime = new Date(now);
  clampTime.setUTCHours(13, 0, 0, 0); // 13:00 UTC = 20:00 WIB
  const isClamped = now.getTime() > clampTime.getTime();
  const jamPulangLembur = isClamped ? clampTime : now;

  // Atomic duplicate guard + quiz persistence (F-01, F-03).
  // Everything that writes for this check-out happens inside one interactive
  // transaction so a failure after the attendance write rolls back BOTH
  // writes (the quiz can never be lost while the attendance was saved), and
  // two concurrent requests can never both succeed:
  //   - update path: conditional updateMany re-evaluates its WHERE clause
  //     after lock acquisition, so a concurrent winner makes count === 0.
  //
  // The update is the ONLY write path: lembur requires a valid same-day
  // regular attendance record (enforced above), so no create-branch exists.
  // The WHERE clause additionally re-checks jamMasuk != null so a
  // concurrent change that strips the regular check-in still makes the loser
  // fail instead of writing lembur onto a record with no regular attendance.
  const { updatedAttendance, quizSubmission } = await db.$transaction(
    async (tx) => {
      let updatedAttendance: { id: string };
      // F-04: only write the lembur-relevant field. The regular
      // jamMasuk/jamPulang/latPulang/longPulang/keterangan and the
      // hadir/terlambat status of the existing record are preserved —
      // lembur never flips the base status to 'lembur'.
      const upd = await tx.attendances.updateMany({
        where: {
          id: attendance.id,
          jamPulangLembur: null,
          jamMasuk: { not: null },
        },
        data: { jamPulangLembur },
      });
      if (upd.count === 0) {
        throw new Error(
          'Anda sudah melakukan absen pulang lembur hari ini'
        );
      }
      updatedAttendance = { id: attendance.id };

      // Quiz submission lives in the SAME transaction as the attendance
      // write (F-03). A wrong answer is simply recorded as isBenar: false —
      // it never throws, so it can never block the check-out.
      let quizSubmission: any = null;
      if (input.quizAnswer && updatedAttendance.id && quizForVerification) {
        quizSubmission = await tx.quiz_submissions.create({
          data: {
            quizId: quizForVerification.id,
            employeeId,
            attendanceId: updatedAttendance.id,
            jawaban: input.quizAnswer,
            isBenar: input.quizAnswer === quizForVerification.kunci,
          },
        });
      }

      return { updatedAttendance, quizSubmission };
    }
  );

  // Fetch full attendance with relations
  const fullAttendance = await db.attendances.findUnique({
    where: { id: updatedAttendance.id },
    include: {
      gps_locations: true,
      quiz_submissions: true,
    },
  });

  return {
    success: true,
    attendance: fullAttendance,
    quizSubmission,
    quiz,
    message: 'Absen pulang lembur berhasil',
    clampedTime: isClamped,
    storedTime: jamPulangLembur,
  };
}

/**
 * Get attendance history for an employee
 * When no status filter is provided and there are missing days (no attendance record),
 * this synthesizes libur, libur-rutin, and tidak-hadir rows for those missing days,
 * similar to how getAttendanceDetailByEmployee works in report.service.ts.
 */
export async function getAttendanceHistory(
  employeeId: string,
  query: AttendanceHistoryQuery
) {
  const db = getDb();
  const { startDate, endDate, status, page = 1, limit = 10 } = query;

  const where: any = {
    employeeId,
  };

  // attendance.tanggal is stored as 17:00 UTC = 00:00 WIB of the Jakarta day.
  // startDate/endDate are YYYY-MM-DD in Jakarta time, so boundaries must use the
  // same 17:00-UTC convention as getAttendanceSummaryStats / getAllAttendances,
  // otherwise early-Jakarta-day rows (e.g. a terlambat check-in on the 1st)
  // are silently dropped from the riwayat table while still counted in summary.
  if (startDate) {
    const [year, month, day] = startDate.split('-').map(Number);
    where.tanggal = {
      gte: new Date(Date.UTC(year, month - 1, day - 1, 17, 0, 0, 0)),
    };
  }

  if (endDate) {
    const [year, month, day] = endDate.split('-').map(Number);
    if (!where.tanggal) where.tanggal = {};
    // endDate is an INCLUSIVE last day (from the UI filter). The stored value for
    // Jakarta day D is 17:00 UTC of (D - 1 day). To include the whole of day D,
    // the exclusive upper bound must be 17:00 UTC of D itself (start of D+1).
    // Using (day - 1) here makes gte === lt when start === end, dropping the
    // day's real records so the synthesis path fabricates "tidak-hadir".
    where.tanggal.lt = new Date(Date.UTC(year, month - 1, day, 17, 0, 0, 0));
  }

  // When filtering by specific status, just return DB records
  if (status) {
    where.status = status;
    const [attendances, total] = await Promise.all([
      db.attendances.findMany({
        skip: (page - 1) * limit,
        take: limit,
        where,
        orderBy: { tanggal: 'desc' },
        include: { gps_locations: true },
      }),
      db.attendances.count({ where }),
    ]);

    return {
      data: attendances,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    };
  }

  // No status filter: fetch ALL attendance records and synthesize missing days
  const allAttendances = await db.attendances.findMany({
    where,
    orderBy: { tanggal: 'desc' },
    include: { gps_locations: true },
  });

  // Calculate how many days are in the range
  const startDateUTC = where.tanggal?.gte;
  const endDateUTC = where.tanggal?.lt;

  if (!startDate || !endDate) {
    const [attendances, total] = await Promise.all([
      db.attendances.findMany({
        skip: (page - 1) * limit,
        take: limit,
        where,
        orderBy: { tanggal: 'desc' },
        include: { gps_locations: true },
      }),
      db.attendances.count({ where }),
    ]);

    return {
      data: attendances,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    };
  }

  // Parse the date range (these are in YYYY-MM-DD format in Jakarta time)
  const startParts = startDate.split('-').map(Number);
  const endParts = endDate.split('-').map(Number);

  const startYear = startParts[0];
  const startMonth = startParts[1];
  const startDay = startParts[2];
  const endYear = endParts[0];
  const endMonth = endParts[1];
  const endDay = endParts[2];

  // Get routine holiday days from DB
  const routineHolidayDays = await getRoutineHolidayDaysFromDb();

  // Get non-routine holidays in the range.
  // startDateUTC/endDateUTC follow the 17:00-UTC Jakarta-day convention
  // (endDateUTC is the exclusive end = start of the day AFTER endDate).
  const holidays = await db.holidays.findMany({
    where: {
      jenis: { not: 'rutin' },
      tanggalMulai: { lt: endDateUTC },
      tanggalSelesai: { gte: startDateUTC },
      deletedAt: null,
    },
  });

  // Create a map of existing attendances by Jakarta date string
  const attendanceByDate = new Map<string, any>();
  for (const att of allAttendances) {
    const jakartaDateStr = attendanceDateToJakartaString(att.tanggal);
    attendanceByDate.set(jakartaDateStr, att);
  }

  // Build the result by iterating each day
  const hariNames = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agt", "Sep", "Okt", "Nov", "Des"];

  const hasil: any[] = [];
  let id = 1;

  // Iterate day by day. All calendar math is done in UTC so the result is
  // independent of the server's local timezone (Vercel runs UTC).
  const currentDate = new Date(Date.UTC(startYear, startMonth - 1, startDay));
  const endDateCalc = new Date(Date.UTC(endYear, endMonth - 1, endDay));

  while (currentDate.getTime() <= endDateCalc.getTime()) {
    const year = currentDate.getUTCFullYear();
    const month = currentDate.getUTCMonth() + 1;
    const day = currentDate.getUTCDate();

    const jour = new Date(Date.UTC(year, month - 1, day));
    const hariNama = hariNames[jour.getUTCDay()];
    const jakartaDateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

    const existingAttendance = attendanceByDate.get(jakartaDateStr);

    if (existingAttendance) {
      hasil.push({
        id,
        ...existingAttendance,
        keterangan: existingAttendance.keterangan || getKeteranganForAttendance(existingAttendance, jour, hariNama),
      });
    } else {
      // Bounds of this Jakarta day: 00:00 WIB (17:00 UTC of D-1) .. next 00:00 WIB
      const dayStart = new Date(Date.UTC(year, month - 1, day - 1, 17, 0, 0, 0));
      const dayEndExclusive = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
      // Holiday bounds are stored as UTC-midnight instants; test overlap with
      // this Jakarta day (single-day holidays must still match on their day).
      const overlappingHoliday = (h: any) =>
        h.tanggalMulai.getTime() < dayEndExclusive.getTime() &&
        h.tanggalSelesai.getTime() >= dayStart.getTime();

      const isRoutineHariLibur = routineHolidayDays.includes(hariNama);
      const isHolidayToday = holidays.some(overlappingHoliday);

      if (isRoutineHariLibur) {
        hasil.push({
          id,
          tanggal: dayStart, // Jakarta day = 00:00 WIB
          hari: hariNama,
          jamMasuk: null,
          jamPulang: null,
          jamMasukLembur: null,
          jamPulangLembur: null,
          status: 'libur-rutin',
          keterangan: 'Libur Rutin',
          gps_locations: [],
        });
      } else if (isHolidayToday) {
        const holiday = holidays.find(overlappingHoliday);
        hasil.push({
          id,
          tanggal: dayStart,
          hari: hariNama,
          jamMasuk: null,
          jamPulang: null,
          jamMasukLembur: null,
          jamPulangLembur: null,
          status: 'libur',
          keterangan: holiday?.nama ? `Libur (${holiday.nama})` : 'Libur',
          gps_locations: [],
        });
      } else {
        hasil.push({
          id,
          tanggal: dayStart,
          hari: hariNama,
          jamMasuk: null,
          jamPulang: null,
          jamMasukLembur: null,
          jamPulangLembur: null,
          status: 'tidak-hadir',
          keterangan: 'Tidak Hadir',
          gps_locations: [],
        });
      }
    }
    id++;
    currentDate.setUTCDate(currentDate.getUTCDate() + 1);
  }

  // Apply pagination after synthesis
  const total = hasil.length;
  const skip = (page - 1) * limit;
  const paginatedData = hasil.slice(skip, skip + limit);

  return {
    data: paginatedData,
    total,
    page,
    totalPages: Math.ceil(total / limit),
  };
}

/**
 * Get routine holiday days from the database (cached)
 */
async function getRoutineHolidayDaysFromDb(): Promise<string[]> {
  const db = getDb();
  const holidays = await db.holidays.findMany({
    where: {
      jenis: 'rutin',
      deletedAt: null,
    },
  });

  const daySet = new Set<string>();
  for (const h of holidays) {
    try {
      const namaHari = JSON.parse(h.namaHari || '[]');
      namaHari.forEach((d: string) => daySet.add(d));
    } catch {
      // ignore parse errors
    }
  }
  return Array.from(daySet);
}

/**
 * Get keterangan for an existing attendance record based on its status
 */
function getKeteranganForAttendance(att: any, dateObj: Date, hariNama: string): string {
  const status = att.status;
  if (status === 'hadir' || status === 'terlambat') {
    if (att.jamMasuk) {
      const masuk = new Date(att.jamMasuk);
      // Format jam masuk dalam WIB (server Vercel UTC) — geser +7 jam lalu
      // baca komponen UTC agar tidak bergantung zona waktu lokal.
      const wib = isNaN(masuk.getTime()) ? null : new Date(masuk.getTime() + 7 * 60 * 60 * 1000);
      const jamMasuk = wib
        ? String(wib.getUTCHours()).padStart(2, '0') + ':' + String(wib.getUTCMinutes()).padStart(2, '0')
        : '';
      if (status === 'terlambat') {
        return jamMasuk ? `Terlambat ${jamMasuk}` : '';
      }
      return 'Tepat waktu';
    }
    return '';
  }
  if (status === 'izin' || status === 'sakit') {
    return att.keterangan || (status === 'izin' ? 'Izin' : 'Sakit');
  }
  if (status === 'cuti') {
    return att.keterangan || 'Cuti';
  }
  if (status === 'lembur') {
    return att.keterangan || 'Lembur';
  }
  if (status === 'libur' || status === 'libur-rutin') {
    return att.keterangan || '';
  }
  if (status === 'perjalanan-dinas') {
    return att.keterangan || 'Perjalanan Dinas';
  }
  return '';
}

/**
 * Get attendance summary statistics for an employee
 * Returns count of each status type within a date range.
 * "lembur" counts days where jamPulangLembur is set (overtime check-out
 * performed on a regular attendance record), NOT status = 'lembur'.
 */
export async function getAttendanceSummaryStats(
  employeeId: string,
  query: { startDate?: string; endDate?: string }
) {
  const db = getDb();
  const where: any = {
    employeeId,
  };

  // attendance.tanggal is stored as 17:00 UTC = 00:00 WIB of Jakarta day
  // startDate is YYYY-MM-DD (first day of month in Jakarta time)
  // Convert to 17:00 UTC of the previous UTC day = 00:00 WIB of startDate
  if (query.startDate) {
    const [year, month, day] = query.startDate.split('-').map(Number);
    // 00:00 WIB of startDate = 17:00 UTC of (startDate - 1 day)
    where.tanggal = {
      gte: new Date(Date.UTC(year, month - 1, day - 1, 17, 0, 0, 0)),
    };
  }

  // endDate is YYYY-MM-DD (first day of next month in Jakarta time)
  // 00:00 WIB of endDate = 17:00 UTC of (endDate - 1 day)
  // But for lt comparison, we want the 17:00 UTC of endDate month's last day
  if (query.endDate) {
    const [year, month, day] = query.endDate.split('-').map(Number);
    // endDate is start of next month, so we want: 17:00 UTC of (year, month-1, day-1)
    // Which is the end of the target month in Jakarta time
    if (!where.tanggal) where.tanggal = {};
    where.tanggal.lt = new Date(Date.UTC(year, month - 1, day - 1, 17, 0, 0, 0));
  }

  const [total, hadir, terlambat, izin, sakit, cuti, tidakHadir, lembur, libur, liburRutin, perjalananDinas] = await Promise.all([
    db.attendances.count({ where }),
    db.attendances.count({ where: { ...where, status: 'hadir' } }),
    db.attendances.count({ where: { ...where, status: 'terlambat' } }),
    db.attendances.count({ where: { ...where, status: 'izin' } }),
    db.attendances.count({ where: { ...where, status: 'sakit' } }),
    db.attendances.count({ where: { ...where, status: 'cuti' } }),
    db.attendances.count({ where: { ...where, status: 'tidak-hadir' } }),
    db.attendances.count({ where: { ...where, jamPulangLembur: { not: null } } }),
    db.attendances.count({ where: { ...where, status: 'libur' } }),
    db.attendances.count({ where: { ...where, status: 'libur-rutin' } }),
    db.attendances.count({ where: { ...where, status: 'perjalanan-dinas' } }),
  ]);

  return {
    total,
    hadir,
    terlambat,
    izin,
    sakit,
    cuti,
    tidakHadir,
    lembur,
    libur,
    liburRutin,
    perjalananDinas,
  };
}

/**
 * Get attendance by ID
 */
export async function getAttendanceById(id: string) {
  const db = getDb();
  return await db.attendances.findUnique({
    where: { id, deletedAt: null },
    include: {
      employees: {
        select: {
          id: true,
          name: true,
          nip: true,
          jabatan: { select: { kode: true, nama: true } },
        },
      },
      gps_locations: {
        select: {
          id: true,
          nama: true,
          latitude: true,
          longitude: true,
          radius: true,
        },
      },
    },
  });
}

/**
 * Get attendance by employee and date
 * Used by admin when creating corrections without attendanceId
 */
export async function getAttendanceByEmployeeAndDate(
  employeeId: string,
  tanggal: Date
) {
  const db = getDb();
  // attendance.tanggal disimpan sebagai 00:00 WIB hari tsb (17:00 UTC hari
  // D-1). Ambil seluruh rentang hari Jakarta dari `tanggal` agar pencarian
  // tidak bergantung zona waktu lokal server.
  const { dayStart, dayEndExclusive } = getJakartaDayBounds(tanggal);

  return await db.attendances.findFirst({
    where: {
      employeeId,
      deletedAt: null,
      tanggal: {
        gte: dayStart,
        lt: dayEndExclusive,
      },
    },
    include: {
      employees: {
        select: {
          id: true,
          name: true,
          nip: true,
          jabatan: { select: { kode: true, nama: true } },
        },
      },
      gps_locations: {
        select: {
          id: true,
          nama: true,
        },
      },
    },
  });
}

/**
 * Get all attendances (admin only)
 */
export async function getAllAttendances(
  options: {
    startDate?: string;
    endDate?: string;
    status?: AttendanceStatus;
    employeeId?: string;
    page?: number;
    limit?: number;
  }
) {
  const db = getDb();
  const { startDate, endDate, status, employeeId, page = 1, limit = 10 } = options;
  const skip = (page - 1) * limit;

  const where: any = {
    deletedAt: null,
  };

  // attendance.tanggal is stored as 17:00 UTC = 00:00 WIB of Jakarta day
  if (startDate) {
    const [year, month, day] = startDate.split('-').map(Number);
    // 00:00 WIB of startDate = 17:00 UTC of (startDate - 1 day)
    where.tanggal = {
      gte: new Date(Date.UTC(year, month - 1, day - 1, 17, 0, 0, 0)),
    };
  }

  if (endDate) {
    const [year, month, day] = endDate.split('-').map(Number);
    // endDate is an INCLUSIVE last day (from the UI filter). The exclusive upper
    // bound must be 17:00 UTC of endDate itself (start of endDate + 1), NOT of
    // (endDate - 1 day) — that would drop the last day's records, making a
    // same-day filter return an empty range and the UI synthesize "tidak-hadir".
    if (!where.tanggal) where.tanggal = {};
    where.tanggal.lt = new Date(Date.UTC(year, month - 1, day, 17, 0, 0, 0));
  }

  if (status) {
    where.status = status;
  }

  if (employeeId) {
    where.employeeId = employeeId;
  }

  const [attendances, total] = await Promise.all([
    db.attendances.findMany({
      skip,
      take: limit,
      where,
      orderBy: {
        tanggal: 'desc',
      },
      include: {
        employees: {
          select: {
            id: true,
            name: true,
            nip: true,
            jabatan: { select: { kode: true, nama: true } },
            email: true,
          },
        },
        gps_locations: {
          select: {
            id: true,
            nama: true,
          },
        },
      },
    }),
    db.attendances.count({ where }),
  ]);

  return {
    data: attendances,
    total,
    page,
    totalPages: Math.ceil(total / limit),
  };
}
