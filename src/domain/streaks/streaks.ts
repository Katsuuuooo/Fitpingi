import { isValidIsoDate } from '../date/logicalDate';
import {
  addIsoDays,
  diffIsoDays,
  resolveScheduledDay,
  type PlannerContext,
} from '../planner/scheduler';

// ============================================================================
// Pure Intelligent Streaks & Workout Share Text (zero RN / Expo imports)
// ============================================================================

export type TrainingStreakTodayStatus =
  | 'completed'
  | 'rest_protected'
  | 'open'
  | 'broken'
  | 'inactive';

export interface TrainingStreakResult {
  currentStreakDays: number;
  longestStreakDays: number;
  completedWorkoutsInStreak: number;
  protectedRestDaysInStreak: number;
  todayStatus: TrainingStreakTodayStatus;
  hasActivePlan: boolean;
}

export interface NutritionStreakResult {
  currentStreakDays: number;
  longestStreakDays: number;
  todayLogged: boolean;
}

export interface ComputeTrainingStreakInput {
  plannerContext: PlannerContext | null;
  completedSessionDates: readonly string[];
  logicalToday: string;
  maxLookbackDays?: number;
}

export interface ComputeNutritionStreakInput {
  loggedLogicalDates: readonly string[];
  logicalToday: string;
  maxLookbackDays?: number;
}

export interface WorkoutShareTextInput {
  title: string;
  logicalDate: string;
  durationSec: number;
  totalVolumeKg: number;
  exerciseCount: number;
  totalPrCount: number;
  trainingStreakDays: number;
}

function collectValidDatesUpTo(
  dates: readonly string[],
  logicalToday: string,
): Set<string> {
  const out = new Set<string>();
  for (const d of dates) {
    if (isValidIsoDate(d) && d <= logicalToday) {
      out.add(d);
    }
  }
  return out;
}

function computeSimpleConsecutiveStreak(
  dateSet: ReadonlySet<string>,
  logicalToday: string,
): { current: number; longest: number; todayHit: boolean } {
  if (dateSet.size === 0) {
    return { current: 0, longest: 0, todayHit: false };
  }

  const todayHit = dateSet.has(logicalToday);
  let cursor = todayHit ? logicalToday : addIsoDays(logicalToday, -1);
  let current = 0;
  while (dateSet.has(cursor)) {
    current += 1;
    cursor = addIsoDays(cursor, -1);
  }

  const sorted = Array.from(dateSet).sort();
  let longest = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of sorted) {
    if (prev !== null && diffIsoDays(prev, d) === 1) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longest) {
      longest = run;
    }
    prev = d;
  }

  return { current, longest, todayHit };
}

/**
 * Computes the intelligent training streak anchored to the `04:00 Uhr` logical day:
 * - Regular planned `Rest Days` (`rest_fulfilled` / `rest_planned` with no override)
 *   preserve the streak without unfair resets.
 * - `auto_shift` and `missed` overrides strictly break the streak.
 * - A run containing ONLY planned rest days (0 completed workouts) yields `0`.
 * - Without an active plan, falls back to consecutive completed workout days.
 */
