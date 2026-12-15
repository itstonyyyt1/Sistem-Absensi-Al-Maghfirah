# CANCELLATION_APPROVAL_AUDIT_PLAN.md
## Audit & Technical Planning — Admin Cancellation of Previously-Approved Employee Requests

**Project:** absensi-vercel (Next.js 16, React 19, TypeScript, Tailwind, Shadcn UI, Prisma/PostgreSQL)  
**Branch:** `feature/perubahan-baru`  
**Date:** 2026-12-14  
**Mode:** READ-ONLY AUDIT — No code changes, no migrations, no schema changes, no new endpoints, no dependencies, no DB changes, no config changes, no commits/pushes/merges/deploys

---

## 1. EXECUTIVE SUMMARY

This audit evaluates the feasibility of implementing **"Admin Cancellation of Previously-Approved Employee Requests"** (pembatalan persetujuan pengajuan oleh admin) under the strict READ-ONLY constraints. The feature requires:

- **Admin-only** cancellation from the "Persetujuan Pengajuan" page
- **New status** `Dibatalkan Admin` (distinct from `rejected`/`ditolak`)
- **Mandatory cancellation reason** (alasan pembatalan) + audit trail
- **Cancellation date = today (Jakarta) when admin clicks** (Opsi A — no free effective-date picker)
- **Attendance obligation returns on cancellation date** if it is a working day; days before cancellation remain governed by original approval
- **No modification/deletion** of stored attendance records (historical integrity)
- **All request types**: izin, sakit, cuti, perjalanan dinas
- **Jakarta timezone** for all date/time operations

### Key Finding: Database Schema Change IS REQUIRED

After exhaustive analysis of both request tables (`leave_requests` and `perjalanan_dinas_requests`), their status enums, validation schemas, and attendance integration, **the existing structure CANNOT meet the requirements without schema changes**. The reasons:

1. **Status enums are hard-coded** in Prisma schema and validation Zod schemas — no `dibatalkan` value exists
2. **No fields for**: cancelled-by admin ID, cancelled-at timestamp, cancellation reason
3. **Two separate tables** with different status vocabularies require coordinated changes
4. **Audit trail** requires new structured metadata fields not covered by existing `catatanAdmin`/`alasanPenolakan`
5. **Opsi A simplifies effective date**: cancellation date = today (Jakarta) when admin clicks — no separate `tanggalEfektifPembatalan` field needed, but `dibatalkanPada` serves this purpose

**CRITICAL NEW FINDING**: Attendance records are created for the **ENTIRE request period (including future dates)** at approval time. This fundamentally changes the cancellation design for leave requests (izin/sakit/cuti).

---

## 2. CURRENT ARCHITECTURE ANALYSIS

### 2.1 Request Tables & Status Vocabularies

| Table | Status Values | Approval Flow | Attendance Creation | Audit Log |
|-------|--------------|---------------|---------------------|-----------|
| `leave_requests` | `pending` \| `approved` \| `rejected` | `updateLeaveRequestStatus()` (non-transactional) | `ensureLeaveAttendanceForRequest()` — **idempotent create for ALL days in period (past + future)**, status = jenis (`izin`/`sakit`/`cuti`), skips routine holidays only | ✅ `createAdminActivityLog()` on approval/rejection |
| `perjalanan_dinas_requests` | `pending` \| `disetujui` \| `ditolak` | `updatePerjalananDinasStatus()` (transactional `updateMany` guard) | `ensureTravelAttendanceForRequest()` — **upsert for ALL days in period**, status `perjalanan-dinas`, skips routine + national holidays | ❌ **No audit logging** (asymmetry) |

### 2.2 Unified Admin Interface

- **Screen**: `AdminScreens1.tsx` → `PersetujuanPengajuan` component
- **Data source**: `/api/admin/leave-requests` → `getAllLeaveRequests()` → `fetchUnifiedRequestPage()` merges both tables
- **Status mapping**: `mapStatusFilter()` normalizes `approved`/`disetujui` and `rejected`/`ditolak`
- **Action buttons** (Approve/Reject) render **ONLY when `selected.status === 'pending'`** (line ~792)

### 2.3 Attendance Integration — CRITICAL ASYMMETRY

| Aspect | Leave (izin/sakit/cuti) | Travel (perjalanan dinas) |
|--------|------------------------|---------------------------|
| **Exemption mechanism** | **Pre-created attendance rows for ENTIRE period** (status = jenis) created at approval time | **Hard check-in block** in `processCheckIn`/`processCheckOut`/`processCheckOutLembur` guards `status:'disetujui'` + date overlap with today |
| **Attendance status values** | `izin`, `sakit`, `cuti` | `perjalanan-dinas` |
| **Holiday handling** | Skips routine holidays only | Skips routine + national holidays |
| **Date convention** | `tanggal` = 17:00 UTC previous day = 00:00 WIB target day | Same convention |
| **Future dates** | **Rows exist for all future days** in request period | **Rows exist for all future days** in request period |

### 2.4 How Attendance Records Are Created at Approval (CRITICAL)

