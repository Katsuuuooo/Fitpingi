import type { SupabaseClient } from '@supabase/supabase-js';

import { runInTransaction, sqliteDb } from '../db/client';
import { MMKV_KEYS, userStateStorage } from '../storage/mmkv';
import {
  computeBackoffMs,
  deserializeRowForSqlite,
  isSyncTableName,
  MAX_SYNC_ATTEMPTS,
  PULL_PAGE_SIZE,
  sortRowsTombstoneFirst,
  SYNC_TABLE_RANKS,
  SYNC_TABLES_RANK_ASC,
  TABLE_SQLITE_COLUMNS,
  type SqliteBindValue,
  type SyncTableName,
} from './outbox';
import { getSupabaseClientOrNull } from './supabaseClient';

export interface SyncHooks {
  /** Runs before Cloud Pull (e.g. `seedExercises()` for catalog FK integrity). */
  onBeforePull?: () => Promise<void>;
  /** Runs after an initial Cloud Pull finishes (e.g. `seedFoods(userId)`). */
  onAfterInitialPull?: (userId: string) => Promise<void>;
}

export interface SyncPushResult {
  skipped: boolean;
  reason?: string;
  pushed: number;
  retried: number;
  droppedStaleInFlight: number;
  failedPermanent: number;
}

export interface SyncPullResult {
  skipped: boolean;
  reason?: string;
  pulled: number;
  isInitialPull: boolean;
  failedTables: SyncTableName[];
}

export interface SyncRunResult {
  userId: string;
  cancelled: boolean;
  push: SyncPushResult;
  pull: SyncPullResult;
}

interface OutboxRow {
  id: string;
  user_id: string;
  table_name: string;
  record_id: string;
  operation: 'upsert' | 'delete';
  payload_json: string;
  priority_rank: number;
  available_at_ms: number;
  attempt_count: number;
  next_retry_at_ms: number;
  created_at: number;
}

interface SyncErrorLike {
  code?: string;
  status?: number;
  message?: string;
}

interface ActiveSyncEntry {
  userId: string;
  epoch: number;
  kind: 'full' | 'push' | 'pull';
  promise: Promise<unknown>;
}

class SyncCancelledError extends Error {
  constructor() {
    super('Sync cancelled by epoch invalidation or active user change');
    this.name = 'SyncCancelledError';
  }
}

export type SyncEvent =
  | { type: 'start'; userId: string }
  | { type: 'complete'; userId: string; result: SyncRunResult }
  | { type: 'error'; userId: string; error: unknown };

const syncEventListeners = new Set<(event: SyncEvent) => void>();

/**
 * Subscribes to background and manual sync lifecycle events so AuthProvider
 * and screens (e.g. Heute calendar) update automatically without manual refresh.
 */
export function subscribeSyncEvents(listener: (event: SyncEvent) => void): () => void {
  syncEventListeners.add(listener);
  return () => {
    syncEventListeners.delete(listener);
  };
}

function emitSyncEvent(event: SyncEvent): void {
  for (const listener of syncEventListeners) {
    try {
      listener(event);
    } catch {
      // Listener errors must never break the sync engine.
    }
  }
}

let syncEpoch = 0;
let activeSync: ActiveSyncEntry | null = null;
const completedInitialHookUsers = new Set<string>();
let delayedSyncTimer: ReturnType<typeof setTimeout> | null = null;
let delayedSyncAtMs: number | null = null;
let delayedSyncUserId: string | null = null;

function clearDelayedBackgroundSync(): void {
  if (delayedSyncTimer !== null) {
    clearTimeout(delayedSyncTimer);
    delayedSyncTimer = null;
  }
  delayedSyncAtMs = null;
  delayedSyncUserId = null;
}

function scheduleDelayedBackgroundSync(
  userId: string,
  targetAtMs: number,
  hooks?: SyncHooks,
): void {
  const nowMs = Date.now();
  const rawDelay = Math.max(50, targetAtMs - nowMs + 50);
  // Only auto-schedule short debounce/backoff windows (up to 60s) to avoid
  // spinning timers indefinitely while offline.
  if (rawDelay > 60_000) {
    return;
  }
  if (
    delayedSyncTimer !== null &&
    delayedSyncUserId === userId &&
    delayedSyncAtMs !== null &&
    delayedSyncAtMs <= targetAtMs
  ) {
    return;
  }
  clearDelayedBackgroundSync();
  delayedSyncUserId = userId;
  delayedSyncAtMs = targetAtMs;
  const timer = setTimeout(() => {
    delayedSyncTimer = null;
    delayedSyncAtMs = null;
    delayedSyncUserId = null;
    if (getActiveUserId() === userId) {
      triggerBackgroundSync(userId, hooks);
    }
  }, rawDelay);
  const maybeTimer = timer as unknown as { unref?: () => void };
  if (maybeTimer && typeof maybeTimer.unref === 'function') {
    maybeTimer.unref();
  }
  delayedSyncTimer = timer;
}

