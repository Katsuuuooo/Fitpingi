import { createAudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';
import {
  AndroidImportance,
  AndroidNotificationVisibility,
} from 'expo-notifications';
import { Platform } from 'react-native';

import type { TimerKind } from '@/db/schema';
import { MMKV_KEYS, userStateStorage } from '@/storage/mmkv';

const REST_TIMER_CHANNEL_ID = 'fitpingi-rest-timer';
let notificationsConfigured = false;

/**
 * Configures local-only OS rest-timer notifications (`enableRemoteNotifications: false`).
 * Suppresses OS banners while the app is active in the foreground so the in-app
 * audio + haptic cue handles completion cleanly.
 */
export async function configureRestNotifications(): Promise<void> {
  if (notificationsConfigured) {
    return;
  }
  notificationsConfigured = true;

  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const kind = notification.request.content.data?.kind;
      const showForeground =
        kind === 'supplement_reminder' ||
        kind === 'preworkout_reminder' ||
        kind === 'auto_finished_workout';
      return {
        shouldShowBanner: showForeground,
        shouldShowList: showForeground,
        shouldPlaySound: showForeground,
        shouldSetBadge: false,
      };
    },
  });

  if (Platform.OS === 'android') {
    try {
      await Notifications.setNotificationChannelAsync(REST_TIMER_CHANNEL_ID, {
        name: 'Pausentimer',
        importance: AndroidImportance.HIGH,
        vibrationPattern: [0, 200, 100, 200],
        sound: 'default',
        lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
      });
    } catch {
      // Ignore on unsupported environments (e.g. simulator/headless test).
    }
  }
}

export async function ensureLocalNotificationPermission(): Promise<boolean> {
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) {
      return true;
    }
    if (!current.canAskAgain) {
      return false;
    }
    const requested = await Notifications.requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowSound: true,
        allowBadge: false,
      },
    });
    return requested.granted;
  } catch {
    return false;
  }
}

/**
 * Cancels any previously scheduled rest-timer notification and clears MMKV.
 */
export async function cancelRestTimerNotification(): Promise<void> {
  const existingId = userStateStorage.getString(
    MMKV_KEYS.userState.activeTimerNotificationId,
  );
  if (existingId) {
    try {
      await Notifications.cancelScheduledNotificationAsync(existingId);
    } catch {
      // Already fired or platform unavailable.
    }
    userStateStorage.remove(MMKV_KEYS.userState.activeTimerNotificationId);
  }
}

/**
 * Schedules a local OS notification at exact `endsAtMs` using
 * `SchedulableTriggerInputTypes.DATE` so sound & vibration fire even when the
 * screen is locked.
 */
export async function scheduleRestTimerNotification(
  endsAtMs: number,
  kind: TimerKind,
  exerciseName: string,
): Promise<string | null> {
  await cancelRestTimerNotification();

  if (endsAtMs <= Date.now() + 500) {
    return null;
  }

  try {
    await configureRestNotifications();
    const granted = await ensureLocalNotificationPermission();
    if (!granted) {
      return null;
    }

    const title =
      kind === 'side_switch' ? 'Seitenwechsel beendet' : 'Satzpause vorbei';
    const body =
      kind === 'side_switch'
        ? `Weiter mit der anderen Seite: ${exerciseName}`
        : `Nächster Satz bereit: ${exerciseName}`;

    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: 'default',
        data: {
          kind: 'rest_timer',
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(endsAtMs),
        ...(Platform.OS === 'android'
          ? { channelId: REST_TIMER_CHANNEL_ID }
          : {}),
      },
    });

    userStateStorage.set(MMKV_KEYS.userState.activeTimerNotificationId, id);
    return id;
  } catch {
    return null;
  }
}

/**
 * Sends a short immediate local notification when an idle workout is
 * auto-finished by the timeout.
 */
export async function sendAutoFinishedWorkoutNotification(
  workoutTitle: string,
): Promise<void> {
  try {
    await configureRestNotifications();
    const granted = await ensureLocalNotificationPermission();
    if (!granted) {
      return;
    }
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Training automatisch beendet',
        body: `„${workoutTitle}“ wurde wegen Inaktivität beendet.`,
        sound: 'default',
        data: {
          kind: 'auto_finished_workout',
        },
      },
      trigger: null,
    });
  } catch {
    // Best-effort on unsupported runtimes.
  }
}

/**
 * Plays foreground haptic + gentle bundled WAV cue (`expo-audio`, no mic).
 */
export function playForegroundRestCompleteCue(): void {
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
    () => undefined,
  );
  try {
    const player = createAudioPlayer(
      require('../../../assets/sounds/rest-complete.wav'),
    );
    player.play();
    setTimeout(() => {
      try {
        player.remove();
      } catch {
        // Ignore double-release.
      }
    }, 1500);
  } catch {
    // Audio playback is best-effort on unsupported runtimes.
  }
}