**Leave requests (`ensureLeaveAttendanceForRequest` in `leave.service.ts:623-673`):**
- Iterates **every day** from `tanggalMulai` to `tanggalSelesai` (inclusive)
- Skips only routine holidays (configured admin days like Sabtu/Minggu)
- **Creates attendance rows for ALL non-routine-holiday days — including future dates**
- Idempotent: checks existing attendance (both 17:00-UTC and legacy 00:00-UTC conventions) and only creates missing rows
- Stores `tanggal` as 17:00 UTC previous day = 00:00 WIB of target Jakarta day
- **Attendance rows have status = `izin`/`sakit`/`cuti` (matching request jenis), no check-in/out times, `dikoreksi` = false**

**Travel requests (`ensureTravelAttendanceForRequest` in `perjalanan-dinas.service.ts:140-160`):**
- Iterates every day from `tanggalMulai` to `tanggalSelesai`
- Skips routine holidays **AND** national holidays (via `isHoliday` check)
- Uses `upsert` on unique `employeeId_tanggal` — creates or updates attendance with status `perjalanan-dinas`
- Same 17:00 UTC date convention
- **Attendance rows have status = `perjalanan-dinas`, no check-in/out times, `dikoreksi` = false**

### 2.5 Reports & Dashboard Aggregation

- **Report service** (`report.service.ts`) aggregates **by attendance status**, NOT by request status
- Monthly/yearly counts: `hadir` (hadir+terlambat), `izin`, `sakit`, `cuti`, `perjalanan-dinas`, `libur`, `libur-rutin`, `tidak-hadir`
- **Implication**: Cancelling a request must NOT retroactively alter already-stored attendance rows, or reports for past months will change incorrectly

### 2.6 Cuti Balance (`sisaCuti`)

- Decremented on `cuti` approval: `sisaCuti -= durasiHari` (working days only, excludes weekends + routine holidays)
- No restoration logic exists for cancellation/reversal
- Balance calculated from approved cuti requests in current year

---

## 3. KEY FINDINGS FROM CODEBASE AUDIT

### 3.1 Already Available (No Changes Needed)

| Feature | Location | Notes |
|---------|----------|-------|
| Admin authentication & role check | `auth-middleware.ts` → `authenticate(request, ['admin'])` | Cookie JWT with `sessionId` claim validated against `sessions` table |
| Unified request list for admin | `leave.service.ts` → `getAllLeaveRequests()` + `fetchUnifiedRequestPage()` | Merges leave + travel, supports filters (jenis, status, date range, employee) |
| Admin approval page UI | `AdminScreens1.tsx` → `PersetujuanPengajuan` | Detail panel, stats cards, approve/reject modals, attachment handling |
| Rejection reason input pattern | `AdminScreens1.tsx` line ~792+ | `<Field label="Alasan Penolakan" required hint="Maks. 500 karakter"><TextArea rows={4}>` — reusable for cancellation reason |
| Audit logging for leave | `leave.service.ts` → `createAdminActivityLog()` | Writes to `admin_activity_logs` with structured metadata |
| Attendance date convention helpers | `utils.ts`, `leave.service.ts` | `jktDayStartUTC()`, `jakartaDayFromDateUTC()`, `WIB_OFFSET_MS` |
| Holiday checking | `holiday.service.ts` → `isHoliday()`, `routine-holiday.service.ts` → `isRoutineHoliday()` | National + Yayasan holidays, routine days configurable |
| Employee-side delete (pending only) | `leave.service.ts` → `deleteLeaveRequest()`, `perjalanan-dinas.service.ts` → `deletePerjalananDinas()` | Creator-only, pending-only, soft delete (`deletedAt`) |
| Travel check-in hard block | `attendance.service.ts` → `processCheckIn()` et al. | Auto-disappears when travel request status != `disetujui` |
| Backfill throttling | `leave.service.ts` → `backfillLeaveAttendanceThrottled()` | 5-minute throttle prevents repeated queries |

### 3.2 Missing Features (Require Implementation)

| Missing Feature | Affected Tables | Complexity |
|-----------------|-----------------|------------|
| **New status value `dibatalkan`** | `leave_requests.status`, `perjalanan_dinas_requests.status` | Schema + validation + all status checks |
| **Cancelled-by admin ID** | Both tables: new field `dibatalkanOlehId` (FK → employees) | Schema + service logic |
| **Cancelled-at timestamp** | Both tables: new field `dibatalkanPada` (DateTime) — **serves as effective date per Opsi A** | Schema + service logic |
| **Cancellation reason** | Both tables: new field `alasanPembatalan` (String, required) | Schema + validation + UI |
| **Cancellation audit log** | `admin_activity_logs` (reuse table, new actionType) | Service logic |
| **Cuti balance restoration** | `employees.sisaCuti` increment on cuti cancellation | Service logic + transaction |
| **Attendance handling post-cancellation** | **CRITICAL**: Leave has pre-existing rows for future dates — must handle without modifying historical data (Rule J) | Business logic only (interpretation) |
| **Admin cancellation UI** | `AdminScreens1.tsx` → new "Batalkan" button + confirmation dialog | Frontend |
| **Employee history display** | `RiwayatScreens.tsx` → `RiwayatPengajuan` status badge mapping | Frontend |
| **Dashboard/stats updates** | `DashboardAdmin.tsx`, `getLeaveStats()` | Frontend + service |

