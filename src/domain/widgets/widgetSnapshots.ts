import {
  DEFAULT_HUE_ANGLE,
  deriveAccentTokens,
} from '../../theme/hueEngine';
import {
  isMuscleGroup15,
  MUSCLE_LABELS_DE,
  type MuscleGroup15,
} from '../muscles';
import {
  formatWeekdayShortDe,
  type ResolvedScheduleDay,
} from '../planner/scheduler';

// ============================================================================
// Pure Widget & Live Activity Snapshot Builders (zero RN / Expo imports)
// ============================================================================

export type WidgetLoadMode =
  | 'external_weight'
  | 'weighted_bodyweight'
  | 'bodyweight'
  | 'assisted_bodyweight';

export type WidgetSideMode = 'bilateral' | 'unilateral_split';
export type WidgetSetSide = 'both' | 'left' | 'right';
export type WidgetTimerKind = 'none' | 'rest' | 'side_switch' | 'idle_autofinish';

export interface NutritionWidgetProps {
  logicalDate: string;
  isSignedIn: boolean;
  hasTargets: boolean;
  consumedKcal: number;
  targetKcal: number;
  remainingKcal: number;
  isOverTarget: boolean;
  calorieProgress: number;
  proteinConsumedG: number;
  proteinTargetG: number;
  proteinProgress: number;
  carbsConsumedG: number;
  carbsTargetG: number;
  carbsProgress: number;
  fatConsumedG: number;
  fatTargetG: number;
  fatProgress: number;
  accentLightHex: string;
  accentDarkHex: string;
  deepLinkUrl: string;
}

export type TrainingWidgetStatus =
  | 'workout_planned'
  | 'workout_in_progress'
  | 'workout_completed'
  | 'rest'
  | 'no_plan'
  | 'signed_out';

export interface TrainingWidgetProps {
  logicalDate: string;
  dateLabel: string;
  status: TrainingWidgetStatus;
  statusLabel: string;
  title: string;
  subtitle: string;
  plannedTimeLocal: string | null;
  targetMusclesLabel: string | null;
  ctaLabel: string;
  deepLinkUrl: string;
  accentLightHex: string;
  accentDarkHex: string;
}

export interface WorkoutLiveActivityProps {
  sessionId: string;
  workoutTitle: string;
  workoutStartedAtMs: number;
  exerciseName: string;
  setProgressLabel: string;
  sideStatusLabel: string;
  targetLabel: string;
  lastTimeLabel: string;
  exerciseImageUri: string | null;
  timerKind: WidgetTimerKind;
  timerLabel: string;
  timerStartedAtMs: number | null;
  timerEndsAtMs: number | null;
  completedSetsTotal: number;
  totalSetsTotal: number;
  accentLightHex: string;
  accentDarkHex: string;
}

export interface BuildNutritionWidgetInput {
  logicalDate: string;
  consumedKcal: number;
  consumedProteinG: number;
  consumedCarbsG: number;
  consumedFatG: number;
  targetKcal: number | null;
  targetProteinG: number | null;
  targetCarbsG: number | null;
  targetFatG: number | null;
  hueAngle?: number;
}

export interface BuildTrainingWidgetInput {
  logicalDate: string;
  todayDay: ResolvedScheduleDay | null;
  nextWorkout: ResolvedScheduleDay | null;
  activeSessionTitle: string | null;
  targetMuscles: readonly string[];
  hueAngle?: number;
}

export interface LiveWorkoutSetInput {
  id: string;
  setNumber: number;
  side: WidgetSetSide;
  weightKg: number | null;
  reps: number | null;
  isCompleted: boolean;
  completedAt?: number | null;
  prior?: { weightKg: number | null; reps: number | null } | null;
}

export interface LiveWorkoutExerciseInput {
  id: string;
  exerciseNameSnapshot: string;
  loadMode: WidgetLoadMode;
  sideMode: WidgetSideMode;
  sets: readonly LiveWorkoutSetInput[];
}

export interface BuildWorkoutLiveActivityInput {
  sessionId: string;
  workoutTitle: string;
  workoutStartedAtMs: number;
  exerciseImageUri?: string | null;
  timerKind: 'rest' | 'side_switch' | null;
  timerEndsAtMs: number | null;
  timerTotalSeconds: number | null;
  exercises: readonly LiveWorkoutExerciseInput[];
  nowMs: number;
  hueAngle?: number;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value >= 1 ? 1 : Math.round(value * 1000) / 1000;
}