function getActiveUserId(): string | null {
  const value = userStateStorage.getString(MMKV_KEYS.userState.activeUserId);
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function isStale(userId: string, epoch: number): boolean {
  return epoch !== syncEpoch || getActiveUserId() !== userId;
}

function emptyPushResult(reason?: string, skipped = false): SyncPushResult {
  return {
    skipped,
    ...(reason ? { reason } : {}),
    pushed: 0,
    retried: 0,
    droppedStaleInFlight: 0,
    failedPermanent: 0,
  };
}

function emptyPullResult(reason?: string, skipped = false): SyncPullResult {
  return {
    skipped,
    ...(reason ? { reason } : {}),
    pulled: 0,
    isInitialPull: false,
    failedTables: [],
  };
}

function getRowRank(row: OutboxRow): number {
  if (typeof row.priority_rank === 'number' && Number.isFinite(row.priority_rank)) {
    return row.priority_rank;
  }
  return isSyncTableName(row.table_name) ? SYNC_TABLE_RANKS[row.table_name] : 0;
}

function getAffectedRowCount(result: unknown): number {
  if (result && typeof result === 'object' && 'changes' in result) {
    const changes = (result as { changes: unknown }).changes;
    if (typeof changes === 'number' || typeof changes === 'bigint') {
      return Number(changes);
    }
  }
  return 0;
}

/**
 * Invalidates the current sync generation, clears initial-pull hook completion
 * markers, and awaits any in-flight sync settling without throwing.
 */
export async function invalidateAndDrainActiveSync(): Promise<void> {
  syncEpoch += 1;
  clearDelayedBackgroundSync();
  completedInitialHookUsers.clear();
  const current = activeSync;
  if (!current) {
    return;
  }
  try {
    await current.promise;
  } catch {
    // Lifecycle callers (logout/reset/delete) must never fail because an old sync errored.
  } finally {
    if (activeSync === current) {
      activeSync = null;
    }
  }
}

async function runExclusiveSyncTask<T>(
  userId: string,
  kind: ActiveSyncEntry['kind'],
  reuseIfMatching: boolean,
  task: (epoch: number) => Promise<T>,
): Promise<T> {
  while (activeSync !== null) {
    const current = activeSync;
    if (
      reuseIfMatching &&
      current.kind === kind &&
      current.userId === userId &&
      current.epoch === syncEpoch
    ) {
      return current.promise as Promise<T>;
    }
    if (current.userId !== userId) {
      syncEpoch += 1;
    }
    try {
      await current.promise;
    } catch {
      // Prior sync errors must not block the queued sync task.
    }
    if (activeSync === current) {
      activeSync = null;
    }
  }

  let releaseStart!: () => void;
  const startGate = new Promise<void>((resolve) => {
    releaseStart = resolve;
  });

  const epoch = syncEpoch;
  let entry!: ActiveSyncEntry;
  const promise = (async () => {
    await startGate;
    return task(epoch);
  })().finally(() => {
    if (activeSync === entry) {
      activeSync = null;
    }
  });

  entry = { userId, epoch, kind, promise };
  activeSync = entry;
  releaseStart();
  return promise;
}

function formatError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error);
}

/**
 * Classifies PostgREST/network errors as permanent (non-retryable constraint/4xx)
 * vs transient (offline/network/5xx/429/408/auth refresh).
 */
function isPermanentSyncError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const err = error as SyncErrorLike;
  const code = typeof err.code === 'string' ? err.code : '';
  const status = typeof err.status === 'number' ? err.status : 0;

  if (
    code === '22P02' || // invalid_text_representation
    code === '23502' || // not_null_violation
    code === '23503' || // foreign_key_violation
    code === '23514' || // check_violation
    code === '42501' || // insufficient_privilege / RLS violation
    code === '42703' || // undefined_column
    code === 'PGRST204' // column not found in schema cache
  ) {
    return true;
  }

  if (status >= 400 && status < 500 && status !== 401 && status !== 408 && status !== 429) {
    return true;
  }

  return false;
}

function parseTimestampMsOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function buildKeysetFilter(cursorTs: string, cursorId: string): string {
  // Preserve Postgres microsecond precision so >500 rows within one ms never loop.
  const safeTs = cursorTs.replaceAll('"', '');
  const safeId = cursorId.replaceAll('"', '');
  return `server_synced_at.gt."${safeTs}",and(server_synced_at.eq."${safeTs}",id.gt."${safeId}")`;
}

async function handleFailedPushRow(
  row: OutboxRow,
  error: unknown,
  nowMs: number,
  userId: string,
  epoch: number,
): Promise<'retried' | 'droppedStaleInFlight' | 'failedPermanent' | 'cancelled'> {
  const nextAttempts = row.attempt_count + 1;
  const lastError = formatError(error);
  const permanent =
    isPermanentSyncError(error) || nextAttempts >= MAX_SYNC_ATTEMPTS;

  const nextRetryAtMs = nowMs + computeBackoffMs(nextAttempts);

  return runInTransaction(async () => {
    if (isStale(userId, epoch)) {
      return 'cancelled';
    }

    if (permanent) {
      await sqliteDb.runAsync(
        `UPDATE sync_outbox
         SET status = 'failed_permanent',
             attempt_count = ?,
             last_error = ?,
             updated_at = ?
         WHERE id = ?`,
        nextAttempts,
        lastError,
        nowMs,
        row.id,
      );
      return 'failedPermanent';
    }

    // Handle `in_flight` -> `pending` unique collision on `uq_sync_outbox_pending`:
    // if a newer `pending` row was coalesced while this row was in flight, drop the stale one.
    const newerPending = await sqliteDb.getFirstAsync<{ id: string }>(
      `SELECT id
       FROM sync_outbox
       WHERE user_id = ?
         AND table_name = ?
         AND record_id = ?
         AND status = 'pending'
         AND id <> ?
       LIMIT 1`,
      row.user_id,
      row.table_name,
      row.record_id,
      row.id,
    );
    if (isStale(userId, epoch)) {
      return 'cancelled';
    }

    if (newerPending) {
      await sqliteDb.runAsync(`DELETE FROM sync_outbox WHERE id = ?`, row.id);
      return 'droppedStaleInFlight';
    }

    await sqliteDb.runAsync(
      `UPDATE sync_outbox
       SET status = 'pending',
           attempt_count = ?,
           next_retry_at_ms = ?,
           last_error = ?,
           updated_at = ?
       WHERE id = ?`,
      nextAttempts,
      nextRetryAtMs,
      lastError,
      nowMs,
      row.id,
    );
    return 'retried';
  });
}

