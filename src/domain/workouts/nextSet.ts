type SetLike = { id: string; isCompleted: boolean };
type ExerciseWithSets = { id: string; sets: SetLike[] };

/** Chronologisch nächster offener Satz nach `afterSetId` (Übungs-, dann Satzreihenfolge). */
export function findNextOpenSet(
  exercises: ExerciseWithSets[],
  afterSetId: string | null,
): { exerciseId: string; setId: string } | null {
  const flat = exercises.flatMap((ex) =>
    ex.sets.map((s) => ({ exerciseId: ex.id, setId: s.id, done: s.isCompleted })),
  );
  const start = afterSetId
    ? flat.findIndex((s) => s.setId === afterSetId) + 1
    : 0;
  const next = flat.slice(start).find((s) => !s.done);
  return next ? { exerciseId: next.exerciseId, setId: next.setId } : null;
}
