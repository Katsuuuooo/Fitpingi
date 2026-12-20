import {
  computeAgeYears,
  isValidIsoDate,
  type BirthDatePrecision,
} from '@/domain/date/logicalDate';

export type { BirthDatePrecision };

export type MifflinVariant = 'male' | 'female' | 'unspecified';

export type ActivityLevel =
  | 'sedentary'
  | 'light'
  | 'moderate'
  | 'active'
  | 'very_active'
  | 'custom';

export type GoalType = 'lose' | 'maintain' | 'gain';

export type MacroField = 'protein_g' | 'carbs_g' | 'fat_g';

export interface MacroTargets {
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

export interface MacroPinState {
  is_protein_fixed: boolean;
  is_carbs_fixed: boolean;
  is_fat_fixed: boolean;
}

export interface ProfileGoalInput {
  height_cm: number | null;
  weight_kg: number | null;
  birth_date: string | null;
  birth_date_precision: BirthDatePrecision;
  mifflin_variant: MifflinVariant;
  activity_level: ActivityLevel;
  activity_factor: number;
  goal_type: GoalType;
  goal_offset_kcal: number;
  calorie_target_kcal: number | null;
  is_calorie_manual_override: boolean;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  is_protein_fixed: boolean;
  is_carbs_fixed: boolean;
  is_fat_fixed: boolean;
}

export type GoalValidationErrorCode =
  | 'height_out_of_range'
  | 'weight_out_of_range'
  | 'birth_date_invalid'
  | 'birth_date_future'
  | 'activity_factor_out_of_range'
  | 'goal_offset_invalid'
  | 'calorie_target_required'
  | 'calorie_target_invalid'
  | 'macro_invalid'
  | 'protein_fat_exceeds_calories'
  | 'protein_carbs_exceeds_calories'
  | 'fat_carbs_exceeds_calories'
  | 'carbs_exceeds_calories'
  | 'macros_exceed_calories';

export interface GoalValidationError {
  code: GoalValidationErrorCode;
  field?: keyof ProfileGoalInput;
  message: string;
}

export type GoalWarningCode = 'estimated_calories_clamped_to_zero';

export interface GoalWarning {
  code: GoalWarningCode;
  message: string;
}

export interface EstimatedCaloriesResult {
  estimatedKcal: number;
  rawKcal: number;
  clampedToZero: boolean;
}

export interface GoalCalculationResult {
  macros: MacroTargets;
  pins: MacroPinState;
  calorie_target_kcal: number;
  is_calorie_manual_override: boolean;
  macroKcalSum: number;
  kcalDelta: number;
  errors: GoalValidationError[];
  warnings: GoalWarning[];
  canSave: boolean;
}

export interface GoalValidationResult {
  canSave: boolean;
  errors: GoalValidationError[];
  warnings: GoalWarning[];
}

export interface BmrInput {
  weightKg: number;
  heightCm: number;
  ageYears: number;
  mifflinVariant: MifflinVariant;
}

export interface EstimatedCaloriesInput {
  bmr: number;
  activityFactor: number;
  goalOffsetKcal: number;
}

export interface RecalculateMacrosInput {
  calorieTargetKcal: number;
  weightKg: number | null;
  current: MacroTargets;
  pins: MacroPinState;
  isCalorieManualOverride?: boolean;
}

export interface ApplyMacroEditInput {
  field: MacroField;
  value: number;
  current: MacroTargets;
  pins: MacroPinState;
  calorieTargetKcal: number;
  weightKg: number | null;
  isCalorieManualOverride?: boolean;
}

export const ACTIVITY_FACTOR_PRESETS: Readonly<
  Record<Exclude<ActivityLevel, 'custom'>, number>
> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
} as const;

export const DEFAULT_ACTIVITY_FACTOR = 1.55;
export const MIN_ACTIVITY_FACTOR = 1.0;
export const MAX_ACTIVITY_FACTOR = 3.0;
export const MAX_HEIGHT_CM = 300;
export const MAX_WEIGHT_KG = 500;
export const PG_INT32_MIN = -2_147_483_648;
export const PG_INT32_MAX = 2_147_483_647;
export const MAX_ATWATER_ROUNDING_KCAL = 4;
export const DEFAULT_GOAL_OFFSET_KCAL = 0;
export const DEFAULT_PROTEIN_G_PER_KG = 1.6;
export const DEFAULT_FAT_CALORIE_RATIO = 0.25;

