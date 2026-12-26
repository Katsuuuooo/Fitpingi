import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import {
  createMMKV,
  deleteMMKV,
  existsMMKV,
  type MMKV,
} from 'react-native-mmkv';

import {
  isExerciseNoteScope,
  type ExerciseNotesMap,
  type StoredExerciseNote,
} from '../domain/workouts/exerciseNotes';
import { DEFAULT_HUE_ANGLE, normalizeHueAngle } from '../theme/hueEngine';
import {
  DEFAULT_EXERCISE_MEDIA_SOURCE,
  DEFAULT_THEME_PREFERENCE,
  isExerciseMediaSource,
  isThemePreference,
  MMKV_KEYS,
  SECURE_STORE_KEYS,
  STORAGE_IDS,
  TRACKING_USER_STATE_KEYS,
  type ExerciseMediaSource,
  type ThemePreference,
} from './keys';

export {
  DEFAULT_EXERCISE_MEDIA_SOURCE,
  DEFAULT_THEME_PREFERENCE,
  isExerciseMediaSource,
  MMKV_KEYS,
  SECURE_STORE_KEYS,
  STORAGE_IDS,
  TRACKING_USER_STATE_KEYS,
  type ExerciseMediaSource,
  type ThemePreference,
};

// 16 CSPRNG bytes hex-encoded => 32 ASCII chars => strictly 32 UTF-8 bytes for AES-256.
const AUTH_KEY_RANDOM_BYTES = 16;
const AUTH_KEY_HEX_LENGTH = AUTH_KEY_RANDOM_BYTES * 2;
const AUTH_KEY_HEX_REGEX = /^[0-9a-f]{32}$/;

const SECURE_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

export const appPrefsStorage: MMKV = createMMKV({
  id: STORAGE_IDS.appPrefs,
});

export const userStateStorage: MMKV = createMMKV({
  id: STORAGE_IDS.userState,
});

let authStorageInstance: MMKV | null = null;
let authStorageInitPromise: Promise<MMKV> | null = null;
let authClearGeneration = 0;

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function isValidAes256HexKey(value: string | null): value is string {
  return (
    typeof value === 'string' &&
    value.length === AUTH_KEY_HEX_LENGTH &&
    AUTH_KEY_HEX_REGEX.test(value)
  );
}

async function generateAndStoreAuthKey(): Promise<string> {
  const bytes = await Crypto.getRandomBytesAsync(AUTH_KEY_RANDOM_BYTES);
  const key = bytesToHex(bytes);
  await SecureStore.setItemAsync(
    SECURE_STORE_KEYS.authMmkvKey,
    key,
    SECURE_STORE_OPTIONS,
  );
  return key;
}

function openEncryptedAuthStorage(encryptionKey: string): MMKV {
  const instance = createMMKV({
    id: STORAGE_IDS.authSession,
    encryptionKey,
    encryptionType: 'AES-256',
  });
  // Eager probe to catch key mismatch / CRC corruption immediately on boot.
  instance.getAllKeys();
  return instance;
}

function safelyDeleteAuthStoreFile(): void {
  try {
    if (existsMMKV(STORAGE_IDS.authSession)) {
      deleteMMKV(STORAGE_IDS.authSession);
    }
  } catch {
    // Best-effort cleanup before recreating a fresh encrypted store.
  }
}

