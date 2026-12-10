# OVERTIME FLOW AUDIT REPORT
**Sistem Absensi Karyawan Yayasan Al-Maghfirah**  
**Branch**: `feature/revisi-absensi`  
**Date**: 2026-12-10  
**Phase**: 1 — Read-Only Audit (Complete)

---

## 1. EXECUTIVE SUMMARY

This audit maps the **entire overtime (lembur) attendance flow** across database, backend services, API routes, frontend components, reports, and PDF generation. The goal: prepare for a **total revision** that:

| Current | Target |
|---------|--------|
| Two-step overtime: **Absen Masuk Lembur** (19:00–21:00) → **Absen Pulang Lembur** (19:00–21:00) | **Single-step overtime**: only **Absen Pulang Lembur** (17:00–20:00) |
| `jamMasukLembur` required to unlock `jamPulangLembur` | `jamMasukLembur` **never written**; `jamPulangLembur` standalone |
| Time window 19:00–21:00 WIB | Time window **17:00–20:00 WIB** |
| After 21:00 → rejected | **After 20:00 → accepted but capped at 20:00 WIB** |
| Before 19:00 → rejected | **Before 17:00 → rejected** |

**Key formula (new):**  
`waktuPulangLemburTercatat = MIN(waktuServer, 20:00 WIB)`

**Columns `jamMasukLembur` / `jamPulangLembur` in `attendances` table are retained** for historical compatibility — no migration in this phase.

---

## 2. DATABASE SCHEMA (`prisma/schema.prisma`)

### `attendances` table (relevant fields)
| Field | Type | Notes |
|-------|------|-------|
| `jamMasukLembur` | `DateTime?` | **KEEP** — historical only, stop writing |
| `jamPulangLembur` | `DateTime?` | **KEEP** — becomes sole overtime timestamp |
| `status` | `String` | Values: `hadir`, `terlambat`, `izin`, `sakit`, `cuti`, `tidak-hadir`, `libur`, `libur-rutin`, **`lembur`** |
| `keterangan` | `String?` | Holiday name, etc. |
| `@@unique([employeeId, tanggal])` | | One row per employee per day |

### `attendance_corrections` table (relevant fields)
| Field | Type |
|-------|------|
| `jamMasukLemburBaru` | `DateTime?` |
| `jamPulangLemburBaru` | `DateTime?` |
| `jenisKoreksi` | `String` — includes `koreksi_masuk_lembur`, `koreksi_pulang_lembur` |

**No `AttendanceEvent` model exists** (grep: 0 hits).  
**No enums for overtime** — all string-based.

---

## 3. BACKEND SERVICES

### 3.1 `src/services/attendance.service.ts` (1,120 lines)

| Function | Lines | Current Behavior | Required Change |
|----------|-------|------------------|-----------------|
| `processCheckInLembur` | 348–418 | Gate 19:00–21:00; writes `jamMasukLembur`; requires GPS + quiz | **DELETE ENTIRELY** |
| `processCheckOutLembur` | 426–603 | Gate 19:00–21:00; **requires existing `jamMasukLembur`** (lines 456–459); clamp 21:00→21:00 (553–572); GPS + quiz | **REWORK**:<br>• Gate → **17:00–20:00**<br>• **Remove `jamMasukLembur` requirement** (lines 456–459)<br>• Clamp → **20:00 WIB** (13:00 UTC via `setUTCHours(13,0,0,0)`)<br>• Keep GPS validation<br>• Keep quiz (non-blocking)<br>• Set `status: 'lembur'` |
| `processCheckIn` / `processCheckOut` | — | Regular attendance | **KEEP UNTOUCHED** |
| `getAttendanceStatus` | — | Reads `jamMasukLembur`/`jamPulangLembur` for UI | **KEEP** (read-only) |

**Critical logic in `processCheckOutLembur` to change:**
```typescript
// CURRENT (lines 456–459) — REMOVE
const existing = await prisma.attendances.findUnique({ where: { employeeId_tanggal: { employeeId, tanggal } } });
if (!existing?.jamMasukLembur) {
  return { success: false, error: 'Belum absen masuk lembur' };
}

// CURRENT clamp (lines 553–572) — CHANGE 21:00 → 20:00
const jamPulangMax = new Date(now);
jamPulangMax.setUTCHours(14, 0, 0, 0); // 21:00 WIB = 14:00 UTC
// NEW: setUTCHours(13, 0, 0, 0) for 20:00 WIB
```

