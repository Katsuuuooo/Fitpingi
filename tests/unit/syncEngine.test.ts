import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MMKV_KEYS as REAL_MMKV_KEYS,
  TRACKING_USER_STATE_KEYS as REAL_TRACKING_USER_STATE_KEYS,
} from '@/storage/keys';
import { deleteAccount, logout, resetTrackingData } from '@/sync/accountActions';
import { getPendingOutboxCount } from '@/sync/outbox';
import {
  invalidateAndDrainActiveSync,
  pullTables,
  pushOutbox,
  runFullSync,
} from '@/sync/syncEngine';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type SqlParam = string | number | null | Uint8Array;

interface MockSupabaseHandlers {
  upsert: (
    table: string,
    payload: Record<string, unknown>,
  ) => Promise<{ error: unknown | null }>;
  select: (
    table: string,
    eqFilters: Record<string, unknown>,
  ) => Promise<{ data: Record<string, unknown>[] | null; error: unknown | null }>;
  rpc: (fn: string) => Promise<{ error: unknown | null }>;
  signOut: (opts?: { scope?: string }) => Promise<{ error: unknown | null }>;
}

const mocks = vi.hoisted(() => {
  const userStateMap = new Map<string, string>();
  const appPrefsMap = new Map<string, string>();
  const authSessionMap = new Map<string, string>();

  const state = {
    db: null as DatabaseSync | null,
    txQueue: Promise.resolve() as Promise<unknown>,
    activeTxDepth: 0,
    writesOutsideTx: [] as string[],
    supabaseConfigured: true,
    cancelledNotifications: [] as string[],
    handlers: null as MockSupabaseHandlers | null,
  };

  function makeStorage(map: Map<string, string>) {
    return {
      getString: (key: string) => map.get(key),
      set: (key: string, value: string) => {
        map.set(key, String(value));
      },
      remove: (key: string) => {
        map.delete(key);
      },
      clearAll: () => {
        map.clear();
      },
    };
  }

  const userStateStorage = makeStorage(userStateMap);
  const appPrefsStorage = makeStorage(appPrefsMap);
  const authSessionStorage = makeStorage(authSessionMap);

  function getDb(): DatabaseSync {
    if (!state.db) {
      throw new Error('Test SQLite DB is not initialized');
    }
    return state.db;
  }

  const sqliteDb = {
    async runAsync(source: string, ...params: SqlParam[]) {
      if (state.activeTxDepth < 1) {
        state.writesOutsideTx.push(source.trim().slice(0, 80));
      }
      return getDb().prepare(source).run(...params);
    },
    async getFirstAsync<T = Record<string, unknown>>(
      source: string,
      ...params: SqlParam[]
    ): Promise<T | null> {
      const row = getDb().prepare(source).get(...params);
      return (row as T | undefined) ?? null;
    },
    async getAllAsync<T = Record<string, unknown>>(
      source: string,
      ...params: SqlParam[]
    ): Promise<T[]> {
      return getDb().prepare(source).all(...params) as T[];
    },
    async withTransactionAsync(task: () => Promise<void>) {
      const db = getDb();
      db.exec('BEGIN');
      state.activeTxDepth += 1;
      try {
        await task();
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      } finally {
        state.activeTxDepth -= 1;
      }
    },
  };

  function runInTransaction<T>(fn: () => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      let hasResult = false;
      let result!: T;
      await sqliteDb.withTransactionAsync(async () => {
        result = await fn();
        hasResult = true;
      });
      if (!hasResult) {
        throw new Error('Transaction completed without returning a result.');
      }
      return result;
    };
    const next = state.txQueue.then(run, run);
    state.txQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  function makeSupabaseClient() {
    return {
      from(table: string) {
        return {
          upsert(payload: Record<string, unknown>) {
            return state.handlers!.upsert(table, payload);
          },
          select() {
            const eqFilters: Record<string, unknown> = {};
            const builder = {
              eq(col: string, val: unknown) {
                eqFilters[col] = val;
                return builder;
              },
              order() {
                return builder;
              },
              limit() {
                return builder;
              },
              or() {
                return builder;
              },
              gte() {
                return builder;
              },
              then<TResult1 = { data: Record<string, unknown>[] | null; error: unknown | null }, TResult2 = never>(
                onfulfilled?: ((value: { data: Record<string, unknown>[] | null; error: unknown | null }) => TResult1 | PromiseLike<TResult1>) | null,
                onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
              ) {
                return state.handlers!
                  .select(table, eqFilters)
                  .then(onfulfilled, onrejected);
              },
            };
            return builder;
          },
        };
      },
      rpc(fn: string) {
        return state.handlers!.rpc(fn);
      },
      auth: {
        signOut(opts?: { scope?: string }) {
          return state.handlers!.signOut(opts);
        },
        async getUser() {
          return { data: { user: null } };
        },
      },
    };
  }

  return {
    state,
    userStateMap,
    appPrefsMap,
    authSessionMap,
    userStateStorage,
    appPrefsStorage,
    authSessionStorage,
    sqliteDb,
    runInTransaction,
    makeSupabaseClient,
  };
});