async function createAuthStorageInternal(): Promise<MMKV> {
  if (Platform.OS === 'web') {
    // react-native-mmkv v4 explicitly throws if `encryptionKey` is passed on Web.
    return createMMKV({ id: STORAGE_IDS.authSession });
  }

  // Propagate transient Keychain/Keystore read errors to the boot error boundary
  // instead of treating them as a missing key and wiping `fitpingi.auth-session`.
  const storedKey = await SecureStore.getItemAsync(
    SECURE_STORE_KEYS.authMmkvKey,
    SECURE_STORE_OPTIONS,
  );

  if (isValidAes256HexKey(storedKey)) {
    try {
      return openEncryptedAuthStorage(storedKey);
    } catch {
      // Fail closed on decryption/integrity failure: wipe ciphertext and rotate key.
      safelyDeleteAuthStoreFile();
      const rotatedKey = await generateAndStoreAuthKey();
      return openEncryptedAuthStorage(rotatedKey);
    }
  }

  // Missing (`null`) or malformed key value: wipe any orphaned encrypted store and rotate.
  safelyDeleteAuthStoreFile();
  const freshKey = await generateAndStoreAuthKey();
  return openEncryptedAuthStorage(freshKey);
}

/**
 * Lazily initializes the AES-256 encrypted `fitpingi.auth-session` MMKV v4 store
 * (unencrypted fallback on Web where MMKV encryption throws). Must complete before
 * mounting `AuthGuard`.
 */
export async function initAuthStorage(): Promise<MMKV> {
  if (authStorageInstance !== null) {
    return authStorageInstance;
  }
  if (authStorageInitPromise === null) {
    const clearGenAtStart = authClearGeneration;
    authStorageInitPromise = createAuthStorageInternal()
      .then((instance) => {
        if (authClearGeneration !== clearGenAtStart) {
          instance.clearAll();
        }
        authStorageInstance = instance;
        return instance;
      })
      .catch((error: unknown) => {
        authStorageInitPromise = null;
        throw error;
      });
  }
  return authStorageInitPromise;
}

export function getAuthStorage(): MMKV {
  if (authStorageInstance === null) {
    throw new Error(
      'Auth storage is not initialized. Await initAuthStorage() before calling getAuthStorage().',
    );
  }
  return authStorageInstance;
}

/**
 * Async storage adapter for `@supabase/supabase-js` backed by `fitpingi.auth-session`.
 */
export const supabaseAuthStorageAdapter = {
  async getItem(key: string): Promise<string | null> {
    const store = await initAuthStorage();
    return store.getString(key) ?? null;
  },
  async setItem(key: string, value: string): Promise<void> {
    const store = await initAuthStorage();
    store.set(key, value);
  },
  async removeItem(key: string): Promise<void> {
    const store = await initAuthStorage();
    store.remove(key);
  },
};

export function getHueAngle(): number {
  const raw = appPrefsStorage.getNumber(MMKV_KEYS.appPrefs.hueAngle);
  if (raw === undefined) {
    return DEFAULT_HUE_ANGLE;
  }
  return normalizeHueAngle(raw);
}

export function setHueAngle(hueAngle: number): number {
  const normalized = normalizeHueAngle(hueAngle);
  appPrefsStorage.set(MMKV_KEYS.appPrefs.hueAngle, normalized);
  return normalized;
}

export function getThemePreference(): ThemePreference {
  const raw = appPrefsStorage.getString(MMKV_KEYS.appPrefs.themePreference);
  return isThemePreference(raw) ? raw : DEFAULT_THEME_PREFERENCE;
}

export function setThemePreference(preference: ThemePreference): void {
  const next: ThemePreference = isThemePreference(preference)
    ? preference
    : DEFAULT_THEME_PREFERENCE;
  appPrefsStorage.set(MMKV_KEYS.appPrefs.themePreference, next);
}

const exerciseMediaSourceListeners = new Set<
  (source: ExerciseMediaSource) => void
>();

export function getExerciseMediaSource(): ExerciseMediaSource {
  const raw = appPrefsStorage.getString(MMKV_KEYS.appPrefs.exerciseMediaSource);
  return isExerciseMediaSource(raw) ? raw : DEFAULT_EXERCISE_MEDIA_SOURCE;
}

