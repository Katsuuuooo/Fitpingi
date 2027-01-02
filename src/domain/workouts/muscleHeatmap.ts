import type { MuscleGroup15 } from '@/domain/muscles';
import type { WorkoutSetSide, WorkoutSetType } from './prAndVolume';

export interface HeatmapSetInput {
  side: WorkoutSetSide;
  setType: WorkoutSetType;
  isCompleted: boolean;
}

export interface HeatmapExerciseInput {
  primaryMuscles: readonly MuscleGroup15[];
  secondaryMuscles?: readonly MuscleGroup15[];
  sets: readonly HeatmapSetInput[];
}

export interface WorkoutMuscleHeatmapData {
  /** Muscles targeted primarily by at least one completed set. */
  primaryMuscles: MuscleGroup15[];
  /** Muscles targeted only secondarily by at least one completed set. */
  secondaryMuscles: MuscleGroup15[];
  /** Normalized intensity in `(0, 1]` relative to the most-trained muscle. */
  muscleIntensities: Partial<Record<MuscleGroup15, number>>;
}

const PRIMARY_SET_WEIGHT = 1.0;
const SECONDARY_SET_WEIGHT = 0.4;
const WARMUP_FACTOR = 0.25;

/**
 * Aggregates completed sets into muscle load scores and normalized `[0..1]`
 * saturation intensities for the workout summary heatmap.
 *
 * - Exercises with zero completed sets contribute nothing (those muscles stay gray).
 * - Unilateral split sets (`left` / `right`) each count as 0.5 so a completed
 *   L+R block weighs the same as one bilateral set.
 * - Warmup sets contribute lightly (`0.25x`) so working sets dominate intensity.
 */
export function computeWorkoutMuscleHeatmap(
  exercises: readonly HeatmapExerciseInput[],
): WorkoutMuscleHeatmapData {
  const rawLoad = new Map<MuscleGroup15, number>();
  const primarySet = new Set<MuscleGroup15>();
  const secondarySet = new Set<MuscleGroup15>();

  for (const ex of exercises) {
    let effectiveSets = 0;
    for (const s of ex.sets) {
      if (!s.isCompleted) continue;
      const sideWeight = s.side === 'left' || s.side === 'right' ? 0.5 : 1;
      const typeWeight = s.setType === 'warmup' ? WARMUP_FACTOR : 1;
      effectiveSets += sideWeight * typeWeight;
    }

    if (effectiveSets <= 0) {
      continue;
    }

    const exPrimary = new Set<MuscleGroup15>(ex.primaryMuscles);
    for (const m of exPrimary) {
      primarySet.add(m);
      rawLoad.set(m, (rawLoad.get(m) ?? 0) + effectiveSets * PRIMARY_SET_WEIGHT);
    }

    for (const m of ex.secondaryMuscles ?? []) {
      if (exPrimary.has(m)) continue;
      secondarySet.add(m);
      rawLoad.set(m, (rawLoad.get(m) ?? 0) + effectiveSets * SECONDARY_SET_WEIGHT);
    }
  }

  let maxLoad = 0;
  for (const load of rawLoad.values()) {
    if (load > maxLoad) {
      maxLoad = load;
    }
  }

  const muscleIntensities: Partial<Record<MuscleGroup15, number>> = {};
  if (maxLoad > 0) {
    for (const [muscle, load] of rawLoad.entries()) {
      if (load <= 0) continue;
      const normalized = Math.min(1, Math.max(0.05, load / maxLoad));
      muscleIntensities[muscle] = Math.round(normalized * 1000) / 1000;
    }
  }

  return {
    primaryMuscles: Array.from(primarySet),
    secondaryMuscles: Array.from(secondarySet).filter((m) => !primarySet.has(m)),
    muscleIntensities,
  };
}
