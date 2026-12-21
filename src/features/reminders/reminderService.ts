import * as Notifications from 'expo-notifications';
import {
  AndroidImportance,
  AndroidNotificationVisibility,
} from 'expo-notifications';
import { Platform } from 'react-native';

import { getCurrentLogicalDate } from '@/domain/date/logicalDate';
import {
  computePreworkoutReminderSchedule,
  isSupplementTakenForDate,
  normalizeLeadMinutes,
  parseLocalTimeHHMM,
  pruneOldTakenDates,
  toggleSupplementTakenForDate,
  type PlannedPreworkoutFire,
  type PreworkoutReminderConfig,
  type SupplementReminder,
} from '@/domain/reminders/reminders';
import { getActivePlanContext } from '@/features/planner/planRepo';
import {
  configureRestNotifications,
  ensureLocalNotificationPermission,
} from '@/features/workouts/restTimerService';
import {
  getPreworkoutNotificationIdsJson,
  getPreworkoutReminderConfigJson,
  getSupplementRemindersJson,
  getSupplementTakenByDateJson,
  setPreworkoutNotificationIdsJson,
  setPreworkoutReminderConfigJson,
  setSupplementRemindersJson,
  setSupplementTakenByDateJson,
} from '@/storage/mmkv';

export const REMINDERS_CHANNEL_ID = 'fitpingi-reminders';
// Strictly NO colons or hyphens (Expo SDK 58 requirement).
export const SUPPLEMENT_CATEGORY_ID = 'supplement_reminder';
export const ACTION_MARK_TAKEN = 'mark_taken';

let reminderNotificationsConfigured = false;
let preworkoutSyncSeq = 0;

function generateId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') {
    return c.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

async function safeCancelNotification(id: string | null | undefined): Promise<void> {
  if (!id) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(id);
  } catch {
    // Already fired or platform unavailable.
  }
}

/**
 * Configures the local reminders Android channel and the iOS/Android
 * `"Genommen"` notification action category (`supplement_reminder`).
 */
export async function configureReminderNotifications(): Promise<void> {
  if (reminderNotificationsConfigured) {
    return;
  }
  reminderNotificationsConfigured = true;

  await configureRestNotifications();

  try {
    await Notifications.setNotificationCategoryAsync(SUPPLEMENT_CATEGORY_ID, [
      {
        identifier: ACTION_MARK_TAKEN,
        buttonTitle: 'Genommen',
        options: {
          opensAppToForeground: true,
        },
      },
    ]);
  } catch {
    // Unsupported runtime (e.g. web/headless test).
  }

  if (Platform.OS === 'android') {
    try {
      await Notifications.setNotificationChannelAsync(REMINDERS_CHANNEL_ID, {
        name: 'Erinnerungen',
        importance: AndroidImportance.DEFAULT,
        vibrationPattern: [0, 150, 80, 150],
        sound: 'default',
        lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
      });
    } catch {
      // Ignore on unsupported runtimes.
    }
  }
}

/**
 * Handles a notification button press (`"Genommen"`) by marking the supplement
 * taken for the current `04:00 Uhr` logical day in MMKV.
 */
export function handleNotificationResponse(
  response: Notifications.NotificationResponse | null | undefined,
): { supplementId: string; logicalDate: string } | null {
  if (!response) return null;
  if (response.actionIdentifier !== ACTION_MARK_TAKEN) {
    return null;
  }
  const rawSuppId = response.notification.request.content.data?.supplementId;
  if (typeof rawSuppId !== 'string' || rawSuppId.length === 0) {
    return null;
  }

  const logicalDate = getCurrentLogicalDate();
  const currentMap = getSupplementTakenByDateJson();
  const updated = pruneOldTakenDates(
    toggleSupplementTakenForDate(currentMap, logicalDate, rawSuppId, true),
    logicalDate,
    30,
  );
  setSupplementTakenByDateJson(updated);
  return { supplementId: rawSuppId, logicalDate };
}

