import type { MuscleGroup15 } from '../../domain/muscles';
import type { LoadMode, SideMode } from '../../db/schema';

export interface NormalizedCatalogExercise {
  id: string;
  externalId: string;
  nameEn: string;
  bodyPartEn: string;
  equipment: string;
  gifUrl: string | null;
  primaryMuscles: MuscleGroup15[];
  secondaryMuscles: MuscleGroup15[];
  rawTargetMuscles: string[];
  rawSecondaryMuscles: string[];
  instructionsEn: string[];
  suggestedLoadMode: LoadMode;
  suggestedSideMode: SideMode;
}

export interface GermanExerciseTranslation {
  exerciseId: string;
  nameDe: string;
  aliasesDe: string;
  instructionsDe: string[];
}

export interface ExerciseCatalogSnapshot {
  providerId: string;
  catalogVersion: number;
  exercises: readonly NormalizedCatalogExercise[];
  translationsDe: readonly GermanExerciseTranslation[];
}

export interface ExerciseCatalogProvider {
  readonly providerId: string;
  readonly catalogVersion: number;
  loadSnapshot(): ExerciseCatalogSnapshot;
}

export type ExerciseMediaState =
  | { status: 'local'; uri: string }
  | { status: 'fallback' };