### 3.3 Truly Necessary Changes (Minimum Viable)

The following are **strictly necessary** to meet all business rules A-L with **Opsi A** (cancellation date = today Jakarta):

| # | Change | Rationale |
|---|--------|-----------|
| 1 | **Prisma schema**: Add `dibatalkan` to both status enums, add 3 new fields to both tables (`dibatalkanOlehId`, `dibatalkanPada`, `alasanPembatalan`) | Rules B, C, D — cannot store cancellation without these. **No separate `tanggalEfektifPembatalan` needed** — `dibatalkanPada` (Jakarta timestamp when admin clicks) IS the effective date |
| 2 | **Validation schemas** (`leave.validation.ts`, `perjalanan-dinas.service.ts`): Extend status enums, add `cancel*Schema` with required `alasanPembatalan` | Rules B, C — API must accept/validate new fields |
| 3 | **Leave service**: New `cancelLeaveRequestApproval()` with transaction: status→`dibatalkan`, set 3 new fields, **restore `sisaCuti` for cuti in same transaction**, write audit log | Rules A, B, C, D, F, G, I, L |
| 4 | **Travel service**: New `cancelPerjalananDinasApproval()` with transaction (mirror leave but no cuti balance), **add audit logging** (currently missing for travel!), sets 3 new fields | Rules A, B, C, D, F, G, I, L |
| 5 | **Admin API routes**: New PUT handlers for cancellation in `[id]/route.ts` (branch on `status === 'dibatalkan'`) | Rules A, B |
| 6 | **Admin UI**: "Batalkan" button visible when status=`approved`/`disetujui`, confirmation dialog with **required `alasanPembatalan` only** (no date picker — Opsi A), calls new API | Rules A, B, C |
| 7 | **Attendance interpretation logic**: **CRITICAL DESIGN DECISION** — existing attendance rows are **read-only** (Rule J). For leave: pre-existing future rows with status `izin`/`sakit`/`cuti` remain but check-in logic must allow check-in when request is cancelled. For travel: status change to `dibatalkan` automatically removes hard block. | Rules H, J, K |
| 8 | **Travel audit logging fix**: Add `createAdminActivityLog` to travel approval/rejection (pre-existing asymmetry) | Rule L |

### 3.4 Unnecessary Changes (Do Not Do)

| Proposed Change | Why Unnecessary |
|-----------------|-----------------|
| Modify/delete existing attendance rows | **Rules J, K explicitly forbid** — historical integrity |
| Auto-create `tidak-hadir` rows for cancelled days | **Rule K explicitly forbids** |
| Add new API endpoints (e.g., `/api/admin/.../cancel`) | Existing PUT on `[id]/route.ts` can handle status=`dibatalkan` branching; RESTful |
| Change `leave_requests`/`perjalanan_dinas_requests` to single table | Massive refactor, out of scope, not required |
| Add `rejected`/`ditolak` restoration logic | Rejection already final; cancellation is distinct business action |
| Modify employee-side delete logic | Employee cannot cancel approved requests (Rule A) |
| Add webhook/notifications | Not in requirements |
| Separate `tanggalEfektifPembatalan` field | **Opsi A**: cancellation date = `dibatalkanPada` (today Jakarta when admin clicks) |

---

## 4. CANCELLATION FLOW DESIGN (OPSI A)

### 4.1 State Machine (Per Request Table)

```
LEAVE REQUESTS (leave_requests):
pending → approved → dibatalkan
                ↘ rejected (terminal)

PERJALANAN DINAS REQUESTS (perjalanan_dinas_requests):
pending → disetujui → dibatalkan
                 ↘ ditolak (terminal)
```

- `dibatalkan` is **terminal** (Rule L: no re-cancellation)
- Only transition **FROM** `approved`/`disetujui` **TO** `dibatalkan`
- No direct `pending` → `dibatalkan`

### 4.2 Cancellation Date Semantics (Opsi A — Rule E)

| Scenario | Cancellation Date (`dibatalkanPada`) | Attendance Obligation |
|----------|--------------------------------------|----------------------|
| Cancel before request starts | Today (Jakarta) when admin clicks | All days in request period: obligation returns |
| Cancel during request | Today (Jakarta) when admin clicks | **Today + future days in period**: obligation returns; **past days** remain per original approval |
| Cancel after request ends | Today (Jakarta) when admin clicks | No effect on past attendance (Rule J); only audit trail |

**Implementation**: `dibatalkanPada` = `getCurrentJakartaDateTime()` when admin confirms cancellation. Service layer uses it **only for**:
- Future check-in eligibility (travel hard block removal, leave check-in permission)
- Future report projections (not historical)
- UI display

**Never** use it to retroactively modify `attendances` table.

### 4.3 Cuti Balance Restoration (Rule G + I)