export function listSupplementReminders(): SupplementReminder[] {
  return getSupplementRemindersJson();
}

export function getSupplementTakenToday(
  logicalToday: string = getCurrentLogicalDate(),
): Record<string, boolean> {
  const map = getSupplementTakenByDateJson();
  const reminders = getSupplementRemindersJson();
  const status: Record<string, boolean> = {};
  for (const r of reminders) {
    status[r.id] = isSupplementTakenForDate(map, logicalToday, r.id);
  }
  return status;
}

export function toggleSupplementTakenToday(
  supplementId: string,
  logicalToday: string = getCurrentLogicalDate(),
  forceValue?: boolean,
): boolean {
  const currentMap = getSupplementTakenByDateJson();
  const nextMap = pruneOldTakenDates(
    toggleSupplementTakenForDate(currentMap, logicalToday, supplementId, forceValue),
    logicalToday,
    30,
  );
  setSupplementTakenByDateJson(nextMap);
  return isSupplementTakenForDate(nextMap, logicalToday, supplementId);
}

async function scheduleSingleSupplementNotification(
  reminder: SupplementReminder,
): Promise<string | null> {
  if (!reminder.enabled) {
    return null;
  }
  const hm = parseLocalTimeHHMM(reminder.timeLocal);
  if (!hm) {
    return null;
  }

  try {
    await configureReminderNotifications();
    const granted = await ensureLocalNotificationPermission();
    if (!granted) {
      return null;
    }

    const body = reminder.dosage
      ? `${reminder.dosage} · Jetzt als „Genommen“ abhaken.`
      : 'Zeit für deine Einnahme · Direkt als „Genommen“ abhaken.';

    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: `Supplement: ${reminder.name}`,
        body,
        sound: 'default',
        categoryIdentifier: SUPPLEMENT_CATEGORY_ID,
        data: {
          kind: 'supplement_reminder',
          supplementId: reminder.id,
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: hm.hour,
        minute: hm.minute,
        ...(Platform.OS === 'android'
          ? { channelId: REMINDERS_CHANNEL_ID }
          : {}),
      },
    });
    return id;
  } catch {
    return null;
  }
}

export async function saveSupplementReminder(input: {
  id?: string;
  name: string;
  dosage?: string | null;
  timeLocal: string;
  enabled?: boolean;
}): Promise<SupplementReminder> {
  const cleanName = input.name.trim();
  if (!cleanName) {
    throw new Error('Bitte gib einen Namen für das Supplement ein.');
  }
  if (!parseLocalTimeHHMM(input.timeLocal.trim())) {
    throw new Error('Ungültige Uhrzeit (Format: HH:MM, z. B. 08:30).');
  }

  const all = getSupplementRemindersJson();
  const existing = input.id
    ? all.find((r) => r.id === input.id) ?? null
    : null;

  if (existing?.notificationId) {
    await safeCancelNotification(existing.notificationId);
  }

  const draft: SupplementReminder = {
    id: existing?.id ?? generateId(),
    name: cleanName,
    dosage: input.dosage?.trim() || null,
    timeLocal: input.timeLocal.trim(),
    enabled: input.enabled ?? existing?.enabled ?? true,
    notificationId: null,
  };

  draft.notificationId = await scheduleSingleSupplementNotification(draft);

  const nextList = existing
    ? all.map((r) => (r.id === draft.id ? draft : r))
    : [...all, draft];
  setSupplementRemindersJson(nextList);
  return draft;
}

export async function toggleSupplementReminder(
  id: string,
): Promise<SupplementReminder | null> {
  const all = getSupplementRemindersJson();
  const existing = all.find((r) => r.id === id);
  if (!existing) return null;

  await safeCancelNotification(existing.notificationId);
  const nextEnabled = !existing.enabled;
  const updated: SupplementReminder = {
    ...existing,
    enabled: nextEnabled,
    notificationId: null,
  };
  if (nextEnabled) {
    updated.notificationId = await scheduleSingleSupplementNotification(updated);
  }

  setSupplementRemindersJson(all.map((r) => (r.id === id ? updated : r)));
  return updated;
}