export const ATWATER = {
  protein: 4,
  carbs: 4,
  fat: 9,
} as const;

export const ERROR_PROTEIN_FAT_OVERFLOW =
  'Protein + Fett übersteigt Kalorienziel';
export const ERROR_PROTEIN_CARBS_OVERFLOW =
  'Protein + Kohlenhydrate übersteigt Kalorienziel';
export const ERROR_FAT_CARBS_OVERFLOW =
  'Fett + Kohlenhydrate übersteigt Kalorienziel';
export const ERROR_CARBS_OVERFLOW = 'Kohlenhydrate übersteigen Kalorienziel';
export const ERROR_MACROS_OVERFLOW =
  'Makronährstoffe übersteigen das Kalorienziel';

export function createInitialGoalState(): ProfileGoalInput {
  return {
    height_cm: null,
    weight_kg: null,
    birth_date: null,
    birth_date_precision: 'full',
    mifflin_variant: 'unspecified',
    activity_level: 'moderate',
    activity_factor: DEFAULT_ACTIVITY_FACTOR,
    goal_type: 'maintain',
    goal_offset_kcal: DEFAULT_GOAL_OFFSET_KCAL,
    calorie_target_kcal: null,
    is_calorie_manual_override: true,
    protein_g: null,
    carbs_g: null,
    fat_g: null,
    is_protein_fixed: false,
    is_carbs_fixed: false,
    is_fat_fixed: false,
  };
}

export function getActivityFactorForLevel(
  level: ActivityLevel,
  currentFactor: number = DEFAULT_ACTIVITY_FACTOR,
): number {
  if (level === 'custom') {
    return currentFactor;
  }
  return ACTIVITY_FACTOR_PRESETS[level];
}

export function computeMacroKcal(macros: MacroTargets): number {
  return (
    ATWATER.protein * macros.protein_g +
    ATWATER.carbs * macros.carbs_g +
    ATWATER.fat * macros.fat_g
  );
}

/**
 * Computes resting metabolic rate using Mifflin-St-Jeor.
 * Returns `null` when `mifflinVariant === 'unspecified'` so the app never guesses.
 */
export function computeBmrMifflinStJeor({
  weightKg,
  heightCm,
  ageYears,
  mifflinVariant,
}: BmrInput): number | null {
  if (mifflinVariant === 'unspecified') {
    return null;
  }
  if (!Number.isFinite(weightKg) || weightKg <= 0 || weightKg > MAX_WEIGHT_KG) {
    throw new RangeError(
      `Weight must be in (0, ${MAX_WEIGHT_KG}], received: ${weightKg}`,
    );
  }
  if (!Number.isFinite(heightCm) || heightCm <= 0 || heightCm > MAX_HEIGHT_CM) {
    throw new RangeError(
      `Height must be in (0, ${MAX_HEIGHT_CM}], received: ${heightCm}`,
    );
  }
  if (!Number.isFinite(ageYears) || ageYears < 0) {
    throw new RangeError(`Age must be >= 0, received: ${ageYears}`);
  }

  const base = 10 * weightKg + 6.25 * heightCm - 5 * ageYears;
  return mifflinVariant === 'male' ? base + 5 : base - 161;
}

export function computeEstimatedCalories({
  bmr,
  activityFactor,
  goalOffsetKcal,
}: EstimatedCaloriesInput): EstimatedCaloriesResult {
  if (!Number.isFinite(bmr) || bmr < 0) {
    throw new RangeError(`BMR must be a finite number >= 0, received: ${bmr}`);
  }
  if (
    !Number.isFinite(activityFactor) ||
    activityFactor < MIN_ACTIVITY_FACTOR ||
    activityFactor > MAX_ACTIVITY_FACTOR
  ) {
    throw new RangeError(
      `Activity factor must be in [${MIN_ACTIVITY_FACTOR}, ${MAX_ACTIVITY_FACTOR}], received: ${activityFactor}`,
    );
  }
  if (!Number.isFinite(goalOffsetKcal)) {
    throw new RangeError(
      `Goal offset must be finite, received: ${goalOffsetKcal}`,
    );
  }

  const rawKcal = Math.round(bmr * activityFactor) + Math.round(goalOffsetKcal);
  const clampedToZero = rawKcal < 0;
  return {
    estimatedKcal: Math.max(0, rawKcal),
    rawKcal,
    clampedToZero,
  };
}

function assertNonNegativeFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be a finite number >= 0, received: ${value}`);
  }
}

function resolveDefaultProtein(
  weightKg: number | null,
  fallbackProteinG: number,
): number {
  if (
    weightKg !== null &&
    Number.isFinite(weightKg) &&
    weightKg > 0 &&
    weightKg <= MAX_WEIGHT_KG
  ) {
    return Math.round(DEFAULT_PROTEIN_G_PER_KG * weightKg);
  }
  return Math.max(0, Math.round(fallbackProteinG));
}

function computeDefaultFat(calorieTargetKcal: number): number {
  return Math.round(
    (DEFAULT_FAT_CALORIE_RATIO * calorieTargetKcal) / ATWATER.fat,
  );
}

/**
 * Computes default Atwater macro targets (`1.6 g/kg` protein, `25%` kcal fat,
 * remainder carbs), clamping carbs to `0` if `4P + 9F > kcal` (Conflict Rule 1).
 */
export function computeDefaultMacros(
  calorieTargetKcal: number,
  weightKg: number,
): MacroTargets {
  assertNonNegativeFinite(calorieTargetKcal, 'calorieTargetKcal');
  if (!Number.isFinite(weightKg) || weightKg <= 0 || weightKg > MAX_WEIGHT_KG) {
    throw new RangeError(
      `Weight must be in (0, ${MAX_WEIGHT_KG}], received: ${weightKg}`,
    );
  }

  const kcal = Math.round(calorieTargetKcal);
  const protein_g = Math.round(DEFAULT_PROTEIN_G_PER_KG * weightKg);
  const fat_g = computeDefaultFat(kcal);
  const remainingKcal =
    kcal - ATWATER.protein * protein_g - ATWATER.fat * fat_g;
  const carbs_g =
    remainingKcal < 0 ? 0 : Math.round(remainingKcal / ATWATER.carbs);

  return { protein_g, carbs_g, fat_g };
}

function buildResult(
  macros: MacroTargets,
  pins: MacroPinState,
  calorieTargetKcal: number,
  isCalorieManualOverride: boolean,
  errors: GoalValidationError[],
  warnings: GoalWarning[] = [],
): GoalCalculationResult {
  const macroKcalSum = computeMacroKcal(macros);
  return {
    macros,
    pins,
    calorie_target_kcal: calorieTargetKcal,
    is_calorie_manual_override: isCalorieManualOverride,
    macroKcalSum,
    kcalDelta: macroKcalSum - calorieTargetKcal,
    errors,
    warnings,
    canSave: errors.length === 0,
  };
}

/**
 * Deterministically recalculates unfixed macros after a calorie target change.
 *
 * Pin matrix:
 * - none: `P = round(1.6 * weight)`, `F = round(0.25 * kcal / 9)`, `C = rem / 4` (Rule 1)
 * - P only: keep `P`, `F = round(0.25 * kcal / 9)`, `C = rem / 4` (Rule 1)
 * - F only: keep `F`, `P = round(1.6 * weight)`, `C = rem / 4` (Rule 1)
 * - P + F: keep `P, F`, `C = rem / 4` (Rule 1)
 * - C only: keep `C`, anchor `P = round(1.6 * weight)` and solve `F = rem / 9`;
 *   if `4P + 4C > kcal` but `4C <= kcal`, drop `F = 0` and scale `P` to fit;
 *   if `4C > kcal`, clamp `P = 0, F = 0` and block save
 * - P + C: keep `P, C`, `F = rem / 9` (clamp `0` + block save if `4P + 4C > kcal`)
 * - F + C: keep `F, C`, `P = rem / 4` (clamp `0` + block save if `9F + 4C > kcal`)
 * - P + C + F: Conflict Rule 2 — auto-unlock `is_carbs_fixed = false` and solve as P + F
 */
export function recalculateMacrosForCalorieChange({
  calorieTargetKcal,
  weightKg,
  current,
  pins,
  isCalorieManualOverride = false,
}: RecalculateMacrosInput): GoalCalculationResult {
  assertNonNegativeFinite(calorieTargetKcal, 'calorieTargetKcal');
  assertNonNegativeFinite(current.protein_g, 'current.protein_g');
  assertNonNegativeFinite(current.carbs_g, 'current.carbs_g');
  assertNonNegativeFinite(current.fat_g, 'current.fat_g');

  if (
    weightKg !== null &&
    (!Number.isFinite(weightKg) || weightKg <= 0 || weightKg > MAX_WEIGHT_KG)
  ) {
    throw new RangeError(
      `Weight must be in (0, ${MAX_WEIGHT_KG}], received: ${weightKg}`,
    );
  }

  const kcal = Math.round(calorieTargetKcal);
  let protein_g = Math.round(current.protein_g);
  let carbs_g = Math.round(current.carbs_g);
  let fat_g = Math.round(current.fat_g);

  const nextPins: MacroPinState = {
    is_protein_fixed: pins.is_protein_fixed,
    is_carbs_fixed: pins.is_carbs_fixed,
    is_fat_fixed: pins.is_fat_fixed,
  };
  const errors: GoalValidationError[] = [];

  // Conflict Rule 2: direct calorie edit unlocks carbs so macros track kcal.
  if (
    nextPins.is_protein_fixed &&
    nextPins.is_carbs_fixed &&
    nextPins.is_fat_fixed
  ) {
    nextPins.is_carbs_fixed = false;
  }

  const pFixed = nextPins.is_protein_fixed;
  const cFixed = nextPins.is_carbs_fixed;
  const fFixed = nextPins.is_fat_fixed;

  if (!cFixed) {
    if (!pFixed) {
      protein_g = resolveDefaultProtein(weightKg, protein_g);
    }
    if (!fFixed) {
      fat_g = computeDefaultFat(kcal);
    }
    const remainingKcal =
      kcal - ATWATER.protein * protein_g - ATWATER.fat * fat_g;
    if (remainingKcal < 0) {
      carbs_g = 0;
      errors.push({
        code: 'protein_fat_exceeds_calories',
        field: 'calorie_target_kcal',
        message: ERROR_PROTEIN_FAT_OVERFLOW,
      });
    } else {
      carbs_g = Math.round(remainingKcal / ATWATER.carbs);
    }
  } else if (pFixed && !fFixed) {
    const remainingKcal =
      kcal - ATWATER.protein * protein_g - ATWATER.carbs * carbs_g;
    if (remainingKcal < 0) {
      fat_g = 0;
      errors.push({
        code: 'protein_carbs_exceeds_calories',
        field: 'calorie_target_kcal',
        message: ERROR_PROTEIN_CARBS_OVERFLOW,
      });
    } else {
      fat_g = Math.round(remainingKcal / ATWATER.fat);
      if (ATWATER.protein * protein_g + ATWATER.fat * fat_g > kcal) {
        fat_g = Math.floor(remainingKcal / ATWATER.fat);
      }
    }
  } else if (!pFixed && fFixed) {
    const remainingKcal =
      kcal - ATWATER.fat * fat_g - ATWATER.carbs * carbs_g;
    if (remainingKcal < 0) {
      protein_g = 0;
      errors.push({
        code: 'fat_carbs_exceeds_calories',
        field: 'calorie_target_kcal',
        message: ERROR_FAT_CARBS_OVERFLOW,
      });
    } else {
      protein_g = Math.round(remainingKcal / ATWATER.protein);
      if (ATWATER.protein * protein_g + ATWATER.fat * fat_g > kcal) {
        protein_g = Math.floor(remainingKcal / ATWATER.protein);
      }
    }
  } else {
    // Only carbs is fixed.
    const carbsKcal = ATWATER.carbs * carbs_g;
    if (carbsKcal > kcal) {
      protein_g = 0;
      fat_g = 0;
      errors.push({
        code: 'carbs_exceeds_calories',
        field: 'carbs_g',
        message: ERROR_CARBS_OVERFLOW,
      });
    } else {
      const targetProtein = resolveDefaultProtein(weightKg, protein_g);
      const remainingAfterPC = kcal - ATWATER.protein * targetProtein - carbsKcal;
      if (remainingAfterPC >= 0) {
        protein_g = targetProtein;
        fat_g = Math.round(remainingAfterPC / ATWATER.fat);
        if (ATWATER.protein * protein_g + ATWATER.fat * fat_g > kcal) {
          fat_g = Math.floor(remainingAfterPC / ATWATER.fat);
        }
      } else {
        fat_g = 0;
        protein_g = Math.round((kcal - carbsKcal) / ATWATER.protein);
        if (ATWATER.protein * protein_g + ATWATER.fat * fat_g > kcal) {
          protein_g = Math.floor((kcal - carbsKcal) / ATWATER.protein);
        }
      }
    }
  }

  return buildResult(
    { protein_g, carbs_g, fat_g },
    nextPins,
    kcal,
    isCalorieManualOverride,
    errors,
  );
}

/**
 * Applies a manual edit to one macro field and pins it.
 * Conflict Rule 2: when all 3 macros are fixed, recomputes
 * `calorie_target_kcal = 4P + 4C + 9F` and sets `is_calorie_manual_override = true`.
 */
export function applyMacroEdit({
  field,
  value,
  current,
  pins,
  calorieTargetKcal,
  weightKg,
  isCalorieManualOverride = false,
}: ApplyMacroEditInput): GoalCalculationResult {
  assertNonNegativeFinite(value, field);
  assertNonNegativeFinite(calorieTargetKcal, 'calorieTargetKcal');
  assertNonNegativeFinite(current.protein_g, 'current.protein_g');
  assertNonNegativeFinite(current.carbs_g, 'current.carbs_g');
  assertNonNegativeFinite(current.fat_g, 'current.fat_g');

  const roundedValue = Math.round(value);
  const nextMacros: MacroTargets = {
    protein_g: Math.round(current.protein_g),
    carbs_g: Math.round(current.carbs_g),
    fat_g: Math.round(current.fat_g),
    [field]: roundedValue,
  };
  const nextPins: MacroPinState = {
    is_protein_fixed:
      field === 'protein_g' ? true : pins.is_protein_fixed,
    is_carbs_fixed: field === 'carbs_g' ? true : pins.is_carbs_fixed,
    is_fat_fixed: field === 'fat_g' ? true : pins.is_fat_fixed,
  };

  // Conflict Rule 2: all 3 macros fixed -> kcal follows macros automatically.
  if (
    nextPins.is_protein_fixed &&
    nextPins.is_carbs_fixed &&
    nextPins.is_fat_fixed
  ) {
    const derivedKcal = computeMacroKcal(nextMacros);
    return buildResult(nextMacros, nextPins, derivedKcal, true, []);
  }

  return recalculateMacrosForCalorieChange({
    calorieTargetKcal,
    weightKg,
    current: nextMacros,
    pins: nextPins,
    isCalorieManualOverride,
  });
}

function isValidNonNegativeInt(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= PG_INT32_MAX;
}

/**
 * Validates profile goal inputs against `SCHEMA.md` §2.1 bounds and macro
 * conflict rules. Pass `referenceLogicalDate` to validate `birth_date` is not
 * in the future without reading wall-clock time.
 */
export function validateProfileGoalState(
  state: ProfileGoalInput,
  referenceLogicalDate?: string,
): GoalValidationResult {
  const errors: GoalValidationError[] = [];
  const warnings: GoalWarning[] = [];

  const hasValidHeight =
    state.height_cm !== null &&
    Number.isFinite(state.height_cm) &&
    state.height_cm > 0 &&
    state.height_cm <= MAX_HEIGHT_CM;
  if (state.height_cm !== null && !hasValidHeight) {
    errors.push({
      code: 'height_out_of_range',
      field: 'height_cm',
      message: `Körpergröße muss zwischen 1 und ${MAX_HEIGHT_CM} cm liegen`,
    });
  }

  const hasValidWeight =
    state.weight_kg !== null &&
    Number.isFinite(state.weight_kg) &&
    state.weight_kg > 0 &&
    state.weight_kg <= MAX_WEIGHT_KG;
  if (state.weight_kg !== null && !hasValidWeight) {
    errors.push({
      code: 'weight_out_of_range',
      field: 'weight_kg',
      message: `Gewicht muss zwischen 1 und ${MAX_WEIGHT_KG} kg liegen`,
    });
  }

  let computedAge: number | null = null;
  if (state.birth_date !== null) {
    if (!isValidIsoDate(state.birth_date)) {
      errors.push({
        code: 'birth_date_invalid',
        field: 'birth_date',
        message: 'Geburtsdatum ist ungültig',
      });
    } else if (referenceLogicalDate !== undefined) {
      if (!isValidIsoDate(referenceLogicalDate)) {
        throw new RangeError(
          `Invalid reference logical date: ${referenceLogicalDate}`,
        );
      }
      try {
        computedAge = computeAgeYears(
          state.birth_date,
          state.birth_date_precision,
          referenceLogicalDate,
        );
      } catch {
        errors.push({
          code: 'birth_date_future',
          field: 'birth_date',
          message: 'Geburtsdatum darf nicht in der Zukunft liegen',
        });
      }
    }
  }

  const hasValidActivityFactor =
    Number.isFinite(state.activity_factor) &&
    state.activity_factor >= MIN_ACTIVITY_FACTOR &&
    state.activity_factor <= MAX_ACTIVITY_FACTOR;
  if (!hasValidActivityFactor) {
    errors.push({
      code: 'activity_factor_out_of_range',
      field: 'activity_factor',
      message: `Aktivitätsfaktor muss zwischen ${MIN_ACTIVITY_FACTOR.toFixed(1)} und ${MAX_ACTIVITY_FACTOR.toFixed(1)} liegen`,
    });
  }

  const hasValidOffset =
    Number.isInteger(state.goal_offset_kcal) &&
    state.goal_offset_kcal >= PG_INT32_MIN &&
    state.goal_offset_kcal <= PG_INT32_MAX;
  if (!hasValidOffset) {
    errors.push({
      code: 'goal_offset_invalid',
      field: 'goal_offset_kcal',
      message: 'Kalorien-Anpassung muss eine ganze Zahl im gültigen Bereich sein',
    });
  }

  if (state.mifflin_variant === 'unspecified') {
    if (
      state.calorie_target_kcal === null ||
      !state.is_calorie_manual_override
    ) {
      errors.push({
        code: 'calorie_target_required',
        field: 'calorie_target_kcal',
        message:
          'Bei „Keine Angabe“ muss das Kalorienziel manuell eingegeben werden',
      });
    }
  }

  const hasAnyMacro =
    state.protein_g !== null ||
    state.carbs_g !== null ||
    state.fat_g !== null;
  if (
    state.calorie_target_kcal === null &&
    hasAnyMacro &&
    !errors.some((e) => e.code === 'calorie_target_required')
  ) {
    errors.push({
      code: 'calorie_target_required',
      field: 'calorie_target_kcal',
      message: 'Bitte gib ein Kalorienziel ein, wenn Makronährstoffe gesetzt sind',
    });
  }

  const hasValidCalories =
    state.calorie_target_kcal !== null &&
    isValidNonNegativeInt(state.calorie_target_kcal);
  if (state.calorie_target_kcal !== null && !hasValidCalories) {
    errors.push({
      code: 'calorie_target_invalid',
      field: 'calorie_target_kcal',
      message: 'Kalorienziel muss eine ganze Zahl im gültigen Bereich (>= 0) sein',
    });
  }

  const hasValidProtein =
    state.protein_g !== null && isValidNonNegativeInt(state.protein_g);
  if (state.protein_g !== null && !hasValidProtein) {
    errors.push({
      code: 'macro_invalid',
      field: 'protein_g',
      message: 'Protein muss eine ganze Zahl im gültigen Bereich (>= 0 g) sein',
    });
  }

  const hasValidCarbs =
    state.carbs_g !== null && isValidNonNegativeInt(state.carbs_g);
  if (state.carbs_g !== null && !hasValidCarbs) {
    errors.push({
      code: 'macro_invalid',
      field: 'carbs_g',
      message: 'Kohlenhydrate müssen eine ganze Zahl im gültigen Bereich (>= 0 g) sein',
    });
  }

  const hasValidFat =
    state.fat_g !== null && isValidNonNegativeInt(state.fat_g);
  if (state.fat_g !== null && !hasValidFat) {
    errors.push({
      code: 'macro_invalid',
      field: 'fat_g',
      message: 'Fett muss eine ganze Zahl im gültigen Bereich (>= 0 g) sein',
    });
  }

  if (hasValidCalories && state.calorie_target_kcal !== null) {
    const kcal = state.calorie_target_kcal;
    const roundingLimit = kcal + MAX_ATWATER_ROUNDING_KCAL;
    if (
      hasValidProtein &&
      hasValidFat &&
      state.protein_g !== null &&
      state.fat_g !== null &&
      ATWATER.protein * state.protein_g + ATWATER.fat * state.fat_g > kcal
    ) {
      errors.push({
        code: 'protein_fat_exceeds_calories',
        field: 'calorie_target_kcal',
        message: ERROR_PROTEIN_FAT_OVERFLOW,
      });
    } else if (
      state.is_protein_fixed &&
      state.is_carbs_fixed &&
      !state.is_fat_fixed &&
      hasValidProtein &&
      hasValidCarbs &&
      state.protein_g !== null &&
      state.carbs_g !== null &&
      ATWATER.protein * state.protein_g + ATWATER.carbs * state.carbs_g > kcal
    ) {
      errors.push({
        code: 'protein_carbs_exceeds_calories',
        field: 'calorie_target_kcal',
        message: ERROR_PROTEIN_CARBS_OVERFLOW,
      });
    } else if (
      state.is_fat_fixed &&
      state.is_carbs_fixed &&
      !state.is_protein_fixed &&
      hasValidFat &&
      hasValidCarbs &&
      state.fat_g !== null &&
      state.carbs_g !== null &&
      ATWATER.fat * state.fat_g + ATWATER.carbs * state.carbs_g > kcal
    ) {
      errors.push({
        code: 'fat_carbs_exceeds_calories',
        field: 'calorie_target_kcal',
        message: ERROR_FAT_CARBS_OVERFLOW,
      });
    } else if (
      state.is_carbs_fixed &&
      !state.is_protein_fixed &&
      !state.is_fat_fixed &&
      hasValidCarbs &&
      state.carbs_g !== null &&
      ATWATER.carbs * state.carbs_g > kcal
    ) {
      errors.push({
        code: 'carbs_exceeds_calories',
        field: 'carbs_g',
        message: ERROR_CARBS_OVERFLOW,
      });
    } else if (
      hasValidProtein &&
      hasValidCarbs &&
      state.protein_g !== null &&
      state.carbs_g !== null &&
      ATWATER.protein * state.protein_g + ATWATER.carbs * state.carbs_g >
        roundingLimit
    ) {
      errors.push({
        code: 'protein_carbs_exceeds_calories',
        field: 'calorie_target_kcal',
        message: ERROR_PROTEIN_CARBS_OVERFLOW,
      });
    } else if (
      hasValidFat &&
      hasValidCarbs &&
      state.fat_g !== null &&
      state.carbs_g !== null &&
      ATWATER.fat * state.fat_g + ATWATER.carbs * state.carbs_g > roundingLimit
    ) {
      errors.push({
        code: 'fat_carbs_exceeds_calories',
        field: 'calorie_target_kcal',
        message: ERROR_FAT_CARBS_OVERFLOW,
      });
    } else if (
      hasValidCarbs &&
      state.carbs_g !== null &&
      ATWATER.carbs * state.carbs_g > roundingLimit
    ) {
      errors.push({
        code: 'carbs_exceeds_calories',
        field: 'carbs_g',
        message: ERROR_CARBS_OVERFLOW,
      });
    } else if (
      hasValidProtein &&
      hasValidCarbs &&
      hasValidFat &&
      state.protein_g !== null &&
      state.carbs_g !== null &&
      state.fat_g !== null &&
      computeMacroKcal({
        protein_g: state.protein_g,
        carbs_g: state.carbs_g,
        fat_g: state.fat_g,
      }) > roundingLimit
    ) {
      errors.push({
        code: 'macros_exceed_calories',
        field: 'calorie_target_kcal',
        message: ERROR_MACROS_OVERFLOW,
      });
    }
  }

  if (
    !state.is_calorie_manual_override &&
    state.mifflin_variant !== 'unspecified' &&
    hasValidWeight &&
    hasValidHeight &&
    computedAge !== null &&
    hasValidActivityFactor &&
    hasValidOffset &&
    state.weight_kg !== null &&
    state.height_cm !== null
  ) {
    const bmr = computeBmrMifflinStJeor({
      weightKg: state.weight_kg,
      heightCm: state.height_cm,
      ageYears: computedAge,
      mifflinVariant: state.mifflin_variant,
    });
    if (bmr !== null) {
      const estimate = computeEstimatedCalories({
        bmr,
        activityFactor: state.activity_factor,
        goalOffsetKcal: state.goal_offset_kcal,
      });
      if (estimate.clampedToZero) {
        warnings.push({
          code: 'estimated_calories_clamped_to_zero',
          message:
            'Die berechnete Kalorienschätzung lag unter 0 kcal und wurde auf 0 kcal begrenzt',
        });
      }
    }
  }

  return {
    canSave: errors.length === 0,
    errors,
    warnings,
  };
}