When cancelling a `cuti` request:
```
sisaCuti += leaveRequest.durasiHari  // working days originally deducted
```
- **Must be in same transaction** as status update
- Only if original status was `approved` and jenis = `cuti`
- No restoration for `izin`/`sakit` (they don't affect balance)

### 4.4 Audit Trail (Rule D)

New `admin_activity_logs` entries:
```typescript
actionType: 'leave_cancellation' | 'travel_cancellation'
action: 'dibatalkan'
reason: alasanPembatalan  // mandatory
notes: catatanAdmin       // optional
metadata: {
  karyawan: { id, nama, nip, jabatan },
  jenis: 'izin'|'sakit'|'cuti'|'perjalanan-dinas',
  tanggalMulai, tanggalSelesai, durasiHari,
  dibatalkanPada,              // Jakarta timestamp = effective date
  sisaCutiSebelum, sisaCutiSetelah,  // only for cuti
  dibatalkanOleh: { id, nama, nip }
}
```
- Travel cancellation **must also write audit log** (currently missing for travel approval/rejection!)

---

## 5. CRITICAL ATTENDANCE HANDLING DESIGN — OPSI A

### 5.1 The Core Problem

**Leave requests create attendance rows for the ENTIRE period at approval time** (including future dates). These rows have:
- `status` = `izin`/`sakit`/`cuti` (matching request jenis)
- No `jamMasuk`/`jamPulang` (no actual check-in/out)
- `dikoreksi` = false (not manually modified by admin)

When admin cancels using **Opsi A** (cancellation date = today Jakarta when admin clicks):
- **Past days** (before `dibatalkanPada`): Attendance rows remain unchanged — they reflect the approved exemption at that time
- **Cancellation date (`dibatalkanPada`)** and **future days** within the request period: Attendance rows **already exist** with status `izin`/`sakit`/`cuti` — these would block check-in if left uninterpreted

**Travel requests** use a hard check-in block (querying `perjalanan_dinas_requests` with `status:'disetujui'`). When status changes to `dibatalkan`, the block **automatically disappears** — no attendance row modification needed. The upserted `perjalanan-dinas` attendance rows remain but don't block check-in.

### 5.2 Technical Solution for Leave (izin/sakit/cuti) — Opsi A Implementation

**Design Principle:** Attendance table is **append-only and immutable** for historical integrity (Rule J). Cancellation does **not** delete, update, or soft-delete any attendance rows. Instead, check-in logic is updated to recognize cancelled exemptions.

**At check-in time (`processCheckIn` / `processCheckOut` / `processCheckOutLembur`):**

When the employee attempts check-in on a date that falls on/after `dibatalkanPada` for a cancelled leave request:
1. System finds existing attendance row for that employee+date with status `izin`/`sakit`/`cuti`
2. System checks the linked `leave_requests` record:
   - If `status = 'dibatalkan'` AND `dibatalkanPada <= attendance date` (Jakarta date comparison)
   - AND the attendance row has **no actual check-in activity** (`jamMasuk` is null)
   - AND the attendance row is **not admin-corrected** (`dikoreksi` = false)
   → **Allow check-in** (treat as if no exemption exists for that day)

**Protection Rules (never override):**
- If attendance row has `jamMasuk` not null → **actual check-in occurred** → preserve the record, do not allow new check-in
- If attendance row has `dikoreksi` = true → **admin manually modified** → preserve the record, do not allow new check-in
- If attendance row status is `hadir`/`terlambat`/`lembur`/`perjalanan-dinas`/`libur`/`libur-rutin`/`tidak-hadir` → **not an exemption row** → normal logic applies

**Holiday handling:**
- If `dibatalkanPada` falls on a non-working day (holiday/routine holiday): obligation returns on the **next working day** (natural consequence — check-in is already blocked on holidays by `isNonWorkingDay()`)
- Routine/national holidays within the request period after cancellation: remain non-working days; no attendance obligation

**No automatic `tidak-hadir` creation:** Days on/after cancellation with no check-in remain without attendance record (synthesized as `tidak-hadir` only at report/display time, per existing `getAttendanceHistory` logic).

### 5.3 Travel Cancellation — Automatic (Unchanged)

No attendance logic changes needed. When `perjalanan_dinas_requests.status` changes from `disetujui` → `dibatalkan`:
- Hard check-in block in `processCheckIn`/`processCheckOut`/`processCheckOutLembur` disappears automatically (query returns no rows)
- Employee can check in normally on/after cancellation date
- Existing `perjalanan-dinas` attendance rows remain in DB (Rule J) but are irrelevant for check-in blocking

### 5.4 Report Impact

- **Historical reports (past months)**: Unchanged — they read `attendances` table which is untouched
- **Current month report**: 
  - Days before `dibatalkanPada`: show original status (`izin`/`sakit`/`cuti`/`perjalanan-dinas`)
  - Days on/after `dibatalkanPada`: show actual check-in status (`hadir`/`terlambat`/`lembur`) if employee checked in; synthesized as `tidak-hadir` if no check-in (per existing logic)
- **Projections/Forecasts**: Must use `dibatalkanPada` to determine which future days are still "exempted" vs. "obligation returns"

### 5.5 Holiday Distinctions Preserved (Rule H)

- Routine holidays (`isRoutineHoliday`) and national holidays (`isHoliday`) continue to be checked by `isNonWorkingDay()` in all flows
- Cancellation does not alter holiday configuration
- If cancellation date falls on holiday: obligation returns on next working day (natural consequence of check-in logic)

---

## 6. AFFECTED FILES MAP

### 6.1 Database Layer (Schema Changes Required)

| File | Changes |
|------|---------|
| `prisma/schema.prisma` | **Enum** `LeaveRequestStatus` add `dibatalkan`; **Enum** `PerjalananDinasStatus` add `dibatalkan`; **Model** `LeaveRequest` add `dibatalkanOlehId`, `dibatalkanPada`, `alasanPembatalan`; **Model** `PerjalananDinasRequest` add same 3 fields; **Relation** `dibatalkanOleh` → `Employee` on both |

### 6.2 Validation Schemas

| File | Changes |
|------|---------|
| `src/validations/leave.validation.ts` | `LEAVE_STATUS_OPTIONS` add `'dibatalkan'`; new `cancelLeaveRequestSchema = z.object({ status: z.literal('dibatalkan'), alasanPembatalan: z.string().min(1).max(500), catatanAdmin: z.string().max(500).optional() })` — **no `tanggalEfektifPembatalan`** |
| `src/services/perjalanan-dinas.service.ts` | `updatePerjalananDinasSchema` status enum add `'dibatalkan'`; new `cancelPerjalananDinasSchema` (mirror leave) |

### 6.3 Service Layer

| File | New/Modified Functions |
|------|------------------------|
| `src/services/leave.service.ts` | **New**: `cancelLeaveRequestApproval(id, adminId, input)` — transactional, restores cuti balance, writes audit log, sets 3 new fields with `dibatalkanPada = getCurrentJakartaDateTime()`; **Modify**: `getLeaveStats()` exclude `dibatalkan` from approved count or add separate count |
| `src/services/perjalanan-dinas.service.ts` | **New**: `cancelPerjalananDinasApproval(id, adminId, input)` — transactional (mirror leave), **add audit logging** (currently missing!), sets 3 new fields with `dibatalkanPada = getCurrentJakartaDateTime()`; **Modify**: `getPending...` exclude `dibatalkan` |
| `src/services/attendance.service.ts` | **Modify**: `processCheckIn`, `processCheckOut`, `processCheckOutLembur` — when existing attendance row has status `izin`/`sakit`/`cuti` AND `jamMasuk` is null AND `dikoreksi` = false, query linked `leave_requests` to check if `status = 'dibatalkan'` AND `dibatalkanPada <= attendance date` (Jakarta) → allow check-in (Opsi A logic). No changes for travel (automatic via status change). |

### 6.4 API Routes (Admin)

| File | Changes |
|------|---------|
| `src/app/api/admin/leave-requests/[id]/route.ts` | PUT handler: branch on `input.status === 'dibatalkan'` → call `cancelLeaveRequestApproval()`; validate with new schema |
| `src/app/api/admin/perjalanan-dinas/[id]/route.ts` | PUT handler: branch on `input.status === 'dibatalkan'` → call `cancelPerjalananDinasApproval()`; validate with new schema |

### 6.5 Frontend — Admin Approval Page

| File | Changes |
|------|---------|
| `src/components/absensi/screens/AdminScreens1.tsx` | In `PersetujuanPengajuan`: <br>• Show "Batalkan" button when `selected.status === 'approved' || selected.status === 'disetujui'` <br>• New confirmation dialog: **required `alasanPembatalan` (TextArea, max 500, mirror reject pattern)**, optional `catatanAdmin` — **NO date picker (Opsi A)** <br>• Call PUT `/api/admin/leave-requests/${id}` or `/api/admin/perjalanan-dinas/${id}` with `status: 'dibatalkan'` + `alasanPembatalan` (+ `catatanAdmin`) <br>• Refresh list on success |

### 6.6 Frontend — Employee History & Dashboard

| File | Changes |
|------|---------|
| `src/components/absensi/screens/RiwayatScreens.tsx` | `StatusBadge` component: add case for `dibatalkan` → badge variant `destructive`/`secondary` with label "Dibatalkan Admin" |
| `src/components/absensi/screens/DashboardAdmin.tsx` | KPI cards: ensure `dibatalkan` requests not counted as `approved`/`disetujui` in pending/approved stats |
| `src/services/leave.service.ts` | `getLeaveStats()`: add `dibatalkanCount` or filter out from `approvedCount` |

---

## 7. DATABASE & API DESIGN

### 7.1 Prisma Schema Changes (Exact)

```prisma
enum LeaveRequestStatus {
  pending
  approved
  rejected
  dibatalkan    // NEW
}

enum PerjalananDinasStatus {
  pending
  disetujui
  ditolak
  dibatalkan    // NEW
}

model LeaveRequest {
  // ... existing fields ...
  status              LeaveRequestStatus   @default(pending)
  // NEW fields:
  dibatalkanOlehId    String?              @map("dibatalkan_oleh_id")
  dibatalkanOleh      Employee?            @relation("LeaveRequestCancelledBy", fields: [dibatalkanOlehId], references: [id], onDelete: SetNull)
  dibatalkanPada      DateTime?            @map("dibatalkan_pada")   // Jakarta timestamp = effective date (Opsi A)
  alasanPembatalan    String?              @map("alasan_pembatalan")
  // ... rest unchanged ...
}

model PerjalananDinasRequest {
  // ... existing fields ...
  status              PerjalananDinasStatus @default(pending)
  // NEW fields (same names):
  dibatalkanOlehId    String?              @map("dibatalkan_oleh_id")
  dibatalkanOleh      Employee?            @relation("TravelRequestCancelledBy", fields: [dibatalkanOlehId], references: [id], onDelete: SetNull)
  dibatalkanPada      DateTime?            @map("dibatalkan_pada")   // Jakarta timestamp = effective date (Opsi A)
  alasanPembatalan    String?              @map("alasan_pembatalan")
  // ... rest unchanged ...
}
```

### 7.2 API Request/Response

**PUT `/api/admin/leave-requests/[id]`** (Admin only)
```json
// Request body for cancellation:
{
  "status": "dibatalkan",
  "alasanPembatalan": "Karyawan sudah kembali kerja sejak kemarin via WA",
  "catatanAdmin": "Dibatalkan per permintaan karyawan"
}

// Success response: 200 with updated request object including new fields
```

**PUT `/api/admin/perjalanan-dinas/[id]`** (Admin only) — identical shape

### 7.3 Migration Strategy & Conflict Audit

**Migration file**: `prisma/migrations/YYYYMMDDHHMMSS_add_cancellation_fields/migration.sql`

**Operations**: 
1. `ALTER TYPE "LeaveRequestStatus" ADD VALUE 'dibatalkan';`
2. `ALTER TYPE "PerjalananDinasStatus" ADD VALUE 'dibatalkan';`
3. Add 3 nullable columns to each table
4. Add foreign key constraints for `dibatalkanOlehId`
5. Create indexes on `dibatalkanPada` for query performance

**Conflict Audit with Existing Branch Migrations:**
- `20261213120000_add_perjalanan_dinas_requests` — creates `perjalanan_dinas_requests` table; new migration adds columns to it — **no conflict**
- `20261213130000_backfill_sessions` — sessions table; unrelated — **no conflict**
- `20261213140000_add_request_attachments` — adds attachment fields; unrelated — **no conflict**
- **No conflicting enum modifications** in existing migrations
- **Safe to apply** after current branch migrations

---

## 8. RISK AUDIT & SPECIAL CASES

| Risk Scenario | Analysis | Mitigation |
|---------------|----------|------------|
| **In-progress request cancelled** (today within period) | Cancellation date = today (Jakarta). Past days keep attendance rows. Future days: travel block removed, leave rows exist but check-in logic allows check-in (Option B). Employee checks in today → gets `hadir`/`terlambat`. | Service sets `dibatalkanPada = getCurrentJakartaDateTime()`. UI defaults to today, no picker. |
| **Cancelled before request starts** | All days in period: obligation returns. Attendance rows exist for future days (created at approval). Check-in logic (Option B) allows check-in since request is cancelled. | No special handling needed — natural consequence. |
| **Cancelled after request ends** | Pure audit trail. No attendance impact. | Allow but warn in UI: "Pengajuan sudah berakhir, pembatalan hanya untuk catatan audit." |
| **Single-day request cancelled** | Same logic. Cancellation date = that day or today. | No special case. |
| **Overlapping holidays** | Holiday logic unchanged. If cancelled day is holiday → no check-in expected anyway. | No special case. |
| **Request with actual attendance data** (employee checked in during approved leave) | **Critical**: This should not happen normally (exemption prevents check-in for travel; leave rows exist for izin/sakit/cuti). If it does (manual override?), attendance row remains per Rule J. | Document: cancellation does not delete/alter existing attendance. Admin should verify no check-ins exist before cancelling. |
| **Dates already in finalized reports** | Reports read `attendances` — untouched. Historical numbers stable. | No action needed. |
| **Repeated/concurrent cancellations** | Status guard: only `approved`/`disetujui` → `dibatalkan`. Second attempt throws "Pengajuan sudah dibatalkan" (Rule L). | Service checks `status === 'dibatalkan'` before proceeding. |
| **Dashboard/report KPI impact** | `getLeaveStats()` must exclude `dibatalkan` from `approvedCount`. Add `dibatalkanCount` if needed. | Update stats service. |
| **Pre-existing attendance rows for future dates (leave)** | **Critical finding**: rows exist with status `izin`/`sakit`/`cuti`. Option B (check request status at check-in) handles this without modifying attendance. | Implement Option B in `processCheckIn`/`processCheckOut`. |
| **Travel upserted attendance rows remain** | Upserted `perjalanan-dinas` rows stay in DB but don't block check-in (block is status-based). | No action needed — consistent with Rule J. |

---

## 9. IMPLEMENTATION PHASES

### Phase 1: Database & Core Types (Foundation)
- [ ] Prisma schema changes (enums + 6 new columns + 2 FKs + indexes)
- [ ] Run `npm run db:migrate` to generate migration
- [ ] Run `npm run db:generate` to update Prisma Client
- [ ] Update validation schemas (`leave.validation.ts`, `perjalanan-dinas.service.ts`)

### Phase 2: Service Layer (Business Logic)
- [ ] `leave.service.ts`: `cancelLeaveRequestApproval()` with transaction, cuti balance restoration, audit log
- [ ] `perjalanan-dinas.service.ts`: `cancelPerjalananDinasApproval()` with transaction, **add audit logging** (fix asymmetry), no balance logic
- [ ] Both: validate status guard (`approved`/`disetujui` only), set `dibatalkanPada = getCurrentJakartaDateTime()`
- [ ] Update `getLeaveStats()` to handle `dibatalkan`
- [ ] **Modify `attendance.service.ts`**: `processCheckIn`, `processCheckOut`, `processCheckOutLembur` — when existing attendance row has status `izin`/`sakit`/`cuti` AND `jamMasuk` is null AND `dikoreksi` = false, query linked `leave_requests` to check if `status = 'dibatalkan'` AND `dibatalkanPada <= attendance date` (Jakarta) → allow check-in (Opsi A logic). No changes for travel (automatic via status change).

### Phase 3: Admin API Routes
- [ ] `src/app/api/admin/leave-requests/[id]/route.ts`: PUT branch for `dibatalkan`
- [ ] `src/app/api/admin/perjalanan-dinas/[id]/route.ts`: PUT branch for `dibatalkan`
- [ ] Input validation with new schemas
- [ ] Error handling: 400 for invalid status transition, 404 for not found, 403 for non-admin

### Phase 4: Admin UI (PersetujuanPengajuan)
- [ ] "Batalkan" button in detail panel (conditional: status === `approved` || `disetujui`)
- [ ] Confirmation dialog: required `alasanPembatalan` (TextArea, max 500, mirror reject pattern), optional `catatanAdmin` — **NO date picker (Opsi A)**
- [ ] Loading state, error toast, success toast, list refresh
- [ ] Disable button for `dibatalkan` status (Rule L)

### Phase 5: Employee-Facing Updates
- [ ] `RiwayatScreens.tsx`: `StatusBadge` for `dibatalkan` → "Dibatalkan Admin"
- [ ] `DashboardAdmin.tsx`: KPI cards exclude `dibatalkan` from approved counts
- [ ] Optional: `RiwayatKehadiran` — no change needed (reads attendance, not request status)

### Phase 6: Testing & Verification
- [ ] Unit tests for cancellation services (status transitions, balance restoration, audit log)
- [ ] Integration tests for API routes (auth, validation, error cases)
- [ ] E2E: Admin cancels travel → check-in works on cancellation date
- [ ] E2E: Admin cancels cuti → sisaCuti restored
- [ ] E2E: Admin cancels leave → check-in allowed on/after cancellation date (Option B)
- [ ] Report verification: historical months unchanged, current month reflects cancellation date

---

## 10. OPEN DECISIONS REQUIRING USER CONFIRMATION

| Decision | Options | Recommendation |
|----------|---------|----------------|
| **Attendance check-in logic for cancelled leave** | A) Add `requestStatus` to attendance (schema change)<br>B) Check leave request status at check-in time (no attendance schema change) — **Opsi A selected**<br>C) Don't create future attendance at approval (behavioral change) | **B (Opsi A implementation)** — minimizes schema changes, keeps attendance immutable, consistent with travel pattern. Check-in logic queries `leave_requests` when encountering `izin`/`sakit`/`cuti` rows with no check-in activity and not admin-corrected. |
| **Cuti balance restoration scope** | A) Full `durasiHari` restored always<br>B) Only working days from cancellation date onward restored<br>C) No restoration (admin manually adjusts) | **A** — simplest, matches "approval deducted full working days; cancellation restores full working days" |
| **Travel audit logging (pre-existing gap)** | A) Add audit log for travel approval/rejection NOW (in same PR)<br>B) Only add for cancellation<br>C) Separate PR for travel audit logging | **A** — asymmetry is a bug; fix it now since we're touching travel approval flow |
| **Status label in UI** | A) "Dibatalkan Admin"<br>B) "Dibatalkan"<br>C) "Dibatalkan oleh Admin" | **A** — clear, matches Rule B "status baru `Dibatalkan Admin`" |
| **Soft delete vs hard status** | A) New status `dibatalkan` (this plan)<br>B) Reuse `rejected`/`ditolak` with metadata flag<br>C) Soft delete (`deletedAt`) | **A** — Rule B explicitly requires new status distinct from rejected |

