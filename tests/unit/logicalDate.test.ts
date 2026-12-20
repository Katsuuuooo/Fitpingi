import { describe, expect, it } from 'vitest';
import {
  computeAgeYears,
  computeLogicalDate,
  formatLocalIsoDate,
  getCurrentLogicalDate,
  isValidIsoDate,
} from '@/domain/date/logicalDate';

function localMs(
  year: number,
  month1Based: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  ms = 0,
): number {
  return new Date(year, month1Based - 1, day, hour, minute, second, ms).getTime();
}

function getTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

describe('computeLogicalDate', () => {
  it('switches logical day strictly at 04:00:00.000 local time', () => {
    expect(computeLogicalDate(localMs(2026, 6, 15, 0, 0, 0, 0))).toBe('2026-06-14');
    expect(computeLogicalDate(localMs(2026, 6, 15, 3, 59, 59, 999))).toBe('2026-06-14');
    expect(computeLogicalDate(localMs(2026, 6, 15, 4, 0, 0, 0))).toBe('2026-06-15');
    expect(computeLogicalDate(localMs(2026, 6, 15, 23, 59, 59, 999))).toBe('2026-06-15');
  });

  it('handles March spring-forward (23h DST day) without shifting date', () => {
    // Europe/Berlin 2026-03-29: 01:59:59.999 CET -> 03:00:00.000 CEST
    const beforeJumpUtc = Date.UTC(2026, 2, 29, 0, 59, 59, 999);
    const afterJumpUtc = Date.UTC(2026, 2, 29, 1, 0, 0, 0);
    const beforeCutoffUtc = Date.UTC(2026, 2, 29, 1, 59, 59, 999);
    const atCutoffUtc = Date.UTC(2026, 2, 29, 2, 0, 0, 0);

    if (getTimeZone() === 'Europe/Berlin') {
      expect(new Date(beforeJumpUtc).getTimezoneOffset()).toBe(-60);
      expect(new Date(afterJumpUtc).getTimezoneOffset()).toBe(-120);
      expect(computeLogicalDate(beforeJumpUtc)).toBe('2026-03-28');
      expect(computeLogicalDate(afterJumpUtc)).toBe('2026-03-28');
      expect(computeLogicalDate(beforeCutoffUtc)).toBe('2026-03-28');
      expect(computeLogicalDate(atCutoffUtc)).toBe('2026-03-29');
    }

    expect(computeLogicalDate(localMs(2026, 3, 29, 1, 30, 0, 0))).toBe('2026-03-28');
    expect(computeLogicalDate(localMs(2026, 3, 29, 3, 59, 59, 999))).toBe('2026-03-28');
    expect(computeLogicalDate(localMs(2026, 3, 29, 4, 0, 0, 0))).toBe('2026-03-29');
  });

  it('handles October fall-back (25h DST day) including both 02:30 hours', () => {
    // Europe/Berlin 2026-10-25: 02:30 CEST (00:30Z) and 02:30 CET (01:30Z)
    const first0230Utc = Date.UTC(2026, 9, 25, 0, 30, 0, 0);
    const second0230Utc = Date.UTC(2026, 9, 25, 1, 30, 0, 0);
    const beforeCutoffUtc = Date.UTC(2026, 9, 25, 2, 59, 59, 999);
    const atCutoffUtc = Date.UTC(2026, 9, 25, 3, 0, 0, 0);

    if (getTimeZone() === 'Europe/Berlin') {
      expect(new Date(first0230Utc).getTimezoneOffset()).toBe(-120);
      expect(new Date(second0230Utc).getTimezoneOffset()).toBe(-60);
      expect(new Date(first0230Utc).getHours()).toBe(2);
      expect(new Date(second0230Utc).getHours()).toBe(2);
      expect(computeLogicalDate(first0230Utc)).toBe('2026-10-24');
      expect(computeLogicalDate(second0230Utc)).toBe('2026-10-24');
      expect(computeLogicalDate(beforeCutoffUtc)).toBe('2026-10-24');
      expect(computeLogicalDate(atCutoffUtc)).toBe('2026-10-25');
    }

    expect(computeLogicalDate(localMs(2026, 10, 25, 2, 30, 0, 0))).toBe('2026-10-24');
    expect(computeLogicalDate(localMs(2026, 10, 25, 3, 59, 59, 999))).toBe('2026-10-24');
    expect(computeLogicalDate(localMs(2026, 10, 25, 4, 0, 0, 0))).toBe('2026-10-25');
  });

  it('handles year rollover between 2025-12-31 and 2026-01-01', () => {
    expect(computeLogicalDate(localMs(2025, 12, 31, 23, 59, 59, 999))).toBe('2025-12-31');
    expect(computeLogicalDate(localMs(2026, 1, 1, 0, 0, 0, 0))).toBe('2025-12-31');
    expect(computeLogicalDate(localMs(2026, 1, 1, 3, 59, 59, 999))).toBe('2025-12-31');
    expect(computeLogicalDate(localMs(2026, 1, 1, 4, 0, 0, 0))).toBe('2026-01-01');
  });

  it('handles leap days and non-leap century boundaries', () => {
    expect(computeLogicalDate(localMs(2024, 3, 1, 2, 30, 0, 0))).toBe('2024-02-29');
    expect(computeLogicalDate(localMs(2024, 3, 1, 3, 59, 59, 999))).toBe('2024-02-29');
    expect(computeLogicalDate(localMs(2024, 3, 1, 4, 0, 0, 0))).toBe('2024-03-01');

    expect(computeLogicalDate(localMs(2023, 3, 1, 3, 59, 59, 999))).toBe('2023-02-28');
    expect(computeLogicalDate(localMs(2023, 3, 1, 4, 0, 0, 0))).toBe('2023-03-01');

    expect(computeLogicalDate(localMs(2100, 3, 1, 3, 59, 59, 999))).toBe('2100-02-28');
    expect(computeLogicalDate(localMs(2000, 3, 1, 3, 59, 59, 999))).toBe('2000-02-29');
  });

  it('handles 0, -0, and upper Date boundary', () => {
    const expectedEpoch = new Date(0).getHours() < 4 ? '1969-12-31' : '1970-01-01';
    expect(computeLogicalDate(0)).toBe(expectedEpoch);
    expect(computeLogicalDate(-0)).toBe(expectedEpoch);
    expect(computeLogicalDate(8_640_000_000_000_000)).toBe('275760-09-12');
  });

  it('preserves proleptic years 0..99 with 4-digit zero-padding across 04:00 cutoff', () => {
    const beforeCutoffYear50 = Date.parse('0050-05-10T02:00:00Z');
    const afterCutoffYear50 = Date.parse('0050-05-10T04:00:00Z');
    const beforeCutoffYear1 = Date.parse('0001-01-02T02:00:00Z');
    const beforeYear1Boundary = Date.parse('0001-01-01T02:00:00Z');
    const beforeYear0Boundary = Date.parse('0000-01-01T02:00:00Z');
    const year0LeapDay = Date.parse('0000-03-01T02:00:00Z');

    expect(computeLogicalDate(beforeCutoffYear50)).toBe('0050-05-09');
    expect(isValidIsoDate(computeLogicalDate(beforeCutoffYear50))).toBe(true);
    expect(computeLogicalDate(afterCutoffYear50)).toBe('0050-05-10');
    expect(isValidIsoDate(computeLogicalDate(afterCutoffYear50))).toBe(true);
    expect(computeLogicalDate(beforeCutoffYear1)).toBe('0001-01-01');
    expect(isValidIsoDate(computeLogicalDate(beforeCutoffYear1))).toBe(true);
    expect(computeLogicalDate(beforeYear1Boundary)).toBe('0000-12-31');
    expect(computeLogicalDate(beforeYear0Boundary)).toBe('-0001-12-31');
    expect(computeLogicalDate(year0LeapDay)).toBe('0000-02-29');
  });

  it('throws RangeError for non-finite or out-of-range timestamps', () => {
    const invalidInputs = [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      8_640_000_000_000_001,
      -8_640_000_000_000_001,
      // Under both UTC and Europe/Berlin, 00:xx/01:xx < 04:00 rolls past -8.64e15
      -8_640_000_000_000_000,
    ];
    for (const value of invalidInputs) {
      expect(() => computeLogicalDate(value)).toThrow(RangeError);
      expect(() => computeLogicalDate(value)).toThrow('Invalid timestamp');
    }
  });

  it('getCurrentLogicalDate delegates to computeLogicalDate', () => {
    const sample = localMs(2026, 4, 10, 3, 15, 0, 0);
    expect(getCurrentLogicalDate(sample)).toBe('2026-04-09');
  });
});

