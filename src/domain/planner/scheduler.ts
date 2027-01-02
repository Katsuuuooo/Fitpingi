import { isValidIsoDate } from '../date/logicalDate';

// ============================================================================
// Pure Dynamic Training Planner Scheduler (zero RN / Expo / Drizzle imports)
// ============================================================================

export type PlanSlotType = 'workout' | 'rest';

export type PlanOverrideType =
  | 'auto_shift'
  | 'manual_shift'
  | 'missed'
  | 'skipped'
  | 'swap'
  | 'pull_forward';

export type WorkoutSessionStatus = 'in_progress' | 'completed' | 'discarded';

export interface PlanSlotInput {
  id: string;
  planRevisionId: string;
  slotIndex: number;
  slotType: PlanSlotType;
  templateId: string | null;
}

export interface PlanRevisionInput {
  id: string;
  trainingPlanId: string;
  revisionNumber: number;
  effectiveFromDate: string;
  cycleStartDate: string;
  plannedTimeLocal: string | null;
  cycleLengthDays: number;
  slots: PlanSlotInput[];
  deletedAt?: number | null;
}

export interface PlanOverrideInput {
  id: string;
  trainingPlanId: string;
  revisionId: string;
  logicalDate: string;
  overrideType: PlanOverrideType;
  originDate: string | null;
  shiftDays: number | null;
  swappedWithDate: string | null;
  targetSlotIndex: number | null;
  targetTemplateId: string | null;
  shiftBatchId: string | null;
  revertedAt: number | null;
  createdAt: number;
  deletedAt?: number | null;
}

export interface PlanSessionInput {
  id: string;
  templateId: string | null;
  planRevisionId: string | null;
  planSlotIndex: number | null;
  status: WorkoutSessionStatus;
  startedAt: number;
  logicalDate: string;
  deletedAt?: number | null;
}

export interface PlannerContext {
  trainingPlanId: string;
  revisions: PlanRevisionInput[];
  overrides: PlanOverrideInput[];
  sessions: PlanSessionInput[];
  templateNames?: Readonly<Record<string, string>>;
}

export type ScheduledDayStatus =
  | 'unscheduled'
  | 'workout_planned'
  | 'workout_in_progress'
  | 'workout_completed'
  | 'rest_planned'
  | 'rest_fulfilled'
  | 'manual_rest'
  | 'auto_shifted'
  | 'missed'
  | 'skipped';

export interface ResolvedScheduleDay {
  date: string;
  status: ScheduledDayStatus;
  revisionId: string | null;
  revisionNumber: number | null;
  plannedTimeLocal: string | null;
  slotIndex: number | null;
  slotType: PlanSlotType | null;
  templateId: string | null;
  templateName: string | null;
  sourceRevisionId: string | null;
  matchedSessionId: string | null;
  appliedOverrideType: PlanOverrideType | null;
  swappedWithDate: string | null;
  shiftBatchId: string | null;
}

export interface PendingAutoShift {
  trainingPlanId: string;
  revisionId: string;
  originDate: string;
  logicalDate: string;
  shiftDays: number;
}

export interface UndoAutoShiftPlan {
  shiftBatchId: string;
  trainingPlanId: string;
  revisionId: string;
  originDate: string;
  logicalDate: string;
  shiftDays: number;
  overrideIdsToRevert: string[];
  missedDatesToMark: string[];
}

export interface ActiveAutoShiftBanner {
  shiftBatchId: string;
  revisionId: string;
  originDate: string;
  logicalDate: string;
  shiftDays: number;
}

const PLANNED_TIME_LOCAL_REGEX = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const WEEKDAYS_SHORT_DE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'] as const;
const MS_PER_DAY = 86_400_000;
const MAX_AUTO_SHIFT_SCAN_DAYS = 366;

// ============================================================================
// DST-immune Calendar & Time Helpers (Gregorian UTC math, years 1..9999)
// ============================================================================

