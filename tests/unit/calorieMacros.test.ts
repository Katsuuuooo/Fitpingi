import { describe, expect, it } from 'vitest';
import { computeAgeYears } from '@/domain/date/logicalDate';
import {
  ACTIVITY_FACTOR_PRESETS,
  ATWATER,
  DEFAULT_ACTIVITY_FACTOR,
  DEFAULT_GOAL_OFFSET_KCAL,
  ERROR_CARBS_OVERFLOW,
  ERROR_FAT_CARBS_OVERFLOW,
  ERROR_MACROS_OVERFLOW,
  ERROR_PROTEIN_CARBS_OVERFLOW,
  ERROR_PROTEIN_FAT_OVERFLOW,
  MAX_ACTIVITY_FACTOR,
  MAX_ATWATER_ROUNDING_KCAL,
  MIN_ACTIVITY_FACTOR,
  PG_INT32_MAX,
  PG_INT32_MIN,
  applyMacroEdit,
  computeBmrMifflinStJeor,
  computeDefaultMacros,
  computeEstimatedCalories,
  computeMacroKcal,
  createInitialGoalState,
  getActivityFactorForLevel,
  recalculateMacrosForCalorieChange,
  validateProfileGoalState,
} from '@/domain/nutrition/calorieMacros';

describe('createInitialGoalState', () => {
  it('returns safe neutral defaults with goal_offset_kcal = 0 and unspecified manual mode', () => {
    const state = createInitialGoalState();
    expect(state.mifflin_variant).toBe('unspecified');
    expect(state.activity_level).toBe('moderate');
    expect(state.activity_factor).toBe(DEFAULT_ACTIVITY_FACTOR);
    expect(state.activity_factor).toBe(1.55);
    expect(state.goal_type).toBe('maintain');
    expect(state.goal_offset_kcal).toBe(DEFAULT_GOAL_OFFSET_KCAL);
    expect(state.goal_offset_kcal).toBe(0);
    expect(state.is_calorie_manual_override).toBe(true);
    expect(state.is_protein_fixed).toBe(false);
    expect(state.is_carbs_fixed).toBe(false);
    expect(state.is_fat_fixed).toBe(false);
    expect(state.calorie_target_kcal).toBeNull();
  });
});

describe('computeBmrMifflinStJeor', () => {
  it('computes male (+5) and female (-161) BMR accurately', () => {
    // 10*80 + 6.25*180 - 5*30 = 800 + 1125 - 150 = 1775
    expect(
      computeBmrMifflinStJeor({
        weightKg: 80,
        heightCm: 180,
        ageYears: 30,
        mifflinVariant: 'male',
      }),
    ).toBe(1780);

    expect(
      computeBmrMifflinStJeor({
        weightKg: 80,
        heightCm: 180,
        ageYears: 30,
        mifflinVariant: 'female',
      }),
    ).toBe(1614);
  });

  it('returns null for unspecified variant without guessing', () => {
    expect(
      computeBmrMifflinStJeor({
        weightKg: 80,
        heightCm: 180,
        ageYears: 30,
        mifflinVariant: 'unspecified',
      }),
    ).toBeNull();
    expect(
      computeBmrMifflinStJeor({
        weightKg: 0,
        heightCm: 0,
        ageYears: 0,
        mifflinVariant: 'unspecified',
      }),
    ).toBeNull();
  });

  it('integrates with full vs year birth date precision', () => {
    const ageBeforeBirthday = computeAgeYears('1996-06-15', 'full', '2026-06-14');
    const ageYearOnly = computeAgeYears('1996-01-01', 'year', '2026-06-14');
    expect(ageBeforeBirthday).toBe(29);
    expect(ageYearOnly).toBe(30);

    const bmrFull = computeBmrMifflinStJeor({
      weightKg: 80,
      heightCm: 180,
      ageYears: ageBeforeBirthday,
      mifflinVariant: 'male',
    });
    const bmrYear = computeBmrMifflinStJeor({
      weightKg: 80,
      heightCm: 180,
      ageYears: ageYearOnly,
      mifflinVariant: 'male',
    });
    expect(bmrFull).toBe(1785);
    expect(bmrYear).toBe(1780);
  });

  it('rejects out-of-range weight, height, and age for formula variants', () => {
    expect(() =>
      computeBmrMifflinStJeor({
        weightKg: 0,
        heightCm: 180,
        ageYears: 30,
        mifflinVariant: 'male',
      }),
    ).toThrow(RangeError);
    expect(() =>
      computeBmrMifflinStJeor({
        weightKg: 501,
        heightCm: 180,
        ageYears: 30,
        mifflinVariant: 'male',
      }),
    ).toThrow(RangeError);
    expect(() =>
      computeBmrMifflinStJeor({
        weightKg: 80,
        heightCm: 301,
        ageYears: 30,
        mifflinVariant: 'female',
      }),
    ).toThrow(RangeError);
    expect(() =>
      computeBmrMifflinStJeor({
        weightKg: 80,
        heightCm: 180,
        ageYears: -1,
        mifflinVariant: 'female',
      }),
    ).toThrow(RangeError);
  });
});

