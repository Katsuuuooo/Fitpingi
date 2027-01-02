import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { sqliteDb } from '@/db/client';
import { seedExercisesIfNeeded } from '@/db/seed/seedExercises';
import { resetFoodSeedCache, seedFoodsForUser } from '@/db/seed/seedFoods';
import { ensureProfileExists } from '@/features/profile/profileRepo';
import { initAuthStorage, MMKV_KEYS, userStateStorage } from '@/storage/mmkv';
import {
  deleteAccount as performDeleteAccount,
  logout as performAccountLogout,
  resetTrackingData as performResetTrackingData,
  type LogoutOptions,
  type LogoutResult,
} from '@/sync/accountActions';
import { getPendingOutboxCount } from '@/sync/outbox';
import {
  getSupabaseClientOrNull,
  isSupabaseConfigured,
} from '@/sync/supabaseClient';
import {
  runFullSync,
  subscribeSyncEvents,
  triggerBackgroundSync,
  type SyncHooks,
  type SyncRunResult,
} from '@/sync/syncEngine';

const DEFAULT_SYNC_HOOKS: SyncHooks = {
  onBeforePull: async () => {
    await seedExercisesIfNeeded();
  },
  onAfterInitialPull: async (uid) => {
    await seedFoodsForUser(uid);
  },
};

export interface SignInResult {
  ok: boolean;
  error?: string;
}

