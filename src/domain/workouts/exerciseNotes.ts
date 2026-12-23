import type { ExerciseSource } from '@/db/schema';

export type ExerciseNoteScope = 'persistent' | 'next_only';

export interface StoredExerciseNote {
  text: string;
  scope: ExerciseNoteScope;
  /**
   * Session in which this note was created/updated.
   * For `next_only` notes, completing the SAME session does NOT consume the
   * note — it survives so it can be shown in the *next* workout containing
   * this exercise and is automatically consumed when that subsequent workout
   * is completed.
   */
  createdInSessionId: string | null;
  updatedAtMs: number;
}

export type ExerciseNotesMap = Record<string, StoredExerciseNote>;

export interface ResolvedExerciseNote {
  note: StoredExerciseNote;
  /**
   * True when a `next_only` note was written in the currently active session
   * (so it is queued for the next workout rather than being consumed today).
   */
  queuedForNextWorkout: boolean;
}

export function isExerciseNoteScope(value: unknown): value is ExerciseNoteScope {
  return value === 'persistent' || value === 'next_only';
}

/**
 * Builds a stable cross-workout identifier for an exercise.
 */
export function buildExerciseNoteKey(
  exerciseSource: ExerciseSource,
  catalogExerciseId: string | null,
  customExerciseId: string | null,
): string | null {
  if (exerciseSource === 'catalog' && catalogExerciseId) {
    return `catalog:${catalogExerciseId}`;
  }
  if (exerciseSource === 'custom' && customExerciseId) {
    return `custom:${customExerciseId}`;
  }
  return null;
}

/**
 * Inserts or updates a note for an exercise. Empty/whitespace-only text
 * deletes any existing note for that key.
 */
export function upsertExerciseNote(
  map: ExerciseNotesMap,
  exerciseKey: string,
  rawText: string,
  scope: ExerciseNoteScope,
  currentSessionId: string | null,
  nowMs: number = Date.now(),
): ExerciseNotesMap {
  const trimmed = rawText.trim();
  if (trimmed.length === 0) {
    return deleteExerciseNote(map, exerciseKey);
  }
  return {
    ...map,
    [exerciseKey]: {
      text: trimmed,
      scope,
      createdInSessionId: currentSessionId,
      updatedAtMs: nowMs,
    },
  };
}

/**
 * Removes the note for an exercise key, returning a new map.
 */
export function deleteExerciseNote(
  map: ExerciseNotesMap,
  exerciseKey: string,
): ExerciseNotesMap {
  if (!(exerciseKey in map)) {
    return map;
  }
  const next: ExerciseNotesMap = { ...map };
  delete next[exerciseKey];
  return next;
}

/**
 * Resolves the active note to display for an exercise inside a workout session.
 */
export function resolveExerciseNoteForSession(
  map: ExerciseNotesMap,
  exerciseKey: string | null,
  currentSessionId: string,
): ResolvedExerciseNote | null {
  if (!exerciseKey) {
    return null;
  }
  const note = map[exerciseKey];
  if (!note || note.text.trim().length === 0) {
    return null;
  }
  const queuedForNextWorkout =
    note.scope === 'next_only' &&
    note.createdInSessionId !== null &&
    note.createdInSessionId === currentSessionId;

  return { note, queuedForNextWorkout };
}

/**
 * Consumes `next_only` notes for exercises that were part of a completed
 * workout session, EXCEPT notes that were newly created during that very
 * session (which are meant for the *next* workout).
 *
 * `persistent` notes and notes for exercises NOT in `exerciseKeysInSession`
 * are never touched.
 */
export function consumeNextOnlyNotesForCompletedSession(
  map: ExerciseNotesMap,
  completedSessionId: string,
  exerciseKeysInSession: readonly string[],
): { nextMap: ExerciseNotesMap; consumedKeys: string[] } {
  const keySet = new Set(exerciseKeysInSession);
  const consumedKeys: string[] = [];
  let changed = false;
  const nextMap: ExerciseNotesMap = { ...map };

  for (const key of keySet) {
    const note = nextMap[key];
    if (!note) {
      continue;
    }
    if (
      note.scope === 'next_only' &&
      note.createdInSessionId !== completedSessionId
    ) {
      delete nextMap[key];
      consumedKeys.push(key);
      changed = true;
    }
  }

  return {
    nextMap: changed ? nextMap : map,
    consumedKeys,
  };
}