describe('PAL presets and computeEstimatedCalories', () => {
  it('exposes exact PAL presets and editable custom factor passthrough', () => {
    expect(ACTIVITY_FACTOR_PRESETS).toEqual({
      sedentary: 1.2,
      light: 1.375,
      moderate: 1.55,
      active: 1.725,
      very_active: 1.9,
    });
    expect(getActivityFactorForLevel('active')).toBe(1.725);
    expect(getActivityFactorForLevel('custom', 2.15)).toBe(2.15);
    expect(MIN_ACTIVITY_FACTOR).toBe(1.0);
    expect(MAX_ACTIVITY_FACTOR).toBe(3.0);
  });

  it('keeps goal_offset_kcal = 0 neutral across lose, maintain, and gain', () => {
    for (const goalType of ['lose', 'maintain', 'gain'] as const) {
      const state = { ...createInitialGoalState(), goal_type: goalType };
      expect(state.goal_offset_kcal).toBe(0);
    }

    const maintain = computeEstimatedCalories({
      bmr: 1780,
      activityFactor: 1.55,
      goalOffsetKcal: 0,
    });
    // round(1780 * 1.55) = round(2759) = 2759
    expect(maintain).toEqual({
      estimatedKcal: 2759,
      rawKcal: 2759,
      clampedToZero: false,
    });
  });

  it('clamps negative estimated calories to 0 and reports clampedToZero', () => {
    const res = computeEstimatedCalories({
      bmr: 1500,
      activityFactor: 1.2,
      goalOffsetKcal: -2000,
    });
    expect(res).toEqual({
      estimatedKcal: 0,
      rawKcal: -200,
      clampedToZero: true,
    });
  });

  it('rejects out-of-bounds activityFactor and invalid BMR', () => {
    expect(() =>
      computeEstimatedCalories({
        bmr: 1700,
        activityFactor: 0.99,
        goalOffsetKcal: 0,
      }),
    ).toThrow(RangeError);
    expect(() =>
      computeEstimatedCalories({
        bmr: 1700,
        activityFactor: 3.01,
        goalOffsetKcal: 0,
      }),
    ).toThrow(RangeError);
    expect(() =>
      computeEstimatedCalories({
        bmr: -1,
        activityFactor: 1.55,
        goalOffsetKcal: 0,
      }),
    ).toThrow(RangeError);
  });
});

describe('computeDefaultMacros', () => {
  it('applies 1.6 g/kg protein, 25% fat, remainder carbs within ±2 kcal rounding', () => {
    const macros = computeDefaultMacros(2500, 80);
    // P = round(128) = 128 (512), F = round(625/9) = 69 (621), C = round(1367/4) = 342 (1368)
    expect(macros).toEqual({
      protein_g: 128,
      carbs_g: 342,
      fat_g: 69,
    });
    expect(Math.abs(computeMacroKcal(macros) - 2500)).toBeLessThanOrEqual(2);
    expect(ATWATER).toEqual({ protein: 4, carbs: 4, fat: 9 });
  });

  it('clamps carbs to 0 when 4P + 9F > kcal (Conflict Rule 1)', () => {
    const macros = computeDefaultMacros(800, 100);
    // P = 160 (640), F = round(200/9) = 22 (198) -> 4P+9F = 838 > 800
    expect(macros).toEqual({
      protein_g: 160,
      carbs_g: 0,
      fat_g: 22,
    });
  });
});