async function markOutboxRowPermanentError(
  row: OutboxRow,
  error: unknown,
  userId: string,
  epoch: number,
): Promise<'failedPermanent' | 'cancelled'> {
  const nextAttempts = row.attempt_count + 1;
  const lastError = formatError(error);
  const nowMs = Date.now();

  return runInTransaction(async () => {
    if (isStale(userId, epoch)) {
      return 'cancelled';
    }
    await sqliteDb.runAsync(
      `UPDATE sync_outbox
       SET status = 'failed_permanent',
           attempt_count = ?,
           last_error = ?,
           updated_at = ?
       WHERE id = ?`,
      nextAttempts,
      lastError,
      nowMs,
      row.id,
    );
    return 'failedPermanent';
  });
}

async function deletePushedOutboxRow(
  rowId: string,
  userId: string,
  epoch: number,
): Promise<boolean> {
  return runInTransaction(async () => {
    if (isStale(userId, epoch)) {
      return false;
    }
    await sqliteDb.runAsync(`DELETE FROM sync_outbox WHERE id = ?`, rowId);
    return true;
  });
}

async function releaseDeferredOutboxRow(
  row: OutboxRow,
  userId: string,
  epoch: number,
): Promise<'released' | 'droppedStaleInFlight' | 'cancelled'> {
  return runInTransaction(async () => {
    if (isStale(userId, epoch)) {
      return 'cancelled';
    }
    const newerPending = await sqliteDb.getFirstAsync<{ id: string }>(
      `SELECT id
       FROM sync_outbox
       WHERE user_id = ?
         AND table_name = ?
         AND record_id = ?
         AND status = 'pending'
         AND id <> ?
       LIMIT 1`,
      row.user_id,
      row.table_name,
      row.record_id,
      row.id,
    );
    if (isStale(userId, epoch)) {
      return 'cancelled';
    }

    if (newerPending) {
      await sqliteDb.runAsync(`DELETE FROM sync_outbox WHERE id = ?`, row.id);
      return 'droppedStaleInFlight';
    }

    // Leave attempt_count / next_retry_at_ms / last_error untouched so the child retries cleanly.
    await sqliteDb.runAsync(
      `UPDATE sync_outbox
       SET status = 'pending'
       WHERE id = ? AND status = 'in_flight'`,
      row.id,
    );
    return 'released';
  });
}

async function recoverStaleInFlightOutboxRows(
  userId: string,
  epoch: number,
): Promise<{ dropped: number; cancelled: boolean }> {
  return runInTransaction(async () => {
    if (isStale(userId, epoch)) {
      return { dropped: 0, cancelled: true };
    }

    // Drop any orphaned 'in_flight' row superseded by an existing 'pending' row for the same key.
    const dropWithPending = await sqliteDb.runAsync(
      `DELETE FROM sync_outbox
       WHERE user_id = ?
         AND status = 'in_flight'
         AND EXISTS (
           SELECT 1
           FROM sync_outbox AS pending_row
           WHERE pending_row.user_id = sync_outbox.user_id
             AND pending_row.table_name = sync_outbox.table_name
             AND pending_row.record_id = sync_outbox.record_id
             AND pending_row.status = 'pending'
         )`,
      userId,
    );
    if (isStale(userId, epoch)) {
      throw new SyncCancelledError();
    }

    // Deduplicate any parallel orphaned 'in_flight' rows for the same key before resetting to 'pending'.
    const dropDupInFlight = await sqliteDb.runAsync(
      `DELETE FROM sync_outbox
       WHERE user_id = ?
         AND status = 'in_flight'
         AND EXISTS (
           SELECT 1
           FROM sync_outbox AS newer
           WHERE newer.user_id = sync_outbox.user_id
             AND newer.table_name = sync_outbox.table_name
             AND newer.record_id = sync_outbox.record_id
             AND newer.status = 'in_flight'
             AND (
               newer.updated_at > sync_outbox.updated_at
               OR (newer.updated_at = sync_outbox.updated_at AND newer.created_at > sync_outbox.created_at)
               OR (newer.updated_at = sync_outbox.updated_at AND newer.created_at = sync_outbox.created_at AND newer.id > sync_outbox.id)
             )
         )`,
      userId,
    );
    if (isStale(userId, epoch)) {
      throw new SyncCancelledError();
    }

    await sqliteDb.runAsync(
      `UPDATE sync_outbox
       SET status = 'pending',
           updated_at = ?
       WHERE user_id = ?
         AND status = 'in_flight'`,
      Date.now(),
      userId,
    );

    return {
      dropped: getAffectedRowCount(dropWithPending) + getAffectedRowCount(dropDupInFlight),
      cancelled: false,
    };
  });
}