---

## 11. ESTIMATED EFFORT

| Phase | Files Touched | Est. Hours |
|-------|---------------|------------|
| 1: DB & Types | `prisma/schema.prisma`, `leave.validation.ts`, `perjalanan-dinas.service.ts` | 2-3 |
| 2: Services | `leave.service.ts`, `perjalanan-dinas.service.ts`, `attendance.service.ts` (Option B) | 5-6 |
| 3: API Routes | 2 route files | 2-3 |
| 4: Admin UI | `AdminScreens1.tsx` | 3-4 |
| 5: Employee UI | `RiwayatScreens.tsx`, `DashboardAdmin.tsx` | 1-2 |
| 6: Testing | Test files (new) | 3-4 |
| **Total** | **~11 files + tests** | **16-22 hours** |

---

## 12. COMPLIANCE CHECKLIST (Rules A-L)

| Rule | Requirement | Addressed In Plan |
|------|-------------|-------------------|
| A | Admin-only, employee no access | Phase 3: `authenticate(request, ['admin'])` on PUT routes; no employee endpoint |
| B | New status `Dibatalkan Admin` | Phase 1: Enum + schema; Phase 4: UI label |
| C | Mandatory reason + audit trail | Phase 2: `alasanPembatalan` required; `createAdminActivityLog` with metadata |
| D | Jakarta timezone | Phase 2: `dibatalkanPada = getCurrentJakartaDateTime()`; stored as Jakarta DateTime |
| E | Effective date = cancellation date (Opsi A) | Phase 2: `dibatalkanPada = getCurrentJakartaDateTime()` when admin clicks; check-in logic uses it for dates on/after this value; attendance untouched |
| F | Request data & history safe | Phase 2: No attendance modification; soft delete not used |
| G | Holiday rules preserved | Phase 2: No changes to holiday services; `isNonWorkingDay` unchanged |
| H | No attendance modification | Phase 2: Explicit convention — cancellation services do not touch `attendances` |
| I | No auto `tidak-hadir` | Phase 2: No attendance creation on cancellation |
| J | No re-cancellation | Phase 2: Status guard `status === 'approved' || 'disetujui'` only; Phase 4: UI disables button |
| K | All 4 request types | Phase 1-2: Both tables have identical new fields & logic |
| L | Audit log for travel too | Phase 2: Add `createAdminActivityLog` call to travel cancellation (fixes pre-existing gap) |