describe('recalculateMacrosForCalorieChange (full 8-cell pin matrix)', () => {
  const baseMacros = { protein_g: 150, carbs_g: 250, fat_g: 70 };

  it('cell 1 (none fixed): recomputes P from 1.6 g/kg, F from 25%, C remainder', () => {
    const res = recalculateMacrosForCalorieChange({
      calorieTargetKcal: 2400,
      weightKg: 80,
      current: baseMacros,
      pins: { is_protein_fixed: false, is_carbs_fixed: false, is_fat_fixed: false },
    });
    // P = 128 (512), F = round(600/9) = 67 (603), C = round(1285/4) = 321 (1284)
    expect(res.macros).toEqual({ protein_g: 128, carbs_g: 321, fat_g: 67 });
    expect(res.kcalDelta).toBe(-1);
    expect(res.canSave).toBe(true);
    expect(res.errors).toHaveLength(0);
  });

  it('cell 2 (P only): keeps P, recomputes F (25%) and C remainder', () => {
    const res = recalculateMacrosForCalorieChange({
      calorieTargetKcal: 2400,
      weightKg: 80,
      current: { protein_g: 180, carbs_g: 200, fat_g: 60 },
      pins: { is_protein_fixed: true, is_carbs_fixed: false, is_fat_fixed: false },
    });
    // P = 180 (720), F = 67 (603), C = round((2400 - 720 - 603)/4) = round(1077/4) = 269
    expect(res.macros).toEqual({ protein_g: 180, carbs_g: 269, fat_g: 67 });
    expect(res.canSave).toBe(true);
  });

  it('cell 3 (F only): keeps F, recomputes P (1.6 g/kg) and C remainder', () => {
    const res = recalculateMacrosForCalorieChange({
      calorieTargetKcal: 2400,
      weightKg: 80,
      current: { protein_g: 180, carbs_g: 200, fat_g: 80 },
      pins: { is_protein_fixed: false, is_carbs_fixed: false, is_fat_fixed: true },
    });
    // F = 80 (720), P = 128 (512), C = round((2400 - 720 - 512)/4) = 292
    expect(res.macros).toEqual({ protein_g: 128, carbs_g: 292, fat_g: 80 });
    expect(res.canSave).toBe(true);
  });

  it('cell 4 (P + F fixed): keeps P & F, solves C; triggers Rule 1 on exact +1 kcal overflow', () => {
    const exactFit = recalculateMacrosForCalorieChange({
      calorieTargetKcal: 1140, // 4*150 + 9*60 = 1140
      weightKg: 80,
      current: { protein_g: 150, carbs_g: 100, fat_g: 60 },
      pins: { is_protein_fixed: true, is_carbs_fixed: false, is_fat_fixed: true },
    });
    expect(exactFit.macros).toEqual({ protein_g: 150, carbs_g: 0, fat_g: 60 });
    expect(exactFit.canSave).toBe(true);
    expect(exactFit.errors).toHaveLength(0);

    const overflow = recalculateMacrosForCalorieChange({
      calorieTargetKcal: 1139,
      weightKg: 80,
      current: { protein_g: 150, carbs_g: 100, fat_g: 60 },
      pins: { is_protein_fixed: true, is_carbs_fixed: false, is_fat_fixed: true },
    });
    expect(overflow.macros).toEqual({ protein_g: 150, carbs_g: 0, fat_g: 60 });
    expect(overflow.canSave).toBe(false);
    expect(overflow.errors).toHaveLength(1);
    expect(overflow.errors[0].message).toBe(ERROR_PROTEIN_FAT_OVERFLOW);
  });

  it('cell 5 (C only): anchors P to 1.6 g/kg, scales down P when tight, blocks if 4C > kcal', () => {
    const normal = recalculateMacrosForCalorieChange({
      calorieTargetKcal: 2000,
      weightKg: 80,
      current: { protein_g: 100, carbs_g: 200, fat_g: 50 },
      pins: { is_protein_fixed: false, is_carbs_fixed: true, is_fat_fixed: false },
    });
    // C = 200 (800), P = 128 (512), F = round((2000 - 800 - 512)/9) = round(688/9) = 76
    expect(normal.macros).toEqual({ protein_g: 128, carbs_g: 200, fat_g: 76 });
    expect(normal.canSave).toBe(true);

    const tight = recalculateMacrosForCalorieChange({
      calorieTargetKcal: 1200,
      weightKg: 80,
      current: { protein_g: 128, carbs_g: 250, fat_g: 50 },
      pins: { is_protein_fixed: false, is_carbs_fixed: true, is_fat_fixed: false },
    });
    // 4*128 + 4*250 = 1512 > 1200, but 4*250 = 1000 <= 1200 -> F=0, P=50
    expect(tight.macros).toEqual({ protein_g: 50, carbs_g: 250, fat_g: 0 });
    expect(tight.canSave).toBe(true);

    const overflow = recalculateMacrosForCalorieChange({
      calorieTargetKcal: 900,
      weightKg: 80,
      current: { protein_g: 128, carbs_g: 250, fat_g: 50 },
      pins: { is_protein_fixed: false, is_carbs_fixed: true, is_fat_fixed: false },
    });
    expect(overflow.macros).toEqual({ protein_g: 0, carbs_g: 250, fat_g: 0 });
    expect(overflow.canSave).toBe(false);
    expect(overflow.errors[0].message).toBe(ERROR_CARBS_OVERFLOW);
  });

  it('cell 6 (P + C fixed): solves F and blocks on P+C overflow', () => {
    const ok = recalculateMacrosForCalorieChange({
      calorieTargetKcal: 2200,
      weightKg: 80,
      current: { protein_g: 150, carbs_g: 250, fat_g: 50 },
      pins: { is_protein_fixed: true, is_carbs_fixed: true, is_fat_fixed: false },
    });
    // rem = 2200 - 600 - 1000 = 600 -> F = round(600/9) = 67
    expect(ok.macros).toEqual({ protein_g: 150, carbs_g: 250, fat_g: 67 });
    expect(ok.canSave).toBe(true);

    const overflow = recalculateMacrosForCalorieChange({
      calorieTargetKcal: 1500,
      weightKg: 80,
      current: { protein_g: 150, carbs_g: 250, fat_g: 50 },
      pins: { is_protein_fixed: true, is_carbs_fixed: true, is_fat_fixed: false },
    });
    expect(overflow.macros).toEqual({ protein_g: 150, carbs_g: 250, fat_g: 0 });
    expect(overflow.canSave).toBe(false);
    expect(overflow.errors[0].message).toBe(ERROR_PROTEIN_CARBS_OVERFLOW);
  });

  it('cell 7 (F + C fixed): solves P and blocks on F+C overflow', () => {
    const ok = recalculateMacrosForCalorieChange({
      calorieTargetKcal: 2200,
      weightKg: 80,
      current: { protein_g: 150, carbs_g: 250, fat_g: 60 },
      pins: { is_protein_fixed: false, is_carbs_fixed: true, is_fat_fixed: true },
    });
    // rem = 2200 - 540 - 1000 = 660 -> P = 165
    expect(ok.macros).toEqual({ protein_g: 165, carbs_g: 250, fat_g: 60 });
    expect(ok.canSave).toBe(true);

    const overflow = recalculateMacrosForCalorieChange({
      calorieTargetKcal: 1500,
      weightKg: 80,
      current: { protein_g: 150, carbs_g: 250, fat_g: 60 },
      pins: { is_protein_fixed: false, is_carbs_fixed: true, is_fat_fixed: true },
    });
    expect(overflow.macros).toEqual({ protein_g: 0, carbs_g: 250, fat_g: 60 });
    expect(overflow.canSave).toBe(false);
    expect(overflow.errors[0].message).toBe(ERROR_FAT_CARBS_OVERFLOW);
  });

  it('cell 8 (all 3 fixed): Conflict Rule 2 unlocks is_carbs_fixed and recomputes carbs + Rule 1 guard', () => {
    const ok = recalculateMacrosForCalorieChange({
      calorieTargetKcal: 2000,
      weightKg: 80,
      current: { protein_g: 150, carbs_g: 300, fat_g: 60 },
      pins: { is_protein_fixed: true, is_carbs_fixed: true, is_fat_fixed: true },
    });
    expect(ok.pins).toEqual({
      is_protein_fixed: true,
      is_carbs_fixed: false,
      is_fat_fixed: true,
    });
    // rem = 2000 - 600 - 540 = 860 -> C = 215
    expect(ok.macros).toEqual({ protein_g: 150, carbs_g: 215, fat_g: 60 });
    expect(ok.canSave).toBe(true);

    const overflow = recalculateMacrosForCalorieChange({
      calorieTargetKcal: 1000,
      weightKg: 80,
      current: { protein_g: 150, carbs_g: 300, fat_g: 60 },
      pins: { is_protein_fixed: true, is_carbs_fixed: true, is_fat_fixed: true },
    });
    expect(overflow.pins.is_carbs_fixed).toBe(false);
    expect(overflow.macros).toEqual({ protein_g: 150, carbs_g: 0, fat_g: 60 });
    expect(overflow.canSave).toBe(false);
    expect(overflow.errors[0].message).toBe(ERROR_PROTEIN_FAT_OVERFLOW);
  });
});

