/**
 * Central site configuration used for metadata, robots, sitemap,
 * and Open Graph generation.
 *
 * `SITE_URL` reads from `NEXT_PUBLIC_SITE_URL` at build time and falls
 * back to the canonical production domain when the variable is absent.
 */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://www.absensi-almaghfirah.web.id"
).replace(/\/+$/, "");

export const SITE_NAME = "Absensi Al-Maghfirah";

export const YAYASAN_NAME = "Yayasan Al-Maghfirah";

export const SITE_DESCRIPTION =
  "Sistem Absensi Karyawan Yayasan Al-Maghfirah untuk pencatatan kehadiran GPS, lembur, pengajuan izin, sakit, cuti, dinas, dan rekap laporan kehadiran.";

export const SITE_LOCALE = "id_ID";
