import {
  AlertCircle,
  CheckCircle2,
  Lock,
  Save,
  Unlock,
} from 'lucide-react-native';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ActionButton,
  HairlineCard,
  SegmentedSwitch,
  StatusBanner,
  type SegmentedOption,
} from '@/components/ui';
import {
  computeAgeYears,
  getCurrentLogicalDate,
  isValidIsoDate,
} from '@/domain/date/logicalDate';
import {
  ACTIVITY_FACTOR_PRESETS,
  applyMacroEdit,
  computeBmrMifflinStJeor,
  computeEstimatedCalories,
  computeMacroKcal,
  createInitialGoalState,
  getActivityFactorForLevel,
  recalculateMacrosForCalorieChange,
  validateProfileGoalState,
  type ActivityLevel,
  type BirthDatePrecision,
  type GoalType,
  type MacroField,
  type MifflinVariant,
  type ProfileGoalInput,
} from '@/domain/nutrition/calorieMacros';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  getProfile,
  profileRecordToGoalInput,
  saveProfileGoals,
} from '@/features/profile/profileRepo';
import { triggerBackgroundSync } from '@/sync/syncEngine';
import {
  MIN_TOUCH_TARGET,
  radii,
  SCREEN_MARGIN,
  spacing,
} from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

const PRECISION_OPTIONS: readonly SegmentedOption<BirthDatePrecision>[] = [
  { value: 'full', label: 'Vollständig' },
  { value: 'year', label: 'Nur Jahr' },
];

const MIFFLIN_OPTIONS: readonly SegmentedOption<MifflinVariant>[] = [
  { value: 'male', label: 'Männlich' },
  { value: 'female', label: 'Weiblich' },
  { value: 'unspecified', label: 'Keine Angabe' },
];

const GOAL_OPTIONS: readonly SegmentedOption<GoalType>[] = [
  { value: 'lose', label: 'Abnehmen' },
  { value: 'maintain', label: 'Halten' },
  { value: 'gain', label: 'Zunehmen' },
];

const ACTIVITY_OPTIONS: readonly {
  value: ActivityLevel;
  label: string;
  hint?: string;
}[] = [
  { value: 'sedentary', label: 'Sitzend', hint: '1,2' },
  { value: 'light', label: 'Leicht', hint: '1,375' },
  { value: 'moderate', label: 'Moderat', hint: '1,55' },
  { value: 'active', label: 'Aktiv', hint: '1,725' },
  { value: 'very_active', label: 'Sehr aktiv', hint: '1,9' },
  { value: 'custom', label: 'Individuell' },
];

function parseDecimalInput(raw: string): number | null {
  const trimmed = raw.trim().replace(',', '.');
  if (!trimmed) {
    return null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : Number.NaN;
}

function parseIntInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  if (!/^-?\d+$/.test(trimmed) && !/^\+\d+$/.test(trimmed)) {
    return Number.NaN;
  }
  const num = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(num) ? num : Number.NaN;
}

function formatNumberDraft(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return '';
  }
  return String(value);
}

function formatActivityFactorDraft(value: number): string {
  if (!Number.isFinite(value)) {
    return '';
  }
  return String(value).replace('.', ',');
}

function detectActivityLevel(factor: number): ActivityLevel {
  for (const [level, presetFactor] of Object.entries(ACTIVITY_FACTOR_PRESETS)) {
    if (Math.abs(factor - presetFactor) < 0.0001) {
      return level as ActivityLevel;
    }
  }
  return 'custom';
}

function toBirthDateDraft(
  birthDate: string | null,
  precision: BirthDatePrecision,
): string {
  if (!birthDate) {
    return '';
  }
  return precision === 'year' ? birthDate.slice(0, 4) : birthDate;
}

function fromBirthDateDraft(
  draft: string,
  precision: BirthDatePrecision,
): string | null {
  const trimmed = draft.trim();
  if (!trimmed) {
    return null;
  }
  if (precision === 'year') {
    if (!/^\d{4}$/.test(trimmed)) {
      return trimmed;
    }
    return `${trimmed}-01-01`;
  }
  return trimmed;
}

function tryComputeEstimate(
  state: ProfileGoalInput,
  logicalDate: string,
): { bmr: number; tdee: number; estimatedKcal: number; rawKcal: number; clampedToZero: boolean } | null {
  if (
    state.mifflin_variant === 'unspecified' ||
    state.weight_kg === null ||
    state.height_cm === null ||
    state.birth_date === null ||
    !Number.isFinite(state.weight_kg) ||
    state.weight_kg <= 0 ||
    state.weight_kg > 500 ||
    !Number.isFinite(state.height_cm) ||
    state.height_cm <= 0 ||
    state.height_cm > 300 ||
    !isValidIsoDate(state.birth_date) ||
    !Number.isFinite(state.activity_factor) ||
    state.activity_factor < 1.0 ||
    state.activity_factor > 3.0 ||
    !Number.isInteger(state.goal_offset_kcal)
  ) {
    return null;
  }

  let ageYears: number;
  try {
    ageYears = computeAgeYears(
      state.birth_date,
      state.birth_date_precision,
      logicalDate,
    );
  } catch {
    return null;
  }

  const bmr = computeBmrMifflinStJeor({
    weightKg: state.weight_kg,
    heightCm: state.height_cm,
    ageYears,
    mifflinVariant: state.mifflin_variant,
  });
  if (bmr === null) {
    return null;
  }

  const estimate = computeEstimatedCalories({
    bmr,
    activityFactor: state.activity_factor,
    goalOffsetKcal: state.goal_offset_kcal,
  });

  return {
    bmr: Math.round(bmr),
    tdee: Math.round(bmr * state.activity_factor),
    estimatedKcal: estimate.estimatedKcal,
    rawKcal: estimate.rawKcal,
    clampedToZero: estimate.clampedToZero,
  };
}

