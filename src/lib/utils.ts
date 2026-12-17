import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

const JAKARTA_TIMEZONE = "Asia/Jakarta";

/**
 * Normalize a schedule time string to HH:mm 24-hour format.
 * Handles both plain 'HH:mm' strings and ISO date-time strings that browsers
 * render as AM/PM inside <input type="time"> controls.
 */
export function normalizeScheduleTime(value: any): string {
  if (!value) return "08:00";
  const str = String(value);
  // Already in HH:mm format — pass through after zero-padding
  if (/^\d{1,2}:\d{2}$/.test(str)) {
    const [h, m] = str.split(":");
    return `${h.padStart(2, "0")}:${m}`;
  }
  // ISO / UTC timestamp – extract Jakarta hours & minutes
  try {
    const d = new Date(str);
    if (isNaN(d.getTime())) return str;
    const hh = d.toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: JAKARTA_TIMEZONE,
    });
    return hh.replace(":", "");
  } catch {
    return str;
  }
}

/**
 * Format a date/time string to WIB (Jakarta) time as HH.MM
 * Uses Intl.DateTimeFormat with explicit Asia/Jakarta timezone for accuracy
 */
export function formatTimeInJakarta(timeString?: string | null): string {
  if (!timeString) return "--:--";
  try {
    const date = new Date(timeString);
    // Validate the date is parseable
    if (isNaN(date.getTime())) return timeString;
    const formatter = new Intl.DateTimeFormat("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: JAKARTA_TIMEZONE,
    });
    return formatter.format(date).replace(":", ".");
  } catch {
    return timeString ?? "--:--";
  }
}

/**
 * Get current time in Asia/Jakarta timezone as HH:MM:SS string
 * Jakarta is UTC+7
 * Uses UTC-based calculation for consistency
 */
export function getCurrentTimeInJakarta(): string {
  const now = new Date();
  
  // Get UTC time components
  const utcHours = now.getUTCHours();
  const utcMinutes = now.getUTCMinutes();
  const utcSeconds = now.getUTCSeconds();
  
  // Jakarta is UTC+7
  // Add 7 hours to UTC, normalize if overflow
  let jakartaHours = utcHours + 7;
  let jakartaMinutes = utcMinutes;
  let jakartaSeconds = utcSeconds;
  
  if (jakartaHours >= 24) {
    jakartaHours -= 24;
  }
  
  return `${String(jakartaHours).padStart(2, '0')}:${String(jakartaMinutes).padStart(2, '0')}:${String(jakartaSeconds).padStart(2, '0')}`;
}

/**
 * Get current time in Jakarta as integer minutes (0-1439)
 * Used for robust time comparisons
 */
export function getCurrentMinutesInJakarta(): number {
  const now = new Date();
  
  const utcHours = now.getUTCHours();
  const utcMinutes = now.getUTCMinutes();
  
  // Jakarta is UTC+7
  let jakartaHours = utcHours + 7;
  
  // Handle day overflow
  if (jakartaHours >= 24) {
    jakartaHours -= 24;
  }
  
  return jakartaHours * 60 + utcMinutes;
}

/**
 * Check if current time in Jakarta is on or after a given hour:minute
 * @param hour Hour (0-23)
 * @param minute Minute (0-59)
 * @returns true if current time >= specified time
 */
export function isTimeAfterOrEqualInJakarta(hour: number, minute: number): boolean {
  const currentMinutes = getCurrentMinutesInJakarta();
  const targetMinutes = hour * 60 + minute;
  return currentMinutes >= targetMinutes;
}

/**
 * Check if current time in Jakarta is before a given hour:minute
 * @param hour Hour (0-23)
 * @param minute Minute (0-59)
 * @returns true if current time < specified time
 */
export function isTimeBeforeInJakarta(hour: number, minute: number): boolean {
  const currentMinutes = getCurrentMinutesInJakarta();
  const targetMinutes = hour * 60 + minute;
  return currentMinutes < targetMinutes;
}

/**
 * Check if current time in Jakarta is strictly greater than a given time
 * @param hour Hour (0-23)
 * @param minute Minute (0-59)
 * @returns true if current time > specified time
 */