describe('applyMacroEdit (Conflict Rules 1 & 2)', () => {
  it('auto-updates kcal and sets is_calorie_manual_override when 3rd macro is edited', () => {
    const step = applyMacroEdit({
      field: 'fat_g',
      value: 80,
      current: { protein_g: 160, carbs_g: 250, fat_g: 60 },
      pins: { is_protein_fixed: true, is_carbs_fixed: true, is_fat_fixed: false },
      calorieTargetKcal: 2180,
      weightKg: 80,
      isCalorieManualOverride: false,
    });

    // 4*160 + 4*250 + 9*80 = 640 + 1000 + 720 = 2360
    expect(step.calorie_target_kcal).toBe(2360);
    expect(step.is_calorie_manual_override).toBe(true);
    expect(step.pins).toEqual({
      is_protein_fixed: true,
      is_carbs_fixed: true,
      is_fat_fixed: true,
    });
    expect(step.canSave).toBe(true);

    // Subsequent direct kcal edit unlocks carbs and recomputes
    const afterKcalEdit = recalculateMacrosForCalorieChange({
      calorieTargetKcal: 2160,
      weightKg: 80,
      current: step.macros,
      pins: step.pins,
      isCalorieManualOverride: true,
    });
    expect(afterKcalEdit.pins.is_carbs_fixed).toBe(false);
    // rem = 2160 - 640 - 720 = 800 -> C = 200
    expect(afterKcalEdit.macros).toEqual({ protein_g: 160, carbs_g: 200, fat_g: 80 });
    expect(afterKcalEdit.canSave).toBe(true);
  });

  it('keeps recalculating kcal when editing a macro while all 3 are already fixed', () => {
    const res = applyMacroEdit({
      field: 'protein_g',
      value: 180.4,
      current: { protein_g: 160, carbs_g: 200, fat_g: 80 },
      pins: { is_protein_fixed: true, is_carbs_fixed: true, is_fat_fixed: true },
      calorieTargetKcal: 2160,
      weightKg: 80,
    });
    expect(res.macros).toEqual({ protein_g: 180, carbs_g: 200, fat_g: 80 });
    expect(res.calorie_target_kcal).toBe(2240);
    expect(res.is_calorie_manual_override).toBe(true);
  });

  it('pins edited macro and enforces Conflict Rule 1 when fewer than 3 are fixed', () => {
    const res = applyMacroEdit({
      field: 'fat_g',
      value: 160,
      current: { protein_g: 180, carbs_g: 150, fat_g: 60 },
      pins: { is_protein_fixed: true, is_carbs_fixed: false, is_fat_fixed: false },
      calorieTargetKcal: 2000,
      weightKg: 80,
    });
    // 4*180 + 9*160 = 720 + 1440 = 2160 > 2000
    expect(res.pins).toEqual({
      is_protein_fixed: true,
      is_carbs_fixed: false,
      is_fat_fixed: true,
    });
    expect(res.macros).toEqual({ protein_g: 180, carbs_g: 0, fat_g: 160 });
    expect(res.canSave).toBe(false);
    expect(res.errors[0].message).toBe(ERROR_PROTEIN_FAT_OVERFLOW);
  });
});

