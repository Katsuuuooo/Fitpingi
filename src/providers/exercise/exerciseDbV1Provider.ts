import normalizedJson from '../../../assets/data/exercisedb-v1-normalized.json';
import translationsDeJson from '../../../assets/data/exercises-de.json';

import type {
  ExerciseCatalogProvider,
  ExerciseCatalogSnapshot,
  GermanExerciseTranslation,
  NormalizedCatalogExercise,
} from './types';

export const EXERCISEDB_V1_PROVIDER_ID = 'exercisedb_v1';
export const EXERCISEDB_V1_CATALOG_VERSION = 1;

export class ExerciseDbV1Provider implements ExerciseCatalogProvider {
  readonly providerId = EXERCISEDB_V1_PROVIDER_ID;
  readonly catalogVersion = EXERCISEDB_V1_CATALOG_VERSION;

  loadSnapshot(): ExerciseCatalogSnapshot {
    return {
      providerId: this.providerId,
      catalogVersion: this.catalogVersion,
      exercises: normalizedJson as NormalizedCatalogExercise[],
      translationsDe: translationsDeJson as GermanExerciseTranslation[],
    };
  }
}

export const defaultExerciseCatalogProvider: ExerciseCatalogProvider =
  new ExerciseDbV1Provider();