vi.mock('@/db/client', () => ({
  sqliteDb: mocks.sqliteDb,
  runInTransaction: mocks.runInTransaction,
}));

vi.mock('@/storage/mmkv', () => ({
  MMKV_KEYS: REAL_MMKV_KEYS,
  userStateStorage: mocks.userStateStorage,
  clearUserStateOnLogout: () => {
    mocks.userStateStorage.clearAll();
    mocks.authSessionStorage.clearAll();
  },
  clearTrackingUserStateOnReset: () => {
    for (const key of REAL_TRACKING_USER_STATE_KEYS) {
      mocks.userStateStorage.remove(key);
    }
  },
  clearAllStoresOnDelete: () => {
    mocks.appPrefsStorage.clearAll();
    mocks.userStateStorage.clearAll();
    mocks.authSessionStorage.clearAll();
  },
  getSupplementRemindersJson: () => [],
  getPreworkoutNotificationIdsJson: () => [],
}));

vi.mock('@/sync/supabaseClient', () => ({
  getSupabaseClientOrNull: () =>
    mocks.state.supabaseConfigured ? mocks.makeSupabaseClient() : null,
  getSupabaseClient: () => {
    if (!mocks.state.supabaseConfigured) {
      throw new Error('Supabase unconfigured');
    }
    return mocks.makeSupabaseClient();
  },
}));

vi.mock('expo-notifications', () => ({
  cancelScheduledNotificationAsync: async (id: string) => {
    mocks.state.cancelledNotifications.push(id);
  },
}));

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const SESS_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const FOOD_1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ENTRY_1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const T0 = 1_766_240_000_000;