describe('validateProfileGoalState', () => {
  it('accepts valid unspecified profile with manual calorie target and ±2 kcal rounding', () => {
    const res = validateProfileGoalState(
      {
        ...createInitialGoalState(),
        height_cm: 180,
        weight_kg: 80,
        birth_date: '1996-06-15',
        calorie_target_kcal: 2500,
        protein_g: 128,
        carbs_g: 342,
        fat_g: 69,
      },
      '2026-06-15',
    );
    expect(res.canSave).toBe(true);
    expect(res.errors).toHaveLength(0);
    expect(res.warnings).toHaveLength(0);
  });

  it('rejects out-of-range schema bounds and unspecified without manual calories', () => {
    const res = validateProfileGoalState(
      {
        ...createInitialGoalState(),
        height_cm: 301,
        weight_kg: 0,
        birth_date: '2027-01-01',
        activity_factor: 3.1,
        goal_offset_kcal: 12.5,
        calorie_target_kcal: null,
        protein_g: -5,
        carbs_g: 100.5,
        fat_g: -1,
      },
      '2026-06-15',
    );
    expect(res.canSave).toBe(false);
    const codes = res.errors.map((e) => e.code);
    expect(codes).toContain('height_out_of_range');
    expect(codes).toContain('weight_out_of_range');
    expect(codes).toContain('birth_date_future');
    expect(codes).toContain('activity_factor_out_of_range');
    expect(codes).toContain('goal_offset_invalid');
    expect(codes).toContain('calorie_target_required');
    expect(codes).toContain('macro_invalid');
  });

  it('blocks save on Conflict Rule 1 and pinned overflow pairs', () => {
    const pfOverflow = validateProfileGoalState({
      ...createInitialGoalState(),
      calorie_target_kcal: 1200,
      protein_g: 180,
      carbs_g: 0,
      fat_g: 60, // 720 + 540 = 1260 > 1200
    });
    expect(pfOverflow.canSave).toBe(false);
    expect(pfOverflow.errors.some((e) => e.message === ERROR_PROTEIN_FAT_OVERFLOW)).toBe(true);

    const pcOverflow = validateProfileGoalState({
      ...createInitialGoalState(),
      calorie_target_kcal: 1500,
      protein_g: 150,
      carbs_g: 250,
      fat_g: 0,
      is_protein_fixed: true,
      is_carbs_fixed: true,
      is_fat_fixed: false,
    });
    expect(pcOverflow.canSave).toBe(false);
    expect(pcOverflow.errors.some((e) => e.message === ERROR_PROTEIN_CARBS_OVERFLOW)).toBe(true);

    const fcOverflow = validateProfileGoalState({
      ...createInitialGoalState(),
      calorie_target_kcal: 1500,
      protein_g: 0,
      carbs_g: 250,
      fat_g: 60,
      is_protein_fixed: false,
      is_carbs_fixed: true,
      is_fat_fixed: true,
    });
    expect(fcOverflow.canSave).toBe(false);
    expect(fcOverflow.errors.some((e) => e.message === ERROR_FAT_CARBS_OVERFLOW)).toBe(true);

    const cOverflow = validateProfileGoalState({
      ...createInitialGoalState(),
      calorie_target_kcal: 900,
      protein_g: 0,
      carbs_g: 250,
      fat_g: 0,
      is_protein_fixed: false,
      is_carbs_fixed: true,
      is_fat_fixed: false,
    });
    expect(cOverflow.canSave).toBe(false);
    expect(cOverflow.errors.some((e) => e.message === ERROR_CARBS_OVERFLOW)).toBe(true);
  });

  it('emits warning when formula estimate is clamped to 0 kcal', () => {
    const res = validateProfileGoalState(
      {
        ...createInitialGoalState(),
        height_cm: 180,
        weight_kg: 80,
        birth_date: '1996-06-15',
        mifflin_variant: 'male',
        activity_factor: 1.2,
        goal_offset_kcal: -3000,
        calorie_target_kcal: 0,
        is_calorie_manual_override: false,
      },
      '2026-06-15',
    );
    expect(res.canSave).toBe(true);
    expect(res.warnings.map((w) => w.code)).toContain('estimated_calories_clamped_to_zero');
  });
});