function getFieldBorder(
  isFocused: boolean,
  hasError: boolean,
  tokens: ReturnType<typeof useTheme>['tokens'],
) {
  if (hasError) {
    return {
      borderColor: tokens.semantic.error.border,
      borderWidth: 1.5,
    };
  }
  if (isFocused) {
    return {
      borderColor: tokens.accent.accentBorder,
      borderWidth: 1.5,
    };
  }
  return {
    borderColor: tokens.inputBorder,
    borderWidth: 1,
  };
}

export default function ProfileGoalsScreen() {
  const { tokens } = useTheme();
  const { userId, refreshPendingOutboxCount } = useAuth();
  const insets = useSafeAreaInsets();

  const [logicalDate] = useState(() => getCurrentLogicalDate());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [focusedField, setFocusedField] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState('');
  const [state, setState] = useState<ProfileGoalInput>(() =>
    createInitialGoalState(),
  );

  // Raw text drafts so German decimal input (`1,55`) and partial edits never jump cursor.
  const [heightDraft, setHeightDraft] = useState('');
  const [weightDraft, setWeightDraft] = useState('');
  const [birthDateDraft, setBirthDateDraft] = useState('');
  const [preservedMonthDay, setPreservedMonthDay] = useState<string | null>(null);
  const [activityFactorDraft, setActivityFactorDraft] = useState(
    formatActivityFactorDraft(createInitialGoalState().activity_factor),
  );
  const [offsetDraft, setOffsetDraft] = useState('0');
  const [calorieDraft, setCalorieDraft] = useState('');
  const [proteinDraft, setProteinDraft] = useState('');
  const [carbsDraft, setCarbsDraft] = useState('');
  const [fatDraft, setFatDraft] = useState('');

  const syncDraftsFromState = (next: ProfileGoalInput) => {
    setHeightDraft(formatNumberDraft(next.height_cm));
    setWeightDraft(formatNumberDraft(next.weight_kg));
    setBirthDateDraft(
      toBirthDateDraft(next.birth_date, next.birth_date_precision),
    );
    setActivityFactorDraft(formatActivityFactorDraft(next.activity_factor));
    setOffsetDraft(formatNumberDraft(next.goal_offset_kcal));
    setCalorieDraft(formatNumberDraft(next.calorie_target_kcal));
    setProteinDraft(formatNumberDraft(next.protein_g));
    setCarbsDraft(formatNumberDraft(next.carbs_g));
    setFatDraft(formatNumberDraft(next.fat_g));
  };

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!userId) {
        if (!cancelled) {
          setLoading(false);
        }
        return;
      }
      try {
        const existing = await getProfile(userId);
        if (cancelled) {
          return;
        }
        if (existing) {
          const initial = profileRecordToGoalInput(existing);
          setDisplayName(existing.displayName ?? '');
          setPreservedMonthDay(
            existing.birthDatePrecision === 'full' &&
              existing.birthDate &&
              isValidIsoDate(existing.birthDate)
              ? existing.birthDate.slice(4)
              : null,
          );
          setState(initial);
          syncDraftsFromState(initial);
        } else {
          const initial = createInitialGoalState();
          setDisplayName('');
          setPreservedMonthDay(null);
          setState(initial);
          syncDraftsFromState(initial);
        }
      } catch {
        // Leave initial neutral state on transient read failure.
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const estimate = useMemo(
    () => tryComputeEstimate(state, logicalDate),
    [logicalDate, state],
  );

  const validation = useMemo(
    () => validateProfileGoalState(state, logicalDate),
    [logicalDate, state],
  );

  const macroKcalSum = useMemo(() => {
    if (
      state.protein_g === null ||
      state.carbs_g === null ||
      state.fat_g === null ||
      !Number.isFinite(state.protein_g) ||
      !Number.isFinite(state.carbs_g) ||
      !Number.isFinite(state.fat_g)
    ) {
      return null;
    }
    return computeMacroKcal({
      protein_g: state.protein_g,
      carbs_g: state.carbs_g,
      fat_g: state.fat_g,
    });
  }, [state.carbs_g, state.fat_g, state.protein_g]);

  const macroDelta =
    macroKcalSum !== null &&
    state.calorie_target_kcal !== null &&
    Number.isFinite(state.calorie_target_kcal)
      ? macroKcalSum - state.calorie_target_kcal
      : null;

  const errorFields = useMemo(
    () => new Set(validation.errors.map((err) => err.field).filter(Boolean)),
    [validation.errors],
  );

  const clearFeedback = () => {
    if (saveSuccess) {
      setSaveSuccess(false);
    }
    if (saveError) {
      setSaveError(null);
    }
  };

  // Recompute calorie & unfixed macros if auto-estimate mode is active.
  const applyStateWithAutoEstimate = (nextBase: ProfileGoalInput) => {
    clearFeedback();
    if (
      !nextBase.is_calorie_manual_override &&
      nextBase.mifflin_variant !== 'unspecified'
    ) {
      const nextEstimate = tryComputeEstimate(nextBase, logicalDate);
      if (nextEstimate) {
        const calc = recalculateMacrosForCalorieChange({
          calorieTargetKcal: nextEstimate.estimatedKcal,
          weightKg:
            nextBase.weight_kg !== null &&
            Number.isFinite(nextBase.weight_kg) &&
            nextBase.weight_kg > 0 &&
            nextBase.weight_kg <= 500
              ? nextBase.weight_kg
              : null,
          current: {
            protein_g:
              nextBase.protein_g !== null && Number.isFinite(nextBase.protein_g) && nextBase.protein_g >= 0
                ? nextBase.protein_g
                : 0,
            carbs_g:
              nextBase.carbs_g !== null && Number.isFinite(nextBase.carbs_g) && nextBase.carbs_g >= 0
                ? nextBase.carbs_g
                : 0,
            fat_g:
              nextBase.fat_g !== null && Number.isFinite(nextBase.fat_g) && nextBase.fat_g >= 0
                ? nextBase.fat_g
                : 0,
          },
          pins: {
            is_protein_fixed: nextBase.is_protein_fixed,
            is_carbs_fixed: nextBase.is_carbs_fixed,
            is_fat_fixed: nextBase.is_fat_fixed,
          },
          isCalorieManualOverride: false,
        });

        const updated: ProfileGoalInput = {
          ...nextBase,
          calorie_target_kcal: calc.calorie_target_kcal,
          is_calorie_manual_override: false,
          protein_g: calc.macros.protein_g,
          carbs_g: calc.macros.carbs_g,
          fat_g: calc.macros.fat_g,
          is_protein_fixed: calc.pins.is_protein_fixed,
          is_carbs_fixed: calc.pins.is_carbs_fixed,
          is_fat_fixed: calc.pins.is_fat_fixed,
        };
        setState(updated);
        setCalorieDraft(formatNumberDraft(updated.calorie_target_kcal));
        setProteinDraft(formatNumberDraft(updated.protein_g));
        setCarbsDraft(formatNumberDraft(updated.carbs_g));
        setFatDraft(formatNumberDraft(updated.fat_g));
        return;
      }
    }
    setState(nextBase);
  };

  const handleApplyEstimate = () => {
    if (!estimate) {
      return;
    }
    clearFeedback();
    const safeWeight =
      state.weight_kg !== null &&
      Number.isFinite(state.weight_kg) &&
      state.weight_kg > 0 &&
      state.weight_kg <= 500
        ? state.weight_kg
        : null;

    const calc = recalculateMacrosForCalorieChange({
      calorieTargetKcal: estimate.estimatedKcal,
      weightKg: safeWeight,
      current: {
        protein_g:
          state.protein_g !== null && Number.isFinite(state.protein_g) && state.protein_g >= 0
            ? state.protein_g
            : 0,
        carbs_g:
          state.carbs_g !== null && Number.isFinite(state.carbs_g) && state.carbs_g >= 0
            ? state.carbs_g
            : 0,
        fat_g:
          state.fat_g !== null && Number.isFinite(state.fat_g) && state.fat_g >= 0
            ? state.fat_g
            : 0,
      },
      pins: {
        is_protein_fixed: state.is_protein_fixed,
        is_carbs_fixed: state.is_carbs_fixed,
        is_fat_fixed: state.is_fat_fixed,
      },
      isCalorieManualOverride: false,
    });

    const updated: ProfileGoalInput = {
      ...state,
      calorie_target_kcal: calc.calorie_target_kcal,
      is_calorie_manual_override: false,
      protein_g: calc.macros.protein_g,
      carbs_g: calc.macros.carbs_g,
      fat_g: calc.macros.fat_g,
      is_protein_fixed: calc.pins.is_protein_fixed,
      is_carbs_fixed: calc.pins.is_carbs_fixed,
      is_fat_fixed: calc.pins.is_fat_fixed,
    };
    setState(updated);
    setCalorieDraft(formatNumberDraft(updated.calorie_target_kcal));
    setProteinDraft(formatNumberDraft(updated.protein_g));
    setCarbsDraft(formatNumberDraft(updated.carbs_g));
    setFatDraft(formatNumberDraft(updated.fat_g));
  };

  const handleHeightChange = (text: string) => {
    setHeightDraft(text);
    applyStateWithAutoEstimate({
      ...state,
      height_cm: parseDecimalInput(text),
    });
  };

  const handleWeightChange = (text: string) => {
    setWeightDraft(text);
    applyStateWithAutoEstimate({
      ...state,
      weight_kg: parseDecimalInput(text),
    });
  };

  const handlePrecisionChange = (precision: BirthDatePrecision) => {
    let nextBirthDate = state.birth_date;
    let nextDraft = birthDateDraft;

    if (precision === 'year') {
      const trimmed = birthDateDraft.trim();
      if (state.birth_date_precision === 'full' && isValidIsoDate(trimmed)) {
        setPreservedMonthDay(trimmed.slice(4));
      } else if (
        state.birth_date_precision === 'full' &&
        state.birth_date &&
        isValidIsoDate(state.birth_date)
      ) {
        setPreservedMonthDay(state.birth_date.slice(4));
      }
      const yearPart = trimmed.slice(0, 4);
      nextDraft = yearPart;
      nextBirthDate = /^\d{4}$/.test(yearPart) ? `${yearPart}-01-01` : yearPart || null;
    } else {
      const yearPart = birthDateDraft.trim().slice(0, 4);
      if (/^\d{4}$/.test(yearPart) && preservedMonthDay) {
        const restored = `${yearPart}${preservedMonthDay}`;
        if (isValidIsoDate(restored)) {
          nextDraft = restored;
          nextBirthDate = restored;
        } else {
          nextDraft = `${yearPart}-01-01`;
          nextBirthDate = `${yearPart}-01-01`;
        }
      } else if (state.birth_date && isValidIsoDate(state.birth_date)) {
        nextDraft = state.birth_date;
        nextBirthDate = state.birth_date;
      }
    }

    setBirthDateDraft(nextDraft);
    applyStateWithAutoEstimate({
      ...state,
      birth_date_precision: precision,
      birth_date: nextBirthDate,
    });
  };

  const handleBirthDateChange = (text: string) => {
    setBirthDateDraft(text);
    const trimmed = text.trim();
    if (state.birth_date_precision === 'full') {
      if (isValidIsoDate(trimmed)) {
        setPreservedMonthDay(trimmed.slice(4));
      } else if (!trimmed) {
        setPreservedMonthDay(null);
      }
    }
    applyStateWithAutoEstimate({
      ...state,
      birth_date: fromBirthDateDraft(text, state.birth_date_precision),
    });
  };

  const handleMifflinChange = (variant: MifflinVariant) => {
    if (variant === 'unspecified') {
      clearFeedback();
      setState({
        ...state,
        mifflin_variant: 'unspecified',
        is_calorie_manual_override: true,
      });
      return;
    }

    const nextBase: ProfileGoalInput = {
      ...state,
      mifflin_variant: variant,
      is_calorie_manual_override:
        state.calorie_target_kcal === null ? false : state.is_calorie_manual_override,
    };
    applyStateWithAutoEstimate(nextBase);
  };

  const handleActivityLevelSelect = (level: ActivityLevel) => {
    const nextFactor = getActivityFactorForLevel(level, state.activity_factor);
    setActivityFactorDraft(formatActivityFactorDraft(nextFactor));
    applyStateWithAutoEstimate({
      ...state,
      activity_level: level,
      activity_factor: nextFactor,
    });
  };

  const handleActivityFactorChange = (text: string) => {
    setActivityFactorDraft(text);
    const parsed = parseDecimalInput(text);
    const factor = parsed === null ? Number.NaN : parsed;
    const nextLevel: ActivityLevel = Number.isFinite(factor)
      ? detectActivityLevel(factor)
      : 'custom';
    applyStateWithAutoEstimate({
      ...state,
      activity_level: nextLevel,
      activity_factor: factor,
    });
  };

  const handleGoalTypeChange = (goalType: GoalType) => {
    clearFeedback();
    setState({
      ...state,
      goal_type: goalType,
    });
  };

  const hasIncompleteOffset =
    offsetDraft.trim() === '-' || offsetDraft.trim() === '+';

  const handleOffsetChange = (text: string) => {
    setOffsetDraft(text);
    const trimmed = text.trim();
    if (trimmed === '-' || trimmed === '+') {
      // Allow typing a sign prefix without flashing a transient error; validated on blur/save.
      if (!Number.isInteger(state.goal_offset_kcal)) {
        applyStateWithAutoEstimate({
          ...state,
          goal_offset_kcal: 0,
        });
      } else {
        clearFeedback();
      }
      return;
    }
    const parsed = parseIntInput(text);
    const offset = parsed === null ? 0 : parsed;
    applyStateWithAutoEstimate({
      ...state,
      goal_offset_kcal: offset,
    });
  };

  const handleOffsetBlur = () => {
    setFocusedField(null);
    if (hasIncompleteOffset) {
      applyStateWithAutoEstimate({
        ...state,
        goal_offset_kcal: Number.NaN,
      });
    }
  };

  const handleCalorieChange = (text: string) => {
    clearFeedback();
    setCalorieDraft(text);
    const parsed = parseIntInput(text);

    if (parsed === null || !Number.isInteger(parsed) || parsed < 0) {
      setState({
        ...state,
        calorie_target_kcal: parsed,
        is_calorie_manual_override: true,
      });
      return;
    }

    const safeWeight =
      state.weight_kg !== null &&
      Number.isFinite(state.weight_kg) &&
      state.weight_kg > 0 &&
      state.weight_kg <= 500
        ? state.weight_kg
        : null;

    // Conflict Rule 2: direct calorie edit unlocks `is_carbs_fixed` if all 3 macros were fixed.
    const calc = recalculateMacrosForCalorieChange({
      calorieTargetKcal: parsed,
      weightKg: safeWeight,
      current: {
        protein_g:
          state.protein_g !== null && Number.isFinite(state.protein_g) && state.protein_g >= 0
            ? state.protein_g
            : 0,
        carbs_g:
          state.carbs_g !== null && Number.isFinite(state.carbs_g) && state.carbs_g >= 0
            ? state.carbs_g
            : 0,
        fat_g:
          state.fat_g !== null && Number.isFinite(state.fat_g) && state.fat_g >= 0
            ? state.fat_g
            : 0,
      },
      pins: {
        is_protein_fixed: state.is_protein_fixed,
        is_carbs_fixed: state.is_carbs_fixed,
        is_fat_fixed: state.is_fat_fixed,
      },
      isCalorieManualOverride: true,
    });

    const updated: ProfileGoalInput = {
      ...state,
      calorie_target_kcal: calc.calorie_target_kcal,
      is_calorie_manual_override: true,
      protein_g: calc.macros.protein_g,
      carbs_g: calc.macros.carbs_g,
      fat_g: calc.macros.fat_g,
      is_protein_fixed: calc.pins.is_protein_fixed,
      is_carbs_fixed: calc.pins.is_carbs_fixed,
      is_fat_fixed: calc.pins.is_fat_fixed,
    };
    setState(updated);
    setProteinDraft(formatNumberDraft(updated.protein_g));
    setCarbsDraft(formatNumberDraft(updated.carbs_g));
    setFatDraft(formatNumberDraft(updated.fat_g));
  };

  const handleMacroChange = (field: MacroField, text: string) => {
    clearFeedback();
    if (field === 'protein_g') setProteinDraft(text);
    if (field === 'carbs_g') setCarbsDraft(text);
    if (field === 'fat_g') setFatDraft(text);

    const parsed = parseIntInput(text);
    const pinField =
      field === 'protein_g'
        ? 'is_protein_fixed'
        : field === 'carbs_g'
          ? 'is_carbs_fixed'
          : 'is_fat_fixed';

    // Explicit clear unpins the macro instead of silently coercing a pinned `null` to `0`.
    if (parsed === null) {
      setState({
        ...state,
        [field]: null,
        [pinField]: false,
      });
      return;
    }

    if (!Number.isInteger(parsed) || parsed < 0) {
      setState({
        ...state,
        [field]: parsed,
        [pinField]: true,
      });
      return;
    }

    const nextP = field === 'protein_g' ? parsed : state.protein_g;
    const nextC = field === 'carbs_g' ? parsed : state.carbs_g;
    const nextF = field === 'fat_g' ? parsed : state.fat_g;
    const nextPins = {
      is_protein_fixed: field === 'protein_g' ? true : state.is_protein_fixed,
      is_carbs_fixed: field === 'carbs_g' ? true : state.is_carbs_fixed,
      is_fat_fixed: field === 'fat_g' ? true : state.is_fat_fixed,
    };

    const isValidMacroInt = (val: number | null): val is number =>
      val !== null && Number.isInteger(val) && val >= 0;

    const allThreeEnteredAndFixed =
      nextPins.is_protein_fixed &&
      nextPins.is_carbs_fixed &&
      nextPins.is_fat_fixed &&
      isValidMacroInt(nextP) &&
      isValidMacroInt(nextC) &&
      isValidMacroInt(nextF);

    const hasValidCalorieTarget =
      state.calorie_target_kcal !== null &&
      Number.isInteger(state.calorie_target_kcal) &&
      state.calorie_target_kcal >= 0;

    const hasNullPinnedMacro =
      (nextPins.is_protein_fixed && !isValidMacroInt(nextP)) ||
      (nextPins.is_carbs_fixed && !isValidMacroInt(nextC)) ||
      (nextPins.is_fat_fixed && !isValidMacroInt(nextF));

    // Derive kcal under Conflict Rule 2 even when `calorie_target_kcal === null`.
    if (!allThreeEnteredAndFixed && (!hasValidCalorieTarget || hasNullPinnedMacro)) {
      setState({
        ...state,
        [field]: parsed,
        [pinField]: true,
      });
      return;
    }

    const safeWeight =
      state.weight_kg !== null &&
      Number.isFinite(state.weight_kg) &&
      state.weight_kg > 0 &&
      state.weight_kg <= 500
        ? state.weight_kg
        : null;

    // Conflict Rule 2: when all 3 macros are fixed, recomputes kcal = 4P + 4C + 9F.
    const calc = applyMacroEdit({
      field,
      value: parsed,
      current: {
        protein_g: isValidMacroInt(state.protein_g) ? state.protein_g : 0,
        carbs_g: isValidMacroInt(state.carbs_g) ? state.carbs_g : 0,
        fat_g: isValidMacroInt(state.fat_g) ? state.fat_g : 0,
      },
      pins: {
        is_protein_fixed: state.is_protein_fixed,
        is_carbs_fixed: state.is_carbs_fixed,
        is_fat_fixed: state.is_fat_fixed,
      },
      calorieTargetKcal: hasValidCalorieTarget ? state.calorie_target_kcal! : 0,
      weightKg: safeWeight,
      isCalorieManualOverride: state.is_calorie_manual_override,
    });

    const updated: ProfileGoalInput = {
      ...state,
      calorie_target_kcal: calc.calorie_target_kcal,
      is_calorie_manual_override: calc.is_calorie_manual_override,
      protein_g: calc.macros.protein_g,
      carbs_g: calc.macros.carbs_g,
      fat_g: calc.macros.fat_g,
      is_protein_fixed: calc.pins.is_protein_fixed,
      is_carbs_fixed: calc.pins.is_carbs_fixed,
      is_fat_fixed: calc.pins.is_fat_fixed,
    };
    setState(updated);
    setCalorieDraft(formatNumberDraft(updated.calorie_target_kcal));
    if (field !== 'protein_g') setProteinDraft(formatNumberDraft(updated.protein_g));
    if (field !== 'carbs_g') setCarbsDraft(formatNumberDraft(updated.carbs_g));
    if (field !== 'fat_g') setFatDraft(formatNumberDraft(updated.fat_g));
  };

  const handleTogglePin = (pinField: 'is_protein_fixed' | 'is_carbs_fixed' | 'is_fat_fixed') => {
    clearFeedback();
    const wasFixed = state[pinField];
    const nextPins = {
      is_protein_fixed: state.is_protein_fixed,
      is_carbs_fixed: state.is_carbs_fixed,
      is_fat_fixed: state.is_fat_fixed,
      [pinField]: !wasFixed,
    };

    const isValidMacroInt = (val: number | null): val is number =>
      val !== null && Number.isInteger(val) && val >= 0;

    // Immediately recalculate when unpinning so overflow states cannot become silently saveable.
    if (
      wasFixed &&
      state.calorie_target_kcal !== null &&
      Number.isInteger(state.calorie_target_kcal) &&
      state.calorie_target_kcal >= 0
    ) {
      const hasNullPinnedMacro =
        (nextPins.is_protein_fixed && !isValidMacroInt(state.protein_g)) ||
        (nextPins.is_carbs_fixed && !isValidMacroInt(state.carbs_g)) ||
        (nextPins.is_fat_fixed && !isValidMacroInt(state.fat_g));

      if (!hasNullPinnedMacro) {
        const safeWeight =
          state.weight_kg !== null &&
          Number.isFinite(state.weight_kg) &&
          state.weight_kg > 0 &&
          state.weight_kg <= 500
            ? state.weight_kg
            : null;

        const calc = recalculateMacrosForCalorieChange({
          calorieTargetKcal: state.calorie_target_kcal,
          weightKg: safeWeight,
          current: {
            protein_g: isValidMacroInt(state.protein_g) ? state.protein_g : 0,
            carbs_g: isValidMacroInt(state.carbs_g) ? state.carbs_g : 0,
            fat_g: isValidMacroInt(state.fat_g) ? state.fat_g : 0,
          },
          pins: nextPins,
          isCalorieManualOverride: state.is_calorie_manual_override,
        });

        const updated: ProfileGoalInput = {
          ...state,
          protein_g: calc.macros.protein_g,
          carbs_g: calc.macros.carbs_g,
          fat_g: calc.macros.fat_g,
          is_protein_fixed: calc.pins.is_protein_fixed,
          is_carbs_fixed: calc.pins.is_carbs_fixed,
          is_fat_fixed: calc.pins.is_fat_fixed,
        };
        setState(updated);
        setProteinDraft(formatNumberDraft(updated.protein_g));
        setCarbsDraft(formatNumberDraft(updated.carbs_g));
        setFatDraft(formatNumberDraft(updated.fat_g));
        return;
      }
    }

    setState({
      ...state,
      [pinField]: !wasFixed,
    });
  };

  const handleSave = async () => {
    if (!userId || !validation.canSave) {
      return;
    }
    if (hasIncompleteOffset) {
      applyStateWithAutoEstimate({
        ...state,
        goal_offset_kcal: Number.NaN,
      });
      return;
    }
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(false);
    try {
      await saveProfileGoals(userId, state, { displayName });
      triggerBackgroundSync(userId);
      await refreshPendingOutboxCount(userId);
      setSaveSuccess(true);
    } catch (err: unknown) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Speichern fehlgeschlagen. Bitte prüfe deine Eingaben.',
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: tokens.canvas }]}>
        <ActivityIndicator size="large" color={tokens.accent.accentText} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={[styles.flex, { backgroundColor: tokens.canvas }]}
    >
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + spacing.xl },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <HairlineCard>
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: tokens.ink }]}>
              Körperdaten
            </Text>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: tokens.ink }]}>
                Anzeigename (optional)
              </Text>
              <TextInput
                value={displayName}
                onChangeText={(text) => {
                  clearFeedback();
                  setDisplayName(text);
                }}
                onFocus={() => setFocusedField('displayName')}
                onBlur={() => setFocusedField(null)}
                placeholder="z. B. Alex"
                placeholderTextColor={tokens.inkMuted}
                style={[
                  styles.textInput,
                  {
                    backgroundColor: tokens.inset,
                    color: tokens.ink,
                    ...getFieldBorder(focusedField === 'displayName', false, tokens),
                  },
                ]}
              />
            </View>

            <View style={styles.twoCol}>
              <View style={styles.col}>
                <Text style={[styles.label, { color: tokens.ink }]}>
                  Größe (cm)
                </Text>
                <TextInput
                  value={heightDraft}
                  onChangeText={handleHeightChange}
                  onFocus={() => setFocusedField('height')}
                  onBlur={() => setFocusedField(null)}
                  placeholder="180"
                  placeholderTextColor={tokens.inkMuted}
                  keyboardType="decimal-pad"
                  style={[
                    styles.monoInputField,
                    {
                      backgroundColor: tokens.inset,
                      color: tokens.ink,
                      ...getFieldBorder(
                        focusedField === 'height',
                        errorFields.has('height_cm'),
                        tokens,
                      ),
                    },
                  ]}
                />
              </View>

              <View style={styles.col}>
                <Text style={[styles.label, { color: tokens.ink }]}>
                  Gewicht (kg)
                </Text>
                <TextInput
                  value={weightDraft}
                  onChangeText={handleWeightChange}
                  onFocus={() => setFocusedField('weight')}
                  onBlur={() => setFocusedField(null)}
                  placeholder="80"
                  placeholderTextColor={tokens.inkMuted}
                  keyboardType="decimal-pad"
                  style={[
                    styles.monoInputField,
                    {
                      backgroundColor: tokens.inset,
                      color: tokens.ink,
                      ...getFieldBorder(
                        focusedField === 'weight',
                        errorFields.has('weight_kg'),
                        tokens,
                      ),
                    },
                  ]}
                />
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: tokens.ink }]}>
                Geburtsdatum-Genauigkeit
              </Text>
              <SegmentedSwitch
                options={PRECISION_OPTIONS}
                value={state.birth_date_precision}
                onChange={handlePrecisionChange}
                accessibilityLabel="Genauigkeit des Geburtsdatums"
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: tokens.ink }]}>
                {state.birth_date_precision === 'year'
                  ? 'Geburtsjahr (JJJJ)'
                  : 'Geburtsdatum (JJJJ-MM-TT)'}
              </Text>
              <TextInput
                value={birthDateDraft}
                onChangeText={handleBirthDateChange}
                onFocus={() => setFocusedField('birthDate')}
                onBlur={() => setFocusedField(null)}
                placeholder={
                  state.birth_date_precision === 'year' ? '1995' : '1995-06-15'
                }
                placeholderTextColor={tokens.inkMuted}
                keyboardType={
                  state.birth_date_precision === 'year'
                    ? 'number-pad'
                    : 'numbers-and-punctuation'
                }
                maxLength={state.birth_date_precision === 'year' ? 4 : 10}
                style={[
                  styles.monoInputField,
                  {
                    backgroundColor: tokens.inset,
                    color: tokens.ink,
                    ...getFieldBorder(
                      focusedField === 'birthDate',
                      errorFields.has('birth_date'),
                      tokens,
                    ),
                  },
                ]}
              />
              {state.birth_date_precision === 'year' ? (
                <Text style={[styles.caption, { color: tokens.inkMuted }]}>
                  Wird intern als JJJJ-01-01 gespeichert.
                </Text>
              ) : null}
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: tokens.ink }]}>
                Berechnungsformel (Mifflin-St-Jeor)
              </Text>
              <SegmentedSwitch
                options={MIFFLIN_OPTIONS}
                value={state.mifflin_variant}
                onChange={handleMifflinChange}
                shape="rounded"
                accessibilityLabel="Mifflin-St-Jeor Variante"
              />
              {state.mifflin_variant === 'unspecified' ? (
                <StatusBanner
                  variant="info"
                  label="Keine automatische Schätzung"
                  description="Bei „Keine Angabe“ wird kein Formelwert geraten. Gib dein Kalorienziel unten manuell ein."
                />
              ) : null}
            </View>
          </View>
        </HairlineCard>

        <HairlineCard>
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: tokens.ink }]}>
              Aktivität & Ziel
            </Text>

            <View style={styles.chipGrid}>
              {ACTIVITY_OPTIONS.map((option) => {
                const isSelected = state.activity_level === option.value;
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="radio"
                    accessibilityLabel={option.label}
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => handleActivityLevelSelect(option.value)}
                    style={({ pressed }) => [
                      styles.chip,
                      {
                        backgroundColor: isSelected
                          ? tokens.accent.accentSubtleBg
                          : tokens.inset,
                        borderColor: isSelected
                          ? tokens.accent.accentBorder
                          : tokens.hairlineStrong,
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.chipLabel,
                        {
                          color: isSelected
                            ? tokens.accent.accentText
                            : tokens.ink,
                        },
                      ]}
                    >
                      {option.label}
                    </Text>
                    {option.hint ? (
                      <Text
                        style={[
                          styles.chipHint,
                          {
                            color: isSelected
                              ? tokens.accent.accentText
                              : tokens.inkMuted,
                          },
                        ]}
                      >
                        {option.hint}
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: tokens.ink }]}>
                Aktivitätsfaktor (1,0 – 3,0)
              </Text>
              <TextInput
                value={activityFactorDraft}
                onChangeText={handleActivityFactorChange}
                onFocus={() => setFocusedField('activityFactor')}
                onBlur={() => setFocusedField(null)}
                placeholder="1,55"
                placeholderTextColor={tokens.inkMuted}
                keyboardType="decimal-pad"
                accessibilityLabel="Aktivitätsfaktor"
                style={[
                  styles.monoInputField,
                  {
                    backgroundColor: tokens.inset,
                    color: tokens.ink,
                    ...getFieldBorder(
                      focusedField === 'activityFactor',
                      errorFields.has('activity_factor'),
                      tokens,
                    ),
                  },
                ]}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: tokens.ink }]}>Ziel</Text>
              <SegmentedSwitch
                options={GOAL_OPTIONS}
                value={state.goal_type}
                onChange={handleGoalTypeChange}
                accessibilityLabel="Trainingsziel"
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: tokens.ink }]}>
                Kalorien-Anpassung (kcal, mit Vorzeichen)
              </Text>
              <TextInput
                value={offsetDraft}
                onChangeText={handleOffsetChange}
                onFocus={() => setFocusedField('offset')}
                onBlur={handleOffsetBlur}
                placeholder="0"
                placeholderTextColor={tokens.inkMuted}
                keyboardType="numbers-and-punctuation"
                accessibilityLabel="Kalorien-Anpassung in kcal"
                style={[
                  styles.monoInputField,
                  {
                    backgroundColor: tokens.inset,
                    color: tokens.ink,
                    ...getFieldBorder(
                      focusedField === 'offset',
                      errorFields.has('goal_offset_kcal'),
                      tokens,
                    ),
                  },
                ]}
              />
              <Text style={[styles.caption, { color: tokens.inkMuted }]}>
                Startwert ist 0 kcal – kein verstecktes Defizit oder Überschuss.
              </Text>
            </View>
          </View>
        </HairlineCard>

        <HairlineCard>
          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionTitle, { color: tokens.ink }]}>
                Kalorienziel
              </Text>
              {!state.is_calorie_manual_override &&
              state.mifflin_variant !== 'unspecified' &&
              estimate !== null ? (
                <StatusBanner variant="accent" compact label="Schätzung" />
              ) : (
                <StatusBanner variant="info" compact label="Manuell" />
              )}
            </View>

            {estimate ? (
              <View
                style={[
                  styles.estimateBox,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                  },
                ]}
              >
                <View style={styles.estimateRow}>
                  <Text style={[styles.caption, { color: tokens.inkSecondary }]}>
                    Grundumsatz (BMR)
                  </Text>
                  <Text style={[styles.monoValue, { color: tokens.ink }]}>
                    {estimate.bmr} kcal
                  </Text>
                </View>
                <View style={styles.estimateRow}>
                  <Text style={[styles.caption, { color: tokens.inkSecondary }]}>
                    Gesamtumsatz (TDEE)
                  </Text>
                  <Text style={[styles.monoValue, { color: tokens.ink }]}>
                    {estimate.tdee} kcal
                  </Text>
                </View>
                <View style={styles.estimateRow}>
                  <Text style={[styles.label, { color: tokens.ink }]}>
                    Schätzung inkl. Anpassung
                  </Text>
                  <Text style={[styles.monoEstimateHero, { color: tokens.inkBlack }]}>
                    {estimate.estimatedKcal} kcal
                  </Text>
                </View>
                <ActionButton
                  variant="secondary"
                  label="Schätzung übernehmen"
                  onPress={handleApplyEstimate}
                />
              </View>
            ) : (
              <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                {state.mifflin_variant === 'unspecified'
                  ? 'Für „Keine Angabe“ wird keine Formel-Schätzung berechnet.'
                  : 'Vervollständige Größe, Gewicht, Geburtsdatum und Aktivitätsfaktor für eine Schätzung.'}
              </Text>
            )}

            <View style={styles.fieldGroup}>
              <View style={styles.sectionHeaderRow}>
                <Text style={[styles.label, { color: tokens.ink }]}>
                  Tägliches Kalorienziel (kcal)
                </Text>
                {state.is_calorie_manual_override ? (
                  <Text style={[styles.caption, { color: tokens.accent.accentText }]}>
                    Manuell
                  </Text>
                ) : (
                  <Text style={[styles.caption, { color: tokens.inkMuted }]}>
                    Aus Schätzung
                  </Text>
                )}
              </View>
              <TextInput
                value={calorieDraft}
                onChangeText={handleCalorieChange}
                onFocus={() => setFocusedField('calories')}
                onBlur={() => setFocusedField(null)}
                placeholder="z. B. 2400"
                placeholderTextColor={tokens.inkMuted}
                keyboardType="number-pad"
                accessibilityLabel="Tägliches Kalorienziel in kcal"
                style={[
                  styles.monoInputField,
                  {
                    backgroundColor: tokens.inset,
                    color: tokens.inkBlack,
                    ...getFieldBorder(
                      focusedField === 'calories',
                      errorFields.has('calorie_target_kcal'),
                      tokens,
                    ),
                  },
                ]}
              />
            </View>
          </View>
        </HairlineCard>

        <HairlineCard>
          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionTitle, { color: tokens.ink }]}>
                Makronährstoffe (g / Tag)
              </Text>
              {macroKcalSum !== null ? (
                <Text style={[styles.monoValue, { color: tokens.inkSecondary }]}>
                  Summe: {macroKcalSum} kcal
                </Text>
              ) : null}
            </View>

            <Text style={[styles.caption, { color: tokens.inkMuted }]}>
              Atwater: 4 kcal/g Protein & Kohlenhydrate, 9 kcal/g Fett. Wenn alle
              drei Werte fixiert sind, folgt das Kalorienziel automatisch.
            </Text>

            {(
              [
                {
                  field: 'protein_g' as const,
                  pinField: 'is_protein_fixed' as const,
                  label: 'Protein (g)',
                  draft: proteinDraft,
                  isFixed: state.is_protein_fixed,
                },
                {
                  field: 'carbs_g' as const,
                  pinField: 'is_carbs_fixed' as const,
                  label: 'Kohlenhydrate (g)',
                  draft: carbsDraft,
                  isFixed: state.is_carbs_fixed,
                },
                {
                  field: 'fat_g' as const,
                  pinField: 'is_fat_fixed' as const,
                  label: 'Fett (g)',
                  draft: fatDraft,
                  isFixed: state.is_fat_fixed,
                },
              ] as const
            ).map((macro) => {
              const PinIcon = macro.isFixed ? Lock : Unlock;
              return (
                <View key={macro.field} style={styles.macroRow}>
                  <View style={styles.macroInputWrap}>
                    <Text style={[styles.caption, { color: tokens.inkSecondary }]}>
                      {macro.label}
                    </Text>
                    <TextInput
                      value={macro.draft}
                      onChangeText={(text) => handleMacroChange(macro.field, text)}
                      onFocus={() => setFocusedField(macro.field)}
                      onBlur={() => setFocusedField(null)}
                      placeholder="0"
                      placeholderTextColor={tokens.inkMuted}
                      keyboardType="number-pad"
                      accessibilityLabel={macro.label}
                      style={[
                        styles.monoInputField,
                        {
                          backgroundColor: tokens.inset,
                          color: tokens.ink,
                          ...getFieldBorder(
                            focusedField === macro.field,
                            errorFields.has(macro.field),
                            tokens,
                          ),
                        },
                      ]}
                    />
                  </View>

                  <Pressable
                    accessibilityRole="switch"
                    accessibilityLabel={`${macro.label} fixieren`}
                    accessibilityState={{ checked: macro.isFixed }}
                    onPress={() => handleTogglePin(macro.pinField)}
                    style={({ pressed }) => [
                      styles.pinButton,
                      {
                        // Dark-Mode subtleBg rule: text on accentSubtleBg uses `accentText` or `ink`.
                        backgroundColor: macro.isFixed
                          ? tokens.accent.accentSubtleBg
                          : tokens.inset,
                        borderColor: macro.isFixed
                          ? tokens.accent.accentBorder
                          : tokens.hairlineStrong,
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <PinIcon
                      size={16}
                      strokeWidth={1.75}
                      color={
                        macro.isFixed
                          ? tokens.accent.accentText
                          : tokens.inkSecondary
                      }
                    />
                    <Text
                      style={[
                        styles.pinLabel,
                        {
                          color: macro.isFixed
                            ? tokens.accent.accentText
                            : tokens.inkSecondary,
                        },
                      ]}
                    >
                      {macro.isFixed ? 'Fixiert' : 'Frei'}
                    </Text>
                  </Pressable>
                </View>
              );
            })}

            {macroDelta !== null && Math.abs(macroDelta) > 0 ? (
              <Text style={[styles.captionMono, { color: tokens.inkMuted }]}>
                Rundungsdifferenz: {macroDelta > 0 ? `+${macroDelta}` : macroDelta} kcal
              </Text>
            ) : null}
          </View>
        </HairlineCard>

        {validation.warnings.map((warning) => (
          <StatusBanner
            key={warning.code}
            variant="warning"
            label="Hinweis"
            description={warning.message}
          />
        ))}

        {validation.errors.map((error) => (
          <StatusBanner
            key={`${error.code}-${error.field ?? 'global'}`}
            variant="error"
            icon={AlertCircle}
            label={error.message}
          />
        ))}

        {saveError ? (
          <StatusBanner
            variant="error"
            icon={AlertCircle}
            label="Speichern nicht möglich"
            description={saveError}
          />
        ) : null}

        {saveSuccess ? (
          <StatusBanner
            variant="success"
            icon={CheckCircle2}
            label="Gespeichert"
            description="Profil und Ziele wurden lokal gespeichert und für die Synchronisierung vorgemerkt."
          />
        ) : null}

        <ActionButton
          variant="primary"
          icon={Save}
          label={saving ? 'Speichere…' : 'Ziele speichern'}
          loading={saving}
          disabled={!validation.canSave || hasIncompleteOffset || saving || !userId}
          onPress={() => {
            void handleSave();
          }}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: SCREEN_MARGIN,
    gap: spacing.md,
  },
  section: {
    gap: spacing.sm,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
    flexWrap: 'wrap',
  },
  sectionTitle: {
    ...typography.titleSm,
  },
  fieldGroup: {
    gap: spacing.xxs,
  },
  twoCol: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  col: {
    flex: 1,
    gap: spacing.xxs,
  },
  label: {
    ...typography.label,
  },
  bodySm: {
    ...typography.bodySm,
  },
  caption: {
    ...typography.caption,
  },
  captionMono: {
    ...typography.monoCaption,
  },
  textInput: {
    ...typography.body,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  monoInputField: {
    ...typography.monoInput,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  monoValue: {
    ...typography.monoData,
  },
  monoEstimateHero: {
    ...typography.monoData,
    fontSize: 16,
  },
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  chip: {
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
  },
  chipLabel: {
    ...typography.label,
  },
  chipHint: {
    ...typography.monoCaption,
  },
  estimateBox: {
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.sm,
    gap: spacing.xs,
  },
  estimateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  macroRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.xs,
  },
  macroInputWrap: {
    flex: 1,
    gap: spacing.xxs,
  },
  pinButton: {
    minHeight: MIN_TOUCH_TARGET,
    minWidth: 100,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xxs,
  },
  pinLabel: {
    ...typography.label,
  },
});
