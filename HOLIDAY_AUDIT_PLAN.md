# Holiday Management Audit & Implementation Plan

## Audit Summary

### Current State
- **Holiday storage**: `tanggalMulai`/`tanggalSelesai` as UTC-midnight instants; `jenis` in ('rutin', 'nasional', 'khusus', 'collective_leave')
- **Soft delete column exists**: `deletedAt` on `holidays` table, but `deleteHoliday` service does HARD delete
- **No audit logging** on holiday CRUD operations
- **No attendance impact checks** on edit/delete
- **No time-status display** (Mendatang/Berlangsung/Selesai) in UI
- **Reports recompute dynamically** from current holiday data ✅
- **Routine holidays** isolated via separate service/endpoint; blocked from `[id]` route

### Files to Modify

| File | Changes Needed |
|------|----------------|
| `src/services/holiday.service.ts` | Switch `deleteHoliday` to soft delete; add impact check; add audit logging helper |
| `src/app/api/admin/holidays/[id]/route.ts` | Add audit logs on PUT/DELETE; impact check on DELETE; call soft delete |
| `src/app/api/admin/holidays/route.ts` | Add audit log on POST (create) |
| `src/validations/holiday.validation.ts` | Already has `deletedAt` field ✅ |
| `src/components/absensi/screens/AdminScreens3.tsx` | Add status badges; impact warning in delete modal; attendance count display |
| `src/lib/utils.ts` | Add `getHolidayTimeStatus` function for Mendatang/Berlangsung/Selesai |
| `src/services/report.service.ts` | Verify dynamic recompute (already does) ✅ |

---

## Implementation Tasks

### 1. Time Status Utility (`src/lib/utils.ts`)
- Add `getHolidayTimeStatus(tanggalMulai, tanggalSelesai): 'Mendatang' | 'Berlangsung' | 'Selesai'`
- Uses Asia/Jakarta timezone via existing `getJakartaDayBounds`/`getJakartaDayStart`

### 2. Holiday Service Updates (`src/services/holiday.service.ts`)
- Modify `deleteHoliday` → soft delete: `update({ where: { id }, data: { deletedAt: new Date() } })`
- Add `checkHolidayAttendanceImpact(holidayId, dateRange?)` - counts attendances in range
- Add `createHolidayAuditLog(adminId, action, before, after)` helper using existing pattern
- Update `updateHoliday` to return before/after for audit

### 3. API Routes Updates
- `POST /api/admin/holidays`: Call audit log after create
- `PUT /api/admin/holidays/[id]`: Capture before state; call audit log after update with before/after
- `DELETE /api/admin/holidays/[id]`: Check attendance impact; if >0, require confirmation (or block with info); call audit log with before state; soft delete

### 4. UI Updates (`AdminScreens3.tsx`)
- Add status badge column in `HariLiburList` table using `getHolidayTimeStatus`
- Enhance delete confirmation modal:
  - Show attendance impact count
  - Warning if >0 attendances affected
  - Require explicit confirmation checkbox when impact >0
- Add filter by time status if needed

### 5. Verification
- Run `npx tsc --noEmit`
- Run `npm run lint`
- Run `npm test`
- Run `npm run build`
- Do NOT disturb dev server

---

## Detailed Implementation Order

1. **Add `getHolidayTimeStatus` to `utils.ts`** - pure utility, no dependencies
2. **Update `holiday.service.ts`** - soft delete, impact check, audit helper
3. **Update API routes** - audit logging on all mutations
4. **Update `AdminScreens3.tsx`** - status badges, enhanced delete modal
5. **Run tests & build** - verify no regressions

---

## Attendance Impact Check Logic

```typescript
// In holiday.service.ts
async function checkHolidayAttendanceImpact(holidayId: string, customRange?: { start: Date; end: Date }) {
  const holiday = await getHolidayById(holidayId);
  if (!holiday) return { count: 0, message: 'Holiday not found' };
  
  const start = customRange?.start || holiday.tanggalMulai;
  const end = customRange?.end || holiday.tanggalSelesai;
  
  // Count attendances where tanggal overlaps with holiday range
  // attendances.tanggal stored as 17:00 UTC of previous day = 00:00 WIB of target day
  const count = await db.attendances.count({
    where: {
      tanggal: {
        gte: new Date(start.getTime() - 24*60*60*1000), // day before start at 17:00 UTC
        lte: new Date(end.getTime()), // end day at 17:00 UTC
      },
      // Optionally filter statuses that matter (hadir, terlambat, lembur, etc.)
    },
  });
  
  return { count, message: count > 0 ? `${count} attendance record(s) in this holiday range` : 'No attendance records affected' };
}
```

---

## Audit Log Format

```typescript
// metadata JSON structure for holiday operations
{
  before: { nama, tanggalMulai, tanggalSelesai, jenis, keterangan, namaHari },
  after: { nama, tanggalMulai, tanggalSelesai, jenis, keterangan, namaHari }, // null for delete
  impact: { attendanceCount, warningMessage }
}
```

---

## Notes

- **No DB migrations needed** - `deletedAt` column already exists
- **No cron jobs** - time status computed on-the-fly
- **Past holidays retained** - soft delete preserves history for reports
- **Reports unaffected** - already recompute from current holiday data
- **Routine holidays unchanged** - separate service, blocked from [id] route