export interface AuthContextValue {
  userId: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isConfigured: boolean;
  isSyncing: boolean;
  lastSyncError: string | null;
  pendingOutboxCount: number;
  signIn: (email: string, password: string) => Promise<SignInResult>;
  logout: (options?: LogoutOptions) => Promise<LogoutResult>;
  resetTrackingData: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  syncNow: () => Promise<void>;
  refreshPendingOutboxCount: (targetUserId?: string | null) => Promise<number>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function getActiveUserId(): string | null {
  const value = userStateStorage.getString(MMKV_KEYS.userState.activeUserId);
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function setActiveUserId(userId: string | null): void {
  if (typeof userId === 'string' && userId.length > 0) {
    userStateStorage.set(MMKV_KEYS.userState.activeUserId, userId);
  } else {
    userStateStorage.remove(MMKV_KEYS.userState.activeUserId);
  }
}

function mapSignInErrorDe(error: unknown): string {
  const rawMessage =
    error && typeof error === 'object' && 'message' in error
      ? String((error as { message: unknown }).message)
      : error instanceof Error
        ? error.message
        : '';
  const lower = rawMessage.toLowerCase();

  if (lower.includes('invalid login credentials')) {
    return 'E-Mail oder Passwort ist falsch.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Diese E-Mail-Adresse wurde noch nicht bestätigt.';
  }
  if (
    lower.includes('network') ||
    lower.includes('fetch') ||
    lower.includes('timeout') ||
    lower.includes('connection')
  ) {
    return 'Keine Verbindung zum Server. Bitte prüfe deine Internetverbindung.';
  }
  return 'Anmeldung fehlgeschlagen. Bitte versuche es erneut.';
}

export interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [userId, setUserId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [pendingOutboxCount, setPendingOutboxCount] = useState<number>(0);

  const isConfigured = isSupabaseConfigured();

  const refreshPendingOutboxCount = useCallback(
    async (targetUserId?: string | null): Promise<number> => {
      const effectiveUserId =
        targetUserId !== undefined ? targetUserId : getActiveUserId();
      if (!effectiveUserId) {
        setPendingOutboxCount(0);
        return 0;
      }
      try {
        const count = await getPendingOutboxCount(sqliteDb, effectiveUserId);
        setPendingOutboxCount(count);
        return count;
      } catch {
        return 0;
      }
    },
    [],
  );

  const applySyncRunResult = useCallback(
    (activeId: string, result: SyncRunResult) => {
      if (
        result.cancelled ||
        result.userId !== activeId ||
        getActiveUserId() !== activeId
      ) {
        return;
      }
      if (result.pull.failedTables.length > 0) {
        setLastSyncError(
          `Synchronisierung teilweise ausstehend (${result.pull.failedTables.length} Tabellen).`,
        );
      } else if (result.push.failedPermanent > 0) {
        setLastSyncError(
          `${result.push.failedPermanent} Änderung(en) konnten nicht synchronisiert werden.`,
        );
      } else if (result.pull.skipped) {
        setLastSyncError('Offline – lokale Daten bleiben erhalten.');
      } else {
        setLastSyncError(null);
      }
    },
    [],
  );

  // Automatically mirror background sync lifecycle into AuthContext state so
  // screens (Heute, Settings) never stay stuck showing stale "Ungesynct" banners.
  useEffect(() => {
    return subscribeSyncEvents((event) => {
      const activeId = getActiveUserId();
      if (!activeId || event.userId !== activeId) {
        return;
      }
      if (event.type === 'start') {
        setIsSyncing(true);
      } else if (event.type === 'complete') {
        setIsSyncing(false);
        applySyncRunResult(activeId, event.result);
        void refreshPendingOutboxCount(activeId);
      } else if (event.type === 'error') {
        setIsSyncing(false);
        setLastSyncError('Offline – lokale Daten bleiben erhalten.');
        void refreshPendingOutboxCount(activeId);
      }
    });
  }, [applySyncRunResult, refreshPendingOutboxCount]);

  const syncNow = useCallback(async (): Promise<void> => {
    const activeId = getActiveUserId();
    if (!activeId) {
      return;
    }
    setIsSyncing(true);
    try {
      const result = await runFullSync(activeId, DEFAULT_SYNC_HOOKS);
      applySyncRunResult(activeId, result);
    } catch {
      // Offline-first: never block or log out user on sync/network failures.
      if (getActiveUserId() === activeId) {
        setLastSyncError('Offline – lokale Daten bleiben erhalten.');
      }
    } finally {
      setIsSyncing(false);
      if (getActiveUserId() === activeId) {
        await refreshPendingOutboxCount(activeId);
      }
    }
  }, [applySyncRunResult, refreshPendingOutboxCount]);

  // Boot sequence: initialize encrypted auth store and restore offline `activeUserId`.
  useEffect(() => {
    let cancelled = false;

    const bootstrap = async () => {
      try {
        await initAuthStorage();
      } catch {
        // Storage init errors are handled at the root layout boundary; keep fallback safe.
      }
      const storedUserId = getActiveUserId();
      if (cancelled) {
        return;
      }
      setUserId(storedUserId);
      setIsLoading(false);

      if (storedUserId) {
        await refreshPendingOutboxCount(storedUserId);
        // Never wipe `activeUserId` when offline or token refresh fails.
        const supabase = getSupabaseClientOrNull();
        if (supabase) {
          void runFullSync(storedUserId, DEFAULT_SYNC_HOOKS)
            .then((result) => {
              if (
                cancelled ||
                result.cancelled ||
                result.userId !== storedUserId ||
                getActiveUserId() !== storedUserId
              ) {
                return;
              }
              if (result.pull.failedTables.length > 0) {
                setLastSyncError(
                  `Synchronisierung teilweise ausstehend (${result.pull.failedTables.length} Tabellen).`,
                );
              } else if (result.push.failedPermanent > 0) {
                setLastSyncError(
                  `${result.push.failedPermanent} Änderung(en) konnten nicht synchronisiert werden.`,
                );
              } else if (result.pull.skipped) {
                setLastSyncError('Offline – lokale Daten bleiben erhalten.');
              } else {
                setLastSyncError(null);
              }
            })
            .catch(() => {
              if (!cancelled && getActiveUserId() === storedUserId) {
                setLastSyncError('Offline – lokale Daten bleiben erhalten.');
              }
            })
            .finally(() => {
              if (!cancelled && getActiveUserId() === storedUserId) {
                void refreshPendingOutboxCount(storedUserId);
              }
            });
        } else {
          void seedFoodsForUser(storedUserId).catch(() => {
            // Will retry lazily when opening Ernährung.
          });
        }
      }
    };

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, [refreshPendingOutboxCount]);

  // Manage Supabase auto-refresh safely with AppState without ever clearing `activeUserId`.
  useEffect(() => {
    const supabase = getSupabaseClientOrNull();
    if (!supabase) {
      return;
    }

    const handleAppStateChange = (nextState: AppStateStatus) => {
      try {
        if (nextState === 'active') {
          void supabase.auth.startAutoRefresh();
          const activeId = getActiveUserId();
          if (activeId) {
            triggerBackgroundSync(activeId, DEFAULT_SYNC_HOOKS);
            void refreshPendingOutboxCount(activeId);
          }
        } else {
          void supabase.auth.stopAutoRefresh();
        }
      } catch {
        // Offline refresh failures must never crash or sign out the user.
      }
    };

    if (AppState.currentState === 'active') {
      try {
        void supabase.auth.startAutoRefresh();
      } catch {
        // Ignore startup auto-refresh errors while offline.
      }
    }

    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => {
      subscription.remove();
      try {
        void supabase.auth.stopAutoRefresh();
      } catch {
        // Ignore cleanup errors.
      }
    };
  }, [refreshPendingOutboxCount]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<SignInResult> => {
      const trimmedEmail = email.trim();
      if (!trimmedEmail || !password) {
        return {
          ok: false,
          error: 'Bitte gib E-Mail-Adresse und Passwort ein.',
        };
      }

      const supabase = getSupabaseClientOrNull();
      if (!supabase) {
        return {
          ok: false,
          error:
            'Supabase ist nicht konfiguriert. Bitte trage EXPO_PUBLIC_SUPABASE_URL und EXPO_PUBLIC_SUPABASE_ANON_KEY ein.',
        };
      }

      let signedInUserId: string | undefined;
      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (error) {
          return { ok: false, error: mapSignInErrorDe(error) };
        }
        signedInUserId = data.user?.id;
      } catch (err: unknown) {
        return { ok: false, error: mapSignInErrorDe(err) };
      }

      if (!signedInUserId) {
        return {
          ok: false,
          error: 'Anmeldung unvollständig. Es wurde keine Benutzer-ID erhalten.',
        };
      }

      // Persist offline authentication anchor BEFORE background sync so offline access works immediately.
      setActiveUserId(signedInUserId);
      setIsSyncing(true);
      setLastSyncError(null);

      let profilesPullConfirmed = false;
      let foodItemsPullConfirmed = false;
      try {
        const syncResult = await runFullSync(signedInUserId, DEFAULT_SYNC_HOOKS);
        if (getActiveUserId() !== signedInUserId) {
          return { ok: false, error: 'Anmeldung wurde abgebrochen.' };
        }

        if (syncResult.cancelled || syncResult.userId !== signedInUserId) {
          setLastSyncError(
            'Cloud-Synchronisierung wurde unterbrochen. Bitte später erneut synchronisieren.',
          );
        } else if (syncResult.pull.failedTables.length > 0) {
          setLastSyncError(
            `Cloud-Wiederherstellung teilweise ausstehend (${syncResult.pull.failedTables.length} Tabellen).`,
          );
          profilesPullConfirmed =
            !syncResult.pull.skipped &&
            !syncResult.pull.failedTables.includes('profiles');
          foodItemsPullConfirmed =
            !syncResult.pull.skipped &&
            !syncResult.pull.failedTables.includes('food_items');
        } else if (syncResult.pull.skipped) {
          setLastSyncError(
            'Cloud-Wiederherstellung aktuell pausiert. Bestehende Profildaten werden geschützt.',
          );
        } else {
          profilesPullConfirmed = true;
          foodItemsPullConfirmed = true;
          if (syncResult.push.failedPermanent > 0) {
            setLastSyncError(
              `${syncResult.push.failedPermanent} Änderung(en) konnten nicht synchronisiert werden.`,
            );
          }
        }
      } catch {
        if (getActiveUserId() !== signedInUserId) {
          return { ok: false, error: 'Anmeldung wurde abgebrochen.' };
        }
        setLastSyncError(
          'Cloud-Synchronisierung aktuell nicht erreichbar. Du kannst offline weiterarbeiten.',
        );
      } finally {
        setIsSyncing(false);
      }

      // NEVER create/enqueue a blank default profile when remote `profiles` state is unknown.
      if (profilesPullConfirmed && getActiveUserId() === signedInUserId) {
        try {
          await ensureProfileExists(signedInUserId);
        } catch {
          // Profile will be re-checked when opening Profil & Ziele.
        }
      }

      // Seed staple foods idempotently only after `food_items` pull confirmation.
      if (foodItemsPullConfirmed && getActiveUserId() === signedInUserId) {
        try {
          await seedFoodsForUser(signedInUserId);
        } catch {
          // Will retry lazily when opening Ernährung.
        }
      }

      if (getActiveUserId() !== signedInUserId) {
        return { ok: false, error: 'Anmeldung wurde abgebrochen.' };
      }

      setUserId(signedInUserId);
      await refreshPendingOutboxCount(signedInUserId);
      return { ok: true };
    },
    [refreshPendingOutboxCount],
  );

  const logout = useCallback(async (options?: LogoutOptions): Promise<LogoutResult> => {
    const previousId = getActiveUserId();
    const result = await performAccountLogout(options);
    if (result.status === 'completed') {
      resetFoodSeedCache(previousId ?? undefined);
      setUserId(null);
      setPendingOutboxCount(0);
      setLastSyncError(null);
    } else {
      setPendingOutboxCount(result.pendingCount);
    }
    return result;
  }, []);

  const resetTrackingData = useCallback(async (): Promise<void> => {
    await performResetTrackingData({
      onAfterResetTracking: async (uid) => {
        resetFoodSeedCache(uid);
        await seedFoodsForUser(uid, { force: true });
      },
    });
    const activeId = getActiveUserId();
    setLastSyncError(null);
    await refreshPendingOutboxCount(activeId);
  }, [refreshPendingOutboxCount]);

  const deleteAccount = useCallback(async (): Promise<void> => {
    const previousId = getActiveUserId();
    await performDeleteAccount();
    resetFoodSeedCache(previousId ?? undefined);
    setUserId(null);
    setPendingOutboxCount(0);
    setLastSyncError(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      userId,
      isAuthenticated: userId !== null,
      isLoading,
      isConfigured,
      isSyncing,
      lastSyncError,
      pendingOutboxCount,
      signIn,
      logout,
      resetTrackingData,
      deleteAccount,
      syncNow,
      refreshPendingOutboxCount,
    }),
    [
      userId,
      isLoading,
      isConfigured,
      isSyncing,
      lastSyncError,
      pendingOutboxCount,
      signIn,
      logout,
      resetTrackingData,
      deleteAccount,
      syncNow,
      refreshPendingOutboxCount,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (ctx === null) {
    throw new Error('useAuth() must be used within an <AuthProvider>.');
  }
  return ctx;
}