async function claimReadyOutboxRows(
  userId: string,
  epoch: number,
  nowMs: number,
): Promise<{ rows: OutboxRow[]; cancelled: boolean }> {
  return runInTransaction(async () => {
    if (isStale(userId, epoch)) {
      return { rows: [], cancelled: true };
    }

    const readyRows = await sqliteDb.getAllAsync<OutboxRow>(
      `SELECT id, user_id, table_name, record_id, operation, payload_json,
              priority_rank, available_at_ms, attempt_count, next_retry_at_ms, created_at
       FROM sync_outbox
       WHERE user_id = ?
         AND status = 'pending'
         AND available_at_ms <= ?
         AND next_retry_at_ms <= ?
       ORDER BY priority_rank ASC, available_at_ms ASC, created_at ASC`,
      userId,
      nowMs,
      nowMs,
    );

    if (isStale(userId, epoch)) {
      throw new SyncCancelledError();
    }

    if (readyRows.length === 0) {
      return { rows: [], cancelled: false };
    }

    const sortedRows = sortRowsTombstoneFirst(readyRows);
    const claimedAt = Date.now();
    for (const row of sortedRows) {
      if (isStale(userId, epoch)) {
        throw new SyncCancelledError();
      }
      await sqliteDb.runAsync(
        `UPDATE sync_outbox
         SET status = 'in_flight', updated_at = ?
         WHERE id = ? AND status = 'pending'`,
        claimedAt,
        row.id,
      );
    }

    return { rows: sortedRows, cancelled: false };
  });
}

async function pushOutboxInternal(
  userId: string,
  epoch: number,
): Promise<{ cancelled: boolean; result: SyncPushResult }> {
  if (isStale(userId, epoch)) {
    return { cancelled: true, result: emptyPushResult('cancelled', true) };
  }

  const supabase = getSupabaseClientOrNull();
  if (!supabase) {
    return {
      cancelled: false,
      result: emptyPushResult('supabase_unconfigured', true),
    };
  }

  let droppedStaleInFlight = 0;
  try {
    const recovered = await recoverStaleInFlightOutboxRows(userId, epoch);
    if (recovered.cancelled) {
      return { cancelled: true, result: emptyPushResult('cancelled', true) };
    }
    droppedStaleInFlight += recovered.dropped;
  } catch (error) {
    if (error instanceof SyncCancelledError || isStale(userId, epoch)) {
      return { cancelled: true, result: emptyPushResult('cancelled', true) };
    }
    throw error;
  }

  let sortedRows: OutboxRow[];
  try {
    const claimed = await claimReadyOutboxRows(userId, epoch, Date.now());
    if (claimed.cancelled) {
      return { cancelled: true, result: emptyPushResult('cancelled', true) };
    }
    sortedRows = claimed.rows;
  } catch (error) {
    if (error instanceof SyncCancelledError || isStale(userId, epoch)) {
      return { cancelled: true, result: emptyPushResult('cancelled', true) };
    }
    throw error;
  }

  if (sortedRows.length === 0) {
    return {
      cancelled: false,
      result: {
        skipped: false,
        pushed: 0,
        retried: 0,
        droppedStaleInFlight,
        failedPermanent: 0,
      },
    };
  }

  let pushed = 0;
  let retried = 0;
  let failedPermanent = 0;
  let minFailedRank: number | null = null;

  for (const row of sortedRows) {
    if (isStale(userId, epoch)) {
      return {
        cancelled: true,
        result: {
          skipped: true,
          reason: 'cancelled',
          pushed,
          retried,
          droppedStaleInFlight,
          failedPermanent,
        },
      };
    }

    const rowRank = getRowRank(row);

    // Defer higher-rank child rows when any parent-rank row failed in this pass
    // so transient outages never convert child rows into permanent 23503 errors.
    if (minFailedRank !== null && rowRank > minFailedRank) {
      const released = await releaseDeferredOutboxRow(row, userId, epoch);
      if (released === 'cancelled') {
        return {
          cancelled: true,
          result: {
            skipped: true,
            reason: 'cancelled',
            pushed,
            retried,
            droppedStaleInFlight,
            failedPermanent,
          },
        };
      }
      if (released === 'droppedStaleInFlight') {
        droppedStaleInFlight += 1;
      }
      continue;
    }

    if (!isSyncTableName(row.table_name)) {
      const outcome = await handleFailedPushRow(
        row,
        new Error(`Unknown sync table: ${row.table_name}`),
        Date.now(),
        userId,
        epoch,
      );
      if (outcome === 'cancelled') {
        return {
          cancelled: true,
          result: {
            skipped: true,
            reason: 'cancelled',
            pushed,
            retried,
            droppedStaleInFlight,
            failedPermanent,
          },
        };
      }
      if (outcome === 'failedPermanent') failedPermanent += 1;
      else if (outcome === 'retried') retried += 1;
      else droppedStaleInFlight += 1;
      minFailedRank = Math.min(minFailedRank ?? Infinity, rowRank);
      continue;
    }

    let payload: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(row.payload_json);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Outbox payload_json must be a JSON object');
      }
      payload = parsed as Record<string, unknown>;
    } catch (parseError) {
      const outcome = await markOutboxRowPermanentError(
        row,
        parseError,
        userId,
        epoch,
      );
      if (outcome === 'cancelled') {
        return {
          cancelled: true,
          result: {
            skipped: true,
            reason: 'cancelled',
            pushed,
            retried,
            droppedStaleInFlight,
            failedPermanent,
          },
        };
      }
      failedPermanent += 1;
      minFailedRank = Math.min(minFailedRank ?? Infinity, rowRank);
      continue;
    }

    try {
      // Idempotent upsert preserves `deleted_at` tombstones for other offline devices.
      const { error } = await supabase
        .from(row.table_name)
        .upsert(payload, { onConflict: 'id' });

      if (isStale(userId, epoch)) {
        return {
          cancelled: true,
          result: {
            skipped: true,
            reason: 'cancelled',
            pushed,
            retried,
            droppedStaleInFlight,
            failedPermanent,
          },
        };
      }

      if (error) {
        const outcome = await handleFailedPushRow(
          row,
          error,
          Date.now(),
          userId,
          epoch,
        );
        if (outcome === 'cancelled') {
          return {
            cancelled: true,
            result: {
              skipped: true,
              reason: 'cancelled',
              pushed,
              retried,
              droppedStaleInFlight,
              failedPermanent,
            },
          };
        }
        if (outcome === 'retried') retried += 1;
        else if (outcome === 'droppedStaleInFlight') droppedStaleInFlight += 1;
        else failedPermanent += 1;
        minFailedRank = Math.min(minFailedRank ?? Infinity, rowRank);
        continue;
      }

      const deleted = await deletePushedOutboxRow(row.id, userId, epoch);
      if (!deleted) {
        return {
          cancelled: true,
          result: {
            skipped: true,
            reason: 'cancelled',
            pushed,
            retried,
            droppedStaleInFlight,
            failedPermanent,
          },
        };
      }
      pushed += 1;
    } catch (networkError) {
      if (isStale(userId, epoch)) {
        return {
          cancelled: true,
          result: {
            skipped: true,
            reason: 'cancelled',
            pushed,
            retried,
            droppedStaleInFlight,
            failedPermanent,
          },
        };
      }
      const outcome = await handleFailedPushRow(
        row,
        networkError,
        Date.now(),
        userId,
        epoch,
      );
      if (outcome === 'cancelled') {
        return {
          cancelled: true,
          result: {
            skipped: true,
            reason: 'cancelled',
            pushed,
            retried,
            droppedStaleInFlight,
            failedPermanent,
          },
        };
      }
      if (outcome === 'retried') retried += 1;
      else if (outcome === 'droppedStaleInFlight') droppedStaleInFlight += 1;
      else failedPermanent += 1;
      minFailedRank = Math.min(minFailedRank ?? Infinity, rowRank);
    }
  }

  return {
    cancelled: false,
    result: {
      skipped: false,
      pushed,
      retried,
      droppedStaleInFlight,
      failedPermanent,
    },
  };
}

