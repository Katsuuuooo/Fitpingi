export type BirthDatePrecision = 'full' | 'year';

const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_EPOCH_MS = 8_640_000_000_000_000;

/**
 * Computes the logical date (`YYYY-MM-DD`) using a local `04:00` cutoff.
 * Uses pure local calendar getters + `Date.UTC(y, m, day - 1)` so 23h/25h
 * DST transitions never shift the resulting calendar date.
 */
export function computeLogicalDate(epochMs: number): string {
  if (!Number.isFinite(epochMs) || Math.abs(epochMs) > MAX_EPOCH_MS) {
    throw new RangeError('Invalid timestamp');
  }
  const d = new Date(epochMs);
  let y = d.getFullYear();
  let m = d.getMonth(); // 0..11
  let day = d.getDate(); // 1..31
  if (d.getHours() < 4) {
    const prev = new Date(Date.UTC(y, m, day - 1));
    if (y >= 0 && y < 100) {
      prev.setUTCFullYear(y, m, day - 1);
    }
    if (!Number.isFinite(prev.getTime())) {
      throw new RangeError('Invalid timestamp');
    }
    y = prev.getUTCFullYear();
    m = prev.getUTCMonth();
    day = prev.getUTCDate();
  }
  const yearStr =
    y < 0 ? `-${String(-y).padStart(4, '0')}` : String(y).padStart(4, '0');
  return `${yearStr}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function getCurrentLogicalDate(nowMs: number = Date.now()): string {
  return computeLogicalDate(nowMs);
}

/**
 * Formats integer calendar parts into a strict `YYYY-MM-DD` string,
 * rejecting impossible calendar dates (e.g. Feb 29 in non-leap years).
 */
export function formatLocalIsoDate(
  year: number,
  month1Based: number,
  day: number,
): string {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month1Based) ||
    !Number.isInteger(day) ||
    year < 1 ||
    year > 9999 ||
    month1Based < 1 ||
    month1Based > 12 ||
    day < 1 ||
    day > 31
  ) {
    throw new RangeError(
      `Invalid calendar date parts: ${year}-${month1Based}-${day}`,
    );
  }
  const check = new Date(Date.UTC(year, month1Based - 1, day));
  if (year < 100) {
    check.setUTCFullYear(year);
  }
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month1Based - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new RangeError(
      `Invalid calendar date: ${year}-${month1Based}-${day}`,
    );
  }
  return `${String(year).padStart(4, '0')}-${String(month1Based).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Validates strict `YYYY-MM-DD` format and real proleptic Gregorian calendar
 * existence (year >= 1 to align with PostgreSQL `date`).
 */
export function isValidIsoDate(value: string): boolean {
  if (typeof value !== 'string') {
    return false;
  }
  const match = ISO_DATE_REGEX.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  if (year < 100) {
    check.setUTCFullYear(year);
  }
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

/**
 * Computes completed age in whole years relative to `referenceLogicalDate`.
 * For `precision === 'full'`, a Feb 29 birthday in a non-leap year is not yet
 * reached on `02-28` and is reached on `03-01`.
 */
export function computeAgeYears(
  birthDate: string,
  precision: BirthDatePrecision,
  referenceLogicalDate: string,
): number {
  if (!isValidIsoDate(birthDate)) {
    throw new RangeError(`Invalid birth date: ${birthDate}`);
  }
  if (!isValidIsoDate(referenceLogicalDate)) {
    throw new RangeError(`Invalid reference logical date: ${referenceLogicalDate}`);
  }

  const birthYear = Number(birthDate.slice(0, 4));
  const birthMonth = Number(birthDate.slice(5, 7));
  const birthDay = Number(birthDate.slice(8, 10));

  const refYear = Number(referenceLogicalDate.slice(0, 4));
  const refMonth = Number(referenceLogicalDate.slice(5, 7));
  const refDay = Number(referenceLogicalDate.slice(8, 10));

  if (precision === 'year') {
    if (birthYear > refYear) {
      throw new RangeError('Birth date cannot be in the future');
    }
    return refYear - birthYear;
  }

  if (birthDate > referenceLogicalDate) {
    throw new RangeError('Birth date cannot be in the future');
  }

  const birthdayNotYetReached =
    refMonth < birthMonth || (refMonth === birthMonth && refDay < birthDay);
  return refYear - birthYear - (birthdayNotYetReached ? 1 : 0);
}
