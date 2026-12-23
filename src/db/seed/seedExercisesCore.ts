import { defaultExerciseCatalogProvider } from '../../providers/exercise/exerciseDbV1Provider';
import type { ExerciseCatalogProvider } from '../../providers/exercise/types';

type BindVal = string | number | null | Uint8Array;

export interface CatalogSeedExecutor {
  runAsync(source: string, ...params: BindVal[]): Promise<unknown>;
  getFirstAsync<T = Record<string, unknown>>(
    source: string,
    ...params: BindVal[]
  ): Promise<T | null>;
}

export interface SeedExercisesResult {
  skipped: boolean;
  catalogCount: number;
  translationCount: number;
  catalogVersion: number;
}

const CATALOG_UPSERT_SQL = `INSERT INTO exercise_catalog (
  id, provider, external_id, name_en, body_part_en, equipment, gif_url,
  primary_muscles_json, secondary_muscles_json,
  raw_target_muscles_json, raw_secondary_muscles_json,
  instructions_en_json, suggested_load_mode, suggested_side_mode, catalog_version
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(id) DO UPDATE SET
  provider = excluded.provider,
  external_id = excluded.external_id,
  name_en = excluded.name_en,
  body_part_en = excluded.body_part_en,
  equipment = excluded.equipment,
  gif_url = excluded.gif_url,
  primary_muscles_json = excluded.primary_muscles_json,
  secondary_muscles_json = excluded.secondary_muscles_json,
  raw_target_muscles_json = excluded.raw_target_muscles_json,
  raw_secondary_muscles_json = excluded.raw_secondary_muscles_json,
  instructions_en_json = excluded.instructions_en_json,
  suggested_load_mode = excluded.suggested_load_mode,
  suggested_side_mode = excluded.suggested_side_mode,
  catalog_version = excluded.catalog_version`;

const TRANSLATION_UPSERT_SQL = `INSERT INTO exercise_translations_de (
  exercise_id, name_de, aliases_de, instructions_de_json
) VALUES (?, ?, ?, ?)
ON CONFLICT(exercise_id) DO UPDATE SET
  name_de = excluded.name_de,
  aliases_de = excluded.aliases_de,
  instructions_de_json = excluded.instructions_de_json`;

/**
 * Pure runtime-agnostic idempotent seeder for `exercise_catalog` and
 * `exercise_translations_de` (zero `expo-sqlite` import so Vitest runs cleanly
 * against `node:sqlite`). SQLite triggers maintain `exercises_fts` automatically.
 */
export async function seedExercisesIntoSqlite(
  executor: CatalogSeedExecutor,
  provider: ExerciseCatalogProvider = defaultExerciseCatalogProvider,
): Promise<SeedExercisesResult> {
  const snapshot = provider.loadSnapshot();
  const expectedCatalog = snapshot.exercises.length;
  const expectedTranslations = snapshot.translationsDe.length;

  const catalogStats = await executor.getFirstAsync<{
    cnt: number;
    min_ver: number | null;
  }>(
    'SELECT COUNT(*) AS cnt, MIN(catalog_version) AS min_ver FROM exercise_catalog WHERE provider = ?',
    snapshot.providerId,
  );
  const translationStats = await executor.getFirstAsync<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt
     FROM exercise_translations_de t
     INNER JOIN exercise_catalog c ON c.id = t.exercise_id
     WHERE c.provider = ?`,
    snapshot.providerId,
  );

  const existingCatalog = Number(catalogStats?.cnt ?? 0);
  const minVer =
    catalogStats?.min_ver !== null && catalogStats?.min_ver !== undefined
      ? Number(catalogStats.min_ver)
      : 0;
  const existingTranslations = Number(translationStats?.cnt ?? 0);

  const snapshotHasInstructionsDe = snapshot.translationsDe.some(
    (tr) => tr.instructionsDe.length > 0,
  );
  let missingInstructionsDe = false;
  if (
    snapshotHasInstructionsDe &&
    existingCatalog >= expectedCatalog &&
    existingTranslations >= expectedTranslations &&
    minVer >= snapshot.catalogVersion
  ) {
    const emptyInstrStats = await executor.getFirstAsync<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt
       FROM exercise_translations_de t
       INNER JOIN exercise_catalog c ON c.id = t.exercise_id
       WHERE c.provider = ? AND (t.instructions_de_json IS NULL OR t.instructions_de_json = '[]')`,
      snapshot.providerId,
    );
    missingInstructionsDe = Number(emptyInstrStats?.cnt ?? 0) > 0;
  }

  if (
    existingCatalog >= expectedCatalog &&
    existingTranslations >= expectedTranslations &&
    minVer >= snapshot.catalogVersion &&
    !missingInstructionsDe
  ) {
    return {
      skipped: true,
      catalogCount: existingCatalog,
      translationCount: existingTranslations,
      catalogVersion: snapshot.catalogVersion,
    };
  }

  for (const ex of snapshot.exercises) {
    await executor.runAsync(
      CATALOG_UPSERT_SQL,
      ex.id,
      snapshot.providerId,
      ex.externalId,
      ex.nameEn,
      ex.bodyPartEn,
      ex.equipment,
      ex.gifUrl,
      JSON.stringify(ex.primaryMuscles),
      JSON.stringify(ex.secondaryMuscles),
      JSON.stringify(ex.rawTargetMuscles),
      JSON.stringify(ex.rawSecondaryMuscles),
      JSON.stringify(ex.instructionsEn),
      ex.suggestedLoadMode,
      ex.suggestedSideMode,
      snapshot.catalogVersion,
    );
  }

  for (const tr of snapshot.translationsDe) {
    await executor.runAsync(
      TRANSLATION_UPSERT_SQL,
      tr.exerciseId,
      tr.nameDe,
      tr.aliasesDe,
      JSON.stringify(tr.instructionsDe),
    );
  }

  return {
    skipped: false,
    catalogCount: expectedCatalog,
    translationCount: expectedTranslations,
    catalogVersion: snapshot.catalogVersion,
  };
}