export function isTimeAfterInJakarta(hour: number, minute: number): boolean {
  const currentMinutes = getCurrentMinutesInJakarta();
  const targetMinutes = hour * 60 + minute;
  return currentMinutes > targetMinutes;
}

/**
 * Get current datetime in Jakarta timezone as a Date object
 * Returns the current UTC timestamp - when formatted with timeZone: 'Asia/Jakarta',
 * it will correctly display WIB time
 */
export function getCurrentJakartaDateTime(): Date {
  // JavaScript Date objects store UTC internally
  // Simply returning new Date() ensures correct UTC timestamp
  // The client-side formatting with Asia/Jakarta timezone will display correct WIB
  return new Date();
}

/**
 * Get today's start in Jakarta timezone as a UTC Date
 * Jakarta is UTC+7 (no DST). A Jakarta day "D" spans:
 *   - 00:00 WIB of D = 17:00 UTC of (D - 1)
 *   - 23:59 WIB of D = 16:59 UTC of D
 *
 * Correctness across the UTC date rollover:
 * - UTC 00:00–16:59  → WIB 07:00–23:59, Jakarta date == UTC date
 *   → start of that Jakarta day = 17:00 UTC of the PREVIOUS UTC day
 * - UTC 17:00–23:59  → WIB 00:00–06:59, Jakarta date == UTC date + 1
 *   → start of that Jakarta day = 17:00 UTC of the CURRENT UTC day
 *
 * @returns Date representing 00:00 WIB of the current Jakarta day (UTC timestamp)
 */
export function getTodayStartInJakarta(): Date {
  return getJakartaDayStart(new Date());
}

/**
 * Get the start of the Jakarta day containing `date`, as a UTC Date.
 * Jakarta day "D" starts at 17:00 UTC of (D - 1).
 *
 * Works for any instant (not only "now"): shifting +7h and reading the
 * UTC calendar components yields the Jakarta calendar day, regardless of
 * the server's local timezone (Vercel runs UTC).
 *
 * @param date instant to resolve; defaults to now
 * @returns Date representing 00:00 WIB of that Jakarta day (UTC timestamp)
 */
export function getJakartaDayStart(date: Date = new Date()): Date {
  const jakarta = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const year = jakarta.getUTCFullYear();
  const month = jakarta.getUTCMonth();
  const day = jakarta.getUTCDate();

  // 00:00 WIB of that Jakarta day = 17:00 UTC of the previous UTC day
  return new Date(Date.UTC(year, month, day - 1, 17, 0, 0, 0));
}

/**
 * Get the inclusive/exclusive bounds of the Jakarta day containing `date`:
 * dayStart = 00:00 WIB, dayEndExclusive = 00:00 WIB of the next Jakarta day
 * (= dayStart + 24h). Both are UTC Dates, comparable against Prisma timestamps.
 */
export function getJakartaDayBounds(date: Date = new Date()): {
  dayStart: Date;
  dayEndExclusive: Date;
} {
  const dayStart = getJakartaDayStart(date);
  return { dayStart, dayEndExclusive: new Date(dayStart.getTime() + 24 * 60 * 60 * 1000) };
}

/**
 * Get tomorrow's end in Jakarta timezone as a UTC Date
 * @returns Date object representing end of "today" in Jakarta time (as UTC timestamp)
 */
export function getTomorrowEndInJakarta(): Date {
  const todayStart = getTodayStartInJakarta();
  
  // Add 24 hours
  return new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);
}

/**
 * Check if the current time is within a time range (inclusive)
 * @param startHour Start hour (0-23)
 * @param startMinute Start minute
 * @param endHour End hour (0-23)
 * @param endMinute End minute
 * @returns true if current time is within the range
 */
export function isTimeInRangeInJakarta(
  startHour: number, 
  startMinute: number, 
  endHour: number, 
  endMinute: number
): boolean {
  const currentMinutes = getCurrentMinutesInJakarta();
  const startMinutes = startHour * 60 + startMinute;
  const endMinutes = endHour * 60 + endMinute;
  
  return currentMinutes >= startMinutes && currentMinutes <= endMinutes;
}