---

## 13. CONCLUSION & NEXT STEPS

### Summary

The feature **cannot be implemented without database schema changes** — the existing structure lacks the status value, cancellation metadata fields required by business rules B, C, D. All other components (auth, unified list, UI patterns, audit logging for leave, attendance conventions, holiday logic) are already in place and reusable.

**Critical finding**: Leave requests create attendance rows for the **entire period (including future dates)** at approval time (status = `izin`/`sakit`/`cuti`, no check-in times, `dikoreksi`=false). Under **Opsi A** (cancellation date = today Jakarta when admin clicks), these pre-existing rows would block check-in on/after the cancellation date if left uninterpreted.

**Opsi A Technical Solution**: Attendance table remains **append-only and immutable** (Rule J). Check-in logic (`processCheckIn`/`processCheckOut`/`processCheckOutLembur`) is updated to recognize cancelled exemptions: when encountering an attendance row with status `izin`/`sakit`/`cuti` AND `jamMasuk` is null AND `dikoreksi`=false, query the linked `leave_requests` — if `status='dibatalkan'` AND `dibatalkanPada <= attendance date` (Jakarta), **allow check-in**. Protected rows (actual check-in occurred, admin-corrected) are never overridden. Travel cancellation is automatic — status change to `dibatalkan` removes the hard check-in block.

