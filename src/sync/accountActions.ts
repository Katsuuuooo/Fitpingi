import * as Notifications from 'expo-notifications';

import { runInTransaction, sqliteDb } from '../db/client';
import {
  clearAllStoresOnDelete,
  clearTrackingUserStateOnReset,
  clearUserStateOnLogout,
  getPreworkoutNotificationIdsJson,
  getSupplementRemindersJson,
  MMKV_KEYS,
  userStateStorage,
} from '../storage/mmkv';
import {
  getPendingOutboxCount,
  SYNC_TABLES_RANK_DESC,
  TRACKING_TABLES_RANK_DESC,
} from './outbox';
import { getSupabaseClient, getSupabaseClientOrNull } from './supabaseClient';
import { invalidateAndDrainActiveSync } from './syncEngine';

export interface LogoutOptions {
  /**
   * Optional confirmation callback invoked when `sync_outbox` has unsynced rows.
   * Return `false` to abort logout and keep local data intact.
   */
  onPendingOutbox?: (pendingCount: number) => boolean | Promise<boolean>;
}

export interface LogoutResult {
  status: 'completed' | 'cancelled';
  pendingCount: number;
}

export interface AccountActionHooks {
  /** Runs after tracking reset completes (e.g. C.4 `seedFoods(userId)`). */
  onAfterResetTracking?: (userId: string) => Promise<void>;
}

const TRACKING_TABLES_IN_SQL = TRACKING_TABLES_RANK_DESC.map(
  (t) => `'${t}'`,
).join(', ');

async function cancelAllScheduledAppNotifications(): Promise<void> {
  const ids = new Set<string>();
  const timerId = userStateStorage.getString(
    MMKV_KEYS.userState.activeTimerNotificationId,
  );
  if (timerId) {
    ids.add(timerId);
  }
  for (const supp of getSupplementRemindersJson()) {
    if (supp.notificationId) {
      ids.add(supp.notificationId);
    }
  }
  for (const pwId of getPreworkoutNotificationIdsJson()) {
    if (pwId) {
      ids.add(pwId);
    }
  }

  for (const notificationId of ids) {
    try {
      await Notifications.cancelScheduledNotificationAsync(notificationId);
    } catch {
      // Best-effort cancellation (notification may already have fired or platform unavailable).
    }
  }
}

async function wipeAllUserTablesAndSyncState(): Promise<void> {
  await runInTransaction(async () => {
    for (const tableName of SYNC_TABLES_RANK_DESC) {
      await sqliteDb.runAsync(`DELETE FROM "${tableName}"`);
    }
    await sqliteDb.runAsync(`DELETE FROM sync_outbox`);
    await sqliteDb.runAsync(`DELETE FROM sync_cursors`);
  });
}

async function wipeTrackingTablesAndSyncState(): Promise<void> {
  await runInTransaction(async () => {
    for (const tableName of TRACKING_TABLES_RANK_DESC) {
      await sqliteDb.runAsync(`DELETE FROM "${tableName}"`);
    }
    await sqliteDb.runAsync(
      `DELETE FROM sync_outbox WHERE table_name IN (${TRACKING_TABLES_IN_SQL})`,
    );
    await sqliteDb.runAsync(
      `DELETE FROM sync_cursors WHERE table_name IN (${TRACKING_TABLES_IN_SQL})`,
    );
  });
}

/**
 * Logout lifecycle (`SCHEMA.md` §6.2):
 * 1. Check unsynced `sync_outbox` count and allow caller to warn/abort.
 * 2. Cancel/drain any active sync, then cancel scheduled local timer notification.
 * 3. `supabase.auth.signOut()` with offline `scope: 'local'` fallback.
 * 4. Re-drain any sync started during sign-out, then delete all 14 SQLite user tables
 *    (Rank 5 -> 0) + `sync_outbox` + `sync_cursors`.
 * 5. Clear `fitpingi.user-state` + `fitpingi.auth-session` (preserving `fitpingi.app-prefs` + catalogs).
 */