function createMigratedSqlite(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON; PRAGMA recursive_triggers = ON;');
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

function makeRemoteProfile(userId: string, displayName: string, updatedAtMs = T0) {
  const iso = new Date(updatedAtMs).toISOString();
  return {
    id: userId,
    user_id: userId,
    display_name: displayName,
    height_cm: 180,
    weight_kg: 80,
    birth_date: '1995-01-01',
    birth_date_precision: 'full',
    mifflin_variant: 'male',
    activity_level: 'moderate',
    activity_factor: 1.55,
    goal_type: 'maintain',
    goal_offset_kcal: 0,
    calorie_target_kcal: 2500,
    is_calorie_manual_override: false,
    protein_g: 130,
    carbs_g: 300,
    fat_g: 70,
    is_protein_fixed: false,
    is_carbs_fixed: false,
    is_fat_fixed: false,
    default_warmup_rest_sec: 60,
    default_working_rest_sec: 120,
    default_dropset_rest_sec: 45,
    default_failure_rest_sec: 180,
    onboarding_completed_at: iso,
    created_at: iso,
    updated_at: iso,
    deleted_at: null,
    server_synced_at: iso,
  };
}

function makeRemoteSession(userId: string, sessionId: string, title: string, updatedAtMs = T0) {
  const iso = new Date(updatedAtMs).toISOString();
  return {
    id: sessionId,
    user_id: userId,
    template_id: null,
    plan_revision_id: null,
    plan_slot_index: null,
    title,
    status: 'in_progress',
    started_at: iso,
    logical_date: '2026-12-20',
    completed_at: null,
    timer_ends_at_ms: null,
    timer_total_seconds: null,
    timer_active_set_id: null,
    timer_kind: null,
    notes: null,
    created_at: iso,
    updated_at: iso,
    deleted_at: null,
    server_synced_at: iso,
  };
}

function insertOutboxRow(
  db: DatabaseSync,
  params: {
    id: string;
    userId: string;
    tableName: string;
    recordId: string;
    payload: Record<string, unknown>;
    priorityRank: number;
    status: 'pending' | 'in_flight' | 'failed_permanent';
    updatedAt?: number;
    createdAt?: number;
  },
): void {
  const ts = params.updatedAt ?? T0;
  db.prepare(
    `INSERT INTO sync_outbox (
       id, user_id, table_name, record_id, operation, payload_json,
       priority_rank, available_at_ms, attempt_count, next_retry_at_ms,
       last_error, status, created_at, updated_at
     ) VALUES (?, ?, ?, ?, 'upsert', ?, ?, 0, 0, 0, NULL, ?, ?, ?)`,
  ).run(
    params.id,
    params.userId,
    params.tableName,
    params.recordId,
    JSON.stringify(params.payload),
    params.priorityRank,
    params.status,
    params.createdAt ?? ts,
    ts,
  );
}

describe('syncEngine and accountActions concurrency, recovery, and LWW guarantees', () => {
  let db: DatabaseSync;

  beforeEach(async () => {
    await invalidateAndDrainActiveSync();
    db = createMigratedSqlite();
    mocks.state.db = db;
    mocks.state.txQueue = Promise.resolve();
    mocks.state.activeTxDepth = 0;
    mocks.state.writesOutsideTx = [];
    mocks.state.supabaseConfigured = true;
    mocks.state.cancelledNotifications = [];
    mocks.userStateMap.clear();
    mocks.appPrefsMap.clear();
    mocks.authSessionMap.clear();
    mocks.state.handlers = {
      upsert: async () => ({ error: null }),
      select: async () => ({ data: [], error: null }),
      rpc: async () => ({ error: null }),
      signOut: async () => ({ error: null }),
    };
  });

  afterEach(async () => {
    await invalidateAndDrainActiveSync();
    expect(mocks.state.writesOutsideTx).toEqual([]);
    db.close();
    mocks.state.db = null;
  });

  it('Race A: logout() during in-flight pullTables() leaks 0 rows, 0 cursors, and leaves activeSessionId undefined', async () => {
    mocks.userStateStorage.set(REAL_MMKV_KEYS.userState.activeUserId, U1);
    mocks.authSessionStorage.set('sb-session', 'token-u1');

    const profilesGate = createDeferred<{
      data: Record<string, unknown>[] | null;
      error: unknown | null;
    }>();
    const pullStarted = createDeferred<void>();

    mocks.state.handlers!.select = async (table) => {
      if (table === 'profiles') {
        pullStarted.resolve();
        return profilesGate.promise;
      }
      if (table === 'workout_sessions') {
        return { data: [makeRemoteSession(U1, SESS_1, 'Leaked Session')], error: null };
      }
      return { data: [], error: null };
    };

    const pullPromise = pullTables(U1);
    await pullStarted.promise;

    const logoutPromise = logout();
    // Allow logout to invalidate syncEpoch while the HTTP response is still pending.
    await Promise.resolve();
    profilesGate.resolve({
      data: [makeRemoteProfile(U1, 'LEAKED_USER_1')],
      error: null,
    });

    const [pullResult, logoutResult] = await Promise.all([pullPromise, logoutPromise]);
    expect(logoutResult.status).toBe('completed');
    expect(pullResult.skipped).toBe(true);
    expect(pullResult.reason).toBe('cancelled');

    expect((db.prepare(`SELECT COUNT(*) AS cnt FROM profiles`).get() as { cnt: number }).cnt).toBe(0);
    expect((db.prepare(`SELECT COUNT(*) AS cnt FROM workout_sessions`).get() as { cnt: number }).cnt).toBe(0);
    expect((db.prepare(`SELECT COUNT(*) AS cnt FROM sync_cursors`).get() as { cnt: number }).cnt).toBe(0);
    expect(mocks.userStateStorage.getString(REAL_MMKV_KEYS.userState.activeSessionId)).toBeUndefined();
    expect(mocks.userStateStorage.getString(REAL_MMKV_KEYS.userState.activeUserId)).toBeUndefined();
  });

  it('Race B: resetTrackingData() during in-flight pullTables() prevents zombie sessions while preserving profiles and activeUserId', async () => {
    mocks.userStateStorage.set(REAL_MMKV_KEYS.userState.activeUserId, U1);
    mocks.userStateStorage.set(REAL_MMKV_KEYS.userState.activeTimerNotificationId, 'notif-1');
    db.prepare(
      `INSERT INTO profiles (id, user_id, display_name, created_at, updated_at) VALUES (?, ?, 'Kept User', ?, ?)`,
    ).run(U1, U1, T0, T0);

    const sessionsGate = createDeferred<{
      data: Record<string, unknown>[] | null;
      error: unknown | null;
    }>();
    const sessionsStarted = createDeferred<void>();

    mocks.state.handlers!.select = async (table) => {
      if (table === 'workout_sessions') {
        sessionsStarted.resolve();
        return sessionsGate.promise;
      }
      return { data: [], error: null };
    };

    const pullPromise = pullTables(U1);
    await sessionsStarted.promise;

    const resetPromise = resetTrackingData();
    await Promise.resolve();
    sessionsGate.resolve({
      data: [makeRemoteSession(U1, SESS_1, 'Zombie Session')],
      error: null,
    });

    const [pullResult] = await Promise.all([pullPromise, resetPromise]);
    expect(pullResult.skipped).toBe(true);
    expect(pullResult.reason).toBe('cancelled');

    expect((db.prepare(`SELECT COUNT(*) AS cnt FROM workout_sessions`).get() as { cnt: number }).cnt).toBe(0);
    expect((db.prepare(`SELECT COUNT(*) AS cnt FROM profiles`).get() as { cnt: number }).cnt).toBe(1);
    expect(mocks.userStateStorage.getString(REAL_MMKV_KEYS.userState.activeSessionId)).toBeUndefined();
    expect(mocks.userStateStorage.getString(REAL_MMKV_KEYS.userState.activeUserId)).toBe(U1);
    expect(mocks.state.cancelledNotifications).toEqual(['notif-1']);
  });

  it('Race C: runFullSync(U2) during in-flight runFullSync(U1) does not reuse U1 promise and genuinely pulls U2', async () => {
    mocks.userStateStorage.set(REAL_MMKV_KEYS.userState.activeUserId, U1);
    const u1PullStarted = createDeferred<void>();
    const u1PullGate = createDeferred<{
      data: Record<string, unknown>[] | null;
      error: unknown | null;
    }>();
    const pulledProfileUserIds: string[] = [];

    mocks.state.handlers!.select = async (table, eqFilters) => {
      const uid = String(eqFilters.user_id ?? '');
      if (table === 'profiles') {
        pulledProfileUserIds.push(uid);
        if (uid === U1) {
          u1PullStarted.resolve();
          return u1PullGate.promise;
        }
        return { data: [makeRemoteProfile(U2, 'User Two')], error: null };
      }
      return { data: [], error: null };
    };

    const syncU1 = runFullSync(U1);
    await u1PullStarted.promise;

    // Simulate AuthProvider switching activeUserId before starting U2's sync.
    mocks.userStateStorage.set(REAL_MMKV_KEYS.userState.activeUserId, U2);
    const syncU2 = runFullSync(U2);

    u1PullGate.resolve({ data: [makeRemoteProfile(U1, 'LEAKED_U1')], error: null });
    const [res1, res2] = await Promise.all([syncU1, syncU2]);

    expect(res1.userId).toBe(U1);
    expect(res1.cancelled).toBe(true);
    expect(res2.userId).toBe(U2);
    expect(res2.cancelled).toBe(false);
    expect(pulledProfileUserIds).toEqual([U1, U2]);

    const profiles = db
      .prepare(`SELECT id, display_name FROM profiles ORDER BY id ASC`)
      .all() as { id: string; display_name: string }[];
    expect(profiles).toEqual([{ id: U2, display_name: 'User Two' }]);
  });

  it('recovers orphaned in_flight outbox rows and drops stale in_flight when a newer pending row exists', async () => {
    mocks.userStateStorage.set(REAL_MMKV_KEYS.userState.activeUserId, U1);
    const pushedPayloads: Record<string, unknown>[] = [];
    mocks.state.handlers!.upsert = async (_table, payload) => {
      pushedPayloads.push(payload);
      return { error: null };
    };

    // Case 1: single orphaned in_flight row with no newer pending row.
    insertOutboxRow(db, {
      id: 'ob-orphan',
      userId: U1,
      tableName: 'profiles',
      recordId: U1,
      payload: makeRemoteProfile(U1, 'Recovered Profile'),
      priorityRank: 0,
      status: 'in_flight',
    });

    const res1 = await pushOutbox(U1);
    expect(res1.pushed).toBe(1);
    expect(await getPendingOutboxCount(mocks.sqliteDb, U1)).toBe(0);
    expect(pushedPayloads).toHaveLength(1);
    expect(pushedPayloads[0].display_name).toBe('Recovered Profile');

    // Case 2: orphaned in_flight row + newer pending row for the same key.
    pushedPayloads.length = 0;
    insertOutboxRow(db, {
      id: 'ob-stale-inflight',
      userId: U1,
      tableName: 'food_items',
      recordId: FOOD_1,
      payload: { id: FOOD_1, user_id: U1, name: 'Old Snapshot' },
      priorityRank: 1,
      status: 'in_flight',
      updatedAt: T0,
    });
    insertOutboxRow(db, {
      id: 'ob-newer-pending',
      userId: U1,
      tableName: 'food_items',
      recordId: FOOD_1,
      payload: { id: FOOD_1, user_id: U1, name: 'New Snapshot' },
      priorityRank: 1,
      status: 'pending',
      updatedAt: T0 + 1000,
    });

    const res2 = await pushOutbox(U1);
    expect(res2.droppedStaleInFlight).toBe(1);
    expect(res2.pushed).toBe(1);
    expect(await getPendingOutboxCount(mocks.sqliteDb, U1)).toBe(0);
    expect(pushedPayloads).toHaveLength(1);
    expect(pushedPayloads[0].name).toBe('New Snapshot');
  });

  it('defers higher-rank child rows when a parent-rank row fails transiently', async () => {
    mocks.userStateStorage.set(REAL_MMKV_KEYS.userState.activeUserId, U1);
    const attemptedTables: string[] = [];

    mocks.state.handlers!.upsert = async (table) => {
      attemptedTables.push(table);
      if (table === 'food_items') {
        return { error: { status: 503, message: 'Service Unavailable' } };
      }
      return { error: { code: '23503', message: 'foreign_key_violation' } };
    };

    insertOutboxRow(db, {
      id: 'ob-food',
      userId: U1,
      tableName: 'food_items',
      recordId: FOOD_1,
      payload: { id: FOOD_1, user_id: U1, name: 'Haferflocken' },
      priorityRank: 1,
      status: 'pending',
    });
    insertOutboxRow(db, {
      id: 'ob-entry',
      userId: U1,
      tableName: 'nutrition_entries',
      recordId: ENTRY_1,
      payload: { id: ENTRY_1, user_id: U1, food_item_id: FOOD_1, item_name: 'Haferflocken' },
      priorityRank: 2,
      status: 'pending',
    });

    const res = await pushOutbox(U1);
    expect(attemptedTables).toEqual(['food_items']);
    expect(res.retried).toBe(1);
    expect(res.failedPermanent).toBe(0);

    const childRow = db
      .prepare(`SELECT status, attempt_count, last_error FROM sync_outbox WHERE id = 'ob-entry'`)
      .get() as { status: string; attempt_count: number; last_error: string | null };
    expect(childRow).toEqual({
      status: 'pending',
      attempt_count: 0,
      last_error: null,
    });
  });

  it('deletes superseded pending outbox rows when a newer remote row wins LWW pull', async () => {
    mocks.userStateStorage.set(REAL_MMKV_KEYS.userState.activeUserId, U1);
    const localOlderMs = T0;
    const remoteNewerMs = T0 + 60_000;

    db.prepare(
      `INSERT INTO profiles (id, user_id, display_name, created_at, updated_at)
       VALUES (?, ?, 'Stale Local', ?, ?)`,
    ).run(U1, U1, localOlderMs, localOlderMs);

    insertOutboxRow(db, {
      id: 'ob-stale-profile',
      userId: U1,
      tableName: 'profiles',
      recordId: U1,
      payload: makeRemoteProfile(U1, 'Stale Local', localOlderMs),
      priorityRank: 0,
      status: 'pending',
      updatedAt: localOlderMs,
    });

    const upsertedNames: string[] = [];
    mocks.state.handlers!.upsert = async (_table, payload) => {
      upsertedNames.push(String(payload.display_name));
      return { error: null };
    };
    mocks.state.handlers!.select = async (table) => {
      if (table === 'profiles') {
        return { data: [makeRemoteProfile(U1, 'Remote Newer', remoteNewerMs)], error: null };
      }
      return { data: [], error: null };
    };

    const pullRes = await pullTables(U1);
    expect(pullRes.pulled).toBe(1);

    const profile = db
      .prepare(`SELECT display_name, updated_at FROM profiles WHERE id = ?`)
      .get(U1) as { display_name: string; updated_at: number };
    expect(profile).toEqual({ display_name: 'Remote Newer', updated_at: remoteNewerMs });
    expect(await getPendingOutboxCount(mocks.sqliteDb, U1)).toBe(0);

    // Subsequent push must NOT overwrite the newer remote row with the superseded local snapshot.
    const pushRes = await pushOutbox(U1);
    expect(pushRes.pushed).toBe(0);
    expect(upsertedNames).toEqual([]);
  });

  it('invokes onAfterInitialPull(userId) after a partial first pull heals on a later full pull, and resets after deleteAccount()', async () => {
    mocks.userStateStorage.set(REAL_MMKV_KEYS.userState.activeUserId, U1);
    let failFoodOnce = true;
    const hookCalls: string[] = [];
    const hooks = {
      onAfterInitialPull: async (uid: string) => {
        hookCalls.push(uid);
      },
    };

    mocks.state.handlers!.select = async (table) => {
      if (table === 'profiles') {
        return { data: [makeRemoteProfile(U1, 'User One')], error: null };
      }
      if (table === 'food_items' && failFoodOnce) {
        failFoodOnce = false;
        return { data: null, error: { status: 503, message: 'temporary outage' } };
      }
      return { data: [], error: null };
    };

    // First pull: profiles cursor advances, food_items fails -> hook must NOT fire yet.
    const firstPull = await pullTables(U1, hooks);
    expect(firstPull.failedTables).toEqual(['food_items']);
    expect(hookCalls).toEqual([]);

    // Second pull: all 14 tables succeed even though isInitialPull is false -> hook MUST fire!
    const secondPull = await pullTables(U1, hooks);
    expect(secondPull.failedTables).toEqual([]);
    expect(secondPull.isInitialPull).toBe(false);
    expect(hookCalls).toEqual([U1]);

    // Third pull: already completed for U1 -> hook must NOT fire again.
    const thirdPull = await pullTables(U1, hooks);
    expect(thirdPull.failedTables).toEqual([]);
    expect(hookCalls).toEqual([U1]);

    // deleteAccount() clears the completion marker so a fresh sign-in runs the hook again.
    await deleteAccount();
    mocks.userStateStorage.set(REAL_MMKV_KEYS.userState.activeUserId, U1);
    const fourthPull = await pullTables(U1, hooks);
    expect(fourthPull.failedTables).toEqual([]);
    expect(hookCalls).toEqual([U1, U1]);
  });
});