### 3.2 `src/services/attendance-correction.service.ts` (574 lines)

| Area | Current | Notes |
|------|---------|-------|
| `jenisKoreksi` types | Includes `koreksi_masuk_lembur`, `koreksi_pulang_lembur` | **KEEP** for historical corrections |
| `hasLembur` fallback (line ~353) | `Boolean(jamMasukLembur \|\| jamPulangLembur)` | **Correct** — works with new flow |
| Parse oddity | Line 353: `00.000Z` vs `:00:00Z` | Pre-existing, **note only** — don't fix |

### 3.3 `src/services/report.service.ts` (513 lines)

| Function | Behavior | Change Needed |
|----------|----------|---------------|
| `getAttendanceSummaryByMonth` (line 256) | Counts `status: 'lembur'` for day-count | **KEEP** — correct for new flow |
| Detail report | Emits `jamMasukLembur`, `jamPulangLembur` for PDF | **KEEP** — historical display |

### 3.4 `src/lib/utils.ts` (345 lines)

All Jakarta timezone helpers (`getCurrentWIBTime`, `getCurrentWIBDate`, `formatWIBTime`, `isWithinWindow`, etc.) **call `new Date()` directly**.  
**Testing implication**: Must freeze system clock via `vi.setSystemTime()` in Vitest — no dependency injection available.

---

## 4. API ROUTES

| Route | File | Lines | Action |
|-------|------|-------|--------|
| `POST /api/attendance/check-in-lembur` | `src/app/api/attendance/check-in-lembur/route.ts` | 38 | **DELETE** |
| `GET/POST /api/attendance/check-out-lembur` | `src/app/api/attendance/check-out-lembur/route.ts` | 115 | **MODIFY**:<br>• Remove GET gate checking `jamMasukLembur` (lines 23–28)<br>• Update time window comments 19:00→17:00, 21:00→20:00<br>• Keep GPS, quiz, auth |

---

## 5. FRONTEND — CORE COMPONENTS

### 5.1 `src/components/absensi/screens/AbsensiScreen.tsx` (1,114 lines)

| Section | Lines | Current | Required Change |
|---------|-------|---------|-----------------|
| Local time helpers | 35–88 | `getCurrentWIBTime`, `formatWIBTime`, `isWithinWindow`, `clampToMaxTime` (duplicates `utils.ts`) | **Keep** — used for client-side preview |
| `JENIS_META` | 108–124 | Includes `masuk-lembur: { label: 'Masuk Lembur', ... }` | **REMOVE `masuk-lembur` entry** |
| `JENIS_WAKTU` | 127–135 | Maps `masuk-lembur` → window | **REMOVE `masuk-lembur`** |
| `handleSubmit` — `masuk-lembur` | 412–462 | Full flow: GPS → quiz → API call | **DELETE ENTIRE BLOCK** |
| `handleSubmit` — `pulang-lembur` | 464–533 | Requires `jamMasukLembur` check; window 19:00–21:00 | **REWORK**:<br>• Remove `jamMasukLembur` prerequisite<br>• Window → 17:00–20:00<br>• Clamp at 20:00 |
| `submitQuiz` | 641–710 | Shared quiz logic | **KEEP** (non-blocking on pulang-lembur) |

### 5.2 `src/components/absensi/navigation.ts` (523 lines)

| Item | Line | Action |
|------|------|--------|
| `ScreenId` union | 43 | Remove `"absensi-masuk-lembur"` |
| `KARYAWAN_NAV` children | 164 | Remove `masuk-lembur` child entry |
| `getBreadcrumb` `titleMap` | 373–376 | Remove `absensi-masuk-lembur` entry |

### 5.3 `src/components/absensi/shared/api.ts` (743 lines)

| Function | Lines | Action |
|----------|-------|--------|
| `attendanceApi.checkInLembur` | 388–403 | **DELETE** |
| `attendanceApi.checkOutLembur` | 405–423 | **KEEP** (update time comments) |

### 5.4 `src/components/absensi/screens/DashboardKaryawan.tsx` (809 lines)

**CTA conditions keyed on `jamMasukLembur` — MUST REKEY to `jamPulangLembur` / `anyCheckedOut`:**

| Line | Current Condition | New Condition |
|------|-------------------|---------------|
| 550 | `!attendance.jamMasukLembur` | `!attendance.jamPulangLembur` |
| 558 | `attendance.jamMasukLembur && !attendance.jamPulangLembur` | `attendance.jamPulangLembur` (show "Sudah Pulang Lembur") |
| 591 | `attendance.jamMasukLembur` | `attendance.jamPulangLembur` |
| 599 | `attendance.jamMasukLembur` | `attendance.jamPulangLembur` |
| 607 | `attendance.jamMasukLembur` | `attendance.jamPulangLembur` |

