type ExerciseLike = { id: string; sets: { isCompleted: boolean }[] };

/** Erste Übung mit offenem Satz = aktuelle Übung; null, wenn alles erledigt ist. */
export function resolveCurrentExerciseId(
  exercises: ExerciseLike[],
): string | null {
  return (
    exercises.find((ex) => ex.sets.some((s) => !s.isCompleted))?.id ?? null
  );
}

export type AccordionOverride = { anchor: string | null; openId: string | null };

/**
 * Höchstens eine Übung ist offen. Ein manueller Override gilt nur, solange die
 * aktuelle Übung gleich bleibt; danach springt die Auswahl automatisch weiter.
 */
export function resolveOpenExerciseId(
  currentId: string | null,
  override: AccordionOverride | null,
): string | null {
  return override && override.anchor === currentId ? override.openId : currentId;
}
