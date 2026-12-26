/**
 * Pure idle auto-finish logic for active workout sessions (zero RN/Expo imports).
 *
 * After 30 min without any tracked set, a subtle countdown warning begins
 * (shown on the pinned GlobalActiveWorkoutBar border and in the Live Activity).
 * After 2 hours without any tracked set, the session auto-completes using the
 * timestamp of the last tracked set as its completion time.
 */

// shortcut: temporary test thresholds requested in issue #4 (restore to 30m / 2h after testing)
export const IDLE_WARNING_AFTER_MS = 30 * 1000;
export const IDLE_AUTO_FINISH_AFTER_MS = 60 * 1000;
export const IDLE_COUNTDOWN_WINDOW_MS =
  IDLE_AUTO_FINISH_AFTER_MS - IDLE_WARNING_AFTER_MS;

/**
 * Formats the remaining auto-finish countdown in German.
 * Shows exact seconds when under 1 minute (issue #4).
 */
export function formatIdleCountdown(remainingMs: number): string {
  const safeMs = Math.max(0, Number.isFinite(remainingMs) ? remainingMs : 0);
  if (safeMs <= 0) {
    return '0s';
  }
  const totalSec = Math.ceil(safeMs / 1000);
  if (totalSec < 60) {
    return `${totalSec}s`;
  }
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return secs > 0 ? `${mins}:${String(secs).padStart(2, '0')}m` : `${mins}m`;
}

type IdleSetLike = {
  isCompleted: boolean;
  completedAt?: number | null;
};

type IdleExerciseLike = {
  sets: readonly IdleSetLike[];
};

export interface IdleAutoFinishState {
  lastTrackedAtMs: number | null;
  anchorMs: number;
  idleMs: number;
  warningStartsAtMs: number;
  autoFinishAtMs: number;
  isWarningActive: boolean;
  shouldAutoFinish: boolean;
  remainingMs: number;
  /** 1 at 30 min idle down to 0 at 2 h idle. */
  remainingFraction: number;
  finishCompletedAtMs: number;
}

export function getLastTrackedSetTimestamp(
  exercises: readonly IdleExerciseLike[],
): number | null {
  let latest: number | null = null;
  for (const ex of exercises) {
    for (const s of ex.sets) {
      if (
        s.isCompleted &&
        typeof s.completedAt === 'number' &&
        Number.isFinite(s.completedAt)
      ) {
        if (latest === null || s.completedAt > latest) {
          latest = s.completedAt;
        }
      }
    }
  }
  return latest;
}

export function resolveIdleAutoFinishState(
  sessionStartedAtMs: number,
  exercises: readonly IdleExerciseLike[],
  nowMs: number,
): IdleAutoFinishState {
  const lastTrackedAtMs = getLastTrackedSetTimestamp(exercises);
  const anchorMs = Math.max(sessionStartedAtMs, lastTrackedAtMs ?? 0);
  const idleMs = Math.max(0, nowMs - anchorMs);
  const warningStartsAtMs = anchorMs + IDLE_WARNING_AFTER_MS;
  const autoFinishAtMs = anchorMs + IDLE_AUTO_FINISH_AFTER_MS;
  const shouldAutoFinish = idleMs >= IDLE_AUTO_FINISH_AFTER_MS;
  const isWarningActive = idleMs >= IDLE_WARNING_AFTER_MS && !shouldAutoFinish;
  const remainingMs = Math.max(0, autoFinishAtMs - nowMs);
  const remainingFraction = shouldAutoFinish
    ? 0
    : isWarningActive
      ? Math.max(0, Math.min(1, remainingMs / IDLE_COUNTDOWN_WINDOW_MS))
      : 1;

  return {
    lastTrackedAtMs,
    anchorMs,
    idleMs,
    warningStartsAtMs,
    autoFinishAtMs,
    isWarningActive,
    shouldAutoFinish,
    remainingMs,
    remainingFraction,
    finishCompletedAtMs: lastTrackedAtMs ?? sessionStartedAtMs,
  };
}