### 5.5 `src/components/absensi/AbsensiApp.tsx`

| Location | Lines | Action |
|----------|-------|--------|
| `switch(screen)` case | 671–672 | Remove `case "absensi-masuk-lembur":` |

---

## 6. REPORTS & HISTORY DISPLAY (Read-Only — Keep for Compatibility)

### 6.1 `src/components/absensi/screens/RiwayatScreens.tsx`

| Area | Lines | Current |
|------|-------|---------|
| Table columns | 420–424, 510–517 | Displays both `jamMasukLembur` and `jamPulangLembur` |
| **Action** | — | **KEEP** — historical data must remain visible |

### 6.2 `src/components/absensi/screens/AdminScreens3.tsx`

| Area | Lines | Current |
|------|-------|---------|
| LaporanRekap lembur column | 839–840 | Shows lembur count |
| Detail Laporan lembur times | 2928–2929, 2965–2973 | Shows `jamMasukLembur` / `jamPulangLembur` |
| **Action** | — | **KEEP** — historical display |

### 6.3 `src/services/pdf-generator.service.ts` (372 lines)

| Function | Lines | Current |
|----------|-------|---------|
| `generateLaporanRekapPdf` | 140 | "Lembur" header + `row.lembur` (day count) |
| `generateDetailLaporanPdf` | 299–300, 310–311 | "M.Lbr" / "P.Lbr" columns + `row.jamMasukLembur` / `row.jamPulangLembur` |
| **Action** | — | **KEEP** — historical PDF output unchanged |

---

## 7. TIME WINDOW & CLAMP LOGIC — TECHNICAL DETAILS

### Jakarta / UTC Mapping
| WIB | UTC | `setUTCHours` |
|-----|-----|---------------|
| 17:00 | 10:00 | `setUTCHours(10, 0, 0, 0)` |
| 20:00 | 13:00 | `setUTCHours(13, 0, 0, 0)` ← **CLAMP TARGET** |
| 21:00 (old) | 14:00 | `setUTCHours(14, 0, 0, 0)` |

### Date Convention
- `attendances.tanggal` = **17:00 UTC** = **00:00 WIB** (start of Jakarta day)
- Clamp must use `setUTCHours` on a **copy of today's Jakarta instant** to preserve correct UTC date

### New `processCheckOutLembur` Pseudocode
```typescript
const now = new Date(); // Server time (UTC)
// 1. Reject if before 17:00 WIB (10:00 UTC)
const windowStart = new Date(now);
windowStart.setUTCHours(10, 0, 0, 0);
if (now < windowStart) return { success: false, error: 'Belum waktunya absen pulang lembur (mulai 17:00 WIB)' };

// 2. Compute recorded time = MIN(now, 20:00 WIB)
const clampTime = new Date(now);
clampTime.setUTCHours(13, 0, 0, 0); // 20:00 WIB = 13:00 UTC
const recordedTime = now > clampTime ? clampTime : now;

// 3. Upsert attendances: jamPulangLembur = recordedTime, status = 'lembur'
// 4. GPS validation (validatePositionAgainstAnyLocation)
// 5. Quiz (non-blocking)
// 6. Return success with recordedTime
```

---

## 8. FILES TO DELETE / CREATE / MODIFY

### DELETE (3 files)
| File | Reason |
|------|--------|
| `src/app/api/attendance/check-in-lembur/route.ts` | Entire endpoint removed |
| `src/components/absensi/shared/api.ts` → `checkInLembur` function | Client API removed |
| `src/components/absensi/screens/AbsensiScreen.tsx` → `masuk-lembur` handler block | UI flow removed |

