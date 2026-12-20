import { defaultExerciseCatalogProvider } from '../../providers/exercise/exerciseDbV1Provider';
import type { ExerciseCatalogProvider } from '../../providers/exercise/types';
import { runInTransaction, sqliteDb } from '../client';

import {
  seedExercisesIntoSqlite,
  type CatalogSeedExecutor,
  type SeedExercisesResult,
} from './seedExercisesCore';

export {
  seedExercisesIntoSqlite,
  type CatalogSeedExecutor,
  type SeedExercisesResult,
};

let seedPromise: Promise<SeedExercisesResult> | null = null;

/**
 * App-boot entrypoint: seeds bundled ExerciseDB v1 entries once per
 * `catalog_version` inside a single serialized `withTransactionAsync()` block.
 */
export async function seedExercisesIfNeeded(
  provider: ExerciseCatalogProvider = defaultExerciseCatalogProvider,
): Promise<SeedExercisesResult> {
  if (seedPromise === null) {
    seedPromise = runInTransaction(() =>
      seedExercisesIntoSqlite(sqliteDb, provider),
    ).catch((error: unknown) => {
      seedPromise = null;
      throw error;
    });
  }
  return seedPromise;
}