function isoToUtcDayNumber(iso: string): number {
  if (!isValidIsoDate(iso)) {
    throw new RangeError(`Invalid ISO date: ${iso}`);
  }
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (year < 100) {
    dt.setUTCFullYear(year, month - 1, day);
  }
  return Math.round(dt.getTime() / MS_PER_DAY);
}

/**
 * Signed integer difference in calendar days (`toIso - fromIso`), DST-immune.
 */
export function diffIsoDays(fromIso: string, toIso: string): number {
  return isoToUtcDayNumber(toIso) - isoToUtcDayNumber(fromIso);
}

/**
 * Shifts a strict `YYYY-MM-DD` date by an integer number of days using UTC
 * calendar math so DST transitions never shift the result.
 */
export function addIsoDays(iso: string, deltaDays: number): string {
  if (!Number.isInteger(deltaDays)) {
    throw new RangeError(`deltaDays must be an integer, got: ${deltaDays}`);
  }
  const dayNum = isoToUtcDayNumber(iso) + deltaDays;
  const dt = new Date(dayNum * MS_PER_DAY);
  const year = dt.getUTCFullYear();
  const month = dt.getUTCMonth() + 1;
  const day = dt.getUTCDate();
  if (year < 1 || year > 9999) {
    throw new RangeError(`Resulting date out of range: ${year}-${month}-${day}`);
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Validates strict 24-hour local time `HH:MM` (`00:00`..`23:59`).
 */
export function isValidPlannedTimeLocal(value: string): boolean {
  if (typeof value !== 'string') {
    return false;
  }
  return PLANNED_TIME_LOCAL_REGEX.test(value);
}

/**
 * Returns German 2-letter weekday abbreviation (`Mo`..`So`) for `YYYY-MM-DD`.
 */
export function formatWeekdayShortDe(iso: string): string {
  if (!isValidIsoDate(iso)) {
    throw new RangeError(`Invalid ISO date: ${iso}`);
  }
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (year < 100) {
    dt.setUTCFullYear(year, month - 1, day);
  }
  return WEEKDAYS_SHORT_DE[dt.getUTCDay()];
}

// ============================================================================
// Internal Override & Slot Helpers
// ============================================================================

function getActiveOverrides(overrides: readonly PlanOverrideInput[]): PlanOverrideInput[] {
  return overrides.filter((o) => o.deletedAt == null && o.revertedAt == null);
}

function compareOverrideOrderAsc(a: PlanOverrideInput, b: PlanOverrideInput): number {
  const originA = a.originDate ?? a.logicalDate;
  const originB = b.originDate ?? b.logicalDate;
  if (originA !== originB) {
    return originA < originB ? -1 : 1;
  }
  if (a.createdAt !== b.createdAt) {
    return a.createdAt - b.createdAt;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function isNewerOverride(candidate: PlanOverrideInput, other: PlanOverrideInput): boolean {
  if (candidate.createdAt !== other.createdAt) {
    return candidate.createdAt > other.createdAt;
  }
  return candidate.id > other.id;
}

function pickLatestOverride(list: readonly PlanOverrideInput[]): PlanOverrideInput | null {
  let latest: PlanOverrideInput | null = null;
  for (const ov of list) {
    if (!latest || isNewerOverride(ov, latest)) {
      latest = ov;
    }
  }
  return latest;
}

/**
 * Selects the revision effective on `date`: max `effectiveFromDate <= date`,
 * tie-breaking by highest `revisionNumber`.
 */
export function getRevisionForDate(
  revisions: readonly PlanRevisionInput[],
  date: string,
): PlanRevisionInput | null {
  if (!isValidIsoDate(date)) {
    throw new RangeError(`Invalid ISO date: ${date}`);
  }
  let best: PlanRevisionInput | null = null;
  for (const rev of revisions) {
    if (rev.deletedAt != null || rev.effectiveFromDate > date) {
      continue;
    }
    if (
      !best ||
      rev.effectiveFromDate > best.effectiveFromDate ||
      (rev.effectiveFromDate === best.effectiveFromDate &&
        rev.revisionNumber > best.revisionNumber)
    ) {
      best = rev;
    }
  }
  return best;
}

type BaseSlotResolution =
  | {
      kind: 'slot';
      revisionId: string;
      revisionNumber: number;
      plannedTimeLocal: string | null;
      slotIndex: number;
      slotType: PlanSlotType;
      templateId: string | null;
    }
  | {
      kind: 'gap';
      revisionId: string;
      revisionNumber: number;
      plannedTimeLocal: string | null;
      gapKind: 'auto_shifted' | 'manual_rest';
      override: PlanOverrideInput;
    };

/**
 * Computes the base cycle slot (or shift gap) for `date` under `rev` after
 * applying active `auto_shift`, `manual_shift`, and `pull_forward` overrides.
 * Returns `null` when `date < rev.cycleStartDate` or the cycle has no slots.
 */
export function resolveBaseSlotForDate(
  date: string,
  rev: PlanRevisionInput,
  activeOverrides: readonly PlanOverrideInput[],
): BaseSlotResolution | null {
  if (!isValidIsoDate(date)) {
    throw new RangeError(`Invalid ISO date: ${date}`);
  }
  if (rev.cycleLengthDays < 1 || rev.slots.length === 0 || date < rev.cycleStartDate) {
    return null;
  }

  const shiftOverrides = activeOverrides
    .filter(
      (o) =>
        o.revisionId === rev.id &&
        o.deletedAt == null &&
        o.revertedAt == null &&
        (o.overrideType === 'auto_shift' ||
          o.overrideType === 'manual_shift' ||
          o.overrideType === 'pull_forward'),
    )
    .sort(compareOverrideOrderAsc);

  let cumulativeShift = 0;

  for (const ov of shiftOverrides) {
    const origin = ov.originDate ?? ov.logicalDate;
    const days = ov.shiftDays ?? 0;
    if (days === 0 || !isValidIsoDate(origin)) {
      continue;
    }

    if (days > 0) {
      if (ov.overrideType === 'pull_forward') {
        // Pure cycle rotation (+days): shift existing days forward in calendar
        // and fill the freed slot(s) from the preceding cycle slot (no gap).
        if (date >= origin) {
          cumulativeShift += days;
        }
      } else {
        const gapEnd = addIsoDays(origin, days);
        if (date >= origin && date < gapEnd) {
          return {
            kind: 'gap',
            revisionId: rev.id,
            revisionNumber: rev.revisionNumber,
            plannedTimeLocal: rev.plannedTimeLocal,
            gapKind: ov.overrideType === 'auto_shift' ? 'auto_shifted' : 'manual_rest',
            override: ov,
          };
        }
        if (date >= gapEnd) {
          cumulativeShift += days;
        }
      }
    } else {
      // Negative shift (`pull_forward`): shift cycle forward from `origin`.
      if (date >= origin) {
        cumulativeShift += days;
      }
    }
  }

  const raw = diffIsoDays(rev.cycleStartDate, date) - cumulativeShift;
  const len = rev.cycleLengthDays;
  const slotIndex = ((raw % len) + len) % len;
  const slot = rev.slots.find((s) => s.slotIndex === slotIndex) ?? null;
  if (!slot) {
    return null;
  }

  return {
    kind: 'slot',
    revisionId: rev.id,
    revisionNumber: rev.revisionNumber,
    plannedTimeLocal: rev.plannedTimeLocal,
    slotIndex: slot.slotIndex,
    slotType: slot.slotType,
    templateId: slot.slotType === 'workout' ? slot.templateId : null,
  };
}

function emptyDay(
  date: string,
  rev: PlanRevisionInput | null = null,
): ResolvedScheduleDay {
  return {
    date,
    status: 'unscheduled',
    revisionId: rev?.id ?? null,
    revisionNumber: rev?.revisionNumber ?? null,
    plannedTimeLocal: rev?.plannedTimeLocal ?? null,
    slotIndex: null,
    slotType: null,
    templateId: null,
    templateName: null,
    sourceRevisionId: null,
    matchedSessionId: null,
    appliedOverrideType: null,
    swappedWithDate: null,
    shiftBatchId: null,
  };
}

function findMatchingSession(
  date: string,
  sourceRevisionId: string | null,
  slotIndex: number | null,
  templateId: string | null,
  sessions: readonly PlanSessionInput[],
): PlanSessionInput | null {
  let inProgressMatch: PlanSessionInput | null = null;
  let completedMatch: PlanSessionInput | null = null;

  for (const s of sessions) {
    if (s.deletedAt != null || s.logicalDate !== date) {
      continue;
    }
    if (s.status !== 'completed' && s.status !== 'in_progress') {
      continue;
    }
    // Free workouts and detached "Training nach Plan" sessions
    // (`planRevisionId === null && planSlotIndex === null`) never affect the cycle.
    if (s.planRevisionId === null && s.planSlotIndex === null) {
      continue;
    }
    const matchesByPlanLink =
      sourceRevisionId !== null &&
      slotIndex !== null &&
      s.planRevisionId === sourceRevisionId &&
      s.planSlotIndex === slotIndex;
    const matchesByTemplate =
      templateId !== null && s.templateId !== null && s.templateId === templateId;

    if (!matchesByPlanLink && !matchesByTemplate) {
      continue;
    }
    if (s.status === 'completed') {
      if (!completedMatch || s.startedAt >= completedMatch.startedAt) {
        completedMatch = s;
      }
    } else if (!inProgressMatch || s.startedAt >= inProgressMatch.startedAt) {
      inProgressMatch = s;
    }
  }

  return completedMatch ?? inProgressMatch;
}

function resolveTemplateName(
  templateId: string | null,
  templateNames?: Readonly<Record<string, string>>,
): string | null {
  if (!templateId) {
    return null;
  }
  return templateNames?.[templateId] ?? null;
}

// ============================================================================
// Public Schedule Resolution API
// ============================================================================

/**
 * Resolves the effective schedule state of a single logical calendar date.
 * Precedence:
 * 1. Active revision (`effectiveFromDate <= date`, tie-break max `revisionNumber`)
 * 2. Active swap, point (`missed`/`skipped`), and shift gap overrides ordered
 *    so a newer explicit user decision (e.g. swapping onto a manual rest day,
 *    or marking a swapped workout as skipped/missed) always wins.
 * 3. Planned rest (`rest_fulfilled` if in the past, else `rest_planned`)
 * 4. Planned workout matched against non-deleted `completed`/`in_progress`
 *    sessions on `date` (free workouts leave the plan untouched).
 */
function compareSwapChronologicalAsc(
  a: PlanOverrideInput,
  b: PlanOverrideInput,
): number {
  if (a.createdAt !== b.createdAt) {
    return a.createdAt - b.createdAt;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Resolves the effective pure-permutation swap source for `date` by replaying
 * all active partner-date swaps in chronological order so chained swaps never
 * lose or duplicate days (e.g. A↔B then B↔C yields B, C, A).
 */
function resolveEffectiveSwapForDate(
  date: string,
  activeOverrides: readonly PlanOverrideInput[],
): { sourceDate: string; latestSwap: PlanOverrideInput } | null {
  const swaps = activeOverrides
    .filter((o) => o.overrideType === 'swap' && o.swappedWithDate !== null)
    .sort(compareSwapChronologicalAsc);

  if (swaps.length === 0) {
    return null;
  }

  const sourceByDate = new Map<string, string>();
  let latestSwapForDate: PlanOverrideInput | null = null;

  for (const ov of swaps) {
    const d1 = ov.logicalDate;
    const d2 = ov.swappedWithDate!;
    if (d1 === d2) continue;
    const s1 = sourceByDate.get(d1) ?? d1;
    const s2 = sourceByDate.get(d2) ?? d2;
    sourceByDate.set(d1, s2);
    sourceByDate.set(d2, s1);
    if (d1 === date || d2 === date) {
      latestSwapForDate = ov;
    }
  }

  const sourceDate = sourceByDate.get(date);
  if (!latestSwapForDate || !sourceDate || sourceDate === date) {
    return null;
  }
  return { sourceDate, latestSwap: latestSwapForDate };
}

export function resolveScheduledDay(
  date: string,
  context: PlannerContext,
  logicalToday: string,
): ResolvedScheduleDay {
  const rev = getRevisionForDate(context.revisions, date);
  if (!rev) {
    return emptyDay(date, null);
  }

  const activeOverrides = getActiveOverrides(context.overrides);
  const base = resolveBaseSlotForDate(date, rev, activeOverrides);
  if (!base) {
    return emptyDay(date, rev);
  }

  const pairedSwap = resolveEffectiveSwapForDate(date, activeOverrides);
  const singleSwapCandidates = activeOverrides.filter(
    (o) =>
      o.overrideType === 'swap' &&
      o.swappedWithDate === null &&
      o.logicalDate === date,
  );
  const latestSingleSwap = pickLatestOverride(singleSwapCandidates);
  const latestSwap =
    pairedSwap &&
    (!latestSingleSwap || isNewerOverride(pairedSwap.latestSwap, latestSingleSwap))
      ? pairedSwap.latestSwap
      : latestSingleSwap;
  const swapSourceDate =
    latestSwap !== null && pairedSwap && latestSwap.id === pairedSwap.latestSwap.id
      ? pairedSwap.sourceDate
      : null;

  const pointCandidates = activeOverrides.filter(
    (o) =>
      (o.overrideType === 'missed' || o.overrideType === 'skipped') &&
      o.logicalDate === date,
  );
  const latestPoint = pickLatestOverride(pointCandidates);

  // If a point override exists and is newer than (or concurrent with) any swap, it wins.
  if (latestPoint && (!latestSwap || !isNewerOverride(latestSwap, latestPoint))) {
    const slotType: PlanSlotType | null = base.kind === 'slot' ? base.slotType : null;
    const slotIndex = base.kind === 'slot' ? base.slotIndex : null;
    const templateId = base.kind === 'slot' ? base.templateId : null;
    return {
      date,
      status: latestPoint.overrideType === 'missed' ? 'missed' : 'skipped',
      revisionId: rev.id,
      revisionNumber: rev.revisionNumber,
      plannedTimeLocal: rev.plannedTimeLocal,
      slotIndex,
      slotType,
      templateId,
      templateName: resolveTemplateName(templateId, context.templateNames),
      sourceRevisionId: rev.id,
      matchedSessionId: null,
      appliedOverrideType: latestPoint.overrideType,
      swappedWithDate: null,
      shiftBatchId: latestPoint.shiftBatchId,
    };
  }

  // Determine whether a swap applies (overrides an older gap such as manual_rest -> swap today).
  const swapBeatsGap =
    latestSwap !== null &&
    (base.kind !== 'gap' || isNewerOverride(latestSwap, base.override));

  if (swapBeatsGap && latestSwap) {
    let effectiveSlotType: PlanSlotType = 'rest';
    let effectiveTemplateId: string | null = null;
    let effectiveSlotIndex: number | null = latestSwap.targetSlotIndex;
    let sourceRevisionId: string | null = latestSwap.revisionId;
    let otherDate: string | null = null;

    if (swapSourceDate !== null) {
      otherDate = swapSourceDate;
      const otherRev = getRevisionForDate(context.revisions, otherDate);
      const otherBase = otherRev
        ? resolveBaseSlotForDate(otherDate, otherRev, activeOverrides)
        : null;
      if (otherBase && otherBase.kind === 'slot') {
        effectiveSlotType = otherBase.slotType;
        effectiveTemplateId = otherBase.templateId;
        effectiveSlotIndex = otherBase.slotIndex;
        sourceRevisionId = otherBase.revisionId;
      } else if (otherBase && otherBase.kind === 'gap') {
        // Swapping with a rest gap moves that rest day onto `date`.
        return {
          date,
          status:
            otherBase.gapKind === 'auto_shifted'
              ? 'auto_shifted'
              : date < logicalToday
                ? 'rest_fulfilled'
                : 'manual_rest',
          revisionId: rev.id,
          revisionNumber: rev.revisionNumber,
          plannedTimeLocal: rev.plannedTimeLocal,
          slotIndex: null,
          slotType: 'rest',
          templateId: null,
          templateName: null,
          sourceRevisionId: otherBase.revisionId,
          matchedSessionId: null,
          appliedOverrideType: 'swap',
          swappedWithDate: otherDate,
          shiftBatchId: otherBase.override.shiftBatchId,
        };
      } else {
        effectiveSlotType = 'rest';
        effectiveTemplateId = null;
        effectiveSlotIndex = null;
        sourceRevisionId = otherRev?.id ?? rev.id;
      }
    } else if (latestSwap.targetTemplateId !== null) {
      // Single-day template override without partner date.
      effectiveSlotType = 'workout';
      effectiveTemplateId = latestSwap.targetTemplateId;
      effectiveSlotIndex = latestSwap.targetSlotIndex;
      sourceRevisionId = latestSwap.revisionId;
    }

    if (effectiveSlotType === 'rest' || !effectiveTemplateId) {
      return {
        date,
        status: date < logicalToday ? 'rest_fulfilled' : 'rest_planned',
        revisionId: rev.id,
        revisionNumber: rev.revisionNumber,
        plannedTimeLocal: rev.plannedTimeLocal,
        slotIndex: effectiveSlotIndex,
        slotType: 'rest',
        templateId: null,
        templateName: null,
        sourceRevisionId,
        matchedSessionId: null,
        appliedOverrideType: 'swap',
        swappedWithDate: otherDate,
        shiftBatchId: null,
      };
    }

    const matched = findMatchingSession(
      date,
      sourceRevisionId,
      effectiveSlotIndex,
      effectiveTemplateId,
      context.sessions,
    );
    const status: ScheduledDayStatus = matched
      ? matched.status === 'completed'
        ? 'workout_completed'
        : 'workout_in_progress'
      : 'workout_planned';

    return {
      date,
      status,
      revisionId: rev.id,
      revisionNumber: rev.revisionNumber,
      plannedTimeLocal: rev.plannedTimeLocal,
      slotIndex: effectiveSlotIndex,
      slotType: 'workout',
      templateId: effectiveTemplateId,
      templateName: resolveTemplateName(effectiveTemplateId, context.templateNames),
      sourceRevisionId,
      matchedSessionId: matched?.id ?? null,
      appliedOverrideType: 'swap',
      swappedWithDate: otherDate,
      shiftBatchId: null,
    };
  }

  // Shift gap (`auto_shifted` or `manual_rest`).
  if (base.kind === 'gap') {
    return {
      date,
      status: base.gapKind,
      revisionId: rev.id,
      revisionNumber: rev.revisionNumber,
      plannedTimeLocal: rev.plannedTimeLocal,
      slotIndex: null,
      slotType: 'rest',
      templateId: null,
      templateName: null,
      sourceRevisionId: rev.id,
      matchedSessionId: null,
      appliedOverrideType: base.override.overrideType,
      swappedWithDate: null,
      shiftBatchId: base.override.shiftBatchId,
    };
  }

  // Standard planned rest slot.
  if (base.slotType === 'rest') {
    return {
      date,
      status: date < logicalToday ? 'rest_fulfilled' : 'rest_planned',
      revisionId: rev.id,
      revisionNumber: rev.revisionNumber,
      plannedTimeLocal: rev.plannedTimeLocal,
      slotIndex: base.slotIndex,
      slotType: 'rest',
      templateId: null,
      templateName: null,
      sourceRevisionId: rev.id,
      matchedSessionId: null,
      appliedOverrideType: null,
      swappedWithDate: null,
      shiftBatchId: null,
    };
  }

  // Standard planned workout slot.
  const matched = findMatchingSession(
    date,
    rev.id,
    base.slotIndex,
    base.templateId,
    context.sessions,
  );
  const status: ScheduledDayStatus = matched
    ? matched.status === 'completed'
      ? 'workout_completed'
      : 'workout_in_progress'
    : 'workout_planned';

  return {
    date,
    status,
    revisionId: rev.id,
    revisionNumber: rev.revisionNumber,
    plannedTimeLocal: rev.plannedTimeLocal,
    slotIndex: base.slotIndex,
    slotType: 'workout',
    templateId: base.templateId,
    templateName: resolveTemplateName(base.templateId, context.templateNames),
    sourceRevisionId: rev.id,
    matchedSessionId: matched?.id ?? null,
    appliedOverrideType: null,
    swappedWithDate: null,
    shiftBatchId: null,
  };
}

/**
 * Resolves an inclusive range `[startDate, endDate]` in ascending date order.
 */
export function resolveScheduleRange(
  startDate: string,
  endDate: string,
  context: PlannerContext,
  logicalToday: string,
): ResolvedScheduleDay[] {
  const days = diffIsoDays(startDate, endDate);
  if (days < 0) {
    return [];
  }
  const result: ResolvedScheduleDay[] = [];
  for (let i = 0; i <= days; i += 1) {
    result.push(
      resolveScheduledDay(addIsoDays(startDate, i), context, logicalToday),
    );
  }
  return result;
}

/**
 * Scans the current revision from `max(effectiveFromDate, cycleStartDate)` up
 * to yesterday (`logicalToday - 1`). If a day still has status
 * `'workout_planned'` (not completed, not in_progress, not rest, not already
 * skipped/missed/shifted), returns one bundled `auto_shift` advancing the
 * cycle to `logicalToday`.
 */
export function computePendingAutoShift(
  context: PlannerContext,
  logicalToday: string,
): PendingAutoShift | null {
  const rev = getRevisionForDate(context.revisions, logicalToday);
  if (!rev || rev.cycleLengthDays < 1 || rev.slots.length === 0) {
    return null;
  }

  const yesterday = addIsoDays(logicalToday, -1);
  let scanStart =
    rev.effectiveFromDate >= rev.cycleStartDate
      ? rev.effectiveFromDate
      : rev.cycleStartDate;

  if (scanStart > yesterday) {
    return null;
  }

  const maxLookbackStart = addIsoDays(yesterday, -(MAX_AUTO_SHIFT_SCAN_DAYS - 1));
  if (scanStart < maxLookbackStart) {
    scanStart = maxLookbackStart;
  }

  const span = diffIsoDays(scanStart, yesterday);
  for (let i = 0; i <= span; i += 1) {
    const d = addIsoDays(scanStart, i);
    const resolved = resolveScheduledDay(d, context, logicalToday);
    if (resolved.status === 'workout_planned') {
      return {
        trainingPlanId: context.trainingPlanId,
        revisionId: rev.id,
        originDate: d,
        logicalDate: logicalToday,
        shiftDays: diffIsoDays(d, logicalToday),
      };
    }
  }

  return null;
}

/**
 * Computes the 1-tap rollback plan for an active `auto_shift` batch:
 * removes those overrides from evaluation, inspects `[originDate, logicalDate)`,
 * and marks ONLY days that would have been `'workout_planned'` as `'missed'`
 * (never planned rest days). Marking them `'missed'` also prevents the next
 * `computePendingAutoShift` check from immediately re-shifting.
 */
export function computeUndoAutoShift(
  context: PlannerContext,
  shiftBatchId: string,
  logicalToday: string,
): UndoAutoShiftPlan | null {
  const batchRows = getActiveOverrides(context.overrides).filter(
    (o) => o.overrideType === 'auto_shift' && o.shiftBatchId === shiftBatchId,
  );
  if (batchRows.length === 0) {
    return null;
  }

  batchRows.sort(compareOverrideOrderAsc);
  const overrideIdsToRevert = batchRows.map((o) => o.id);
  const idSet = new Set(overrideIdsToRevert);
  const primary = batchRows[0];
  const originDate = primary.originDate ?? primary.logicalDate;
  const endDate = batchRows[batchRows.length - 1].logicalDate;
  const shiftDays = batchRows.reduce((sum, o) => sum + (o.shiftDays ?? 0), 0);

  const withoutBatch: PlannerContext = {
    ...context,
    overrides: context.overrides.filter((o) => !idSet.has(o.id)),
  };

  const missedDatesToMark: string[] = [];
  const gapDays = diffIsoDays(originDate, endDate);
  for (let i = 0; i < gapDays; i += 1) {
    const d = addIsoDays(originDate, i);
    const resolved = resolveScheduledDay(d, withoutBatch, logicalToday);
    if (resolved.status === 'workout_planned') {
      missedDatesToMark.push(d);
    }
  }

  return {
    shiftBatchId,
    trainingPlanId: primary.trainingPlanId,
    revisionId: primary.revisionId,
    originDate,
    logicalDate: endDate,
    shiftDays,
    overrideIdsToRevert,
    missedDatesToMark,
  };
}

/**
 * Finds the first day strictly after `afterDate` with a planned workout
 * (`slotType === 'workout' && status === 'workout_planned'`).
 */
export function findNextScheduledWorkout(
  context: PlannerContext,
  afterDate: string,
  logicalToday: string,
  maxLookaheadDays = 30,
): ResolvedScheduleDay | null {
  if (maxLookaheadDays < 1) {
    return null;
  }
  for (let i = 1; i <= maxLookaheadDays; i += 1) {
    const candidate = addIsoDays(afterDate, i);
    const resolved = resolveScheduledDay(candidate, context, logicalToday);
    if (resolved.slotType === 'workout' && resolved.status === 'workout_planned') {
      return resolved;
    }
  }
  return null;
}

/**
 * Returns the latest active (non-reverted, non-deleted) `auto_shift` banner
 * metadata for `revisionId` up to `logicalToday`.
 */
export function findLatestActiveAutoShiftForUndo(
  overrides: readonly PlanOverrideInput[],
  revisionId: string,
  logicalToday: string,
): ActiveAutoShiftBanner | null {
  const candidates = getActiveOverrides(overrides).filter(
    (o) =>
      o.revisionId === revisionId &&
      o.overrideType === 'auto_shift' &&
      o.shiftBatchId !== null &&
      o.logicalDate <= logicalToday,
  );
  if (candidates.length === 0) {
    return null;
  }
  candidates.sort((a, b) => {
    if (a.logicalDate !== b.logicalDate) {
      return a.logicalDate > b.logicalDate ? -1 : 1;
    }
    if (a.createdAt !== b.createdAt) {
      return a.createdAt > b.createdAt ? -1 : 1;
    }
    return a.id > b.id ? -1 : a.id < b.id ? 1 : 0;
  });

  const latest = candidates[0];
  if (!latest.shiftBatchId) {
    return null;
  }
  return {
    shiftBatchId: latest.shiftBatchId,
    revisionId: latest.revisionId,
    originDate: latest.originDate ?? latest.logicalDate,
    logicalDate: latest.logicalDate,
    shiftDays: latest.shiftDays ?? 0,
  };
}