### Truly Necessary vs. Unnecessary

| Category | Items |
|----------|-------|
| **Truly Necessary (Must Do)** | Schema changes (enums + 6 columns + 2 FKs), 2 new service functions, attendance check-in logic update (Opsi A: query leave_requests when encountering izin/sakit/cuti rows with no check-in and not admin-corrected), 2 API route branches, 1 UI dialog (reason only, no date picker), status badge update, stats fix, travel audit logging fix |
| **Already Available (Reuse)** | Admin auth, unified request fetch, approval page layout, rejection reason UI pattern, leave audit logging, attendance date helpers, holiday services, employee delete (pending-only), travel hard block auto-removal |
| **Unnecessary (Do Not Do)** | Modify attendance rows, auto-create `tidak-hadir`, new endpoints, table merge, webhooks, employee cancellation UI, separate effective-date field, attendance schema changes, Option A/C alternatives |

### Recommended Next Step

**User approval to proceed with implementation** (Phase 1: Database migration). Once approved, I will:
1. Create the Prisma migration
2. Update validation schemas
3. Implement service layer with transactions (including Option B check-in logic)
4. Add API route handlers
5. Build the admin UI cancellation dialog (reason only, Opsi A)
6. Update employee history badge and dashboard stats
7. Write tests and verify

---

**Report saved as:** `CANCELLATION_APPROVAL_AUDIT_PLAN.md`  
**Branch:** `feature/perubahan-baru`  
**Status:** Awaiting user approval to begin implementation.