export function setExerciseMediaSource(source: ExerciseMediaSource): void {
  const next: ExerciseMediaSource = isExerciseMediaSource(source)
    ? source
    : DEFAULT_EXERCISE_MEDIA_SOURCE;
  appPrefsStorage.set(MMKV_KEYS.appPrefs.exerciseMediaSource, next);
  for (const listener of exerciseMediaSourceListeners) {
    listener(next);
  }
}

export function subscribeExerciseMediaSource(
  listener: (source: ExerciseMediaSource) => void,
): () => void {
  exerciseMediaSourceListeners.add(listener);
  return () => {
    exerciseMediaSourceListeners.delete(listener);
  };
}

function clearAuthStorage(): void {
  // Mark any in-flight initAuthStorage() as stale so it clears its instance before resolving.
  authClearGeneration += 1;
  if (authStorageInstance !== null) {
    authStorageInstance.clearAll();
  } else {
    safelyDeleteAuthStoreFile();
  }
}

/**
 * Logout lifecycle: clears `fitpingi.user-state` and `fitpingi.auth-session`,
 * preserving device preferences (`fitpingi.app-prefs`).
 */
export function clearUserStateOnLogout(): void {
  userStateStorage.clearAll();
  clearAuthStorage();
}

/**
 * Tracking-reset lifecycle: removes ONLY the 4 non-identity tracking keys from
 * `fitpingi.user-state`, preserving `activeUserId`, `fitpingi.app-prefs`, and
 * `fitpingi.auth-session`.
 */
export function clearTrackingUserStateOnReset(): void {
  for (const key of TRACKING_USER_STATE_KEYS) {
    userStateStorage.remove(key);
  }
}

/**
 * Account-deletion lifecycle: wipes all 3 MMKV stores (`app-prefs`, `user-state`,
 * and `auth-session`).
 */
export function clearAllStoresOnDelete(): void {
  appPrefsStorage.clearAll();
  userStateStorage.clearAll();
  clearAuthStorage();
  for (const listener of exerciseMediaSourceListeners) {
    listener(DEFAULT_EXERCISE_MEDIA_SOURCE);
  }
}

export interface AiConsentState {
  granted: boolean;
  timestampMs: number | null;
}

export function getAiConsent(): AiConsentState {
  const granted = Boolean(
    userStateStorage.getBoolean(MMKV_KEYS.userState.aiConsentGranted),
  );
  const rawTs = userStateStorage.getNumber(
    MMKV_KEYS.userState.aiConsentTimestampMs,
  );
  const timestampMs =
    granted && typeof rawTs === 'number' && Number.isFinite(rawTs)
      ? rawTs
      : null;
  return { granted, timestampMs };
}

export function grantAiConsent(nowMs: number = Date.now()): AiConsentState {
  userStateStorage.set(MMKV_KEYS.userState.aiConsentGranted, true);
  userStateStorage.set(MMKV_KEYS.userState.aiConsentTimestampMs, nowMs);
  return { granted: true, timestampMs: nowMs };
}

export function revokeAiConsent(): void {
  userStateStorage.set(MMKV_KEYS.userState.aiConsentGranted, false);
  userStateStorage.remove(MMKV_KEYS.userState.aiConsentTimestampMs);
}

export interface StoredSupplementReminder {
  id: string;
  name: string;
  dosage: string | null;
  timeLocal: string;
  enabled: boolean;
  notificationId: string | null;
}

export interface StoredPreworkoutReminderConfig {
  enabled: boolean;
  leadMinutes: number;
}

export type StoredSupplementTakenByDate = Record<string, string[]>;

export const DEFAULT_PREWORKOUT_CONFIG: StoredPreworkoutReminderConfig = {
  enabled: false,
  leadMinutes: 30,
};