/**
 * Drains ready `sync_outbox` rows in strict FK-DAG order (Rank 0 -> 5),
 * sorting tombstones and deactivated rows before active rows within each rank.
 * Soft-deletes are pushed as idempotent upserts (never hard DELETE).
 */
export async function pushOutbox(userId: string): Promise<SyncPushResult> {
  return runExclusiveSyncTask(userId, 'push', false, async (epoch) => {
    const { result } = await pushOutboxInternal(userId, epoch);
    return result;
  });
}

async function getOutboxMaxUpdatedAtMs(
  userId: string,
  tableName: SyncTableName,
  recordId: string,
): Promise<number | null> {
  const rows = await sqliteDb.getAllAsync<{ payload_json: string; updated_at: number }>(
    `SELECT payload_json, updated_at
     FROM sync_outbox
     WHERE user_id = ?
       AND table_name = ?
       AND record_id = ?
       AND status IN ('pending', 'in_flight')`,
    userId,
    tableName,
    recordId,
  );

  let maxTs: number | null = null;
  for (const row of rows) {
    let candidate = row.updated_at;
    try {
      const parsed = JSON.parse(row.payload_json) as Record<string, unknown>;
      const payloadUpdatedAt = parseTimestampMsOrNull(parsed.updated_at);
      if (payloadUpdatedAt !== null) {
        candidate = payloadUpdatedAt;
      }
    } catch {
      // Fall back to outbox row's own `updated_at`.
    }
    if (maxTs === null || candidate > maxTs) {
      maxTs = candidate;
    }
  }
  return maxTs;
}

async function deleteSupersededPendingOutboxRowsInTx(
  userId: string,
  tableName: SyncTableName,
  recordId: string,
  remoteUpdatedAtMs: number,
  epoch: number,
): Promise<void> {
  const pendingRows = await sqliteDb.getAllAsync<{
    id: string;
    payload_json: string;
    updated_at: number;
  }>(
    `SELECT id, payload_json, updated_at
     FROM sync_outbox
     WHERE user_id = ?
       AND table_name = ?
       AND record_id = ?
       AND status = 'pending'`,
    userId,
    tableName,
    recordId,
  );

  for (const outboxRow of pendingRows) {
    let outboxUpdatedAtMs = outboxRow.updated_at;
    try {
      const parsed = JSON.parse(outboxRow.payload_json) as Record<string, unknown>;
      const payloadUpdatedAt = parseTimestampMsOrNull(parsed.updated_at);
      if (payloadUpdatedAt !== null) {
        outboxUpdatedAtMs = payloadUpdatedAt;
      }
    } catch {
      // Fall back to outbox row's own `updated_at`.
    }

    if (outboxUpdatedAtMs < remoteUpdatedAtMs) {
      if (isStale(userId, epoch)) {
        throw new SyncCancelledError();
      }
      await sqliteDb.runAsync(`DELETE FROM sync_outbox WHERE id = ?`, outboxRow.id);
    }
  }
}

