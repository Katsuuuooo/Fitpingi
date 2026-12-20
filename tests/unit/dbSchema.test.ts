import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildFtsMatchQuery } from '@/db/fts';
import { SYNC_TABLES_RANK_DESC, TRACKING_TABLES_RANK_DESC } from '@/sync/outbox';

const EXPECTED_TRIGGERS = [
  'trg_ex_de_ai',
  'trg_ex_de_au',
  'trg_ex_de_ad',
  'trg_ex_cat_au',
  'trg_custom_ex_ai',
  'trg_custom_ex_au',
  'trg_custom_ex_ad',
  'trg_food_ai',
  'trg_food_au',
  'trg_food_ad',
] as const;

const FORBIDDEN_TABLES = [
  'friendships',
  'shared_daily_summaries',
  'shared_activity_events',
  'active_workout_sessions',
  'stories',
  'story_views',
  'ai_daily_usage',
] as const;

function applyMigrations(db: DatabaseSync): void {
  const migDir = path.resolve(process.cwd(), 'src/db/migrations');
  for (const file of ['0000_shiny_tarantula.sql', '0001_fts5_dual_folded.sql']) {
    const raw = fs.readFileSync(path.join(migDir, file), 'utf8');
    if (file === '0001_fts5_dual_folded.sql') {
      expect(raw).not.toContain('/*');
    }
    const statements = raw
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    for (const stmt of statements) {
      db.exec(stmt);
    }
  }
}

function queryExercises(db: DatabaseSync, userId: string, rawQuery: string): string[] {
  const match = buildFtsMatchQuery(rawQuery);
  if (!match) {
    return [];
  }
  const rows = db
    .prepare(
      `SELECT exercise_key
       FROM exercises_fts
       WHERE exercises_fts MATCH ?
         AND (source = 'catalog' OR (source = 'custom' AND user_id = ?))
       ORDER BY exercise_key ASC`,
    )
    .all(match, userId) as { exercise_key: string }[];
  return rows.map((r) => r.exercise_key);
}

function queryFoods(db: DatabaseSync, userId: string, rawQuery: string): string[] {
  const match = buildFtsMatchQuery(rawQuery);
  if (!match) {
    return [];
  }
  const rows = db
    .prepare(
      `SELECT food_item_id
       FROM food_items_fts
       WHERE food_items_fts MATCH ?
         AND user_id = ?
       ORDER BY food_item_id ASC`,
    )
    .all(match, userId) as { food_item_id: string }[];
  return rows.map((r) => r.food_item_id);
}