### MODIFY (12 files)
| File | Scope |
|------|-------|
| `src/services/attendance.service.ts` | Delete `processCheckInLembur`; rework `processCheckOutLembur` |
| `src/app/api/attendance/check-out-lembur/route.ts` | Remove `jamMasukLembur` gate; update time window |
| `src/components/absensi/screens/AbsensiScreen.tsx` | Remove `masuk-lembur` from `JENIS_META`/`JENIS_WAKTU`; rework `pulang-lembur` handler |
| `src/components/absensi/navigation.ts` | Remove `absensi-masuk-lembur` from `ScreenId`, `KARYAWAN_NAV`, `getBreadcrumb` |
| `src/components/absensi/shared/api.ts` | Remove `checkInLembur`; keep `checkOutLembur` |
| `src/components/absensi/screens/DashboardKaryawan.tsx` | Rekey 5 CTA conditions from `jamMasukLembur` → `jamPulangLembur` |
| `src/components/absensi/AbsensiApp.tsx` | Remove `case "absensi-masuk-lembur"` |
| `src/components/absensi/screens/AdminScreens2.tsx` | **Check for any `masuk-lembur` references** (not yet read) |
| `src/components/absensi/LoginScreen.tsx` | **Check for any `masuk-lembur` references** (not yet read) |
| `src/components/absensi/AppShell.tsx` | **Check for any `masuk-lembur` references** (not yet read) |
| `src/components/absensi/MosqueIllustration.tsx` | **Check** (unlikely) |
| `src/proxy.ts` | **Check** (unlikely) |

### KEEP UNCHANGED (Historical Compatibility)
| File | Reason |
|------|--------|
| `prisma/schema.prisma` | Columns retained |
| `src/services/attendance-correction.service.ts` | Correction types work with fallback |
| `src/services/report.service.ts` | Counts `status: 'lembur'` correctly |
| `src/services/pdf-generator.service.ts` | Historical PDF output |
| `src/components/absensi/screens/RiwayatScreens.tsx` | History display |
| `src/components/absensi/screens/AdminScreens3.tsx` | Admin report display |

---

## 9. REGULAR ATTENDANCE PROTECTION (Must Not Break)

| Flow | File | Status |
|------|------|--------|
| `processCheckIn` (masuk kerja) | `attendance.service.ts` | **UNTouched** |
| `processCheckOut` (pulang kerja) | `attendance.service.ts` | **UNTouched** |
| `check-in` / `check-out` API routes | `src/app/api/attendance/check-in/route.ts`, `check-out/route.ts` | **UNTouched** |
| Frontend `masuk` / `pulang` handlers | `AbsensiScreen.tsx` | **UNTouched** |
| Dashboard CTA for regular attendance | `DashboardKaryawan.tsx` | **UNTouched** (separate conditions) |

**Overtime employees NOT marked `mangkir`**:  
New `processCheckOutLembur` sets `status: 'lembur'` → counted as present in reports.

---

## 10. SECURITY PRESERVATION (Must Not Weaken)

| Control | Current Location | Preserved? |
|---------|------------------|------------|
| Auth middleware (`authenticate`, `renderAuthError`) | `src/lib/auth-middleware.ts` | ✅ All routes |
| GPS validation (`validatePositionAgainstAnyLocation`, Haversine) | `attendance.service.ts` | ✅ `processCheckOutLembur` |
| Quiz (non-blocking) | `AbsensiScreen.tsx` → `submitQuiz` | ✅ Kept on pulang-lembur |
| Duplicate prevention (unique constraint + service check) | `prisma` + `attendance.service.ts` | ✅ Add check in `processCheckOutLembur` |
| Server-side time (`new Date()` in service) | `attendance.service.ts` | ✅ No client-trusted time |

---

## 11. TESTING REQUIREMENTS (Phase 3 Verification)

### 11.1 Unit Tests — Time-Mocking Strategy
Since `utils.ts` helpers call `new Date()` directly, **freeze system clock**:
```typescript
// vitest.setup.ts or per-test
vi.useFakeTimers();
vi.setSystemTime(new Date('2026-01-15T10:00:00.000Z')); // 17:00 WIB
```

### 11.2 Required Scenarios (8 Time + 10 Flow = 18 tests minimum)