function readJsonOrFallback<T>(key: string, fallback: T): T {
  const raw = userStateStorage.getString(key);
  if (!raw) {
    return fallback;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function getSupplementRemindersJson(): StoredSupplementReminder[] {
  const parsed = readJsonOrFallback<unknown>(
    MMKV_KEYS.userState.supplementRemindersJson,
    [],
  );
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.filter(
    (item): item is StoredSupplementReminder =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as StoredSupplementReminder).id === 'string' &&
      typeof (item as StoredSupplementReminder).name === 'string' &&
      typeof (item as StoredSupplementReminder).timeLocal === 'string' &&
      typeof (item as StoredSupplementReminder).enabled === 'boolean',
  );
}

export function setSupplementRemindersJson(
  reminders: readonly StoredSupplementReminder[],
): void {
  userStateStorage.set(
    MMKV_KEYS.userState.supplementRemindersJson,
    JSON.stringify(reminders),
  );
}

export function getSupplementTakenByDateJson(): StoredSupplementTakenByDate {
  const parsed = readJsonOrFallback<unknown>(
    MMKV_KEYS.userState.supplementTakenByDateJson,
    {},
  );
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {};
  }
  const out: StoredSupplementTakenByDate = {};
  for (const [dateKey, ids] of Object.entries(parsed)) {
    if (Array.isArray(ids)) {
      out[dateKey] = ids.filter((v): v is string => typeof v === 'string');
    }
  }
  return out;
}

export function setSupplementTakenByDateJson(
  map: StoredSupplementTakenByDate,
): void {
  userStateStorage.set(
    MMKV_KEYS.userState.supplementTakenByDateJson,
    JSON.stringify(map),
  );
}

export function getPreworkoutReminderConfigJson(): StoredPreworkoutReminderConfig {
  const parsed = readJsonOrFallback<unknown>(
    MMKV_KEYS.userState.preworkoutReminderConfigJson,
    DEFAULT_PREWORKOUT_CONFIG,
  );
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ...DEFAULT_PREWORKOUT_CONFIG };
  }
  const obj = parsed as Partial<StoredPreworkoutReminderConfig>;
  const lead =
    typeof obj.leadMinutes === 'number' && Number.isFinite(obj.leadMinutes)
      ? Math.max(5, Math.min(180, Math.round(obj.leadMinutes)))
      : DEFAULT_PREWORKOUT_CONFIG.leadMinutes;
  return {
    enabled: Boolean(obj.enabled),
    leadMinutes: lead,
  };
}

export function setPreworkoutReminderConfigJson(
  config: StoredPreworkoutReminderConfig,
): void {
  userStateStorage.set(
    MMKV_KEYS.userState.preworkoutReminderConfigJson,
    JSON.stringify({
      enabled: Boolean(config.enabled),
      leadMinutes: Math.max(5, Math.min(180, Math.round(config.leadMinutes))),
    }),
  );
}

export function getPreworkoutNotificationIdsJson(): string[] {
  const parsed = readJsonOrFallback<unknown>(
    MMKV_KEYS.userState.preworkoutNotificationIdsJson,
    [],
  );
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.filter((v): v is string => typeof v === 'string');
}

export function setPreworkoutNotificationIdsJson(ids: readonly string[]): void {
  userStateStorage.set(
    MMKV_KEYS.userState.preworkoutNotificationIdsJson,
    JSON.stringify(ids),
  );
}

export interface StoredSocialPrivacySettings {
  handle: string | null;
  displayName: string | null;
  inviteCode: string | null;
  shareLiveWorkoutDefault: boolean;
  shareMacrosEnabled: boolean;
  shareActivityEnabled: boolean;
}

export const DEFAULT_SOCIAL_PRIVACY: StoredSocialPrivacySettings = {
  handle: null,
  displayName: null,
  inviteCode: null,
  shareLiveWorkoutDefault: false,
  shareMacrosEnabled: false,
  shareActivityEnabled: false,
};