describe('SQLite schema, CHECK constraints, partial uniques, and dual-folded FTS5', () => {
  let db: DatabaseSync;
  const t = 1_766_240_000_000;

  beforeEach(() => {
    db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON;');
    applyMigrations(db);
  });

  afterEach(() => {
    db.close();
  });

  it('creates exactly 18 regular tables, 2 FTS5 virtual tables, 10 exact triggers, and zero Phase-3/AI tables', () => {
    const allTables = db
      .prepare(
        `SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`,
      )
      .all() as { name: string; sql: string }[];

    const virtualTables = allTables
      .filter((row) => row.sql.toUpperCase().includes('USING FTS5'))
      .map((row) => row.name)
      .sort();

    // Exclude FTS5 internal shadow tables (`*_data`, `*_idx`, `*_content`, `*_docsize`, `*_config`).
    const ftsShadowPrefixes = ['exercises_fts_', 'food_items_fts_'];
    const regularTables = allTables
      .filter(
        (row) =>
          !row.sql.toUpperCase().includes('USING FTS5') &&
          !ftsShadowPrefixes.some((p) => row.name.startsWith(p)),
      )
      .map((row) => row.name)
      .sort();

    expect(regularTables).toHaveLength(18);
    expect(virtualTables).toEqual(['exercises_fts', 'food_items_fts']);

    for (const forbidden of FORBIDDEN_TABLES) {
      expect(regularTables).not.toContain(forbidden);
      expect(virtualTables).not.toContain(forbidden);
    }

    const triggers = db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name ASC`)
      .all() as { name: string }[];
    expect(triggers.map((r) => r.name).sort()).toEqual([...EXPECTED_TRIGGERS].sort());
  });

  it('supports Rank 0->5 insert, 13-table reset preserving profiles, and Rank 5->0 full delete', () => {
    // Catalog
    db.prepare(
      `INSERT INTO exercise_catalog (id, external_id, name_en, body_part_en, equipment, primary_muscles_json)
       VALUES ('cat-1', '0001', 'Bench Press', 'chest', 'barbell', '["chest"]')`,
    ).run();
    db.prepare(
      `INSERT INTO exercise_translations_de (exercise_id, name_de, aliases_de)
       VALUES ('cat-1', 'Bankdrücken', 'Benchpress')`,
    ).run();

    // Rank 0
    db.prepare(
      `INSERT INTO profiles (id, user_id, created_at, updated_at) VALUES ('u1', 'u1', ?, ?)`,
    ).run(t, t);

    // Rank 1
    db.prepare(
      `INSERT INTO custom_exercises (id, user_id, name, primary_muscles_json, created_at, updated_at)
       VALUES ('cex-1', 'u1', 'T-Bar Rudern', '["upper_back"]', ?, ?)`,
    ).run(t, t);
    db.prepare(
      `INSERT INTO workout_templates (id, user_id, name, created_at, updated_at)
       VALUES ('tpl-1', 'u1', 'Push', ?, ?)`,
    ).run(t, t);
    db.prepare(
      `INSERT INTO training_plans (id, user_id, name, is_active, created_at, updated_at)
       VALUES ('plan-1', 'u1', 'Main', 1, ?, ?)`,
    ).run(t, t);
    db.prepare(
      `INSERT INTO food_items (id, user_id, name, kcal_per_100, protein_per_100, carbs_per_100, fat_per_100, source, verification_status, created_at, updated_at)
       VALUES ('food-1', 'u1', 'Süßkartoffel', 86, 1.6, 20, 0.1, 'seed', 'verified', ?, ?)`,
    ).run(t, t);

    // Rank 2
    db.prepare(
      `INSERT INTO template_exercises (id, user_id, template_id, exercise_source, catalog_exercise_id, custom_exercise_id, sort_order, created_at, updated_at)
       VALUES ('te-1', 'u1', 'tpl-1', 'catalog', 'cat-1', NULL, 0, ?, ?)`,
    ).run(t, t);
    db.prepare(
      `INSERT INTO plan_revisions (id, user_id, training_plan_id, revision_number, effective_from_date, cycle_start_date, planned_time_local, cycle_length_days, created_at, updated_at)
       VALUES ('rev-1', 'u1', 'plan-1', 1, '2026-12-20', '2026-12-20', '19:30', 4, ?, ?)`,
    ).run(t, t);
    db.prepare(
      `INSERT INTO nutrition_entries (id, user_id, food_item_id, item_name, amount_value, amount_unit, kcal, protein_g, carbs_g, fat_g, source, verification_status, logged_at, logical_date, created_at, updated_at)
       VALUES ('ne-1', 'u1', 'food-1', 'Süßkartoffel', 200, 'g', 172, 3.2, 40, 0.2, 'seed', 'verified', ?, '2026-12-20', ?, ?)`,
    ).run(t, t, t);

    // Rank 3
    db.prepare(
      `INSERT INTO template_sets (id, user_id, template_exercise_id, set_number, created_at, updated_at)
       VALUES ('ts-1', 'u1', 'te-1', 1, ?, ?)`,
    ).run(t, t);
    db.prepare(
      `INSERT INTO plan_revision_slots (id, user_id, plan_revision_id, slot_index, slot_type, template_id, created_at, updated_at)
       VALUES ('slot-1', 'u1', 'rev-1', 0, 'workout', 'tpl-1', ?, ?)`,
    ).run(t, t);
    db.prepare(
      `INSERT INTO plan_overrides (id, user_id, training_plan_id, revision_id, logical_date, override_type, target_slot_index, created_at, updated_at)
       VALUES ('ov-1', 'u1', 'plan-1', 'rev-1', '2026-12-20', 'pull_forward', 0, ?, ?)`,
    ).run(t, t);
    db.prepare(
      `INSERT INTO workout_sessions (id, user_id, template_id, plan_revision_id, plan_slot_index, title, status, started_at, logical_date, created_at, updated_at)
       VALUES ('sess-1', 'u1', 'tpl-1', 'rev-1', 0, 'Push', 'in_progress', ?, '2026-12-20', ?, ?)`,
    ).run(t, t, t);

    // Rank 4
    db.prepare(
      `INSERT INTO session_exercises (id, user_id, session_id, exercise_source, custom_exercise_id, exercise_name_snapshot, sort_order, created_at, updated_at)
       VALUES ('se-1', 'u1', 'sess-1', 'custom', 'cex-1', 'T-Bar Rudern', 0, ?, ?)`,
    ).run(t, t);

    // Rank 5
    db.prepare(
      `INSERT INTO workout_sets (id, user_id, session_exercise_id, set_number, weight_kg, reps, created_at, updated_at)
       VALUES ('ws-1', 'u1', 'se-1', 1, 80, 8, ?, ?)`,
    ).run(t, t);

    // 13-table reset preserves `profiles`.
    for (const table of TRACKING_TABLES_RANK_DESC) {
      db.exec(`DELETE FROM "${table}"`);
    }
    const profileCountAfterReset = db
      .prepare(`SELECT COUNT(*) AS cnt FROM profiles`)
      .get() as { cnt: number };
    expect(profileCountAfterReset.cnt).toBe(1);

    // Full Rank 5 -> 0 wipe removes all 14 tables cleanly.
    for (const table of SYNC_TABLES_RANK_DESC) {
      db.exec(`DELETE FROM "${table}"`);
    }
    const profileCountAfterFull = db
      .prepare(`SELECT COUNT(*) AS cnt FROM profiles`)
      .get() as { cnt: number };
    expect(profileCountAfterFull.cnt).toBe(0);
  });

  it('enforces all partial unique indexes across sessions, plans, sets, revisions, food_items, and outbox', () => {
    // uq_workout_sessions_one_active
    db.prepare(
      `INSERT INTO workout_sessions (id, user_id, title, status, started_at, logical_date, created_at, updated_at)
       VALUES ('s1', 'u1', 'A', 'in_progress', ?, '2026-12-20', ?, ?)`,
    ).run(t, t, t);
    expect(() =>
      db.prepare(
        `INSERT INTO workout_sessions (id, user_id, title, status, started_at, logical_date, created_at, updated_at)
         VALUES ('s2', 'u1', 'B', 'in_progress', ?, '2026-12-20', ?, ?)`,
      ).run(t, t, t),
    ).toThrow(/UNIQUE/);
    db.prepare(`UPDATE workout_sessions SET deleted_at = ? WHERE id = 's1'`).run(t);
    db.prepare(
      `INSERT INTO workout_sessions (id, user_id, title, status, started_at, logical_date, created_at, updated_at)
       VALUES ('s2', 'u1', 'B', 'in_progress', ?, '2026-12-20', ?, ?)`,
    ).run(t, t, t);

    // uq_training_plans_one_active
    db.prepare(
      `INSERT INTO training_plans (id, user_id, name, is_active, created_at, updated_at)
       VALUES ('p1', 'u1', 'A', 1, ?, ?)`,
    ).run(t, t);
    expect(() =>
      db.prepare(
        `INSERT INTO training_plans (id, user_id, name, is_active, created_at, updated_at)
         VALUES ('p2', 'u1', 'B', 1, ?, ?)`,
      ).run(t, t),
    ).toThrow(/UNIQUE/);
    db.prepare(
      `INSERT INTO training_plans (id, user_id, name, is_active, created_at, updated_at)
       VALUES ('p3', 'u1', 'C', 0, ?, ?)`,
    ).run(t, t);

    // uq_plan_revisions_number & uq_plan_revision_slots_idx
    db.prepare(
      `INSERT INTO plan_revisions (id, user_id, training_plan_id, revision_number, effective_from_date, cycle_start_date, cycle_length_days, created_at, updated_at)
       VALUES ('r1', 'u1', 'p1', 1, '2026-12-20', '2026-12-20', 2, ?, ?)`,
    ).run(t, t);
    expect(() =>
      db.prepare(
        `INSERT INTO plan_revisions (id, user_id, training_plan_id, revision_number, effective_from_date, cycle_start_date, cycle_length_days, created_at, updated_at)
         VALUES ('r2', 'u1', 'p1', 1, '2026-12-21', '2026-12-21', 2, ?, ?)`,
      ).run(t, t),
    ).toThrow(/UNIQUE/);
    db.prepare(
      `INSERT INTO plan_revision_slots (id, user_id, plan_revision_id, slot_index, slot_type, created_at, updated_at)
       VALUES ('rs1', 'u1', 'r1', 0, 'rest', ?, ?)`,
    ).run(t, t);
    expect(() =>
      db.prepare(
        `INSERT INTO plan_revision_slots (id, user_id, plan_revision_id, slot_index, slot_type, created_at, updated_at)
         VALUES ('rs2', 'u1', 'r1', 0, 'rest', ?, ?)`,
      ).run(t, t),
    ).toThrow(/UNIQUE/);

    // uq_template_sets_active_slot & uq_workout_sets_active_slot
    db.prepare(
      `INSERT INTO exercise_catalog (id, external_id, name_en, body_part_en, equipment, primary_muscles_json)
       VALUES ('cat-1', '1', 'Squat', 'legs', 'barbell', '["quads"]')`,
    ).run();
    db.prepare(
      `INSERT INTO workout_templates (id, user_id, name, created_at, updated_at)
       VALUES ('t1', 'u1', 'Legs', ?, ?)`,
    ).run(t, t);
    db.prepare(
      `INSERT INTO template_exercises (id, user_id, template_id, exercise_source, catalog_exercise_id, sort_order, created_at, updated_at)
       VALUES ('te1', 'u1', 't1', 'catalog', 'cat-1', 0, ?, ?)`,
    ).run(t, t);
    db.prepare(
      `INSERT INTO template_sets (id, user_id, template_exercise_id, set_number, side, created_at, updated_at)
       VALUES ('ts1', 'u1', 'te1', 1, 'both', ?, ?)`,
    ).run(t, t);
    expect(() =>
      db.prepare(
        `INSERT INTO template_sets (id, user_id, template_exercise_id, set_number, side, created_at, updated_at)
         VALUES ('ts2', 'u1', 'te1', 1, 'both', ?, ?)`,
      ).run(t, t),
    ).toThrow(/UNIQUE/);

    db.prepare(
      `INSERT INTO session_exercises (id, user_id, session_id, exercise_source, catalog_exercise_id, exercise_name_snapshot, sort_order, created_at, updated_at)
       VALUES ('se1', 'u1', 's2', 'catalog', 'cat-1', 'Kniebeuge', 0, ?, ?)`,
    ).run(t, t);
    db.prepare(
      `INSERT INTO workout_sets (id, user_id, session_exercise_id, set_number, side, created_at, updated_at)
       VALUES ('ws1', 'u1', 'se1', 1, 'left', ?, ?)`,
    ).run(t, t);
    expect(() =>
      db.prepare(
        `INSERT INTO workout_sets (id, user_id, session_exercise_id, set_number, side, created_at, updated_at)
         VALUES ('ws2', 'u1', 'se1', 1, 'left', ?, ?)`,
      ).run(t, t),
    ).toThrow(/UNIQUE/);
    db.prepare(`UPDATE workout_sets SET deleted_at = ? WHERE id = 'ws1'`).run(t);
    db.prepare(
      `INSERT INTO workout_sets (id, user_id, session_exercise_id, set_number, side, created_at, updated_at)
       VALUES ('ws2', 'u1', 'se1', 1, 'left', ?, ?)`,
    ).run(t, t);

    // uq_food_items_user_barcode & uq_food_items_user_seed (tenant-scoped)
    db.prepare(
      `INSERT INTO food_items (id, user_id, seed_key, barcode, name, kcal_per_100, protein_per_100, carbs_per_100, fat_per_100, source, verification_status, created_at, updated_at)
       VALUES ('f1', 'u1', 'oats', '4001234567890', 'Hafer', 370, 13, 59, 7, 'seed', 'verified', ?, ?)`,
    ).run(t, t);
    // Same barcode/seed for a different tenant is permitted.
    db.prepare(
      `INSERT INTO food_items (id, user_id, seed_key, barcode, name, kcal_per_100, protein_per_100, carbs_per_100, fat_per_100, source, verification_status, created_at, updated_at)
       VALUES ('f2', 'u2', 'oats', '4001234567890', 'Hafer', 370, 13, 59, 7, 'seed', 'verified', ?, ?)`,
    ).run(t, t);
    expect(() =>
      db.prepare(
        `INSERT INTO food_items (id, user_id, barcode, name, kcal_per_100, protein_per_100, carbs_per_100, fat_per_100, source, verification_status, created_at, updated_at)
         VALUES ('f3', 'u1', '4001234567890', 'Dup', 100, 1, 1, 1, 'manual', 'verified', ?, ?)`,
      ).run(t, t),
    ).toThrow(/UNIQUE/);
    expect(() =>
      db.prepare(
        `INSERT INTO food_items (id, user_id, seed_key, name, kcal_per_100, protein_per_100, carbs_per_100, fat_per_100, source, verification_status, created_at, updated_at)
         VALUES ('f4', 'u1', 'oats', 'Dup', 100, 1, 1, 1, 'seed', 'verified', ?, ?)`,
      ).run(t, t),
    ).toThrow(/UNIQUE/);

    // uq_sync_outbox_pending: parallel in_flight + pending allowed, duplicate pending rejected
    db.prepare(
      `INSERT INTO sync_outbox (id, user_id, table_name, record_id, operation, payload_json, priority_rank, available_at_ms, status, created_at, updated_at)
       VALUES ('ob1', 'u1', 'food_items', 'f1', 'upsert', '{}', 1, ?, 'in_flight', ?, ?)`,
    ).run(t, t, t);
    db.prepare(
      `INSERT INTO sync_outbox (id, user_id, table_name, record_id, operation, payload_json, priority_rank, available_at_ms, status, created_at, updated_at)
       VALUES ('ob2', 'u1', 'food_items', 'f1', 'upsert', '{}', 1, ?, 'pending', ?, ?)`,
    ).run(t, t, t);
    expect(() =>
      db.prepare(
        `INSERT INTO sync_outbox (id, user_id, table_name, record_id, operation, payload_json, priority_rank, available_at_ms, status, created_at, updated_at)
         VALUES ('ob3', 'u1', 'food_items', 'f1', 'upsert', '{}', 1, ?, 'pending', ?, ?)`,
      ).run(t, t, t),
    ).toThrow(/UNIQUE/);
  });

  it('enforces GLOB HH:MM, XOR checks, JSON array checks, slot bounds, and sync_cursors 14-table CHECK', () => {
    db.prepare(
      `INSERT INTO training_plans (id, user_id, name, is_active, created_at, updated_at)
       VALUES ('p1', 'u1', 'Plan', 1, ?, ?)`,
    ).run(t, t);

    // Valid HH:MM values
    const validTimes: (string | null)[] = [null, '00:00', '09:59', '19:30', '23:59'];
    validTimes.forEach((time, idx) => {
      db.prepare(
        `INSERT INTO plan_revisions (id, user_id, training_plan_id, revision_number, effective_from_date, cycle_start_date, planned_time_local, cycle_length_days, created_at, updated_at)
         VALUES (?, 'u1', 'p1', ?, '2026-12-20', '2026-12-20', ?, 4, ?, ?)`,
      ).run(`rv-${idx}`, idx + 1, time, t, t);
    });

    // Invalid HH:MM values
    const invalidTimes = ['24:00', '23:60', '9:30', '09:30:00', 'ab:cd', '12:5'];
    invalidTimes.forEach((time, idx) => {
      expect(() =>
        db.prepare(
          `INSERT INTO plan_revisions (id, user_id, training_plan_id, revision_number, effective_from_date, cycle_start_date, planned_time_local, cycle_length_days, created_at, updated_at)
           VALUES (?, 'u1', 'p1', ?, '2026-12-20', '2026-12-20', ?, 4, ?, ?)`,
        ).run(`bad-${idx}`, 100 + idx, time, t, t),
      ).toThrow(/CHECK/);
    });

    // plan_revision_slots XOR
    expect(() =>
      db.prepare(
        `INSERT INTO plan_revision_slots (id, user_id, plan_revision_id, slot_index, slot_type, template_id, created_at, updated_at)
         VALUES ('bad-slot', 'u1', 'rv-0', 0, 'workout', NULL, ?, ?)`,
      ).run(t, t),
    ).toThrow(/CHECK/);

    // template_exercises & session_exercises XOR
    db.prepare(
      `INSERT INTO workout_templates (id, user_id, name, created_at, updated_at) VALUES ('t1', 'u1', 'T', ?, ?)`,
    ).run(t, t);
    db.prepare(
      `INSERT INTO exercise_catalog (id, external_id, name_en, body_part_en, equipment, primary_muscles_json)
       VALUES ('cardio-1', '99', 'Jumping Jack', 'cardio', 'body weight', '[]')`,
    ).run(); // empty array allowed on exercise_catalog!
    db.prepare(
      `INSERT INTO custom_exercises (id, user_id, name, primary_muscles_json, created_at, updated_at)
       VALUES ('ce1', 'u1', 'Custom', '["biceps"]', ?, ?)`,
    ).run(t, t);
    expect(() =>
      db.prepare(
        `INSERT INTO custom_exercises (id, user_id, name, primary_muscles_json, created_at, updated_at)
         VALUES ('ce-empty', 'u1', 'Empty', '[]', ?, ?)`,
      ).run(t, t),
    ).toThrow(/CHECK/);
    expect(() =>
      db.prepare(
        `INSERT INTO template_exercises (id, user_id, template_id, exercise_source, catalog_exercise_id, custom_exercise_id, sort_order, created_at, updated_at)
         VALUES ('bad-te', 'u1', 't1', 'catalog', 'cardio-1', 'ce1', 0, ?, ?)`,
      ).run(t, t),
    ).toThrow(/CHECK/);

    db.prepare(
      `INSERT INTO workout_sessions (id, user_id, title, status, started_at, logical_date, created_at, updated_at)
       VALUES ('s1', 'u1', 'S', 'in_progress', ?, '2026-12-20', ?, ?)`,
    ).run(t, t, t);
    expect(() =>
      db.prepare(
        `INSERT INTO session_exercises (id, user_id, session_id, exercise_source, catalog_exercise_id, custom_exercise_id, exercise_name_snapshot, sort_order, created_at, updated_at)
         VALUES ('bad-se', 'u1', 's1', 'custom', NULL, NULL, 'X', 0, ?, ?)`,
      ).run(t, t),
    ).toThrow(/CHECK/);

    // plan_overrides.target_slot_index >= 0
    expect(() =>
      db.prepare(
        `INSERT INTO plan_overrides (id, user_id, training_plan_id, revision_id, logical_date, override_type, target_slot_index, created_at, updated_at)
         VALUES ('bad-ov', 'u1', 'p1', 'rv-0', '2026-12-20', 'pull_forward', -1, ?, ?)`,
      ).run(t, t),
    ).toThrow(/CHECK/);

    // sync_cursors.table_name 14-table CHECK
    db.prepare(
      `INSERT INTO sync_cursors (user_id, table_name, updated_at) VALUES ('u1', 'profiles', ?)`,
    ).run(t);
    expect(() =>
      db.prepare(
        `INSERT INTO sync_cursors (user_id, table_name, updated_at) VALUES ('u1', 'friendships', ?)`,
      ).run(t),
    ).toThrow(/CHECK/);
    expect(() =>
      db.prepare(
        `INSERT INTO sync_cursors (user_id, table_name, updated_at) VALUES ('u1', 'exercise_catalog', ?)`,
      ).run(t),
    ).toThrow(/CHECK/);
  });

  it('supports dual-folded German FTS5 queries, special chars, operators, soft-delete/resurrection, and catalog cascade triggers', () => {
    // Food items
    db.prepare(
      `INSERT INTO food_items (id, user_id, name, brand, kcal_per_100, protein_per_100, carbs_per_100, fat_per_100, source, verification_status, created_at, updated_at)
       VALUES
         ('f-sweet', 'u1', 'Süßkartoffel', 'Bio', 86, 1.6, 20, 0.1, 'seed', 'verified', ?, ?),
         ('f-granny', 'u1', 'GROẞMUTTER Brot', 'Bäckerei', 240, 8, 45, 2, 'manual', 'verified', ?, ?),
         ('f-mill', 'u1', 'Mühle Haferflocken', 'Alnatura', 370, 13, 59, 7, 'seed', 'verified', ?, ?),
         ('f-oil', 'u1', 'Oliven Öl', 'Olivenöl', 884, 0, 0, 100, 'seed', 'verified', ?, ?),
         ('f-apple', 'u1', 'Äpfel', 'Regional', 52, 0.3, 14, 0.2, 'seed', 'verified', ?, ?),
         ('f-drink', 'u1', 'Cola 0,33l', 'Test', 42, 0, 10.6, 0, 'manual', 'verified', ?, ?)`,
    ).run(t, t, t, t, t, t, t, t, t, t, t, t);

    expect(queryFoods(db, 'u1', 'Süßkartoffel')).toContain('f-sweet');
    expect(queryFoods(db, 'u1', 'Susskartoffel')).toContain('f-sweet');
    expect(queryFoods(db, 'u1', 'Suesskartoffel')).toContain('f-sweet');
    expect(queryFoods(db, 'u1', 'GROẞMUTTER')).toContain('f-granny');
    expect(queryFoods(db, 'u1', 'grossmutter')).toContain('f-granny');
    expect(queryFoods(db, 'u1', 'muehle')).toContain('f-mill');
    expect(queryFoods(db, 'u1', 'oel')).toContain('f-oil');
    expect(queryFoods(db, 'u1', 'olivenoel')).toContain('f-oil');
    expect(queryFoods(db, 'u1', 'aepfel')).toContain('f-apple');
    expect(queryFoods(db, 'u1', '0,33l')).toContain('f-drink');

    // Tenant isolation
    expect(queryFoods(db, 'u2', 'Süßkartoffel')).toEqual([]);

    // Soft-delete removes from FTS5, resurrection re-inserts
    db.prepare(`UPDATE food_items SET deleted_at = ? WHERE id = 'f-sweet'`).run(t + 1);
    expect(queryFoods(db, 'u1', 'Süßkartoffel')).toEqual([]);
    db.prepare(`UPDATE food_items SET deleted_at = NULL WHERE id = 'f-sweet'`).run();
    expect(queryFoods(db, 'u1', 'Suesskartoffel')).toContain('f-sweet');

    // Catalog + custom exercises
    db.prepare(
      `INSERT INTO exercise_catalog (id, external_id, name_en, body_part_en, equipment, primary_muscles_json)
       VALUES ('cat-1', '001', 'T-Bar Row 90°', 'back', 'barbell 12"', '["upper_back"]')`,
    ).run();
    db.prepare(
      `INSERT INTO exercise_translations_de (exercise_id, name_de, aliases_de)
       VALUES ('cat-1', 'Füßetraining', 'T-Bar NOT AND OR NEAR')`,
    ).run();

    expect(queryExercises(db, 'u1', 'fuessetraining')).toContain('cat-1');
    expect(queryExercises(db, 'u1', '12"')).toContain('cat-1');
    expect(queryExercises(db, 'u1', 'T-Bar')).toContain('cat-1');
    expect(queryExercises(db, 'u1', '90°')).toContain('cat-1');
    expect(queryExercises(db, 'u1', 'NOT')).toContain('cat-1');
    expect(queryExercises(db, 'u1', 'AND')).toContain('cat-1');
    expect(queryExercises(db, 'u1', 'OR')).toContain('cat-1');
    expect(queryExercises(db, 'u1', 'NEAR')).toContain('cat-1');

    // trg_ex_de_au
    db.prepare(
      `UPDATE exercise_translations_de SET name_de = 'Wadenheben' WHERE exercise_id = 'cat-1'`,
    ).run();
    expect(queryExercises(db, 'u1', 'Wadenheben')).toContain('cat-1');
    expect(queryExercises(db, 'u1', 'fuessetraining')).toEqual([]);

    // trg_ex_cat_au
    db.prepare(
      `UPDATE exercise_catalog SET name_en = 'Standing Calf Raise' WHERE id = 'cat-1'`,
    ).run();
    expect(queryExercises(db, 'u1', 'Standing Calf')).toContain('cat-1');

    // exercise_catalog cascade delete fires trg_ex_de_ad and removes FTS row
    db.prepare(`DELETE FROM exercise_catalog WHERE id = 'cat-1'`).run();
    expect(queryExercises(db, 'u1', 'Wadenheben')).toEqual([]);
  });

  it('handles multi-word German FTS5 queries containing ß/ẞ in any position and strips NUL bytes', () => {
    db.prepare(
      `INSERT INTO food_items (id, user_id, name, brand, kcal_per_100, protein_per_100, carbs_per_100, fat_per_100, source, verification_status, created_at, updated_at)
       VALUES
         ('f-sweet-pot', 'u1', 'Süße Kartoffel', 'Großmarkt', 80, 2, 18, 0.1, 'manual', 'verified', ?, ?),
         ('f-mid', 'u1', 'Bio Süße Kartoffel', 'Alnatura', 82, 2, 19, 0.1, 'manual', 'verified', ?, ?),
         ('f-weiss', 'u1', 'Weißbrot', 'Bio Bäckerei', 260, 8, 50, 2, 'manual', 'verified', ?, ?),
         ('f-single', 'u1', 'Süßkartoffel', 'Regional', 86, 1.6, 20, 0.1, 'seed', 'verified', ?, ?)`,
    ).run(t, t, t, t, t, t, t, t);

    // ß/ẞ in first, middle, last, and multiple token positions (must use explicit AND).
    expect(queryFoods(db, 'u1', 'Süß kartoffel')).toEqual(['f-mid', 'f-sweet-pot']);
    expect(queryFoods(db, 'u1', 'Kartoffel Süß')).toEqual(['f-mid', 'f-sweet-pot']);
    expect(queryFoods(db, 'u1', 'Bio Süß kartoffel')).toEqual(['f-mid']);
    expect(queryFoods(db, 'u1', 'Süße GROẞ')).toEqual(['f-sweet-pot']);
    expect(queryFoods(db, 'u1', 'Weißbrot bio')).toEqual(['f-weiss']);

    // NUL bytes must be stripped cleanly without throwing `unterminated string`.
    expect(buildFtsMatchQuery('\u0000')).toBeNull();
    expect(queryFoods(db, 'u1', '\u0000')).toEqual([]);
    expect(queryFoods(db, 'u1', 'foo\u0000bar')).toEqual([]);
    expect(queryFoods(db, 'u1', 'Süß\u0000kartoffel')).toEqual(['f-single']);
  });

  it('keeps FTS5 row count at 1 after INSERT OR REPLACE when PRAGMA recursive_triggers = ON', () => {
    db.exec('PRAGMA recursive_triggers = ON;');
    const pragmaRow = db.prepare(`PRAGMA recursive_triggers`).get() as {
      recursive_triggers: number;
    };
    expect(pragmaRow.recursive_triggers).toBe(1);

    // food_items INSERT OR REPLACE
    db.prepare(
      `INSERT OR REPLACE INTO food_items (id, user_id, name, brand, kcal_per_100, protein_per_100, carbs_per_100, fat_per_100, source, verification_status, created_at, updated_at)
       VALUES ('f-rep', 'u1', 'Altes Müsli', 'Marke', 350, 10, 60, 6, 'manual', 'verified', ?, ?)`,
    ).run(t, t);
    db.prepare(
      `INSERT OR REPLACE INTO food_items (id, user_id, name, brand, kcal_per_100, protein_per_100, carbs_per_100, fat_per_100, source, verification_status, created_at, updated_at)
       VALUES ('f-rep', 'u1', 'Neues Müsli', 'Marke', 360, 11, 61, 6, 'manual', 'verified', ?, ?)`,
    ).run(t, t + 1);

    const foodFtsCount = db
      .prepare(`SELECT COUNT(*) AS cnt FROM food_items_fts WHERE food_item_id = 'f-rep'`)
      .get() as { cnt: number };
    expect(foodFtsCount.cnt).toBe(1);
    expect(queryFoods(db, 'u1', 'Altes')).toEqual([]);
    expect(queryFoods(db, 'u1', 'Neues')).toEqual(['f-rep']);

    // exercise_translations_de INSERT OR REPLACE
    db.prepare(
      `INSERT INTO exercise_catalog (id, external_id, name_en, body_part_en, equipment, primary_muscles_json)
       VALUES ('cat-rep', '777', 'Row', 'back', 'barbell', '["upper_back"]')`,
    ).run();
    db.prepare(
      `INSERT OR REPLACE INTO exercise_translations_de (exercise_id, name_de, aliases_de)
       VALUES ('cat-rep', 'Altes Rudern', 'Alt')`,
    ).run();
    db.prepare(
      `INSERT OR REPLACE INTO exercise_translations_de (exercise_id, name_de, aliases_de)
       VALUES ('cat-rep', 'Neues Rudern', 'Neu')`,
    ).run();

    const exFtsCount = db
      .prepare(`SELECT COUNT(*) AS cnt FROM exercises_fts WHERE exercise_key = 'cat-rep'`)
      .get() as { cnt: number };
    expect(exFtsCount.cnt).toBe(1);
    expect(queryExercises(db, 'u1', 'Altes')).toEqual([]);
    expect(queryExercises(db, 'u1', 'Neues')).toEqual(['cat-rep']);
  });
});