export function computeTrainingStreak(
  input: ComputeTrainingStreakInput,
): TrainingStreakResult {
  const { plannerContext, completedSessionDates, logicalToday } = input;
  const maxLookbackDays = Math.max(1, input.maxLookbackDays ?? 366);

  if (!isValidIsoDate(logicalToday)) {
    throw new RangeError(`Invalid logicalToday: ${logicalToday}`);
  }

  const completedSet = collectValidDatesUpTo(completedSessionDates, logicalToday);
  const activeRevisions =
    plannerContext?.revisions.filter((r) => r.deletedAt == null) ?? [];

  if (!plannerContext || activeRevisions.length === 0) {
    const simple = computeSimpleConsecutiveStreak(completedSet, logicalToday);
    return {
      currentStreakDays: simple.current,
      longestStreakDays: simple.longest,
      completedWorkoutsInStreak: simple.current,
      protectedRestDaysInStreak: 0,
      todayStatus: simple.todayHit
        ? 'completed'
        : simple.current > 0
          ? 'open'
          : 'inactive',
      hasActivePlan: false,
    };
  }

  let earliestDate: string | null = null;
  for (const rev of activeRevisions) {
    const candidate =
      rev.cycleStartDate < rev.effectiveFromDate
        ? rev.cycleStartDate
        : rev.effectiveFromDate;
    if (isValidIsoDate(candidate) && candidate <= logicalToday) {
      if (earliestDate === null || candidate < earliestDate) {
        earliestDate = candidate;
      }
    }
  }
  for (const d of completedSet) {
    if (earliestDate === null || d < earliestDate) {
      earliestDate = d;
    }
  }

  if (earliestDate === null) {
    return {
      currentStreakDays: 0,
      longestStreakDays: 0,
      completedWorkoutsInStreak: 0,
      protectedRestDaysInStreak: 0,
      todayStatus: 'inactive',
      hasActivePlan: true,
    };
  }

  const minAllowed = addIsoDays(logicalToday, -(maxLookbackDays - 1));
  const scanStart = earliestDate < minAllowed ? minAllowed : earliestDate;
  const totalDays = diffIsoDays(scanStart, logicalToday) + 1;

  // Evaluate every day in [scanStart, logicalToday] ascending for longest streak.
  type DayOutcome = 'workout_done' | 'rest_protected' | 'open_today' | 'break';

  const classify = (date: string): DayOutcome => {
    const isToday = date === logicalToday;
    const resolved = resolveScheduledDay(date, plannerContext, logicalToday);
    const hasFreeCompleted = completedSet.has(date);

    // Explicit `auto_shift` or `missed` always breaks the training streak.
    if (
      resolved.status === 'auto_shifted' ||
      resolved.status === 'missed' ||
      resolved.appliedOverrideType === 'auto_shift' ||
      resolved.appliedOverrideType === 'missed'
    ) {
      return 'break';
    }

    if (resolved.status === 'workout_completed') {
      return 'workout_done';
    }

    if (
      resolved.status === 'rest_fulfilled' &&
      resolved.appliedOverrideType === null
    ) {
      return hasFreeCompleted ? 'workout_done' : 'rest_protected';
    }

    if (
      isToday &&
      resolved.status === 'rest_planned' &&
      resolved.appliedOverrideType === null
    ) {
      return hasFreeCompleted ? 'workout_done' : 'rest_protected';
    }

    if (
      isToday &&
      (resolved.status === 'workout_planned' ||
        resolved.status === 'workout_in_progress')
    ) {
      return 'open_today';
    }

    if (
      resolved.status === 'skipped' ||
      resolved.status === 'manual_rest' ||
      resolved.status === 'workout_planned' ||
      resolved.status === 'workout_in_progress'
    ) {
      return 'break';
    }

    // Unscheduled day: a completed free workout counts; otherwise breaks streak.
    return hasFreeCompleted ? 'workout_done' : 'break';
  };

  let longestStreakDays = 0;
  let runningDays = 0;
  let runningWorkouts = 0;
  const outcomes: DayOutcome[] = [];

  for (let i = 0; i < totalDays; i += 1) {
    const date = addIsoDays(scanStart, i);
    const outcome = classify(date);
    outcomes.push(outcome);

    if (outcome === 'workout_done') {
      runningDays += 1;
      runningWorkouts += 1;
      if (runningDays > longestStreakDays) {
        longestStreakDays = runningDays;
      }
    } else if (outcome === 'rest_protected') {
      runningDays += 1;
      if (runningWorkouts >= 1 && runningDays > longestStreakDays) {
        longestStreakDays = runningDays;
      }
    } else if (outcome === 'break') {
      runningDays = 0;
      runningWorkouts = 0;
    }
  }

  // Compute live current streak backwards from logicalToday.
  const todayOutcome = outcomes[outcomes.length - 1];
  let todayStatus: TrainingStreakTodayStatus;
  if (todayOutcome === 'workout_done') {
    todayStatus = 'completed';
  } else if (todayOutcome === 'rest_protected') {
    todayStatus = 'rest_protected';
  } else if (todayOutcome === 'open_today') {
    todayStatus = 'open';
  } else {
    todayStatus = 'broken';
  }

  let currentDays = 0;
  let completedWorkoutsInStreak = 0;
  let protectedRestDaysInStreak = 0;

  if (todayOutcome !== 'break') {
    const startIdx =
      todayOutcome === 'open_today'
        ? outcomes.length - 2
        : outcomes.length - 1;
    for (let i = startIdx; i >= 0; i -= 1) {
      const o = outcomes[i];
      if (o === 'workout_done') {
        currentDays += 1;
        completedWorkoutsInStreak += 1;
      } else if (o === 'rest_protected') {
        currentDays += 1;
        protectedRestDaysInStreak += 1;
      } else {
        break;
      }
    }
  }

  // Never report a fake streak made solely of planned rest days with 0 workouts.
  if (completedWorkoutsInStreak === 0) {
    currentDays = 0;
    protectedRestDaysInStreak = 0;
    if (todayStatus === 'open') {
      todayStatus = 'inactive';
    }
  }

  return {
    currentStreakDays: currentDays,
    longestStreakDays,
    completedWorkoutsInStreak,
    protectedRestDaysInStreak,
    todayStatus,
    hasActivePlan: true,
  };
}

/**
 * Computes the nutrition logging streak strictly by `04:00 Uhr` logical dates.
 * Keeps yesterday's streak alive while today has no entries yet.
 */
export function computeNutritionStreak(
  input: ComputeNutritionStreakInput,
): NutritionStreakResult {
  const { loggedLogicalDates, logicalToday } = input;
  if (!isValidIsoDate(logicalToday)) {
    throw new RangeError(`Invalid logicalToday: ${logicalToday}`);
  }

  const maxLookbackDays = Math.max(1, input.maxLookbackDays ?? 366);
  const minAllowed = addIsoDays(logicalToday, -(maxLookbackDays - 1));
  const filtered = collectValidDatesUpTo(loggedLogicalDates, logicalToday);

  const bounded = new Set<string>();
  for (const d of filtered) {
    if (d >= minAllowed) {
      bounded.add(d);
    }
  }

  const result = computeSimpleConsecutiveStreak(bounded, logicalToday);
  return {
    currentStreakDays: result.current,
    longestStreakDays: result.longest,
    todayLogged: result.todayHit,
  };
}

function formatDurationShortDe(durationSec: number): string {
  const safe = Math.max(0, Math.floor(durationSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')} Min.`;
}

/**
 * Concise German share-sheet text fallback when PNG snapshot sharing is unavailable.
 */
export function formatWorkoutShareText(input: WorkoutShareTextInput): string {
  const volumeLabel = String(Math.round(input.totalVolumeKg * 10) / 10).replace(
    '.',
    ',',
  );
  const lines = [
    `Fitpingi · ${input.title} (${input.logicalDate})`,
    `Dauer: ${formatDurationShortDe(input.durationSec)} · Übungen: ${input.exerciseCount}`,
    `Volumen: ${volumeLabel} kg · PRs: ${input.totalPrCount}`,
  ];
  if (input.trainingStreakDays > 0) {
    lines.push(
      `Trainings-Streak: ${input.trainingStreakDays} ${input.trainingStreakDays === 1 ? 'Tag' : 'Tage'}`,
    );
  }
  return lines.join('\n');
}
