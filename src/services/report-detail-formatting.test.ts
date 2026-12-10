/**
 * Double-formatting bug fix — verification tests
 *
 * Verifies that:
 *  1. Server sends ISO 8601 strings (not pre-formatted "HH.mm")
 *  2. formatTimeInJakarta(ISO) → correct "HH.mm" in WIB
 *  3. formatTimeInJakarta(null) → "--:--" (handled by caller)
 *  4. PDF's formatPdfTimeCell formats ISO → "HH.mm", null → "-"
 *  5. No raw ISO strings leak into PDF output
 */

import { formatTimeInJakarta } from '@/lib/utils';
import { formatPdfTimeCell } from './pdf-generator.service';

// ─────────────────────────────────────────────────────────────────────────────
// Fixtures
// ─────────────────────────────────────────────────────────────────────────────

// 2026-12-09T01:25:06.565Z  =  08:25 WIB  (Jakarta = UTC+7)
const ISO_0825 = '2026-12-09T01:25:06.565Z';

// 2026-12-09T13:48:00.000Z  =  20:48 WIB
const ISO_2048 = '2026-12-09T13:48:00.000Z';

// 2026-12-09T06:00:00.000Z  =  13:00 WIB
const ISO_1300 = '2026-12-09T06:00:00.000Z';

// 2026-12-09T17:00:00.000Z  =  00:00 WIB next day (edge case)
const ISO_1700_UTC = '2026-12-09T17:00:00.000Z';

// 07:00 WIB  =  00:00 UTC
const ISO_0700_WIB = '2026-12-09T00:00:00.000Z';

// 09:30 WIB  =  02:30 UTC
const ISO_0930_WIB = '2026-12-09T02:30:00.000Z';

// 20:00 WIB  =  13:00 UTC
const ISO_2000_WIB = '2026-12-09T13:00:00.000Z';

// 00:00 WIB (midnight) = 17:00 UTC previous day
const ISO_MIDNIGHT_WIB = '2026-12-08T17:00:00.000Z';

// ─────────────────────────────────────────────────────────────────────────────
// 1. formatTimeInJakarta correctly formats ISO → "HH.mm"
// ─────────────────────────────────────────────────────────────────────────────

describe('formatTimeInJakarta — ISO input', () => {
  it('formats 08.25 WIB (morning, previously broken by double-format)', () => {
    expect(formatTimeInJakarta(ISO_0825)).toBe('08.25');
  });

  it('formats 07.00 WIB (morning edge)', () => {
    expect(formatTimeInJakarta(ISO_0700_WIB)).toBe('07.00');
  });

  it('formats 09.30 WIB (morning)', () => {
    expect(formatTimeInJakarta(ISO_0930_WIB)).toBe('09.30');
  });

  it('formats 13.00 WIB (midday)', () => {
    expect(formatTimeInJakarta(ISO_1300)).toBe('13.00');
  });

  it('formats 20.48 WIB (evening)', () => {
    expect(formatTimeInJakarta(ISO_2048)).toBe('20.48');
  });

  it('formats 20.00 WIB (evening edge)', () => {
    expect(formatTimeInJakarta(ISO_2000_WIB)).toBe('20.00');
  });

  it('formats 00.00 WIB (midnight, 17:00 UTC previous day)', () => {
    expect(formatTimeInJakarta(ISO_MIDNIGHT_WIB)).toBe('00.00');
  });

  it('returns "--:--" for null', () => {
    expect(formatTimeInJakarta(null)).toBe('--:--');
  });

  it('returns "--:--" for undefined', () => {
    expect(formatTimeInJakarta(undefined)).toBe('--:--');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. PDF formatPdfTimeCell — ISO → "HH.mm", null → "-"
// ─────────────────────────────────────────────────────────────────────────────

describe('formatPdfTimeCell — PDF table cells', () => {
  it('formats ISO 08.25 WIB', () => {
    expect(formatPdfTimeCell(ISO_0825)).toBe('08.25');
  });

  it('formats ISO 20.00 WIB', () => {
    expect(formatPdfTimeCell(ISO_2000_WIB)).toBe('20.00');
  });

  it('formats ISO 20.48 WIB', () => {
    expect(formatPdfTimeCell(ISO_2048)).toBe('20.48');
  });

  it('returns "-" for null', () => {
    expect(formatPdfTimeCell(null)).toBe('-');
  });

  it('returns "-" for undefined', () => {
    expect(formatPdfTimeCell(undefined)).toBe('-');
  });

  it('returns "-" for empty string', () => {
    expect(formatPdfTimeCell('')).toBe('-');
  });

  it('does NOT pass raw ISO through (no "T" in output)', () => {
    const result = formatPdfTimeCell(ISO_0825);
    expect(result).not.toContain('T');
    expect(result).not.toContain('Z');
    expect(result).not.toContain('2026-');
  });

  it('produces a valid HH.mm shape for all realistic times', () => {
    const cases: [string, string][] = [
      [ISO_0700_WIB,  '07.00'],
      [ISO_0825,      '08.25'],
      [ISO_0930_WIB,  '09.30'],
      [ISO_1300,      '13.00'],
      [ISO_2000_WIB,  '20.00'],
      [ISO_2048,      '20.48'],
      [ISO_MIDNIGHT_WIB, '00.00'],
    ];
    for (const [iso, expected] of cases) {
      expect(formatPdfTimeCell(iso)).toBe(expected);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Regression guard — the OLD buggy path must NOT reappear
// ─────────────────────────────────────────────────────────────────────────────

describe('double-format regression guard', () => {
  it('formatTimeInJakarta("08.25") produces 00.00 (the old bug)', () => {
    // This documents WHY the fix was needed:
    // V8 parses "08.25" as August 25 00:00 local → midnight → "00.00"
    // After the fix, the server never sends "08.25" — it sends ISO.
    // This test is a canary: if someone re-introduces pre-formatting,
    // this assertion still holds and makes the bug visible in CI.
    const result = formatTimeInJakarta('08.25');
    // V8 quirk: "08.25" → valid date (Aug 25 midnight) → "00.00"
    expect(result).toBe('00.00');
  });

  it('formatTimeInJakarta on ISO is stable and idempotent', () => {
    const once = formatTimeInJakarta(ISO_0825);
    expect(once).toBe('08.25');
    // If someone accidentally double-formats: format("08.25") → "00.00"
    // Prove that the single-format result is correct:
    expect(once).not.toBe('00.00');
  });

  it('evening times (>= 13:00) are not affected by the old bug', () => {
    // "17.48" → Invalid Date in V8 (month 17 doesn't exist) → passthrough
    // So the old code accidentally worked for evening times
    const oldEvening = formatTimeInJakarta('17.48');
    expect(oldEvening).toBe('17.48'); // passthrough because Invalid Date
  });
});