async function upsertPulledRowIntoSqlite(
  tableName: SyncTableName,
  sqliteRow: Record<string, unknown>,
): Promise<void> {
  const allowedCols = TABLE_SQLITE_COLUMNS[tableName];
  const presentCols = allowedCols.filter((col) =>
    Object.prototype.hasOwnProperty.call(sqliteRow, col),
  );
  if (presentCols.length === 0) {
    return;
  }

  const values: SqliteBindValue[] = presentCols.map((col) => {
    const val = sqliteRow[col];
    if (val === undefined || val === null) {
      return null;
    }
    if (typeof val === 'number' || typeof val === 'string') {
      return val;
    }
    if (typeof val === 'boolean') {
      return val ? 1 : 0;
    }
    return String(val);
  });

  const colList = presentCols.map((c) => `"${c}"`).join(', ');
  const placeholders = presentCols.map(() => '?').join(', ');
  const updateAssignments = presentCols
    .filter((c) => c !== 'id')
    .map((c) => `"${c}" = excluded."${c}"`)
    .join(', ');

  await sqliteDb.runAsync(
    `INSERT INTO "${tableName}" (${colList})
     VALUES (${placeholders})
     ON CONFLICT("id") DO UPDATE SET ${updateAssignments}`,
    ...values,
  );
}

async function setCursorStatusInTx(
  userId: string,
  tableName: SyncTableName,
  status: 'idle' | 'syncing' | 'ok' | 'error',
  lastError: string | null,
  lastPulledServerAt?: string | null,
): Promise<void> {
  const nowMs = Date.now();
  if (lastPulledServerAt !== undefined) {
    await sqliteDb.runAsync(
      `INSERT INTO sync_cursors (
         user_id, table_name, last_pulled_server_at, last_sync_status, last_error, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, table_name) DO UPDATE SET
         last_pulled_server_at = excluded.last_pulled_server_at,
         last_sync_status = excluded.last_sync_status,
         last_error = excluded.last_error,
         updated_at = excluded.updated_at`,
      userId,
      tableName,
      lastPulledServerAt,
      status,
      lastError,
      nowMs,
    );
    return;
  }

  await sqliteDb.runAsync(
    `INSERT INTO sync_cursors (
       user_id, table_name, last_pulled_server_at, last_sync_status, last_error, updated_at
     ) VALUES (?, ?, NULL, ?, ?, ?)
     ON CONFLICT(user_id, table_name) DO UPDATE SET
       last_sync_status = excluded.last_sync_status,
       last_error = excluded.last_error,
       updated_at = excluded.updated_at`,
    userId,
    tableName,
    status,
    lastError,
    nowMs,
  );
}

async function setCursorStatus(
  userId: string,
  tableName: SyncTableName,
  status: 'idle' | 'syncing' | 'ok' | 'error',
  lastError: string | null,
  epoch: number,
  lastPulledServerAt?: string | null,
): Promise<boolean> {
  return runInTransaction(async () => {
    if (isStale(userId, epoch)) {
      return false;
    }
    await setCursorStatusInTx(
      userId,
      tableName,
      status,
      lastError,
      lastPulledServerAt,
    );
    return true;
  });
}