export async function logout(options?: LogoutOptions): Promise<LogoutResult> {
  const activeUserId = userStateStorage.getString(
    MMKV_KEYS.userState.activeUserId,
  );
  const pendingCount = activeUserId
    ? await getPendingOutboxCount(sqliteDb, activeUserId)
    : 0;

  if (pendingCount > 0 && options?.onPendingOutbox) {
    const confirmed = await options.onPendingOutbox(pendingCount);
    if (!confirmed) {
      return { status: 'cancelled', pendingCount };
    }
  }

  await invalidateAndDrainActiveSync();
  await cancelAllScheduledAppNotifications();

  const supabase = getSupabaseClientOrNull();
  if (supabase) {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        await supabase.auth.signOut({ scope: 'local' });
      }
    } catch {
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch {
        // Offline logout must still wipe local user state once confirmed.
      }
    }
  }

  await invalidateAndDrainActiveSync();
  await wipeAllUserTablesAndSyncState();
  clearUserStateOnLogout();
  if (activeUserId) {
    void import('@/features/social/socialService')
      .then((mod) => mod.stopLiveWorkoutProjection(activeUserId))
      .catch(() => undefined);
  }
  void import('@/features/widgets/liveWorkoutBridge')
    .then((mod) => mod.endActiveWorkoutLiveSurface())
    .catch(() => undefined);
  void import('@/features/widgets/widgetBridge')
    .then((mod) => mod.clearWidgetsOnSignOut())
    .catch(() => undefined);

  return { status: 'completed', pendingCount };
}

/**
 * Reset tracking data lifecycle (`SCHEMA.md` §6.2):
 * 1. Require online Supabase RPC `reset_user_tracking_data()` (aborts before local wipe on error).
 * 2. Cancel/drain active sync and cancel scheduled local timer notification.
 * 3. Delete 13 SQLite tracking tables (Rank 5 -> 0) + matching `sync_outbox`/`sync_cursors` rows
 *    (strictly preserves `profiles` and its outbox/cursor rows).
 * 4. Remove strictly the non-identity `fitpingi.user-state` tracking keys (preserves `activeUserId`).
 * 5. Invoke optional `hooks.onAfterResetTracking(userId)` (e.g. re-seed staple foods in C.4).
 */
export async function resetTrackingData(
  hooks?: AccountActionHooks,
): Promise<void> {
  const supabase = getSupabaseClient();
  const { error } = await supabase.rpc('reset_user_tracking_data');
  if (error) {
    throw error;
  }

  let userId = userStateStorage.getString(MMKV_KEYS.userState.activeUserId);
  if (!userId) {
    try {
      const { data } = await supabase.auth.getUser();
      userId = data.user?.id;
    } catch {
      userId = undefined;
    }
  }

  await cancelAllScheduledAppNotifications();
  await invalidateAndDrainActiveSync();
  await wipeTrackingTablesAndSyncState();
  clearTrackingUserStateOnReset();
  if (userId) {
    void import('@/features/social/socialService')
      .then((mod) => mod.stopLiveWorkoutProjection(userId))
      .catch(() => undefined);
  }
  void import('@/features/widgets/liveWorkoutBridge')
    .then((mod) => mod.endActiveWorkoutLiveSurface())
    .catch(() => undefined);

  if (userId) {
    await hooks?.onAfterResetTracking?.(userId);
    void import('@/features/widgets/widgetBridge')
      .then((mod) => mod.syncAllWidgets(userId))
      .catch(() => undefined);
  }
}

/**
 * Account deletion lifecycle (`SCHEMA.md` §6.2):
 * 1. Call Supabase RPC `delete_user_account()` (aborts before local wipe on error).
 * 2. Call `signOut({ scope: 'local' })` (global `signOut()` returns 401 once `auth.users` is gone).
 * 3. Cancel scheduled local timer notification and drain any active sync.
 * 4. Delete all 14 SQLite user tables (Rank 5 -> 0) + `sync_outbox` + `sync_cursors`.
 * 5. Wipe all 3 MMKV stores (`app-prefs`, `user-state`, `auth-session`); catalogs remain intact.
 */
export async function deleteAccount(): Promise<void> {
  const supabase = getSupabaseClient();
  const { error } = await supabase.rpc('delete_user_account');
  if (error) {
    throw error;
  }

  try {
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    // Session cleanup proceeds via MMKV wipe below.
  }

  await cancelAllScheduledAppNotifications();
  await invalidateAndDrainActiveSync();
  await wipeAllUserTablesAndSyncState();
  clearAllStoresOnDelete();
  void import('@/features/widgets/liveWorkoutBridge')
    .then((mod) => mod.endActiveWorkoutLiveSurface())
    .catch(() => undefined);
  void import('@/features/widgets/widgetBridge')
    .then((mod) => mod.clearWidgetsOnSignOut())
    .catch(() => undefined);
}