/**
 * Get day name in Indonesian from a date string or Date object
 * @param dateString or Date object
 * @returns Day name in Indonesian (e.g., "Senin", "Selasa", etc.)
 */
export function getDayNameInIndonesian(dateString?: string | Date): string {
  if (!dateString) return "";
  const days = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  try {
    const date = typeof dateString === "string" ? new Date(dateString) : dateString;
    const dayIndex = getDayIndexInJakarta(date); // 0 = Minggu, 1 = Senin, etc.
    if (dayIndex < 0) return "";
    return days[dayIndex];
  } catch {
    return "";
  }
}

/**
 * Format date with Indonesian day name
 * @param dateString Date string
 * @returns Formatted date like "12 Nov 2026, Kamis"
 */
export function formatDateWithDay(dateString?: string): string {
  if (!dateString) return "";
  try {
    const date = new Date(dateString);
    const dayName = getDayNameInIndonesian(date);
    const options: Intl.DateTimeFormatOptions = {
      day: "2-digit",
      month: "short",
      year: "numeric",
    };
    const formattedDate = date.toLocaleDateString("id-ID", options);
    return `${formattedDate}, ${dayName}`;
  } catch {
    return dateString || "";
  }
}

/**
 * Get first day of a month (as YYYY-MM-01) for a given year and month
 * @param year Year (e.g., 2026)
 * @param month Month (1-12)
 * @returns ISO date string for the first day of the month
 */