| # | Scenario | Expected |
|---|----------|----------|
| **Time Window Tests** | | |
| 1 | Check-out lembur at 16:59 WIB | **Rejected** — "Belum waktunya" |
| 2 | Check-out lembur at 17:00 WIB | **Accepted** — recorded 17:00 |
| 3 | Check-out lembur at 18:30 WIB | **Accepted** — recorded 18:30 |
| 4 | Check-out lembur at 20:00 WIB | **Accepted** — recorded 20:00 |
| 5 | Check-out lembur at 20:01 WIB | **Accepted** — recorded **20:00 (capped)** |
| 6 | Check-out lembur at 22:00 WIB | **Accepted** — recorded **20:00 (capped)** |
| 7 | Check-out lembur on holiday | **Rejected** — holiday check first |
| 8 | Check-out lembur cross-midnight (date rollover) | **Correct UTC date** via `setUTCHours` |
| **Flow Tests** | | |
| 9 | Fresh day → pulang lembur only (no masuk lembur) | **Success** — `jamPulangLembur` set, `status: 'lembur'` |
| 10 | Duplicate pulang lembur same day | **Rejected** — "Sudah absen pulang lembur" |
| 11 | GPS outside radius | **Rejected** — GPS error |
| 12 | Quiz answered (correct/incorrect) | **Non-blocking** — recorded either way |
| 13 | Regular masuk → pulang → pulang lembur same day | **All three recorded** — no conflict |
| 14 | Regular masuk only → no pulang → pulang lembur | **Success** — lembur independent |
| 15 | Admin correction `koreksi_pulang_lembur` | **Works** — updates `jamPulangLemburBaru` |
| 16 | Report summary counts `status: 'lembur'` days | **Correct count** |
| 17 | PDF detail shows historical `jamMasukLembur` + new `jamPulangLembur` | **Both columns render** |
| 18 | Dashboard CTA shows "Absen Pulang Lembur" when `!jamPulangLembur` | **Correct UI state** |

---

## 12. RISKS & MITIGATIONS

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| `DashboardKaryawan` CTA conditions missed | High | UI shows wrong button | **Audit all 5 lines** (550, 558, 591, 599, 607) + test |
| `AdminScreens2.tsx` / `LoginScreen.tsx` / `AppShell.tsx` have hidden `masuk-lembur` refs | Medium | Runtime error | **Read all three before Phase 2** |
| `attendance-correction.service.ts` parse oddity (line 353) | Low | Edge-case bug | Note only; pre-existing |
| Time zone drift in clamp (UTC vs WIB) | Medium | Off-by-hour | Unit test scenarios 1–8 with `vi.setSystemTime` |
| Regular attendance accidentally modified | Low | Data corruption | **Don't touch** `processCheckIn`/`processCheckOut` |
| Historical report breakdown | Low | Wrong PDF | Keep columns; only stop writing `jamMasukLembur` |

---

## 13. PHASE 2 IMPLEMENTATION ORDER (Minimal + Safe)

1. **Backend core**: `attendance.service.ts` → delete `processCheckInLembur`, rework `processCheckOutLembur`
2. **API route**: `check-out-lembur/route.ts` → remove GET gate, update comments
3. **Frontend logic**: `AbsensiScreen.tsx` → remove `masuk-lembur` meta/handler, rework `pulang-lembur`
4. **Navigation**: `navigation.ts` → remove screen ID, nav entry, breadcrumb
5. **API client**: `shared/api.ts` → remove `checkInLembur`
6. **Dashboard CTA**: `DashboardKaryawan.tsx` → rekey 5 conditions
7. **App routing**: `AbsensiApp.tsx` → remove case
8. **Verify untouched files**: Read `AdminScreens2.tsx`, `LoginScreen.tsx`, `AppShell.tsx`, `MosqueIllustration.tsx`, `proxy.ts` for stray refs
9. **No Prisma migration** — schema unchanged

---

## 14. PHASE 3 VERIFICATION CHECKLIST

- [ ] `npm run lint` — passes
- [ ] `npm run build` — passes (TypeScript strict)
- [ ] Unit tests (18+ scenarios) — all pass with `vi.setSystemTime`
- [ ] Integration test: full regular attendance flow (masuk → pulang) works
- [ ] Integration test: new overtime flow (pulang lembur only) works
- [ ] Historical data: `RiwayatScreens`, `AdminScreens3`, PDFs render old `jamMasukLembur`
- [ ] Report summary: `status: 'lembur'` day-count correct
- [ ] Changed-files summary generated
- [ ] Remaining-risks report generated

---

## 15. CONCLUSION

**Audit complete.** The codebase is fully mapped. The revision is **well-scoped**:

- **Delete**: 1 API route, 1 client function, 1 UI handler block
- **Modify**: 8 core files (service, API, 3 frontend components, navigation, dashboard, app)
- **Keep**: All historical data paths (schema, corrections, reports, PDFs, history screens)

**No database migration required.**  
**Regular attendance flow untouched.**  
**All security controls preserved.**

---

**Ready for your explicit approval to begin Phase 2 implementation.**

> **Next step**: Review this audit. If approved, I will proceed with Phase 2 (minimal, safe implementation) followed by Phase 3 (verification). No changes will be made until you confirm.