export async function deleteSupplementReminder(id: string): Promise<void> {
  const all = getSupplementRemindersJson();
  const target = all.find((r) => r.id === id);
  if (target?.notificationId) {
    await safeCancelNotification(target.notificationId);
  }
  setSupplementRemindersJson(all.filter((r) => r.id !== id));
}

export function getPreworkoutReminderConfig(): PreworkoutReminderConfig {
  return getPreworkoutReminderConfigJson();
}

export async function savePreworkoutReminderConfig(
  userId: string,
  config: PreworkoutReminderConfig,
): Promise<PlannedPreworkoutFire[]> {
  const normalized: PreworkoutReminderConfig = {
    enabled: Boolean(config.enabled),
    leadMinutes: normalizeLeadMinutes(config.leadMinutes),
  };
  setPreworkoutReminderConfigJson(normalized);
  return syncPreworkoutReminders(userId);
}

/**
 * Cancels all previously scheduled Preworkout reminders and recomputes them
 * dynamically from the active training plan (cancels automatically on Rest Days,
 * `auto_shift`, `manual_rest`, `skipped`, `missed`, `in_progress`, or `completed`).
 */
export async function syncPreworkoutReminders(
  userId: string,
  nowMs: number = Date.now(),
): Promise<PlannedPreworkoutFire[]> {
  const seq = (preworkoutSyncSeq += 1);

  const prevIds = getPreworkoutNotificationIdsJson();
  for (const prevId of prevIds) {
    await safeCancelNotification(prevId);
  }
  if (seq !== preworkoutSyncSeq) {
    return [];
  }
  setPreworkoutNotificationIdsJson([]);

  const config = getPreworkoutReminderConfigJson();
  if (!config.enabled || !userId) {
    return [];
  }

  const logicalToday = getCurrentLogicalDate(nowMs);
  const activePlan = await getActivePlanContext(userId, logicalToday);
  if (seq !== preworkoutSyncSeq) {
    return [];
  }

  const planned = computePreworkoutReminderSchedule({
    plannerContext: activePlan?.context ?? null,
    config,
    nowMs,
    logicalToday,
    horizonDays: 7,
  });

  if (planned.length === 0) {
    return [];
  }

  try {
    await configureReminderNotifications();
    const granted = await ensureLocalNotificationPermission();
    if (!granted || seq !== preworkoutSyncSeq) {
      return planned;
    }

    const scheduledIds: string[] = [];
    for (const fire of planned) {
      if (seq !== preworkoutSyncSeq) {
        break;
      }
      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title: `Preworkout: ${fire.workoutTitle}`,
          body: `Training um ${fire.plannedTimeLocal} Uhr (in ${fire.leadMinutes} Min.).`,
          sound: 'default',
          data: {
            kind: 'preworkout_reminder',
            logicalDate: fire.logicalDate,
          },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(fire.fireAtMs),
          ...(Platform.OS === 'android'
            ? { channelId: REMINDERS_CHANNEL_ID }
            : {}),
        },
      });
      scheduledIds.push(id);
    }

    if (seq === preworkoutSyncSeq) {
      setPreworkoutNotificationIdsJson(scheduledIds);
    } else {
      for (const staleId of scheduledIds) {
        await safeCancelNotification(staleId);
      }
    }
  } catch {
    // Non-fatal on simulators/headless runners.
  }

  return planned;
}

export async function cancelAllReminderNotifications(): Promise<void> {
  for (const r of getSupplementRemindersJson()) {
    await safeCancelNotification(r.notificationId);
  }
  for (const id of getPreworkoutNotificationIdsJson()) {
    await safeCancelNotification(id);
  }
  setPreworkoutNotificationIdsJson([]);
}
