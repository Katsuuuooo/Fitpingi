import { isValidIsoDate } from '../date/logicalDate';
import { addIsoDays, isValidPlannedTimeLocal } from '../planner/scheduler';

// ============================================================================
// Pure Nutrition Math & Logical-Date Logging Helpers (zero RN / Expo imports)
// ============================================================================

export type FoodUnitBase = '100g' | '100ml';
export type NutritionAmountUnit = 'g' | 'ml' | 'serving';

export interface FoodMacroBasis {
  kcalPer100: number;
  proteinPer100: number;
  carbsPer100: number;
  fatPer100: number;
  unitBase: FoodUnitBase;
  servingSizeBaseUnits: number | null;
}

export interface CalculatedEntryNutrients {
  gramsEquivalent: number;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface NutritionDayEntryInput {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface NutritionDayTargets {
  calorieTargetKcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
}

export interface NutritionDaySummary {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  remainingKcal: number | null;
  kcalProgress: number;
  proteinProgress: number;
  carbsProgress: number;
  fatProgress: number;
}

function round1(value: number): number {
  return Math.round(Math.max(0, value) * 10) / 10;
}

function safeProgress(actual: number, target: number | null): number {
  if (target === null || !Number.isFinite(target) || target <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(1, actual / target));
}

/**
 * Scales per-100g/ml food nutrition values by the logged amount (`g`, `ml`, or `serving`).
 */
export function calculateEntryNutrients(
  food: FoodMacroBasis,
  amountValue: number,
  amountUnit: NutritionAmountUnit,
): CalculatedEntryNutrients {
  if (!Number.isFinite(amountValue) || amountValue <= 0) {
    throw new RangeError('Die Menge muss größer als 0 sein.');
  }

  let baseUnits: number;
  if (amountUnit === 'serving') {
    if (
      food.servingSizeBaseUnits === null ||
      !Number.isFinite(food.servingSizeBaseUnits) ||
      food.servingSizeBaseUnits <= 0
    ) {
      throw new RangeError('Für dieses Lebensmittel ist keine Portionsgröße hinterlegt.');
    }
    baseUnits = amountValue * food.servingSizeBaseUnits;
  } else {
    baseUnits = amountValue;
  }

  const factor = baseUnits / 100;
  return {
    gramsEquivalent: round1(baseUnits),
    kcal: Math.round(Math.max(0, food.kcalPer100 * factor)),
    proteinG: round1(food.proteinPer100 * factor),
    carbsG: round1(food.carbsPer100 * factor),
    fatG: round1(food.fatPer100 * factor),
  };
}

/**
 * Aggregates daily nutrition entries against optional profile targets.
 */
export function summarizeNutritionDay(
  entries: readonly NutritionDayEntryInput[],
  targets: NutritionDayTargets,
): NutritionDaySummary {
  let kcalSum = 0;
  let proteinSum = 0;
  let carbsSum = 0;
  let fatSum = 0;

  for (const entry of entries) {
    kcalSum += Number.isFinite(entry.kcal) ? Math.max(0, entry.kcal) : 0;
    proteinSum += Number.isFinite(entry.proteinG) ? Math.max(0, entry.proteinG) : 0;
    carbsSum += Number.isFinite(entry.carbsG) ? Math.max(0, entry.carbsG) : 0;
    fatSum += Number.isFinite(entry.fatG) ? Math.max(0, entry.fatG) : 0;
  }

  const kcal = Math.round(kcalSum);
  const proteinG = round1(proteinSum);
  const carbsG = round1(carbsSum);
  const fatG = round1(fatSum);

  return {
    kcal,
    proteinG,
    carbsG,
    fatG,
    remainingKcal:
      targets.calorieTargetKcal !== null &&
      Number.isFinite(targets.calorieTargetKcal)
        ? Math.round(targets.calorieTargetKcal - kcal)
        : null,
    kcalProgress: safeProgress(kcal, targets.calorieTargetKcal),
    proteinProgress: safeProgress(proteinG, targets.proteinG),
    carbsProgress: safeProgress(carbsG, targets.carbsG),
    fatProgress: safeProgress(fatG, targets.fatG),
  };
}

/**
 * Formats an epoch timestamp into local `HH:MM` (`00:00`..`23:59`).
 */
export function formatLocalTimeHHMM(epochMs: number): string {
  const d = new Date(epochMs);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * Converts a logical `04:00`-cutoff date (`YYYY-MM-DD`) and local clock time (`HH:MM`)
 * into an epoch-ms timestamp whose `computeLogicalDate(ts)` strictly equals `logicalDate`.
 * Times `00:00`..`03:59` are placed on the following Gregorian calendar day.
 */
export function resolveLoggedAtForLogicalDate(
  logicalDate: string,
  hhmm: string,
): number {
  if (!isValidIsoDate(logicalDate)) {
    throw new RangeError('Ungültiges Datum (Format: JJJJ-MM-TT).');
  }
  if (!isValidPlannedTimeLocal(hhmm)) {
    throw new RangeError('Ungültige Uhrzeit (Format: HH:MM, z. B. 12:30).');
  }
  const hour = Number(hhmm.slice(0, 2));
  const minute = Number(hhmm.slice(3, 5));
  const calendarDate = hour < 4 ? addIsoDays(logicalDate, 1) : logicalDate;
  const year = Number(calendarDate.slice(0, 4));
  const month = Number(calendarDate.slice(5, 7));
  const day = Number(calendarDate.slice(8, 10));
  const d = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (year < 100) {
    d.setFullYear(year, month - 1, day);
  }
  return d.getTime();
}

/**
 * Formats a German numeric value with comma decimal separator (`12,5`, `150`).
 */
export function formatDecimalDe(value: number, maxDecimals = 1): string {
  if (!Number.isFinite(value)) {
    return '0';
  }
  const factor = Math.pow(10, maxDecimals);
  const rounded = Math.round(value * factor) / factor;
  return String(rounded).replace('.', ',');
}

/**
 * Parses German or English decimal input (`12,5` or `12.5`).
 */
export function parseLocaleNumber(raw: string): number | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) {
    return null;
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

/**
 * Formats a logged food amount concisely in German (`150 g`, `250 ml`, `2 Stück`).
 */
export function formatAmountLabelDe(
  amountValue: number,
  amountUnit: NutritionAmountUnit,
  servingName?: string | null,
): string {
  const num = formatDecimalDe(amountValue, 1);
  if (amountUnit === 'serving') {
    const label = servingName?.trim() || 'Portion';
    return `${num} ${label}`;
  }
  return `${num} ${amountUnit}`;
}
