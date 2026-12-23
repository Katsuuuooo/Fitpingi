import { describe, expect, it } from 'vitest';

import {
  buildExerciseNoteKey,
  consumeNextOnlyNotesForCompletedSession,
  deleteExerciseNote,
  resolveExerciseNoteForSession,
  upsertExerciseNote,
  type ExerciseNotesMap,
} from '@/domain/workouts/exerciseNotes';

describe('exerciseNotes', () => {
  const benchKey = buildExerciseNoteKey('catalog', 'ex-bench', null)!;
  const squatKey = buildExerciseNoteKey('catalog', 'ex-squat', null)!;
  const customKey = buildExerciseNoteKey('custom', null, 'custom-row')!;

  it('builds stable note keys for catalog and custom exercises', () => {
    expect(benchKey).toBe('catalog:ex-bench');
    expect(customKey).toBe('custom:custom-row');
    expect(buildExerciseNoteKey('catalog', null, null)).toBeNull();
    expect(buildExerciseNoteKey('custom', 'ex-bench', null)).toBeNull();
  });

  it('keeps persistent notes across multiple completed workouts until edited or deleted', () => {
    let map: ExerciseNotesMap = {};
    map = upsertExerciseNote(
      map,
      benchKey,
      '  Schulterblätter fixieren  ',
      'persistent',
      'sess-1',
      1000,
    );

    // Visible in the creating session.
    const inS1 = resolveExerciseNoteForSession(map, benchKey, 'sess-1');
    expect(inS1).not.toBeNull();
    expect(inS1?.note.text).toBe('Schulterblätter fixieren');
    expect(inS1?.note.scope).toBe('persistent');
    expect(inS1?.queuedForNextWorkout).toBe(false);

    // Completing sess-1 does not consume persistent note.
    const afterS1 = consumeNextOnlyNotesForCompletedSession(map, 'sess-1', [
      benchKey,
    ]);
    expect(afterS1.consumedKeys).toEqual([]);
    map = afterS1.nextMap;

    // Visible in sess-2 and survives sess-2 completion.
    expect(resolveExerciseNoteForSession(map, benchKey, 'sess-2')?.note.text).toBe(
      'Schulterblätter fixieren',
    );
    const afterS2 = consumeNextOnlyNotesForCompletedSession(map, 'sess-2', [
      benchKey,
    ]);
    expect(afterS2.consumedKeys).toEqual([]);
    map = afterS2.nextMap;
    expect(resolveExerciseNoteForSession(map, benchKey, 'sess-3')?.note.text).toBe(
      'Schulterblätter fixieren',
    );

    // Explicitly deleting removes it.
    map = deleteExerciseNote(map, benchKey);
    expect(resolveExerciseNoteForSession(map, benchKey, 'sess-3')).toBeNull();
  });

  it('preserves next_only note when the creating session completes, displays it in the next workout, and consumes it after that next workout finishes', () => {
    let map: ExerciseNotesMap = {};
    map = upsertExerciseNote(
      map,
      benchKey,
      'Heute 82,5 kg testen',
      'next_only',
      'sess-1',
      1000,
    );

    // In sess-1 (where it was created), it is flagged as queued for next workout.
    const inS1 = resolveExerciseNoteForSession(map, benchKey, 'sess-1');
    expect(inS1?.note.text).toBe('Heute 82,5 kg testen');
    expect(inS1?.note.scope).toBe('next_only');
    expect(inS1?.queuedForNextWorkout).toBe(true);

    // Completing sess-1 MUST NOT consume the note (it is meant for the NEXT workout!).
    const afterS1 = consumeNextOnlyNotesForCompletedSession(map, 'sess-1', [
      benchKey,
    ]);
    expect(afterS1.consumedKeys).toEqual([]);
    map = afterS1.nextMap;

    // Completing an unrelated workout (sess-2 without bench press) MUST NOT consume it.
    const afterUnrelatedS2 = consumeNextOnlyNotesForCompletedSession(
      map,
      'sess-2',
      [squatKey],
    );
    expect(afterUnrelatedS2.consumedKeys).toEqual([]);
    map = afterUnrelatedS2.nextMap;

    // In sess-3 (the next workout containing bench press), it is active (not queued).
    const inS3 = resolveExerciseNoteForSession(map, benchKey, 'sess-3');
    expect(inS3?.note.text).toBe('Heute 82,5 kg testen');
    expect(inS3?.queuedForNextWorkout).toBe(false);

    // Completing sess-3 consumes the next_only note automatically.
    const afterS3 = consumeNextOnlyNotesForCompletedSession(map, 'sess-3', [
      benchKey,
      squatKey,
    ]);
    expect(afterS3.consumedKeys).toEqual([benchKey]);
    map = afterS3.nextMap;

    // In sess-4, the note is gone.
    expect(resolveExerciseNoteForSession(map, benchKey, 'sess-4')).toBeNull();
  });

  it('allows switching scope from next_only to persistent and deletes note on empty text', () => {
    let map: ExerciseNotesMap = {};
    map = upsertExerciseNote(map, customKey, 'Griff enger', 'next_only', 'sess-1', 100);
    map = upsertExerciseNote(map, customKey, 'Griff immer eng', 'persistent', 'sess-2', 200);

    const afterS2 = consumeNextOnlyNotesForCompletedSession(map, 'sess-2', [customKey]);
    expect(afterS2.consumedKeys).toEqual([]);
    expect(resolveExerciseNoteForSession(afterS2.nextMap, customKey, 'sess-3')?.note.text).toBe(
      'Griff immer eng',
    );

    // Saving whitespace-only text clears the note.
    const cleared = upsertExerciseNote(afterS2.nextMap, customKey, '   ', 'persistent', 'sess-3', 300);
    expect(resolveExerciseNoteForSession(cleared, customKey, 'sess-3')).toBeNull();
  });

  it('re-saving a next_only note during the active session re-queues it for the following workout', () => {
    let map: ExerciseNotesMap = {};
    map = upsertExerciseNote(map, benchKey, 'Alte Notiz', 'next_only', 'sess-1', 100);

    // During sess-2, user edits the next_only note for sess-3.
    map = upsertExerciseNote(map, benchKey, 'Nächstes Mal +2,5 kg', 'next_only', 'sess-2', 200);

    // Completing sess-2 preserves the newly edited note for sess-3.
    const afterS2 = consumeNextOnlyNotesForCompletedSession(map, 'sess-2', [benchKey]);
    expect(afterS2.consumedKeys).toEqual([]);
    expect(resolveExerciseNoteForSession(afterS2.nextMap, benchKey, 'sess-3')?.note.text).toBe(
      'Nächstes Mal +2,5 kg',
    );

    // Completing sess-3 consumes it.
    const afterS3 = consumeNextOnlyNotesForCompletedSession(afterS2.nextMap, 'sess-3', [benchKey]);
    expect(afterS3.consumedKeys).toEqual([benchKey]);
    expect(resolveExerciseNoteForSession(afterS3.nextMap, benchKey, 'sess-4')).toBeNull();
  });
});
