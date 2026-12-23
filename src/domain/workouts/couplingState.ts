export const COUPLING_MODES = [
  'both',
  'weight_only',
  'reps_only',
  'none',
] as const;

export type CouplingMode = (typeof COUPLING_MODES)[number];
export type SideMode = 'bilateral' | 'unilateral_split';
export type SplitSide = 'left' | 'right';
export type SplitEditableField = 'weightKg' | 'reps';
export type SplitCompletionEvent = 'none' | 'side_switch_rest' | 'full_set_rest';

export interface CouplingUiMeta {
  label: string;
  accessibilityLabel: string;
  isCoupled: boolean;
}

export const COUPLING_UI_META: Readonly<Record<CouplingMode, CouplingUiMeta>> = {
  both: {
    label: 'Beides gekoppelt',
    accessibilityLabel: 'Kopplung: Gewicht und Wiederholungen gekoppelt',
    isCoupled: true,
  },
  weight_only: {
    label: 'Nur Gewicht',
    accessibilityLabel: 'Kopplung: nur Gewicht gekoppelt',
    isCoupled: true,
  },
  reps_only: {
    label: 'Nur Wiederholungen',
    accessibilityLabel: 'Kopplung: nur Wiederholungen gekoppelt',
    isCoupled: true,
  },
  none: {
    label: 'Getrennt',
    accessibilityLabel: 'Kopplung: aus, Seiten unabhängig',
    isCoupled: false,
  },
};

export interface SplitSetSideValues {
  weightKg: number | null;
  reps: number | null;
  isCompleted: boolean;
}

export interface SplitSetPair {
  left: SplitSetSideValues;
  right: SplitSetSideValues;
}

export interface PriorSideValues {
  weightKg: number | null;
  reps: number | null;
}

export interface SetProgressInput {
  setNumber: number;
  side: 'both' | 'left' | 'right';
  setType: 'warmup' | 'working' | 'dropset' | 'failure';
  isCompleted: boolean;
}

export interface ExerciseSetProgress {
  completedSets: number;
  totalSets: number;
  completedWorkingSets: number;
  totalWorkingSets: number;
}

const COUPLING_CYCLE: Readonly<Record<CouplingMode, CouplingMode>> = {
  both: 'weight_only',
  weight_only: 'reps_only',
  reps_only: 'none',
  none: 'both',
};

export function nextCouplingMode(current: CouplingMode): CouplingMode {
  return COUPLING_CYCLE[current];
}

export function shouldPropagateField(
  mode: CouplingMode,
  field: SplitEditableField,
): boolean {
  if (mode === 'both') {
    return true;
  }
  if (mode === 'weight_only') {
    return field === 'weightKg';
  }
  if (mode === 'reps_only') {
    return field === 'reps';
  }
  return false;
}

export function normalizeWeightKg(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) {
    return null;
  }
  const clamped = Math.max(0, value);
  return Math.round(clamped * 100) / 100;
}

export function normalizeReps(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) {
    return null;
  }
  return Math.max(0, Math.round(value));
}

function normalizeFieldValue(
  field: SplitEditableField,
  value: number | null,
): number | null {
  return field === 'weightKg' ? normalizeWeightKg(value) : normalizeReps(value);
}

/**
 * Applies a field edit to one side of a unilateral `L | R` split block,
 * propagating the value to the opposite side according to `couplingMode`.
 * Completion flags (`isCompleted`) are ALWAYS kept independent.
 */
export function applySplitFieldEdit(
  pair: SplitSetPair,
  editedSide: SplitSide,
  field: SplitEditableField,
  rawValue: number | null,
  couplingMode: CouplingMode,
): SplitSetPair {
  const normalized = normalizeFieldValue(field, rawValue);
  const propagate = shouldPropagateField(couplingMode, field);
  const otherSide: SplitSide = editedSide === 'left' ? 'right' : 'left';

  const nextLeft: SplitSetSideValues = { ...pair.left };
  const nextRight: SplitSetSideValues = { ...pair.right };

  const target = editedSide === 'left' ? nextLeft : nextRight;
  const mirror = otherSide === 'left' ? nextLeft : nextRight;

  target[field] = normalized;
  if (propagate) {
    mirror[field] = normalized;
  }

  return { left: nextLeft, right: nextRight };
}

/**
 * Applies a 1-tap "Vorwert übernehmen" action to `targetSide`, propagating
 * `weightKg` and/or `reps` to the opposite side strictly per `couplingMode`.
 * Completion flags remain untouched and independent.
 */