export function getFirstDayOfMonth(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}-01`;
}

/**
 * Get first day of next month for end date calculation
 * @param year Year (e.g., 2026)
 * @param month Month (1-12)
 * @returns ISO date string for the first day of next month
 */
export function getFirstDayOfNextMonth(year: number, month: number): string {
  const nextMonth = month + 1;
  const nextYear = nextMonth > 12 ? year + 1 : year;
  const normalizedMonth = nextMonth > 12 ? 1 : nextMonth;
  return `${nextYear}-${String(normalizedMonth).padStart(2, "0")}-01`;
}

/**
 * Get current date in Jakarta timezone as YYYY-MM-DD string
 * @returns Date string in Jakarta timezone (WIB)
 */
export function getCurrentDateInJakarta(): string {
  const now = new Date();

  // Use Intl.DateTimeFormat with Asia/Jakarta timezone
  const formatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone: JAKARTA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const parts = formatter.formatToParts(now);
  const year = parts.find(p => p.type === 'year')?.value || '';
  const month = parts.find(p => p.type === 'month')?.value || '';
  const day = parts.find(p => p.type === 'day')?.value || '';

  return `${year}-${month}-${day}`;
}

/**
 * Add (or subtract) days to a "YYYY-MM-DD" calendar date string, computed
 * in UTC so the result is independent of the host timezone.
 *
 * @param dateString Date string in YYYY-MM-DD format
 * @param days Number of days to add (use -1 to subtract one day)
 * @returns The shifted date as a YYYY-MM-DD string, or "" if the input is invalid
 */
export function addDaysToDateString(dateString: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString);
  if (!match) return "";
  const utc = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    0,
    0,
    0,
    0,
  );
  const shifted = new Date(utc + days * 24 * 60 * 60 * 1000);
  const year = String(shifted.getUTCFullYear()).padStart(4, "0");
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Get holiday time status based on current Jakarta time
 * @param tanggalMulai Holiday start date (UTC midnight instant)
 * @param tanggalSelesai Holiday end date (UTC midnight instant)
 * @returns 'Mendatang' | 'Berlangsung' | 'Selesai'
 */
export function getHolidayTimeStatus(
  tanggalMulai: string | Date,
  tanggalSelesai: string | Date
): 'Mendatang' | 'Berlangsung' | 'Selesai' {
  const now = new Date();
  const { dayStart, dayEndExclusive } = getJakartaDayBounds(now);

  const start = new Date(tanggalMulai).getTime();
  const end = new Date(tanggalSelesai).getTime();

  // Stored holiday dates are UTC-midnight instants of their calendar days
  // (00:00 WIB). A holiday is still active while it covers the current
  // Jakarta day: its end is on/after 00:00 WIB of today, and its start is
  // before 00:00 WIB of tomorrow.
  if (end < dayStart.getTime()) {
    return 'Selesai';
  }
  if (start >= dayEndExclusive.getTime()) {
    return 'Mendatang';
  }
  return 'Berlangsung';
}

/**
 * Get the current calendar year in the Asia/Jakarta timezone (WIB),
 * independent of the local timezone of the server (Vercel = UTC) or device.
 * Uses Intl.DateTimeFormat with an explicit timeZone (same approach as
 * getCurrentDateInJakarta) so server-rendered and client values agree.
 * @param date instant to resolve; defaults to now
 * @returns the WIB year as a number (e.g., 2026)
 */
export function getCurrentYearInJakarta(date: Date = new Date()): number {
  const year = new Intl.DateTimeFormat("en-US", {
    timeZone: JAKARTA_TIMEZONE,
    year: "numeric",
  })
    .formatToParts(date)
    .find((p) => p.type === "year")?.value;
  const parsed = parseInt(year ?? "", 10);
  // Defensive fallback to the proven UTC+7 shift (getJakartaDayStart pattern);
  // unreachable on Node 20+ / browsers, which ship full ICU.
  return isNaN(parsed)
    ? new Date(date.getTime() + 7 * 60 * 60 * 1000).getUTCFullYear()
    : parsed;
}

/**
 * Report years offered by the admin report filters:
 * All years from 2026 up to the current WIB year, newest first.
 * Single source of truth for the year dropdowns in AdminScreens3.
 * @param date instant to resolve; defaults to now
 * @returns number list, e.g. [2030, 2029, 2028, 2027, 2026]
 */
export function getAvailableReportYears(date: Date = new Date()): number[] {
  const currentYear = getCurrentYearInJakarta(date);

  if (currentYear < 2026) {
    return [];
  }

  return Array.from(
    { length: currentYear - 2026 + 1 },
    (_, index) => currentYear - index
  );
}

/**
 * Get the day-of-week index (0 = Minggu, 1 = Senin, ... 6 = Sabtu) for a date
 * as observed in the Asia/Jakarta timezone, independent of the browser's local
 * timezone.
 *
 * Used where a stored `tanggal` is 17:00 UTC (= 00:00 WIB of the Jakarta day):
 * adding the 7-hour offset and reading the UTC weekday yields the correct
 * Jakarta weekday. Passing a local `Date` would shift the day for users in a
 * non-WIB timezone.
 * @param date A Date (or ISO string) representing the moment.
 * @returns 0-6 index, or -1 if the value is unparseable.
 */
export function getDayIndexInJakarta(date?: string | Date | null): number {
  if (!date) return -1;
  const d = typeof date === "string" ? new Date(date) : date;
  if (isNaN(d.getTime())) return -1;
  const jakarta = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  return jakarta.getUTCDay();
}

/**
 * Convert stored attendance date (17:00 UTC = 00:00 WIB of Jakarta day)
 * to Jakarta date string (YYYY-MM-DD).
 *
 * Attendance records store `tanggal` as 17:00 UTC of the previous day,
 * which represents 00:00 WIB (midnight) of the target Jakarta day.
 * This function extracts the Jakarta calendar date as YYYY-MM-DD string.
 * @param attendanceDate The stored attendance date (Date or ISO string)
 * @returns Jakarta date string in YYYY-MM-DD format
 */
export function attendanceDateToJakartaString(attendanceDate: string | Date): string {
  const d = typeof attendanceDate === "string" ? new Date(attendanceDate) : attendanceDate;
  if (isNaN(d.getTime())) return "";
  // Add 7 hours offset to get Jakarta time, then extract UTC date parts
  const jakarta = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  const year = jakarta.getUTCFullYear();
  const month = String(jakarta.getUTCMonth() + 1).padStart(2, "0");
  const day = String(jakarta.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