export function getSocialPrivacyJson(): StoredSocialPrivacySettings {
  const parsed = readJsonOrFallback<unknown>(
    MMKV_KEYS.userState.socialPrivacyJson,
    DEFAULT_SOCIAL_PRIVACY,
  );
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ...DEFAULT_SOCIAL_PRIVACY };
  }
  const obj = parsed as Partial<StoredSocialPrivacySettings>;
  return {
    handle: typeof obj.handle === 'string' ? obj.handle : null,
    displayName: typeof obj.displayName === 'string' ? obj.displayName : null,
    inviteCode: typeof obj.inviteCode === 'string' ? obj.inviteCode : null,
    shareLiveWorkoutDefault: Boolean(obj.shareLiveWorkoutDefault),
    shareMacrosEnabled: Boolean(obj.shareMacrosEnabled),
    shareActivityEnabled: Boolean(obj.shareActivityEnabled),
  };
}

export function setSocialPrivacyJson(
  settings: StoredSocialPrivacySettings,
): void {
  userStateStorage.set(
    MMKV_KEYS.userState.socialPrivacyJson,
    JSON.stringify({
      handle: settings.handle,
      displayName: settings.displayName,
      inviteCode: settings.inviteCode,
      shareLiveWorkoutDefault: Boolean(settings.shareLiveWorkoutDefault),
      shareMacrosEnabled: Boolean(settings.shareMacrosEnabled),
      shareActivityEnabled: Boolean(settings.shareActivityEnabled),
    }),
  );
}

export function getActiveLiveShareSessionId(): string | null {
  return (
    userStateStorage.getString(MMKV_KEYS.userState.activeLiveShareSessionId) ??
    null
  );
}

export function setActiveLiveShareSessionId(sessionId: string | null): void {
  if (sessionId) {
    userStateStorage.set(
      MMKV_KEYS.userState.activeLiveShareSessionId,
      sessionId,
    );
  } else {
    userStateStorage.remove(MMKV_KEYS.userState.activeLiveShareSessionId);
  }
}

export function getPendingStartSessionId(): string | null {
  return (
    userStateStorage.getString(MMKV_KEYS.userState.pendingStartSessionId) ??
    null
  );
}

export function setPendingStartSessionId(sessionId: string | null): void {
  if (sessionId) {
    userStateStorage.set(MMKV_KEYS.userState.pendingStartSessionId, sessionId);
  } else {
    userStateStorage.remove(MMKV_KEYS.userState.pendingStartSessionId);
  }
}

export function isSessionPendingStart(
  sessionId: string | null | undefined,
): boolean {
  if (!sessionId) return false;
  return getPendingStartSessionId() === sessionId;
}

export function getShowWorkoutSummaryAfterFinish(): boolean {
  return (
    appPrefsStorage.getBoolean(
      MMKV_KEYS.appPrefs.showWorkoutSummaryAfterFinish,
    ) ?? true
  );
}

export function setShowWorkoutSummaryAfterFinish(enabled: boolean): void {
  appPrefsStorage.set(
    MMKV_KEYS.appPrefs.showWorkoutSummaryAfterFinish,
    enabled,
  );
}

export interface PendingCommunityExerciseRecord {
  id: string;
  creatorUserId: string;
  name: string;
  aliases: string;
  equipment: string | null;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  defaultLoadMode: string;
  defaultSideMode: string;
  defaultCouplingMode: string;
  notes: string | null;
  createdAt: number;
  updatedAt: number;
}

export function getPendingCommunityExercisesJson(): PendingCommunityExerciseRecord[] {
  const parsed = readJsonOrFallback<unknown>(
    MMKV_KEYS.userState.pendingCommunityExercisesJson,
    [],
  );
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.filter(
    (item): item is PendingCommunityExerciseRecord =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as PendingCommunityExerciseRecord).id === 'string' &&
      typeof (item as PendingCommunityExerciseRecord).name === 'string',
  );
}

export function setPendingCommunityExercisesJson(
  items: readonly PendingCommunityExerciseRecord[],
): void {
  if (items.length === 0) {
    userStateStorage.remove(MMKV_KEYS.userState.pendingCommunityExercisesJson);
    return;
  }
  userStateStorage.set(
    MMKV_KEYS.userState.pendingCommunityExercisesJson,
    JSON.stringify(items),
  );
}