describe('formatLocalIsoDate', () => {
  it('formats valid calendar parts with zero padding', () => {
    expect(formatLocalIsoDate(2026, 1, 5)).toBe('2026-01-05');
    expect(formatLocalIsoDate(2024, 2, 29)).toBe('2024-02-29');
    expect(formatLocalIsoDate(50, 3, 7)).toBe('0050-03-07');
  });

  it('rejects impossible or out-of-range calendar dates', () => {
    expect(() => formatLocalIsoDate(2023, 2, 29)).toThrow(RangeError);
    expect(() => formatLocalIsoDate(2026, 13, 1)).toThrow(RangeError);
    expect(() => formatLocalIsoDate(2026, 0, 10)).toThrow(RangeError);
    expect(() => formatLocalIsoDate(2026, 1, 32)).toThrow(RangeError);
    expect(() => formatLocalIsoDate(2026.5, 1, 1)).toThrow(RangeError);
    expect(() => formatLocalIsoDate(0, 1, 1)).toThrow(RangeError);
  });
});

describe('isValidIsoDate', () => {
  it('accepts real strict YYYY-MM-DD dates', () => {
    expect(isValidIsoDate('2026-01-01')).toBe(true);
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2000-02-29')).toBe(true);
    expect(isValidIsoDate('1995-12-31')).toBe(true);
    expect(isValidIsoDate('0050-06-15')).toBe(true);
  });

  it('rejects non-existent calendar dates and malformed strings', () => {
    const invalid = [
      '2023-02-29',
      '2100-02-29',
      '2026-13-01',
      '2026-00-10',
      '2026-01-32',
      '2026-04-31',
      '0000-01-01',
      '2026-1-5',
      '2026-01-01T00:00:00Z',
      '01.01.2026',
      '',
    ];
    for (const candidate of invalid) {
      expect(isValidIsoDate(candidate)).toBe(false);
    }
  });
});