export function applySplitPriorCopy(
  pair: SplitSetPair,
  targetSide: SplitSide,
  prior: PriorSideValues,
  couplingMode: CouplingMode,
): SplitSetPair {
  let next = pair;
  if (prior.weightKg !== null) {
    next = applySplitFieldEdit(
      next,
      targetSide,
      'weightKg',
      prior.weightKg,
      couplingMode,
    );
  }
  if (prior.reps !== null) {
    next = applySplitFieldEdit(
      next,
      targetSide,
      'reps',
      prior.reps,
      couplingMode,
    );
  }
  return next;
}

/**
 * Applies a stepper delta (e.g. `+2.5`, `-1.25` kg or `+1`, `-2` reps),
 * clamping safely at `>= 0` and rounding weights to 2 decimals / reps to integers.
 */
export function applyStepperDelta(
  current: number | null,
  delta: number,
  field: SplitEditableField,
): number {
  const base = current !== null && Number.isFinite(current) ? current : 0;
  const raw = base + delta;
  if (field === 'weightKg') {
    return normalizeWeightKg(raw) ?? 0;
  }
  return normalizeReps(raw) ?? 0;
}

export function isSplitBlockCompleted(
  leftCompleted: boolean,
  rightCompleted: boolean,
): boolean {
  return leftCompleted && rightCompleted;
}

/**
 * Counts exercise progress where a unilateral `L | R` split block (sharing
 * `setNumber`) counts strictly as **1 set**, completed only once both `left`
 * and `right` are checked off.
 */
export function countExerciseSetProgress(
  sets: readonly SetProgressInput[],
  sideMode: SideMode,
): ExerciseSetProgress {
  if (sideMode === 'bilateral') {
    const relevant = sets.filter((s) => s.side === 'both');
    const source = relevant.length > 0 ? relevant : sets;
    let completedSets = 0;
    let completedWorkingSets = 0;
    let totalWorkingSets = 0;
    for (const s of source) {
      if (s.isCompleted) {
        completedSets += 1;
      }
      if (s.setType !== 'warmup') {
        totalWorkingSets += 1;
        if (s.isCompleted) {
          completedWorkingSets += 1;
        }
      }
    }
    return {
      completedSets,
      totalSets: source.length,
      completedWorkingSets,
      totalWorkingSets,
    };
  }

  const bySetNumber = new Map<
    number,
    { left?: boolean; right?: boolean; both?: boolean; isWarmup: boolean }
  >();
  for (const s of sets) {
    const existing = bySetNumber.get(s.setNumber) ?? {
      isWarmup: s.setType === 'warmup',
    };
    if (s.setType !== 'warmup') {
      existing.isWarmup = false;
    }
    if (s.side === 'left') {
      existing.left = s.isCompleted;
    } else if (s.side === 'right') {
      existing.right = s.isCompleted;
    } else {
      existing.both = s.isCompleted;
    }
    bySetNumber.set(s.setNumber, existing);
  }

  let completedSets = 0;
  let totalSets = 0;
  let completedWorkingSets = 0;
  let totalWorkingSets = 0;

  for (const block of bySetNumber.values()) {
    totalSets += 1;
    const done =
      block.left !== undefined || block.right !== undefined
        ? isSplitBlockCompleted(Boolean(block.left), Boolean(block.right))
        : Boolean(block.both);
    if (done) {
      completedSets += 1;
    }
    if (!block.isWarmup) {
      totalWorkingSets += 1;
      if (done) {
        completedWorkingSets += 1;
      }
    }
  }

  return {
    completedSets,
    totalSets,
    completedWorkingSets,
    totalWorkingSets,
  };
}

/**
 * Determines which rest timer event should fire after toggling one side of a
 * unilateral `L | R` split block. The regular set rest timer starts ONLY once
 * **both** sides (`L` and `R`) are completed.
 */
export function getSplitCompletionEvent(
  prevLeftCompleted: boolean,
  prevRightCompleted: boolean,
  toggledSide: SplitSide,
  nextCompleted: boolean,
  sideSwitchRestSeconds: number,
): SplitCompletionEvent {
  if (!nextCompleted) {
    return 'none';
  }
  const nextLeft = toggledSide === 'left' ? nextCompleted : prevLeftCompleted;
  const nextRight =
    toggledSide === 'right' ? nextCompleted : prevRightCompleted;

  if (nextLeft && nextRight) {
    return 'full_set_rest';
  }
  return sideSwitchRestSeconds > 0 ? 'side_switch_rest' : 'none';
}