describe('Iteration 5 regression guards (rounding parity, bounds, null kcal, negatives, unpin overflow)', () => {
  it('floors solved macros when rounding up would violate 4P + 9F <= kcal (F+C, P+C, C-only)', () => {
    // F + C pinned, C = 0: rem = 1551 -> round(387.75)=388 (2002 > 2001) -> floor to 387 (1998)
    const fc = recalculateMacrosForCalorieChange({
      calorieTargetKcal: 2001,
      weightKg: 80,
      current: { protein_g: 150, carbs_g: 0, fat_g: 50 },
      pins: { is_protein_fixed: false, is_carbs_fixed: true, is_fat_fixed: true },
      isCalorieManualOverride: true,
    });
    expect(fc.macros).toEqual({ protein_g: 387, carbs_g: 0, fat_g: 50 });
    expect(fc.macroKcalSum).toBe(1998);
    expect(fc.canSave).toBe(true);
    const fcValid = validateProfileGoalState({
      ...createInitialGoalState(),
      calorie_target_kcal: fc.calorie_target_kcal,
      is_calorie_manual_override: true,
      ...fc.macros,
      ...fc.pins,
    });
    expect(fcValid.canSave).toBe(fc.canSave);

    // P + C pinned, C = 0: rem = 5 -> round(5/9)=1 (2009 > 2005) -> floor to 0 (2000)
    const pc = recalculateMacrosForCalorieChange({
      calorieTargetKcal: 2005,
      weightKg: 80,
      current: { protein_g: 500, carbs_g: 0, fat_g: 10 },
      pins: { is_protein_fixed: true, is_carbs_fixed: true, is_fat_fixed: false },
      isCalorieManualOverride: true,
    });
    expect(pc.macros).toEqual({ protein_g: 500, carbs_g: 0, fat_g: 0 });
    expect(pc.macroKcalSum).toBe(2000);
    expect(pc.canSave).toBe(true);
    const pcValid = validateProfileGoalState({
      ...createInitialGoalState(),
      calorie_target_kcal: pc.calorie_target_kcal,
      is_calorie_manual_override: true,
      ...pc.macros,
      ...pc.pins,
    });
    expect(pcValid.canSave).toBe(pc.canSave);

    // C-only pinned, C = 0, remainingAfterPC >= 0: P = 128 (512), rem = 5 -> fat floored to 0
    const cOnlyFat = recalculateMacrosForCalorieChange({
      calorieTargetKcal: 517,
      weightKg: 80,
      current: { protein_g: 0, carbs_g: 0, fat_g: 0 },
      pins: { is_protein_fixed: false, is_carbs_fixed: true, is_fat_fixed: false },
      isCalorieManualOverride: true,
    });
    expect(cOnlyFat.macros).toEqual({ protein_g: 128, carbs_g: 0, fat_g: 0 });
    expect(cOnlyFat.canSave).toBe(true);
    expect(
      validateProfileGoalState({
        ...createInitialGoalState(),
        calorie_target_kcal: cOnlyFat.calorie_target_kcal,
        is_calorie_manual_override: true,
        ...cOnlyFat.macros,
        ...cOnlyFat.pins,
      }).canSave,
    ).toBe(true);

    // C-only pinned, C = 0, remainingAfterPC < 0: round(502/4)=126 (504 > 502) -> floor to 125
    const cOnlyProt = recalculateMacrosForCalorieChange({
      calorieTargetKcal: 502,
      weightKg: 100,
      current: { protein_g: 0, carbs_g: 0, fat_g: 0 },
      pins: { is_protein_fixed: false, is_carbs_fixed: true, is_fat_fixed: false },
      isCalorieManualOverride: true,
    });
    expect(cOnlyProt.macros).toEqual({ protein_g: 125, carbs_g: 0, fat_g: 0 });
    expect(cOnlyProt.canSave).toBe(true);
    expect(
      validateProfileGoalState({
        ...createInitialGoalState(),
        calorie_target_kcal: cOnlyProt.calorie_target_kcal,
        is_calorie_manual_override: true,
        ...cOnlyProt.macros,
        ...cOnlyProt.pins,
      }).canSave,
    ).toBe(true);
  });

  it('maintains zero recalc vs validate canSave disagreements across 4,000 deterministic fuzz cases', () => {
    let seed = 0xc1f15e5d;
    const nextRand = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const randInt = (min: number, max: number) =>
      Math.floor(nextRand() * (max - min + 1)) + min;

    for (let i = 0; i < 4000; i += 1) {
      const mask = i % 8;
      const pins = {
        is_protein_fixed: (mask & 1) !== 0,
        is_carbs_fixed: (mask & 2) !== 0,
        is_fat_fixed: (mask & 4) !== 0,
      };
      const kcalBucket = i % 4;
      const calorieTargetKcal =
        kcalBucket === 0
          ? randInt(0, 30)
          : kcalBucket === 1
            ? randInt(400, 1200)
            : kcalBucket === 2
              ? randInt(1200, 4000)
              : randInt(4000, 10000);
      const weightKg = nextRand() < 0.25 ? null : randInt(35, 150);
      const current = {
        protein_g: randInt(0, 450),
        carbs_g: nextRand() < 0.3 ? 0 : randInt(0, 600),
        fat_g: randInt(0, 200),
      };

      const recalc = recalculateMacrosForCalorieChange({
        calorieTargetKcal,
        weightKg,
        current,
        pins,
        isCalorieManualOverride: true,
      });
      const valid = validateProfileGoalState({
        ...createInitialGoalState(),
        weight_kg: weightKg,
        calorie_target_kcal: recalc.calorie_target_kcal,
        is_calorie_manual_override: true,
        ...recalc.macros,
        ...recalc.pins,
      });

      expect(valid.canSave).toBe(recalc.canSave);
      if (recalc.canSave) {
        expect(
          ATWATER.protein * recalc.macros.protein_g +
            ATWATER.fat * recalc.macros.fat_g,
        ).toBeLessThanOrEqual(recalc.calorie_target_kcal);
        expect(recalc.macroKcalSum).toBeLessThanOrEqual(
          recalc.calorie_target_kcal + MAX_ATWATER_ROUNDING_KCAL,
        );
      }
    }
  });

  it('rejects Postgres int32 overflow bounds and accepts exact int32 limits', () => {
    const overflow = validateProfileGoalState({
      ...createInitialGoalState(),
      mifflin_variant: 'unspecified',
      is_calorie_manual_override: true,
      calorie_target_kcal: 3_000_000_000,
      goal_offset_kcal: -3_000_000_000,
      protein_g: PG_INT32_MAX + 1,
      carbs_g: PG_INT32_MAX + 1,
      fat_g: PG_INT32_MAX + 1,
    });
    expect(overflow.canSave).toBe(false);
    const codes = overflow.errors.map((e) => e.code);
    expect(codes).toContain('calorie_target_invalid');
    expect(codes).toContain('goal_offset_invalid');
    expect(codes).toContain('macro_invalid');

    const exactOffsetBounds = validateProfileGoalState({
      ...createInitialGoalState(),
      mifflin_variant: 'unspecified',
      is_calorie_manual_override: true,
      calorie_target_kcal: 2000,
      goal_offset_kcal: PG_INT32_MIN,
      protein_g: 0,
      carbs_g: 0,
      fat_g: 0,
    });
    expect(exactOffsetBounds.canSave).toBe(true);

    const exactMaxBounds = validateProfileGoalState({
      ...createInitialGoalState(),
      mifflin_variant: 'unspecified',
      is_calorie_manual_override: true,
      calorie_target_kcal: PG_INT32_MAX,
      goal_offset_kcal: PG_INT32_MAX,
      protein_g: 0,
      carbs_g: 0,
      fat_g: 0,
    });
    expect(exactMaxBounds.canSave).toBe(true);
  });

  it('rejects null calorie_target_kcal when any macro is non-null', () => {
    const res = validateProfileGoalState({
      ...createInitialGoalState(),
      mifflin_variant: 'male',
      is_calorie_manual_override: false,
      calorie_target_kcal: null,
      protein_g: 150,
      carbs_g: null,
      fat_g: null,
    });
    expect(res.canSave).toBe(false);
    expect(res.errors.map((e) => e.code)).toContain('calorie_target_required');
  });

  it('throws RangeError for negative current macro values in applyMacroEdit', () => {
    expect(() =>
      applyMacroEdit({
        field: 'fat_g',
        value: 60,
        current: { protein_g: -10, carbs_g: 200, fat_g: 50 },
        pins: { is_protein_fixed: true, is_carbs_fixed: true, is_fat_fixed: false },
        calorieTargetKcal: 2000,
        weightKg: 80,
      }),
    ).toThrow(RangeError);
    expect(() =>
      applyMacroEdit({
        field: 'protein_g',
        value: 150,
        current: { protein_g: 100, carbs_g: -1, fat_g: 50 },
        pins: { is_protein_fixed: false, is_carbs_fixed: false, is_fat_fixed: false },
        calorieTargetKcal: 2000,
        weightKg: 80,
      }),
    ).toThrow(RangeError);
  });

  it('blocks unpinned overflow states while permitting +4 kcal Atwater rounding', () => {
    // Unpinned P+C overflow (1600 / 1000 kcal)
    const unpinnedPC = validateProfileGoalState({
      ...createInitialGoalState(),
      calorie_target_kcal: 1000,
      protein_g: 200,
      carbs_g: 200,
      fat_g: 0,
      is_protein_fixed: false,
      is_carbs_fixed: false,
      is_fat_fixed: false,
    });
    expect(unpinnedPC.canSave).toBe(false);
    expect(unpinnedPC.errors.map((e) => e.code)).toContain(
      'protein_carbs_exceeds_calories',
    );

    // Unpinned combined macro overflow (100P=400, 100C=400, 60F=540 -> 1340 > 1000)
    const combinedOverflow = validateProfileGoalState({
      ...createInitialGoalState(),
      calorie_target_kcal: 1000,
      protein_g: 100,
      carbs_g: 100,
      fat_g: 60,
      is_protein_fixed: false,
      is_carbs_fixed: false,
      is_fat_fixed: false,
    });
    expect(combinedOverflow.canSave).toBe(false);
    expect(combinedOverflow.errors[0]?.message).toBe(ERROR_MACROS_OVERFLOW);

    // Legitimate +4 kcal fat rounding (9 kcal, P=0, C=1, F=1 -> 13 <= 9 + 4)
    const validFatRound = validateProfileGoalState({
      ...createInitialGoalState(),
      calorie_target_kcal: 9,
      protein_g: 0,
      carbs_g: 1,
      fat_g: 1,
      is_protein_fixed: true,
      is_carbs_fixed: true,
      is_fat_fixed: false,
    });
    expect(validFatRound.canSave).toBe(true);
  });
});
