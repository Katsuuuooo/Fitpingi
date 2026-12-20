import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  BACKOFF_BASE_MS,
  BACKOFF_CAP_MS,
  computeAvailableAtMs,
  computeBackoffMs,
  DEBOUNCE_MS_WORKOUT_SETS,
  deserializeRowForSqlite,
  enqueueOutboxItem,
  getPendingOutboxCount,
  isSyncTableName,
  nextMonotonicUpdatedAt,
  serializeRowForPostgres,
  sortRowsTombstoneFirst,
  SYNC_TABLE_RANKS,
  SYNC_TABLES_RANK_ASC,
  SYNC_TABLES_RANK_DESC,
  TRACKING_TABLES_RANK_DESC,
  type SqliteBindValue,
  type SqliteExecutorLike,
  type SyncTableName,
} from '@/sync/outbox';

const EXPECTED_RANKS: Record<SyncTableName, number> = {
  profiles: 0,
  custom_exercises: 1,
  workout_templates: 1,
  training_plans: 1,
  food_items: 1,
  template_exercises: 2,
  plan_revisions: 2,
  nutrition_entries: 2,
  template_sets: 3,
  plan_revision_slots: 3,
  plan_overrides: 3,
  workout_sessions: 3,
  session_exercises: 4,
  workout_sets: 5,
};

function createMigratedSqlite(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  const migDir = path.resolve(process.cwd(), 'src/db/migrations');
  for (const file of ['0000_shiny_tarantula.sql', '0001_fts5_dual_folded.sql']) {
    const raw = fs.readFileSync(path.join(migDir, file), 'utf8');
    const statements = raw
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    for (const stmt of statements) {
      db.exec(stmt);
    }
  }
  return db;
}

function wrapSqliteExecutor(db: DatabaseSync): SqliteExecutorLike {
  return {
    async runAsync(source: string, ...params: SqliteBindValue[]) {
      return db.prepare(source).run(...params);
    },
    async getFirstAsync<T = Record<string, unknown>>(
      source: string,
      ...params: SqliteBindValue[]
    ) {
      const row = db.prepare(source).get(...params);
      return (row as T | undefined) ?? null;
    },
  };
}

