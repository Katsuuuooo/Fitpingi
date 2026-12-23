import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it } from 'vitest';

import { buildFtsMatchQuery } from '@/db/fts';
import { seedExercisesIntoSqlite } from '@/db/seed/seedExercisesCore';
import { isMuscleGroup15 } from '@/domain/muscles';
import { defaultExerciseCatalogProvider } from '@/providers/exercise/exerciseDbV1Provider';

function openMigratedMemoryDb(): DatabaseSync {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA recursive_triggers = ON;');
  const migDir = path.resolve(process.cwd(), 'src/db/migrations');
  const m0 = fs.readFileSync(path.join(migDir, '0000_shiny_tarantula.sql'), 'utf8');
  const m1 = fs.readFileSync(path.join(migDir, '0001_fts5_dual_folded.sql'), 'utf8');
  sqlite.exec(m0.replaceAll('--> statement-breakpoint', ''));
  sqlite.exec(m1);
  return sqlite;
}

describe('exerciseCatalog & ExerciseDB v1 seed', () => {
  it('bundles 1500 normalized exercises mapped strictly to the 15-muscle enum', () => {
    const snap = defaultExerciseCatalogProvider.loadSnapshot();
    expect(snap.exercises.length).toBe(1500);
    expect(snap.translationsDe.length).toBe(1500);

    const exIds = new Set(snap.exercises.map((e) => e.id));
    expect(exIds.size).toBe(1500);

    for (const ex of snap.exercises) {
      for (const m of ex.primaryMuscles) {
        expect(isMuscleGroup15(m)).toBe(true);
      }
      for (const m of ex.secondaryMuscles) {
        expect(isMuscleGroup15(m)).toBe(true);
        expect(ex.primaryMuscles).not.toContain(m);
      }
    }

    const trById = new Map(snap.translationsDe.map((t) => [t.exerciseId, t]));
    for (const ex of snap.exercises) {
      const tr = trById.get(ex.id);
      expect(tr).toBeDefined();
      expect(tr!.nameDe.trim().length).toBeGreaterThan(0);
      expect(tr!.instructionsDe.length).toBe(ex.instructionsEn.length);
      for (const step of tr!.instructionsDe) {
        expect(step.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('seeds SQLite idempotently and supports dual-folded German + English FTS5 search', async () => {
    const sqlite = openMigratedMemoryDb();
    const executor = {
      async runAsync(sql: string, ...params: unknown[]) {
        sqlite.prepare(sql).run(...(params as SQLInputValue[]));
      },
      async getFirstAsync<T = Record<string, unknown>>(
        sql: string,
        ...params: unknown[]
      ): Promise<T | null> {
        const row = sqlite
          .prepare(sql)
          .get(...(params as SQLInputValue[])) as T | undefined;
        return row ?? null;
      },
    };

    const first = await seedExercisesIntoSqlite(executor);
    expect(first.skipped).toBe(false);
    expect(first.catalogCount).toBe(1500);

    // Second run must skip idempotently.
    const second = await seedExercisesIntoSqlite(executor);
    expect(second.skipped).toBe(true);

    // Simulate an older local DB install where instructions_de_json was empty '[]'.
    sqlite.exec(`UPDATE exercise_translations_de SET instructions_de_json = '[]'`);
    const upgraded = await seedExercisesIntoSqlite(executor);
    expect(upgraded.skipped).toBe(false);
    const nonEmptyCount = sqlite
      .prepare(
        `SELECT COUNT(*) AS cnt FROM exercise_translations_de WHERE instructions_de_json IS NOT NULL AND instructions_de_json != '[]'`,
      )
      .get() as { cnt: number };
    expect(Number(nonEmptyCount.cnt)).toBe(1500);

    // Subsequent run must skip again.
    const third = await seedExercisesIntoSqlite(executor);
    expect(third.skipped).toBe(true);

    const ftsCount = sqlite
      .prepare("SELECT COUNT(*) AS cnt FROM exercises_fts WHERE source = 'catalog'")
      .get() as { cnt: number };
    expect(Number(ftsCount.cnt)).toBe(1500);

    // German umlaut folded query (`Schraegbank` -> `Schrägbank`)
    const deMatch = buildFtsMatchQuery('Schraegbank');
    expect(deMatch).not.toBeNull();
    const deRows = sqlite
      .prepare('SELECT name_de FROM exercises_fts WHERE exercises_fts MATCH ?')
      .all(deMatch!) as { name_de: string }[];
    expect(deRows.length).toBeGreaterThan(0);

    // English alias lookup (`bench press`)
    const enMatch = buildFtsMatchQuery('bench press');
    const enRows = sqlite
      .prepare('SELECT name_en FROM exercises_fts WHERE exercises_fts MATCH ?')
      .all(enMatch!) as { name_en: string }[];
    expect(enRows.length).toBeGreaterThan(0);

    // German gym alias (`Einarmiges KH-Rudern` via `einarmig`)
    const uniMatch = buildFtsMatchQuery('einarmig rudern');
    const uniRows = sqlite
      .prepare('SELECT name_de FROM exercises_fts WHERE exercises_fts MATCH ?')
      .all(uniMatch!) as { name_de: string }[];
    expect(uniRows.length).toBeGreaterThan(0);

    // Inserting a community-shared exercise must index into FTS5 without breaking seed idempotency.
    sqlite
      .prepare(
        `INSERT INTO exercise_catalog (
          id, provider, external_id, name_en, body_part_en, equipment, gif_url,
          primary_muscles_json, secondary_muscles_json, raw_target_muscles_json,
          raw_secondary_muscles_json, instructions_en_json, suggested_load_mode,
          suggested_side_mode, catalog_version
        ) VALUES (?, 'community', ?, '', 'community', 'Langhantel', NULL, '["lats"]', '[]', '[]', '[]', '[]', 'external_weight', 'bilateral', 1)`,
      )
      .run('community:comm-1', 'comm-1');
    sqlite
      .prepare(
        `INSERT INTO exercise_translations_de (exercise_id, name_de, aliases_de, instructions_de_json)
         VALUES (?, 'Pendlay Rudern Community', 'explosiv', '[]')`,
      )
      .run('community:comm-1');

    const commMatch = buildFtsMatchQuery('Pendlay');
    const commRows = sqlite
      .prepare('SELECT exercise_key FROM exercises_fts WHERE exercises_fts MATCH ?')
      .all(commMatch!) as { exercise_key: string }[];
    expect(commRows.map((r) => r.exercise_key)).toContain('community:comm-1');

    const reseedWithCommunity = await seedExercisesIntoSqlite(executor);
    expect(reseedWithCommunity.skipped).toBe(true);

    sqlite.close();
  });
});