async function pullSingleTable(
  supabase: SupabaseClient,
  userId: string,
  tableName: SyncTableName,
  epoch: number,
): Promise<{ pulled: number; wasInitial: boolean }> {
  if (isStale(userId, epoch)) {
    throw new SyncCancelledError();
  }

  const cursorRow = await sqliteDb.getFirstAsync<{
    last_pulled_server_at: string | null;
  }>(
    `SELECT last_pulled_server_at
     FROM sync_cursors
     WHERE user_id = ? AND table_name = ?`,
    userId,
    tableName,
  );

  if (isStale(userId, epoch)) {
    throw new SyncCancelledError();
  }

  const initialCursor = cursorRow?.last_pulled_server_at ?? null;
  const wasInitial = initialCursor === null;
  let watermark = initialCursor;
  let pageCursorTs: string | null = null;
  let pageCursorId: string | null = null;
  let totalPulled = 0;

  const markedSyncing = await setCursorStatus(
    userId,
    tableName,
    'syncing',
    null,
    epoch,
  );
  if (!markedSyncing) {
    throw new SyncCancelledError();
  }

  try {
    while (true) {
      if (isStale(userId, epoch)) {
        throw new SyncCancelledError();
      }

      let query = supabase
        .from(tableName)
        .select('*')
        .eq('user_id', userId)
        .order('server_synced_at', { ascending: true })
        .order('id', { ascending: true })
        .limit(PULL_PAGE_SIZE);

      if (pageCursorTs !== null && pageCursorId !== null) {
        query = query.or(buildKeysetFilter(pageCursorTs, pageCursorId));
      } else if (initialCursor !== null) {
        // Re-read the exact boundary timestamp on the first page; LWW makes it idempotent.
        query = query.gte('server_synced_at', initialCursor);
      }

      const { data, error } = await query;
      if (isStale(userId, epoch)) {
        throw new SyncCancelledError();
      }
      if (error) {
        throw error;
      }

      const page = (data ?? []) as Record<string, unknown>[];
      if (page.length === 0) {
        break;
      }

      // Compute keyset boundary from the server-ordered page BEFORE tombstone sorting.
      // Preserving the exact server string retains Postgres microsecond precision.
      const lastRawRow = page[page.length - 1];
      const nextPageTs =
        typeof lastRawRow.server_synced_at === 'string'
          ? lastRawRow.server_synced_at
          : null;
      const nextPageId =
        typeof lastRawRow.id === 'string' ? lastRawRow.id : null;

      const pageMaxServerSyncedAt = nextPageTs ?? watermark;

      const sortedPage = sortRowsTombstoneFirst(
        page as (Record<string, unknown> & {
          deleted_at?: number | string | null;
          status?: string | null;
          is_active?: boolean | number | null;
        })[],
        tableName,
      );

      let pageApplied = 0;
      await runInTransaction(async () => {
        if (isStale(userId, epoch)) {
          throw new SyncCancelledError();
        }

        for (const remoteRow of sortedPage) {
          const recordId =
            typeof remoteRow.id === 'string' ? remoteRow.id : null;
          if (!recordId) {
            continue;
          }

          const sqliteRow = deserializeRowForSqlite(tableName, remoteRow);
          const remoteUpdatedAtMs =
            typeof sqliteRow.updated_at === 'number'
              ? sqliteRow.updated_at
              : null;

          const localRow = await sqliteDb.getFirstAsync<{ updated_at: number }>(
            `SELECT updated_at FROM "${tableName}" WHERE id = ?`,
            recordId,
          );

          const pendingOutboxUpdatedAt = await getOutboxMaxUpdatedAtMs(
            userId,
            tableName,
            recordId,
          );

          if (isStale(userId, epoch)) {
            throw new SyncCancelledError();
          }

          if (
            pendingOutboxUpdatedAt !== null &&
            (remoteUpdatedAtMs === null ||
              pendingOutboxUpdatedAt >= remoteUpdatedAtMs)
          ) {
            continue;
          }

          if (
            localRow &&
            remoteUpdatedAtMs !== null &&
            remoteUpdatedAtMs <= localRow.updated_at
          ) {
            if (pendingOutboxUpdatedAt !== null && pendingOutboxUpdatedAt < remoteUpdatedAtMs) {
              await deleteSupersededPendingOutboxRowsInTx(
                userId,
                tableName,
                recordId,
                remoteUpdatedAtMs,
                epoch,
              );
            }
            continue;
          }

          // Pulled rows are NEVER re-enqueued into sync_outbox.
          await upsertPulledRowIntoSqlite(tableName, sqliteRow);
          if (
            pendingOutboxUpdatedAt !== null &&
            remoteUpdatedAtMs !== null &&
            pendingOutboxUpdatedAt < remoteUpdatedAtMs
          ) {
            await deleteSupersededPendingOutboxRowsInTx(
              userId,
              tableName,
              recordId,
              remoteUpdatedAtMs,
              epoch,
            );
          }
          pageApplied += 1;
        }

        if (isStale(userId, epoch)) {
          throw new SyncCancelledError();
        }
        watermark = pageMaxServerSyncedAt;
        await setCursorStatusInTx(
          userId,
          tableName,
          'syncing',
          null,
          watermark,
        );
      });

      totalPulled += pageApplied;

      if (page.length < PULL_PAGE_SIZE || !nextPageTs || !nextPageId) {
        break;
      }
      pageCursorTs = nextPageTs;
      pageCursorId = nextPageId;
    }

    const markedOk = await setCursorStatus(
      userId,
      tableName,
      'ok',
      null,
      epoch,
      watermark,
    );
    if (!markedOk) {
      throw new SyncCancelledError();
    }
    return { pulled: totalPulled, wasInitial };
  } catch (error) {
    if (error instanceof SyncCancelledError || isStale(userId, epoch)) {
      throw new SyncCancelledError();
    }
    await setCursorStatus(userId, tableName, 'error', formatError(error), epoch);
    throw error;
  }
}

async function restoreActiveSessionPointer(
  userId: string,
  epoch: number,
): Promise<boolean> {
  if (isStale(userId, epoch)) {
    return false;
  }
  const activeSession = await sqliteDb.getFirstAsync<{ id: string }>(
    `SELECT id
     FROM workout_sessions
     WHERE user_id = ?
       AND status = 'in_progress'
       AND deleted_at IS NULL
     LIMIT 1`,
    userId,
  );
  if (isStale(userId, epoch)) {
    return false;
  }

  if (activeSession?.id) {
    userStateStorage.set(MMKV_KEYS.userState.activeSessionId, activeSession.id);
  } else {
    userStateStorage.remove(MMKV_KEYS.userState.activeSessionId);
  }
  return true;
}