describe('sync outbox topology and pure helpers', () => {
  it('defines exact 6-rank FK-DAG mapping across all 14 synced tables', () => {
    expect(SYNC_TABLE_RANKS).toEqual(EXPECTED_RANKS);
    expect(Object.keys(SYNC_TABLE_RANKS)).toHaveLength(14);
    expect(SYNC_TABLES_RANK_ASC).toHaveLength(14);
    expect(SYNC_TABLES_RANK_DESC).toHaveLength(14);
    expect(TRACKING_TABLES_RANK_DESC).toHaveLength(13);

    expect(new Set(SYNC_TABLES_RANK_ASC)).toEqual(new Set(Object.keys(EXPECTED_RANKS)));
    expect(new Set(SYNC_TABLES_RANK_DESC)).toEqual(new Set(Object.keys(EXPECTED_RANKS)));
    expect(TRACKING_TABLES_RANK_DESC).not.toContain('profiles');
    expect(SYNC_TABLES_RANK_DESC.at(-1)).toBe('profiles');

    // ASC must be monotonically non-decreasing in rank.
    for (let i = 1; i < SYNC_TABLES_RANK_ASC.length; i += 1) {
      expect(SYNC_TABLE_RANKS[SYNC_TABLES_RANK_ASC[i]]).toBeGreaterThanOrEqual(
        SYNC_TABLE_RANKS[SYNC_TABLES_RANK_ASC[i - 1]],
      );
    }

    // DESC must follow exact FK subtree child -> parent wipe order matching Postgres RPCs.
    expect(SYNC_TABLES_RANK_DESC).toEqual([
      'workout_sets',
      'session_exercises',
      'workout_sessions',
      'plan_overrides',
      'plan_revision_slots',
      'plan_revisions',
      'training_plans',
      'template_sets',
      'template_exercises',
      'workout_templates',
      'custom_exercises',
      'nutrition_entries',
      'food_items',
      'profiles',
    ]);
    expect(TRACKING_TABLES_RANK_DESC).toEqual(SYNC_TABLES_RANK_DESC.slice(0, 13));

    expect(isSyncTableName('profiles')).toBe(true);
    expect(isSyncTableName('workout_sets')).toBe(true);
    expect(isSyncTableName('exercise_catalog')).toBe(false);
    expect(isSyncTableName('friendships')).toBe(false);
    expect(isSyncTableName('ai_daily_usage')).toBe(false);
  });

  it('computes immediate vs 2500ms debounced available_at_ms correctly', () => {
    const now = 1_700_000_000_000;
    expect(DEBOUNCE_MS_WORKOUT_SETS).toBe(2500);

    expect(computeAvailableAtMs('workout_sets', now)).toBe(now + 2500);
    expect(computeAvailableAtMs('workout_sets', now, { structural: false })).toBe(
      now + 2500,
    );
    expect(computeAvailableAtMs('workout_sets', now, { structural: true })).toBe(now);
    expect(computeAvailableAtMs('workout_sets', now, { isTombstone: true })).toBe(now);

    for (const table of SYNC_TABLES_RANK_ASC) {
      if (table !== 'workout_sets') {
        expect(computeAvailableAtMs(table, now)).toBe(now);
      }
    }
  });

  it('sorts tombstones (Tier 0) before deactivated rows (Tier 1) before active rows (Tier 2)', () => {
    const rows = [
      {
        id: 'active-late',
        table_name: 'workout_sessions',
        priority_rank: 3,
        status: 'pending', // outer sync_outbox.status!
        payload_json: JSON.stringify({ status: 'in_progress', deleted_at: null }),
        available_at_ms: 200,
        created_at: 20,
      },
      {
        id: 'deactivated-session',
        table_name: 'workout_sessions',
        priority_rank: 3,
        status: 'pending', // outer sync_outbox.status must NOT shadow payload status
        payload_json: JSON.stringify({ status: 'completed', deleted_at: null }),
        available_at_ms: 300,
        created_at: 30,
      },
      {
        id: 'tombstone-session',
        table_name: 'workout_sessions',
        priority_rank: 3,
        status: 'pending',
        payload_json: JSON.stringify({ status: 'in_progress', deleted_at: 999 }),
        available_at_ms: 400,
        created_at: 40,
      },
      {
        id: 'active-early',
        table_name: 'workout_sessions',
        priority_rank: 3,
        status: 'pending',
        payload_json: JSON.stringify({ status: 'in_progress', deleted_at: null }),
        available_at_ms: 100,
        created_at: 10,
      },
      {
        id: 'rank-0-profile',
        table_name: 'profiles',
        priority_rank: 0,
        status: 'pending',
        payload_json: JSON.stringify({ deleted_at: null }),
        available_at_ms: 900,
        created_at: 90,
      },
    ];

    const sorted = sortRowsTombstoneFirst(rows);
    expect(sorted.map((r) => r.id)).toEqual([
      'rank-0-profile',
      'tombstone-session',
      'deactivated-session',
      'active-early',
      'active-late',
    ]);

    // Training plans: is_active = false/0 (including inside payload_json) sorts as Tier 1.
    const plans = [
      {
        id: 'plan-active',
        table_name: 'training_plans',
        status: 'pending',
        payload_json: JSON.stringify({ is_active: true, deleted_at: null }),
        available_at_ms: 1,
        created_at: 1,
      },
      {
        id: 'plan-inactive',
        table_name: 'training_plans',
        status: 'pending',
        payload_json: JSON.stringify({ is_active: false, deleted_at: null }),
        available_at_ms: 10,
        created_at: 10,
      },
      {
        id: 'plan-inactive-int',
        table_name: 'training_plans',
        is_active: 0,
        deleted_at: null,
        available_at_ms: 20,
        created_at: 20,
      },
      {
        id: 'plan-deleted',
        table_name: 'training_plans',
        status: 'pending',
        payload_json: JSON.stringify({ is_active: true, deleted_at: '2026-12-20T00:00:00.000Z' }),
        available_at_ms: 50,
        created_at: 50,
      },
    ];
    expect(sortRowsTombstoneFirst(plans).map((r) => r.id)).toEqual([
      'plan-deleted',
      'plan-inactive',
      'plan-inactive-int',
      'plan-active',
    ]);

    // Tie-break by created_at when available_at_ms matches.
    const ties = [
      { id: 'b', table_name: 'food_items', available_at_ms: 100, created_at: 20 },
      { id: 'a', table_name: 'food_items', available_at_ms: 100, created_at: 10 },
    ];
    expect(sortRowsTombstoneFirst(ties).map((r) => r.id)).toEqual(['a', 'b']);
  });

  it('computes exponential backoff with base 2000ms and cap 300000ms', () => {
    expect(BACKOFF_BASE_MS).toBe(2000);
    expect(BACKOFF_CAP_MS).toBe(300_000);
    expect(computeBackoffMs(0)).toBe(2000);
    expect(computeBackoffMs(1)).toBe(2000);
    expect(computeBackoffMs(2)).toBe(4000);
    expect(computeBackoffMs(3)).toBe(8000);
    expect(computeBackoffMs(4)).toBe(16_000);
    expect(computeBackoffMs(8)).toBe(256_000);
    expect(computeBackoffMs(9)).toBe(300_000);
    expect(computeBackoffMs(100)).toBe(300_000);
    expect(computeBackoffMs(Number.NaN)).toBe(2000);
  });

  it('guarantees strictly monotonic updated_at timestamps', () => {
    expect(nextMonotonicUpdatedAt(null, 1000)).toBe(1000);
    expect(nextMonotonicUpdatedAt(undefined, 1000)).toBe(1000);
    expect(nextMonotonicUpdatedAt(900, 1000)).toBe(1000);
    expect(nextMonotonicUpdatedAt(1000, 1000)).toBe(1001);
    expect(nextMonotonicUpdatedAt(5000, 1000)).toBe(5001);
  });

  it('round-trips serializeRowForPostgres and deserializeRowForSqlite across key tables', () => {
    const t0 = 1_766_240_000_000;
    const t0Iso = new Date(t0).toISOString();

    // profiles
    const profileSqlite = {
      id: 'u1',
      user_id: 'u1',
      birth_date: '1995-06-15',
      is_calorie_manual_override: 1,
      is_protein_fixed: 1,
      is_carbs_fixed: 0,
      is_fat_fixed: 0,
      onboarding_completed_at: t0,
      created_at: t0,
      updated_at: t0 + 1,
      deleted_at: null,
      server_synced_at: '2026-12-20T12:00:00.123456Z',
    };
    const profilePg = serializeRowForPostgres('profiles', profileSqlite);
    expect(profilePg).not.toHaveProperty('server_synced_at');
    expect(profilePg.birth_date).toBe('1995-06-15');
    expect(profilePg.is_calorie_manual_override).toBe(true);
    expect(profilePg.is_protein_fixed).toBe(true);
    expect(profilePg.is_carbs_fixed).toBe(false);
    expect(profilePg.onboarding_completed_at).toBe(t0Iso);
    expect(profilePg.deleted_at).toBeNull();

    const profileBack = deserializeRowForSqlite('profiles', {
      ...profilePg,
      server_synced_at: '2026-12-20T12:01:00.000000Z',
    });
    expect(profileBack).not.toHaveProperty('server_synced_at');
    expect(profileBack.is_calorie_manual_override).toBe(1);
    expect(profileBack.is_carbs_fixed).toBe(0);
    expect(profileBack.onboarding_completed_at).toBe(t0);
    expect(profileBack.birth_date).toBe('1995-06-15');

    // custom_exercises (muscle array column rename + validation)
    const customSqlite = {
      id: 'ex1',
      user_id: 'u1',
      name: 'Landmine Press',
      primary_muscles_json: JSON.stringify(['front_delts', 'chest']),
      secondary_muscles_json: JSON.stringify(['triceps']),
      created_at: t0,
      updated_at: t0,
      deleted_at: null,
    };
    const customPg = serializeRowForPostgres('custom_exercises', customSqlite);
    expect(customPg).not.toHaveProperty('primary_muscles_json');
    expect(customPg).not.toHaveProperty('secondary_muscles_json');
    expect(customPg.primary_muscles).toEqual(['front_delts', 'chest']);
    expect(customPg.secondary_muscles).toEqual(['triceps']);

    const customBack = deserializeRowForSqlite('custom_exercises', customPg);
    expect(customBack).not.toHaveProperty('primary_muscles');
    expect(customBack.primary_muscles_json).toBe(
      JSON.stringify(['front_delts', 'chest']),
    );
    expect(customBack.secondary_muscles_json).toBe(JSON.stringify(['triceps']));

    expect(() =>
      serializeRowForPostgres('custom_exercises', {
        ...customSqlite,
        primary_muscles_json: '[]',
      }),
    ).toThrow(RangeError);
    expect(() =>
      serializeRowForPostgres('custom_exercises', {
        ...customSqlite,
        primary_muscles_json: '["invalid_muscle"]',
      }),
    ).toThrow(RangeError);

    // workout_sessions (timer_ends_at_ms MUST stay integer bigint, NOT ISO string!)
    const timerEndMs = t0 + 90_000;
    const sessionSqlite = {
      id: 's1',
      user_id: 'u1',
      status: 'in_progress',
      started_at: t0,
      logical_date: '2026-12-20',
      completed_at: null,
      timer_ends_at_ms: timerEndMs,
      created_at: t0,
      updated_at: t0,
      deleted_at: null,
    };
    const sessionPg = serializeRowForPostgres('workout_sessions', sessionSqlite);
    expect(typeof sessionPg.timer_ends_at_ms).toBe('number');
    expect(sessionPg.timer_ends_at_ms).toBe(timerEndMs);
    expect(sessionPg.started_at).toBe(t0Iso);
    expect(sessionPg.logical_date).toBe('2026-12-20');
    const sessionBack = deserializeRowForSqlite('workout_sessions', sessionPg);
    expect(sessionBack.timer_ends_at_ms).toBe(timerEndMs);
    expect(sessionBack.started_at).toBe(t0);

    // training_plans (0/1 <-> boolean)
    const planPg = serializeRowForPostgres('training_plans', {
      id: 'p1',
      user_id: 'u1',
      name: 'PPL',
      is_active: 1,
      created_at: t0,
      updated_at: t0,
      deleted_at: null,
    });
    expect(planPg.is_active).toBe(true);
    expect(deserializeRowForSqlite('training_plans', planPg).is_active).toBe(1);

    // plan_revisions (*_date stays YYYY-MM-DD)
    const revPg = serializeRowForPostgres('plan_revisions', {
      id: 'r1',
      user_id: 'u1',
      effective_from_date: '2026-12-21',
      cycle_start_date: '2026-12-21',
      planned_time_local: '18:30',
      created_at: t0,
      updated_at: t0,
      deleted_at: null,
    });
    expect(revPg.effective_from_date).toBe('2026-12-21');
    expect(revPg.cycle_start_date).toBe('2026-12-21');
    expect(revPg.planned_time_local).toBe('18:30');

    // workout_sets
    const setPg = serializeRowForPostgres('workout_sets', {
      id: 'ws1',
      user_id: 'u1',
      is_completed: 1,
      completed_at: t0,
      created_at: t0,
      updated_at: t0,
      deleted_at: null,
    });
    expect(setPg.is_completed).toBe(true);
    expect(setPg.completed_at).toBe(t0Iso);
    const setBack = deserializeRowForSqlite('workout_sets', setPg);
    expect(setBack.is_completed).toBe(1);
    expect(setBack.completed_at).toBe(t0);
  });

  it('coalesces pending outbox rows using MIN(available_at_ms) and counts all unsynced statuses', async () => {
    const db = createMigratedSqlite();
    try {
      const exec = wrapSqliteExecutor(db);
      const t0 = 1_766_240_000_000;

      // Debounced workout_sets edit schedules at t0 + 2500.
      await enqueueOutboxItem(exec, {
        id: 'ob-1',
        userId: 'u1',
        tableName: 'workout_sets',
        recordId: 'ws-1',
        row: { id: 'ws-1', user_id: 'u1', reps: 8, is_completed: 0, deleted_at: null },
        nowMs: t0,
        structural: false,
      });

      let row = db
        .prepare(`SELECT available_at_ms, payload_json FROM sync_outbox WHERE record_id = 'ws-1'`)
        .get() as { available_at_ms: number; payload_json: string };
      expect(row.available_at_ms).toBe(t0 + 2500);
      expect(JSON.parse(row.payload_json).reps).toBe(8);

      // Immediate structural edit at t0 + 100 pulls available_at_ms earlier via MIN().
      await enqueueOutboxItem(exec, {
        id: 'ob-2',
        userId: 'u1',
        tableName: 'workout_sets',
        recordId: 'ws-1',
        row: { id: 'ws-1', user_id: 'u1', reps: 10, is_completed: 1, deleted_at: null },
        nowMs: t0 + 100,
        structural: true,
      });

      const countRows = db
        .prepare(`SELECT COUNT(*) AS cnt FROM sync_outbox WHERE user_id = 'u1'`)
        .get() as { cnt: number };
      expect(countRows.cnt).toBe(1);

      row = db
        .prepare(`SELECT available_at_ms, payload_json FROM sync_outbox WHERE record_id = 'ws-1'`)
        .get() as { available_at_ms: number; payload_json: string };
      expect(row.available_at_ms).toBe(t0 + 100);
      expect(JSON.parse(row.payload_json).reps).toBe(10);
      expect(JSON.parse(row.payload_json).is_completed).toBe(true);

      // Add in_flight and failed_permanent rows for u1 plus one pending for u2.
      db.prepare(
        `INSERT INTO sync_outbox (
           id, user_id, table_name, record_id, operation, payload_json,
           priority_rank, available_at_ms, attempt_count, next_retry_at_ms,
           last_error, status, created_at, updated_at
         ) VALUES (?, ?, 'profiles', ?, 'upsert', '{}', 0, ?, 0, 0, NULL, ?, ?, ?)`,
      ).run('ob-inflight', 'u1', 'p-1', t0, 'in_flight', t0, t0);
      db.prepare(
        `INSERT INTO sync_outbox (
           id, user_id, table_name, record_id, operation, payload_json,
           priority_rank, available_at_ms, attempt_count, next_retry_at_ms,
           last_error, status, created_at, updated_at
         ) VALUES (?, ?, 'food_items', ?, 'upsert', '{}', 1, ?, 10, 0, 'err', ?, ?, ?)`,
      ).run('ob-perm', 'u1', 'f-1', t0, 'failed_permanent', t0, t0);
      db.prepare(
        `INSERT INTO sync_outbox (
           id, user_id, table_name, record_id, operation, payload_json,
           priority_rank, available_at_ms, attempt_count, next_retry_at_ms,
           last_error, status, created_at, updated_at
         ) VALUES (?, ?, 'profiles', ?, 'upsert', '{}', 0, ?, 0, 0, NULL, 'pending', ?, ?)`,
      ).run('ob-other', 'u2', 'p-2', t0, t0, t0);

      expect(await getPendingOutboxCount(exec, 'u1')).toBe(3);
      expect(await getPendingOutboxCount(exec, 'u2')).toBe(1);
      expect(await getPendingOutboxCount(exec, 'u3')).toBe(0);
    } finally {
      db.close();
    }
  });

  it('gives payload.deleted_at precedence over outer deleted_at, falls back to SYNC_TABLE_RANKS when priority_rank is omitted, and rejects empty timer_ends_at_ms', () => {
    // Regression: outer deleted_at: null must NOT shadow payload_json.deleted_at.
    const sortedTombstone = sortRowsTombstoneFirst([
      {
        id: 'active',
        table_name: 'food_items',
        deleted_at: null,
        payload_json: JSON.stringify({ deleted_at: null }),
        available_at_ms: 10,
        created_at: 1,
      },
      {
        id: 'tombstone-in-payload',
        table_name: 'food_items',
        deleted_at: null,
        payload_json: JSON.stringify({ deleted_at: '2026-12-20T12:00:00.000Z' }),
        available_at_ms: 999,
        created_at: 99,
      },
    ]);
    expect(sortedTombstone.map((r) => r.id)).toEqual([
      'tombstone-in-payload',
      'active',
    ]);

    // Regression: omitting priority_rank must fall back to SYNC_TABLE_RANKS[table_name], not 0.
    const sortedByInferredRank = sortRowsTombstoneFirst([
      { id: 'set-r5', table_name: 'workout_sets', available_at_ms: 1, created_at: 1 },
      { id: 'ex-r4', table_name: 'session_exercises', available_at_ms: 2, created_at: 2 },
      { id: 'food-r1', table_name: 'food_items', available_at_ms: 3, created_at: 3 },
      { id: 'prof-r0', table_name: 'profiles', available_at_ms: 4, created_at: 4 },
    ]);
    expect(sortedByInferredRank.map((r) => r.id)).toEqual([
      'prof-r0',
      'food-r1',
      'ex-r4',
      'set-r5',
    ]);

    // Regression: empty/whitespace timer_ends_at_ms must throw instead of coercing Number('') === 0.
    for (const badVal of ['', '   ', false, Number.NaN]) {
      expect(() =>
        serializeRowForPostgres('workout_sessions', {
          id: 's1',
          user_id: 'u1',
          timer_ends_at_ms: badVal,
        }),
      ).toThrow(RangeError);
      expect(() =>
        deserializeRowForSqlite('workout_sessions', {
          id: 's1',
          user_id: 'u1',
          timer_ends_at_ms: badVal,
        }),
      ).toThrow(RangeError);
    }

    // Valid numeric 0 and numeric string remain supported.
    expect(
      serializeRowForPostgres('workout_sessions', {
        id: 's1',
        user_id: 'u1',
        timer_ends_at_ms: 0,
      }).timer_ends_at_ms,
    ).toBe(0);
    expect(
      deserializeRowForSqlite('workout_sessions', {
        id: 's1',
        user_id: 'u1',
        timer_ends_at_ms: '1766240090000',
      }).timer_ends_at_ms,
    ).toBe(1_766_240_090_000);
  });
});
