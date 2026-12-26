export type ThemePreference = 'system' | 'light' | 'dark';

export const DEFAULT_THEME_PREFERENCE: ThemePreference = 'system';

export type ExerciseMediaSource = 'repdb' | 'movekit';

export const DEFAULT_EXERCISE_MEDIA_SOURCE: ExerciseMediaSource = 'repdb';

export const STORAGE_IDS = {
  appPrefs: 'fitpingi.app-prefs',
  userState: 'fitpingi.user-state',
  authSession: 'fitpingi.auth-session',
} as const;

export const SECURE_STORE_KEYS = {
  authMmkvKey: 'fitpingi.auth-session.aes256-key',
} as const;

export const MMKV_KEYS = {
  appPrefs: {
    hueAngle: 'hueAngle',
    themePreference: 'themePreference',
    exerciseMediaSource: 'exerciseMediaSource',
    showWorkoutSummaryAfterFinish: 'showWorkoutSummaryAfterFinish',
  },
  userState: {
    activeUserId: 'activeUserId',
    aiConsentGranted: 'aiConsentGranted',
    aiConsentTimestampMs: 'aiConsentTimestampMs',
    activeSessionId: 'activeSessionId',
    pendingStartSessionId: 'pendingStartSessionId',
    activeTimerNotificationId: 'activeTimerNotificationId',
    supplementRemindersJson: 'supplementRemindersJson',
    supplementTakenByDateJson: 'supplementTakenByDateJson',
    preworkoutReminderConfigJson: 'preworkoutReminderConfigJson',
    preworkoutNotificationIdsJson: 'preworkoutNotificationIdsJson',
    socialPrivacyJson: 'socialPrivacyJson',
    activeLiveShareSessionId: 'activeLiveShareSessionId',
    onboardingDoneUserIdsJson: 'onboardingDoneUserIdsJson',
    exerciseNotesByUserJson: 'exerciseNotesByUserJson',
    pendingCommunityExercisesJson: 'pendingCommunityExercisesJson',
    autoFinishedSessionIdsJson: 'autoFinishedSessionIdsJson',
  },
} as const;

/**
 * Non-identity user-state keys removed by `resetTrackingData()`,
 * deliberately preserving `activeUserId`.
 */
export const TRACKING_USER_STATE_KEYS = [
  MMKV_KEYS.userState.aiConsentGranted,
  MMKV_KEYS.userState.aiConsentTimestampMs,
  MMKV_KEYS.userState.activeSessionId,
  MMKV_KEYS.userState.pendingStartSessionId,
  MMKV_KEYS.userState.activeTimerNotificationId,
  MMKV_KEYS.userState.supplementRemindersJson,
  MMKV_KEYS.userState.supplementTakenByDateJson,
  MMKV_KEYS.userState.preworkoutReminderConfigJson,
  MMKV_KEYS.userState.preworkoutNotificationIdsJson,
  MMKV_KEYS.userState.activeLiveShareSessionId,
  MMKV_KEYS.userState.exerciseNotesByUserJson,
  MMKV_KEYS.userState.autoFinishedSessionIdsJson,
] as const;

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

export function isExerciseMediaSource(
  value: unknown,
): value is ExerciseMediaSource {
  return value === 'repdb' || value === 'movekit';
}