export function hasFinishedOnboarding(userId: string): boolean {
  if (!userId) return true;
  const list = readJsonOrFallback<unknown>(
    MMKV_KEYS.userState.onboardingDoneUserIdsJson,
    [],
  );
  return Array.isArray(list) && list.includes(userId);
}

export function markOnboardingFinished(userId: string): void {
  if (!userId) return;
  const list = readJsonOrFallback<unknown>(
    MMKV_KEYS.userState.onboardingDoneUserIdsJson,
    [],
  );
  const existing = Array.isArray(list)
    ? list.filter((item): item is string => typeof item === 'string')
    : [];
  if (!existing.includes(userId)) {
    userStateStorage.set(
      MMKV_KEYS.userState.onboardingDoneUserIdsJson,
      JSON.stringify([...existing, userId]),
    );
  }
}

function readAllExerciseNotesByUser(): Record<string, ExerciseNotesMap> {
  const parsed = readJsonOrFallback<unknown>(
    MMKV_KEYS.userState.exerciseNotesByUserJson,
    {},
  );
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {};
  }
  const result: Record<string, ExerciseNotesMap> = {};
  for (const [uid, rawMap] of Object.entries(parsed)) {
    if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) {
      continue;
    }
    const cleanMap: ExerciseNotesMap = {};
    for (const [exKey, rawNote] of Object.entries(
      rawMap as Record<string, unknown>,
    )) {
      if (!rawNote || typeof rawNote !== 'object' || Array.isArray(rawNote)) {
        continue;
      }
      const candidate = rawNote as Partial<StoredExerciseNote>;
      if (
        typeof candidate.text === 'string' &&
        candidate.text.trim().length > 0 &&
        isExerciseNoteScope(candidate.scope)
      ) {
        cleanMap[exKey] = {
          text: candidate.text.trim(),
          scope: candidate.scope,
          createdInSessionId:
            typeof candidate.createdInSessionId === 'string'
              ? candidate.createdInSessionId
              : null,
          updatedAtMs:
            typeof candidate.updatedAtMs === 'number' &&
            Number.isFinite(candidate.updatedAtMs)
              ? candidate.updatedAtMs
              : 0,
        };
      }
    }
    result[uid] = cleanMap;
  }
  return result;
}

export function getExerciseNotesMap(userId: string): ExerciseNotesMap {
  if (!userId) {
    return {};
  }
  const all = readAllExerciseNotesByUser();
  return all[userId] ?? {};
}

export function setExerciseNotesMap(
  userId: string,
  notes: ExerciseNotesMap,
): void {
  if (!userId) {
    return;
  }
  const all = readAllExerciseNotesByUser();
  if (Object.keys(notes).length === 0) {
    delete all[userId];
  } else {
    all[userId] = notes;
  }
  userStateStorage.set(
    MMKV_KEYS.userState.exerciseNotesByUserJson,
    JSON.stringify(all),
  );
}

export function getAutoFinishedSessionIds(): string[] {
  const parsed = readJsonOrFallback<unknown>(
    MMKV_KEYS.userState.autoFinishedSessionIdsJson,
    [],
  );
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.filter((id): id is string => typeof id === 'string');
}

export function markSessionAutoFinished(sessionId: string): void {
  if (!sessionId) return;
  const existing = getAutoFinishedSessionIds();
  if (!existing.includes(sessionId)) {
    const next = [...existing.slice(-199), sessionId];
    userStateStorage.set(
      MMKV_KEYS.userState.autoFinishedSessionIdsJson,
      JSON.stringify(next),
    );
  }
}

export function isSessionAutoFinished(
  sessionId: string | null | undefined,
): boolean {
  if (!sessionId) return false;
  return getAutoFinishedSessionIds().includes(sessionId);
}