async function pullTablesInternal(
  userId: string,
  epoch: number,
  hooks?: SyncHooks,
): Promise<{ cancelled: boolean; result: SyncPullResult }> {
  if (isStale(userId, epoch)) {
    return { cancelled: true, result: emptyPullResult('cancelled', true) };
  }

  const supabase = getSupabaseClientOrNull();
  if (!supabase) {
    return {
      cancelled: false,
      result: emptyPullResult('supabase_unconfigured', true),
    };
  }

  // Ensure bundled catalog rows exist before pulling template_exercises/session_exercises.
  await hooks?.onBeforePull?.();
  if (isStale(userId, epoch)) {
    return { cancelled: true, result: emptyPullResult('cancelled', true) };
  }

  let pulled = 0;
  let allInitial = true;
  const failedTables: SyncTableName[] = [];

  for (const tableName of SYNC_TABLES_RANK_ASC) {
    if (isStale(userId, epoch)) {
      return {
        cancelled: true,
        result: {
          skipped: true,
          reason: 'cancelled',
          pulled,
          isInitialPull: allInitial,
          failedTables,
        },
      };
    }

    try {
      const result = await pullSingleTable(supabase, userId, tableName, epoch);
      pulled += result.pulled;
      if (!result.wasInitial) {
        allInitial = false;
      }
    } catch (error) {
      if (error instanceof SyncCancelledError || isStale(userId, epoch)) {
        return {
          cancelled: true,
          result: {
            skipped: true,
            reason: 'cancelled',
            pulled,
            isInitialPull: allInitial,
            failedTables,
          },
        };
      }
      failedTables.push(tableName);
    }
  }

  const pointerRestored = await restoreActiveSessionPointer(userId, epoch);
  if (!pointerRestored || isStale(userId, epoch)) {
    return {
      cancelled: true,
      result: {
        skipped: true,
        reason: 'cancelled',
        pulled,
        isInitialPull: allInitial,
        failedTables,
      },
    };
  }

  if (
    failedTables.length === 0 &&
    !completedInitialHookUsers.has(userId) &&
    hooks?.onAfterInitialPull
  ) {
    await hooks.onAfterInitialPull(userId);
    if (isStale(userId, epoch)) {
      return {
        cancelled: true,
        result: {
          skipped: true,
          reason: 'cancelled',
          pulled,
          isInitialPull: allInitial,
          failedTables,
        },
      };
    }
    completedInitialHookUsers.add(userId);
  }

  return {
    cancelled: false,
    result: {
      skipped: false,
      pulled,
      isInitialPull: allInitial,
      failedTables,
    },
  };
}

/**
 * Pulls all 14 synced tables in strict Rank 0 -> 5 order using keyset pagination
 * `(server_synced_at, id)` and tombstone-first LWW application inside `runInTransaction()`.
 */
export async function pullTables(
  userId: string,
  hooks?: SyncHooks,
): Promise<SyncPullResult> {
  return runExclusiveSyncTask(userId, 'pull', false, async (epoch) => {
    const { result } = await pullTablesInternal(userId, epoch, hooks);
    return result;
  });
}

/**
 * Runs push followed by pull under a `(userId, epoch)`-scoped single-flight lock
 * so overlapping sync requests for the same active user share one run, while
 * user switches or account lifecycle invalidations never reuse a stale promise.
 */
async function maybeScheduleNextOutboxFlush(
  userId: string,
  epoch: number,
  hooks?: SyncHooks,
): Promise<void> {
  if (isStale(userId, epoch) || !getSupabaseClientOrNull()) {
    return;
  }
  try {
    const row = await sqliteDb.getFirstAsync<{
      next_ready_at: number | null;
    }>(
      `SELECT MIN(MAX(available_at_ms, next_retry_at_ms)) AS next_ready_at
       FROM sync_outbox
       WHERE user_id = ?
         AND status = 'pending'`,
      userId,
    );
    const nextReadyAt = row?.next_ready_at;
    if (typeof nextReadyAt === 'number' && Number.isFinite(nextReadyAt)) {
      scheduleDelayedBackgroundSync(userId, nextReadyAt, hooks);
    }
  } catch {
    // Non-fatal: manual sync or next write will retry.
  }
}

export async function runFullSync(
  userId: string,
  hooks?: SyncHooks,
): Promise<SyncRunResult> {
  return runExclusiveSyncTask(userId, 'full', true, async (epoch) => {
    emitSyncEvent({ type: 'start', userId });
    try {
      const pushOutcome = await pushOutboxInternal(userId, epoch);
      if (pushOutcome.cancelled) {
        const result: SyncRunResult = {
          userId,
          cancelled: true,
          push: pushOutcome.result,
          pull: emptyPullResult('cancelled', true),
        };
        emitSyncEvent({ type: 'complete', userId, result });
        return result;
      }

      const pullOutcome = await pullTablesInternal(userId, epoch, hooks);
      if (!pullOutcome.cancelled) {
        void import('@/features/workouts/communityExerciseService')
          .then((mod) => mod.syncCommunityExercises())
          .catch(() => undefined);
      }
      const result: SyncRunResult = {
        userId,
        cancelled: pullOutcome.cancelled,
        push: pushOutcome.result,
        pull: pullOutcome.result,
      };
      emitSyncEvent({ type: 'complete', userId, result });
      if (!result.cancelled && !result.push.skipped) {
        void maybeScheduleNextOutboxFlush(userId, epoch, hooks);
      }
      return result;
    } catch (error) {
      emitSyncEvent({ type: 'error', userId, error });
      throw error;
    }
  });
}

/**
 * Fire-and-forget wrapper around `runFullSync()` that safely swallows errors
 * so background triggers (app foreground, post-write) never cause unhandled rejections.
 */
export function triggerBackgroundSync(userId: string, hooks?: SyncHooks): void {
  void runFullSync(userId, hooks).catch(() => {
    // Sync errors are recorded per-row in `sync_outbox` and per-table in `sync_cursors`.
  });
}