function ratio(consumed: number, target: number | null): number {
  if (target === null || !Number.isFinite(target) || target <= 0) {
    return 0;
  }
  return clamp01(consumed / target);
}

function resolveAccentPair(hueAngle?: number): {
  accentLightHex: string;
  accentDarkHex: string;
} {
  const safeHue =
    typeof hueAngle === 'number' && Number.isFinite(hueAngle)
      ? hueAngle
      : DEFAULT_HUE_ANGLE;
  return {
    accentLightHex: deriveAccentTokens(safeHue, 'light').accentText,
    accentDarkHex: deriveAccentTokens(safeHue, 'dark').accentText,
  };
}

function formatShortDateDe(iso: string): string {
  if (iso.length !== 10) {
    return iso;
  }
  return `${formatWeekdayShortDe(iso)}, ${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
}

function formatWeightDe(kg: number): string {
  const rounded = Math.round(kg * 100) / 100;
  return String(rounded).replace('.', ',');
}

/**
 * Formats canonical 15-muscle identifiers into a compact German widget line
 * (up to 3 muscles + `+N` overflow).
 */
export function formatTargetMusclesSummary(
  muscles: readonly string[],
  maxVisible = 3,
): string | null {
  const unique: MuscleGroup15[] = [];
  const seen = new Set<string>();
  for (const m of muscles) {
    if (isMuscleGroup15(m) && !seen.has(m)) {
      seen.add(m);
      unique.push(m);
    }
  }
  if (unique.length === 0) {
    return null;
  }
  const labels = unique.slice(0, maxVisible).map((m) => MUSCLE_LABELS_DE[m]);
  const extra = unique.length - labels.length;
  return extra > 0 ? `${labels.join(' · ')} +${extra}` : labels.join(' · ');
}

export function createEmptyNutritionWidgetProps(
  hueAngle?: number,
): NutritionWidgetProps {
  const { accentLightHex, accentDarkHex } = resolveAccentPair(hueAngle);
  return {
    logicalDate: '',
    isSignedIn: false,
    hasTargets: false,
    consumedKcal: 0,
    targetKcal: 0,
    remainingKcal: 0,
    isOverTarget: false,
    calorieProgress: 0,
    proteinConsumedG: 0,
    proteinTargetG: 0,
    proteinProgress: 0,
    carbsConsumedG: 0,
    carbsTargetG: 0,
    carbsProgress: 0,
    fatConsumedG: 0,
    fatTargetG: 0,
    fatProgress: 0,
    accentLightHex,
    accentDarkHex,
    deepLinkUrl: 'fitpingi://(tabs)/nutrition',
  };
}

export function createEmptyTrainingWidgetProps(
  hueAngle?: number,
): TrainingWidgetProps {
  const { accentLightHex, accentDarkHex } = resolveAccentPair(hueAngle);
  return {
    logicalDate: '',
    dateLabel: 'Fitpingi',
    status: 'signed_out',
    statusLabel: 'Anmelden',
    title: 'Fitpingi öffnen',
    subtitle: 'Melde dich an, um deinen Trainingsplan zu sehen.',
    plannedTimeLocal: null,
    targetMusclesLabel: null,
    ctaLabel: 'Öffnen',
    deepLinkUrl: 'fitpingi://(tabs)',
    accentLightHex,
    accentDarkHex,
  };
}

/**
 * Pure builder for the iOS WidgetKit & Android Glance Nutrition Widget.
 * Anchored to the `04:00 Uhr` logical day.
 */
export function buildNutritionWidgetSnapshot(
  input: BuildNutritionWidgetInput,
): NutritionWidgetProps {
  const { accentLightHex, accentDarkHex } = resolveAccentPair(input.hueAngle);
  const consumedKcal = Math.max(0, Math.round(input.consumedKcal));
  const proteinConsumedG = Math.max(0, Math.round(input.consumedProteinG));
  const carbsConsumedG = Math.max(0, Math.round(input.consumedCarbsG));
  const fatConsumedG = Math.max(0, Math.round(input.consumedFatG));

  const targetKcal =
    input.targetKcal !== null && input.targetKcal > 0
      ? Math.round(input.targetKcal)
      : 0;
  const proteinTargetG =
    input.targetProteinG !== null && input.targetProteinG > 0
      ? Math.round(input.targetProteinG)
      : 0;
  const carbsTargetG =
    input.targetCarbsG !== null && input.targetCarbsG > 0
      ? Math.round(input.targetCarbsG)
      : 0;
  const fatTargetG =
    input.targetFatG !== null && input.targetFatG > 0
      ? Math.round(input.targetFatG)
      : 0;

  const hasTargets = targetKcal > 0;
  const deltaKcal = hasTargets ? targetKcal - consumedKcal : 0;
  const isOverTarget = hasTargets && deltaKcal < 0;

  return {
    logicalDate: input.logicalDate,
    isSignedIn: true,
    hasTargets,
    consumedKcal,
    targetKcal,
    remainingKcal: hasTargets ? Math.abs(deltaKcal) : 0,
    isOverTarget,
    calorieProgress: ratio(consumedKcal, hasTargets ? targetKcal : null),
    proteinConsumedG,
    proteinTargetG,
    proteinProgress: ratio(
      proteinConsumedG,
      proteinTargetG > 0 ? proteinTargetG : null,
    ),
    carbsConsumedG,
    carbsTargetG,
    carbsProgress: ratio(carbsConsumedG, carbsTargetG > 0 ? carbsTargetG : null),
    fatConsumedG,
    fatTargetG,
    fatProgress: ratio(fatConsumedG, fatTargetG > 0 ? fatTargetG : null),
    accentLightHex,
    accentDarkHex,
    deepLinkUrl: 'fitpingi://(tabs)/nutrition',
  };
}

/**
 * Pure builder for the iOS WidgetKit & Android Glance Training Widget.
 */
export function buildTrainingWidgetSnapshot(
  input: BuildTrainingWidgetInput,
): TrainingWidgetProps {
  const { accentLightHex, accentDarkHex } = resolveAccentPair(input.hueAngle);
  const dateLabel = formatShortDateDe(input.logicalDate);
  const musclesLabel = formatTargetMusclesSummary(input.targetMuscles);

  if (input.activeSessionTitle) {
    return {
      logicalDate: input.logicalDate,
      dateLabel,
      status: 'workout_in_progress',
      statusLabel: 'Training läuft',
      title: input.activeSessionTitle,
      subtitle: musclesLabel ?? 'Aktive Session fortsetzen',
      plannedTimeLocal: input.todayDay?.plannedTimeLocal ?? null,
      targetMusclesLabel: musclesLabel,
      ctaLabel: 'Fortsetzen',
      deepLinkUrl: 'fitpingi://workout/active',
      accentLightHex,
      accentDarkHex,
    };
  }

  const day = input.todayDay;
  if (!day || day.status === 'unscheduled') {
    return {
      logicalDate: input.logicalDate,
      dateLabel,
      status: 'no_plan',
      statusLabel: 'Kein Plan',
      title: 'Trainingsplan anlegen',
      subtitle: 'Erstelle deinen Zyklus oder starte ein freies Training.',
      plannedTimeLocal: null,
      targetMusclesLabel: null,
      ctaLabel: 'Plan öffnen',
      deepLinkUrl: 'fitpingi://(tabs)',
      accentLightHex,
      accentDarkHex,
    };
  }

  if (day.status === 'workout_planned') {
    const timeSuffix = day.plannedTimeLocal
      ? `${day.plannedTimeLocal} Uhr`
      : 'Heute geplant';
    return {
      logicalDate: input.logicalDate,
      dateLabel,
      status: 'workout_planned',
      statusLabel: timeSuffix,
      title: day.templateName ?? 'Training',
      subtitle: musclesLabel ?? 'Bereit zum Start',
      plannedTimeLocal: day.plannedTimeLocal,
      targetMusclesLabel: musclesLabel,
      ctaLabel: 'Starten',
      deepLinkUrl: 'fitpingi://(tabs)',
      accentLightHex,
      accentDarkHex,
    };
  }

  if (day.status === 'workout_completed') {
    return {
      logicalDate: input.logicalDate,
      dateLabel,
      status: 'workout_completed',
      statusLabel: 'Erledigt',
      title: day.templateName ?? 'Training abgeschlossen',
      subtitle: 'Stark durchgezogen.',
      plannedTimeLocal: day.plannedTimeLocal,
      targetMusclesLabel: musclesLabel,
      ctaLabel: 'Ansehen',
      deepLinkUrl: 'fitpingi://(tabs)',
      accentLightHex,
      accentDarkHex,
    };
  }

  // Rest day / manual_rest / auto_shifted / skipped / missed
  const nextLabel = input.nextWorkout
    ? `Nächstes: ${formatShortDateDe(input.nextWorkout.date)} · ${input.nextWorkout.templateName ?? 'Training'}`
    : 'Erholungstag im Zyklus';

  return {
    logicalDate: input.logicalDate,
    dateLabel,
    status: 'rest',
    statusLabel: 'Rest Day',
    title: 'Heute ist Rest Day',
    subtitle: nextLabel,
    plannedTimeLocal: null,
    targetMusclesLabel: null,
    ctaLabel: 'Plan öffnen',
    deepLinkUrl: 'fitpingi://(tabs)',
    accentLightHex,
    accentDarkHex,
  };
}

function formatLoadTarget(
  loadMode: WidgetLoadMode,
  weightKg: number | null,
  reps: number | null,
): string {
  const repsPart = reps !== null && reps > 0 ? `${reps} Wdh` : '— Wdh';
  if (loadMode === 'bodyweight') {
    return `BW × ${repsPart}`;
  }
  if (weightKg === null) {
    return repsPart;
  }
  const w = formatWeightDe(weightKg);
  if (loadMode === 'weighted_bodyweight') {
    return `+${w} kg × ${repsPart}`;
  }
  if (loadMode === 'assisted_bodyweight') {
    return `-${w} kg × ${repsPart}`;
  }
  return `${w} kg × ${repsPart}`;
}

interface SetBlockGroup {
  setNumber: number;
  rows: LiveWorkoutSetInput[];
  isComplete: boolean;
  sideStatusLabel: string;
  targetLabel: string;
  lastTimeLabel: string;
}

function formatLastTimeTarget(
  loadMode: WidgetLoadMode,
  prior: { weightKg: number | null; reps: number | null } | null | undefined,
): string {
  if (!prior || (prior.weightKg === null && prior.reps === null)) {
    return 'Letztes Mal: —';
  }
  return `Letztes Mal: ${formatLoadTarget(loadMode, prior.weightKg, prior.reps)}`;
}

function groupExerciseBlocks(ex: LiveWorkoutExerciseInput): SetBlockGroup[] {
  const byNum = new Map<number, LiveWorkoutSetInput[]>();
  for (const s of ex.sets) {
    const arr = byNum.get(s.setNumber) ?? [];
    arr.push(s);
    byNum.set(s.setNumber, arr);
  }
  const sortedNumbers = Array.from(byNum.keys()).sort((a, b) => a - b);

  return sortedNumbers.map((setNumber) => {
    const rows = byNum.get(setNumber) ?? [];
    if (ex.sideMode === 'unilateral_split') {
      const left = rows.find((r) => r.side === 'left') ?? null;
      const right = rows.find((r) => r.side === 'right') ?? null;
      const leftDone = Boolean(left?.isCompleted);
      const rightDone = Boolean(right?.isCompleted);
      const isComplete = leftDone && rightDone;

      let sideStatusLabel: string;
      if (leftDone && rightDone) {
        sideStatusLabel = 'L | R ✓';
      } else if (leftDone && !rightDone) {
        sideStatusLabel = 'L ✓ · R offen';
      } else if (!leftDone && rightDone) {
        sideStatusLabel = 'R ✓ · L offen';
      } else {
        sideStatusLabel = 'L | R offen';
      }

      const activeRow = !leftDone ? (left ?? right) : (right ?? left);
      return {
        setNumber,
        rows,
        isComplete,
        sideStatusLabel,
        targetLabel: formatLoadTarget(
          ex.loadMode,
          activeRow?.weightKg ?? null,
          activeRow?.reps ?? null,
        ),
        lastTimeLabel: formatLastTimeTarget(ex.loadMode, activeRow?.prior),
      };
    }

    const row = rows.find((r) => r.side === 'both') ?? rows[0] ?? null;
    return {
      setNumber,
      rows,
      isComplete: Boolean(row?.isCompleted),
      sideStatusLabel: 'Beidseitig',
      targetLabel: formatLoadTarget(
        ex.loadMode,
        row?.weightKg ?? null,
        row?.reps ?? null,
      ),
      lastTimeLabel: formatLastTimeTarget(ex.loadMode, row?.prior),
    };
  });
}

/**
 * Counts incomplete set blocks across all exercises in an active session.
 * Unilateral L|R blocks count as 1 set and are only complete when both sides are done.
 */
export function countRemainingWorkoutSets(
  exercises: readonly LiveWorkoutExerciseInput[],
): number {
  let remaining = 0;
  for (const ex of exercises) {
    for (const block of groupExerciseBlocks(ex)) {
      if (!block.isComplete) {
        remaining += 1;
      }
    }
  }
  return remaining;
}

/**
 * Resolves the currently focused exercise (first exercise with an incomplete set,
 * falling back to the last exercise) so callers can fetch its preview image.
 */
export function resolveFocusedLiveExercise<
  T extends LiveWorkoutExerciseInput,
>(exercises: readonly T[]): T | null {
  let last: T | null = null;
  for (const ex of exercises) {
    const blocks = groupExerciseBlocks(ex);
    if (blocks.some((b) => !b.isComplete)) {
      return ex;
    }
    last = ex;
  }
  return last;
}

/**
 * Pure builder for the iOS Live Activity (Dynamic Island + Lock Screen) and
 * Android Ongoing Workout Notification.
 */
export function buildWorkoutLiveActivitySnapshot(
  input: BuildWorkoutLiveActivityInput,
): WorkoutLiveActivityProps {
  const { accentLightHex, accentDarkHex } = resolveAccentPair(input.hueAngle);

  let completedSetsTotal = 0;
  let totalSetsTotal = 0;

  let focusedExercise: LiveWorkoutExerciseInput | null = null;
  let focusedBlockIndex = 0;
  let focusedExerciseTotalBlocks = 0;
  let focusedBlock: SetBlockGroup | null = null;

  let lastExercise: LiveWorkoutExerciseInput | null = null;
  let lastBlock: SetBlockGroup | null = null;
  let lastExerciseTotalBlocks = 0;

  for (const ex of input.exercises) {
    const blocks = groupExerciseBlocks(ex);
    totalSetsTotal += blocks.length;
    for (let idx = 0; idx < blocks.length; idx += 1) {
      const b = blocks[idx];
      if (b.isComplete) {
        completedSetsTotal += 1;
      } else if (focusedExercise === null) {
        focusedExercise = ex;
        focusedBlockIndex = idx + 1;
        focusedExerciseTotalBlocks = blocks.length;
        focusedBlock = b;
      }
      lastExercise = ex;
      lastBlock = b;
      lastExerciseTotalBlocks = blocks.length;
    }
  }

  const chosenExercise = focusedExercise ?? lastExercise;
  const chosenBlock = focusedBlock ?? lastBlock;
  const chosenSetIdx = focusedExercise
    ? focusedBlockIndex
    : lastExerciseTotalBlocks;
  const chosenTotalBlocks = focusedExercise
    ? focusedExerciseTotalBlocks
    : lastExerciseTotalBlocks;

  const hasActiveTimer =
    input.timerEndsAtMs !== null &&
    input.timerEndsAtMs > input.nowMs + 1000 &&
    (input.timerKind === 'rest' || input.timerKind === 'side_switch');

  const IDLE_WARNING_MS = 30 * 60 * 1000;
  const IDLE_AUTO_FINISH_MS = 2 * 60 * 60 * 1000;
  let lastTrackedAtMs: number | null = null;
  for (const ex of input.exercises) {
    for (const s of ex.sets) {
      if (
        s.isCompleted &&
        typeof s.completedAt === 'number' &&
        Number.isFinite(s.completedAt)
      ) {
        if (lastTrackedAtMs === null || s.completedAt > lastTrackedAtMs) {
          lastTrackedAtMs = s.completedAt;
        }
      }
    }
  }
  const idleAnchorMs = Math.max(input.workoutStartedAtMs, lastTrackedAtMs ?? 0);
  const idleMs = Math.max(0, input.nowMs - idleAnchorMs);
  const hasIdleCountdown =
    !hasActiveTimer && idleMs >= IDLE_WARNING_MS && idleMs < IDLE_AUTO_FINISH_MS;

  const timerKind: WidgetTimerKind = hasActiveTimer
    ? input.timerKind === 'side_switch'
      ? 'side_switch'
      : 'rest'
    : hasIdleCountdown
      ? 'idle_autofinish'
      : 'none';

  const timerLabel =
    timerKind === 'side_switch'
      ? 'Seitenwechsel'
      : timerKind === 'rest'
        ? 'Satzpause'
        : timerKind === 'idle_autofinish'
          ? 'Auto-Ende'
          : 'Aktiv';

  const totalSec =
    input.timerTotalSeconds !== null && input.timerTotalSeconds > 0
      ? input.timerTotalSeconds
      : 60;
  const timerStartedAtMs =
    hasActiveTimer && input.timerEndsAtMs !== null
      ? Math.min(input.nowMs, input.timerEndsAtMs - totalSec * 1000)
      : hasIdleCountdown
        ? idleAnchorMs + IDLE_WARNING_MS
        : null;
  const timerEndsAtMs = hasActiveTimer
    ? input.timerEndsAtMs
    : hasIdleCountdown
      ? idleAnchorMs + IDLE_AUTO_FINISH_MS
      : null;

  return {
    sessionId: input.sessionId,
    workoutTitle: input.workoutTitle || 'Training',
    workoutStartedAtMs: input.workoutStartedAtMs,
    exerciseName:
      chosenExercise?.exerciseNameSnapshot ?? input.workoutTitle ?? 'Training',
    setProgressLabel:
      chosenTotalBlocks > 0
        ? `Satz ${chosenSetIdx}/${chosenTotalBlocks}`
        : 'Bereit',
    sideStatusLabel: chosenBlock?.sideStatusLabel ?? 'Beidseitig',
    targetLabel: chosenBlock?.targetLabel ?? 'Übung hinzufügen',
    lastTimeLabel: chosenBlock?.lastTimeLabel ?? 'Letztes Mal: —',
    exerciseImageUri: input.exerciseImageUri ?? null,
    timerKind,
    timerLabel,
    timerStartedAtMs,
    timerEndsAtMs,
    completedSetsTotal,
    totalSetsTotal,
    accentLightHex,
    accentDarkHex,
  };
}

/**
 * Generates concise German fallback `title` & `text` for the Android Ongoing
 * Workout Notification (accessibility & non-custom shade fallback).
 */
export function buildAndroidOngoingNotificationCopy(
  props: WorkoutLiveActivityProps,
  nowMs: number,
): { title: string; text: string } {
  const title = `${props.exerciseName} · ${props.setProgressLabel}`;
  const parts: string[] = [];

  const elapsedSec = Math.max(
    0,
    Math.floor((nowMs - props.workoutStartedAtMs) / 1000),
  );
  const elMins = Math.floor(elapsedSec / 60);
  const elSecs = elapsedSec % 60;
  parts.push(`Gesamt ${elMins}:${String(elSecs).padStart(2, '0')}`);

  if (
    props.timerKind !== 'none' &&
    props.timerEndsAtMs !== null &&
    props.timerEndsAtMs > nowMs
  ) {
    const remainingSec = Math.max(
      1,
      Math.ceil((props.timerEndsAtMs - nowMs) / 1000),
    );
    const mins = Math.floor(remainingSec / 60);
    const secs = remainingSec % 60;
    parts.push(
      `${props.timerLabel} ${mins}:${String(secs).padStart(2, '0')}`,
    );
  }
  if (props.sideStatusLabel !== 'Beidseitig') {
    parts.push(props.sideStatusLabel);
  }
  parts.push(
    props.lastTimeLabel !== 'Letztes Mal: —'
      ? props.lastTimeLabel
      : props.targetLabel,
  );

  return {
    title,
    text: parts.join(' · '),
  };
}