describe('computeAgeYears', () => {
  it('computes exact age for full birth dates before, on, and after birthday', () => {
    expect(computeAgeYears('1996-06-15', 'full', '2026-06-14')).toBe(29);
    expect(computeAgeYears('1996-06-15', 'full', '2026-06-15')).toBe(30);
    expect(computeAgeYears('1996-06-15', 'full', '2026-06-16')).toBe(30);
    expect(computeAgeYears('2026-06-15', 'full', '2026-06-15')).toBe(0);
  });

  it('handles Feb 29 birthdays in leap and non-leap years', () => {
    // Non-leap year 2025: not reached on 02-28, reached on 03-01
    expect(computeAgeYears('2000-02-29', 'full', '2025-02-28')).toBe(24);
    expect(computeAgeYears('2000-02-29', 'full', '2025-03-01')).toBe(25);

    // Leap year 2024: not reached on 02-28, reached on 02-29
    expect(computeAgeYears('2000-02-29', 'full', '2024-02-28')).toBe(23);
    expect(computeAgeYears('2000-02-29', 'full', '2024-02-29')).toBe(24);
  });

  it('uses year difference only when precision is year', () => {
    expect(computeAgeYears('1996-01-01', 'year', '2026-01-01')).toBe(30);
    expect(computeAgeYears('1996-01-01', 'year', '2026-12-31')).toBe(30);
    expect(computeAgeYears('2026-01-01', 'year', '2026-01-01')).toBe(0);
  });

  it('rejects future birth dates and invalid ISO dates', () => {
    expect(() => computeAgeYears('2026-06-16', 'full', '2026-06-15')).toThrow(RangeError);
    expect(() => computeAgeYears('2027-01-01', 'year', '2026-06-15')).toThrow(RangeError);
    expect(() => computeAgeYears('2023-02-29', 'full', '2026-06-15')).toThrow(RangeError);
    expect(() => computeAgeYears('1996-06-15', 'full', '2026-13-01')).toThrow(RangeError);
  });
});
