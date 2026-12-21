import { isValidIsoDate } from '../date/logicalDate';
import { resolveLoggedAtForLogicalDate } from '../nutrition/nutritionMath';
import {
  addIsoDays,
  isValidPlannedTimeLocal,
  resolveScheduledDay,
  type PlannerContext,
} from '../planner/scheduler';

// ============================================================================
// Pure Supplement & Dynamic Preworkout Reminder Logic (zero RN / Expo imports)
// ============================================================================

export interface SupplementReminder {
  id: string;
  name: string;
  dosage: string | null;
  timeLocal: string;
  enabled: boolean;
  notificationId: string | null;
}

export interface PreworkoutReminderConfig {
  enabled: boolean;
  leadMinutes: number;
}

export interface PlannedPreworkoutFire {
  logicalDate: string;
  fireAtMs: number;
  workoutTitle: string;
  plannedTimeLocal: string;
  leadMinutes: number;
}

export type SupplementTakenByDate = Record<string, string[]>;

export const PREWORKOUT_LEAD_MIN = 5;
export const PREWORKOUT_LEAD_MAX = 180;
export const PREWORKOUT_MIN_FUTURE_BUFFER_MS = 15_000;

/**
 * Parses strict `HH:MM` (00:00..23:59) into integer `{ hour, minute }`.
 */
export function parseLocalTimeHHMM(
  hhmm: string,
): { hour: number; minute: number } | null {
  if (!isValidPlannedTimeLocal(hhmm)) {
    return null;
  }
  return {
    hour: Number(hhmm.slice(0, 2)),
    minute: Number(hhmm.slice(3, 5)),
  };
}

/**
 * Clamps Preworkout reminder lead time to an integer between 5 and 180 minutes.
 */
export function normalizeLeadMinutes(value: number): number {
  if (!Number.isFinite(value)) {
    return 30;
  }
  return Math.max(
    PREWORKOUT_LEAD_MIN,
    Math.min(PREWORKOUT_LEAD_MAX, Math.round(value)),
  );
}

/**
 * Computes upcoming local Preworkout reminders dynamically from the training plan:
 * - Only schedules days whose effective status is strictly `'workout_planned'`
 *   (automatically skips/cancels Rest Days, `auto_shift`, `manual_rest`,
 *   `skipped`, `missed`, `workout_in_progress`, and `workout_completed`).
 * - Respects `04:00 Uhr` logical dates via `resolveLoggedAtForLogicalDate`.
 */
export function computePreworkoutReminderSchedule(input: {
  plannerContext: PlannerContext | null;
  config: PreworkoutReminderConfig;
  nowMs: number;
  logicalToday: string;
  horizonDays?: number;
}): PlannedPreworkoutFire[] {
  const { plannerContext, config, nowMs, logicalToday } = input;
  const horizonDays = Math.max(1, Math.min(30, input.horizonDays ?? 7));

  if (!config.enabled || !plannerContext) {
    return [];
  }
  if (!isValidIsoDate(logicalToday)) {
    return [];
  }

  const leadMinutes = normalizeLeadMinutes(config.leadMinutes);
  const fires: PlannedPreworkoutFire[] = [];

  for (let i = 0; i < horizonDays; i += 1) {
    const date = addIsoDays(logicalToday, i);
    const day = resolveScheduledDay(date, plannerContext, logicalToday);

    if (day.status !== 'workout_planned') {
      continue;
    }
    if (!day.plannedTimeLocal || !isValidPlannedTimeLocal(day.plannedTimeLocal)) {
      continue;
    }

    const workoutStartMs = resolveLoggedAtForLogicalDate(
      day.date,
      day.plannedTimeLocal,
    );
    const fireAtMs = workoutStartMs - leadMinutes * 60_000;

    if (fireAtMs <= nowMs + PREWORKOUT_MIN_FUTURE_BUFFER_MS) {
      continue;
    }

    fires.push({
      logicalDate: day.date,
      fireAtMs,
      workoutTitle: day.templateName ?? 'Training',
      plannedTimeLocal: day.plannedTimeLocal,
      leadMinutes,
    });
  }

  return fires;
}

export function isSupplementTakenForDate(
  map: SupplementTakenByDate,
  logicalDate: string,
  supplementId: string,
): boolean {
  const ids = map[logicalDate];
  return Array.isArray(ids) && ids.includes(supplementId);
}

/**
 * Purely toggles (or explicitly sets) whether a supplement has been marked as
 * taken on `logicalDate`.
 */
export function toggleSupplementTakenForDate(
  map: SupplementTakenByDate,
  logicalDate: string,
  supplementId: string,
  forceValue?: boolean,
): SupplementTakenByDate {
  const current = Array.isArray(map[logicalDate]) ? [...map[logicalDate]] : [];
  const exists = current.includes(supplementId);
  const shouldBeTaken = forceValue !== undefined ? forceValue : !exists;

  let nextIds: string[];
  if (shouldBeTaken && !exists) {
    nextIds = [...current, supplementId];
  } else if (!shouldBeTaken && exists) {
    nextIds = current.filter((id) => id !== supplementId);
  } else {
    nextIds = current;
  }

  return {
    ...map,
    [logicalDate]: nextIds,
  };
}

/**
 * Drops taken-history entries strictly older than `keepDays` relative to `logicalToday`.
 */
export function pruneOldTakenDates(
  map: SupplementTakenByDate,
  logicalToday: string,
  keepDays = 30,
): SupplementTakenByDate {
  if (!isValidIsoDate(logicalToday)) {
    return { ...map };
  }
  const minDate = addIsoDays(logicalToday, -Math.max(1, keepDays));
  const out: SupplementTakenByDate = {};
  for (const [dateKey, ids] of Object.entries(map)) {
    if (isValidIsoDate(dateKey) && dateKey >= minDate && ids.length > 0) {
      out[dateKey] = [...ids];
    }
  }
  return out;
}
