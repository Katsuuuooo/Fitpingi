import { Platform } from 'react-native';

import {
  buildAndroidOngoingNotificationCopy,
  buildWorkoutLiveActivitySnapshot,
  type WorkoutLiveActivityProps,
} from '@/domain/widgets/widgetSnapshots';
import {
  getActiveSession,
  type ActiveSessionDetail,
} from '@/features/workouts/workoutRepo';
import { getHueAngle } from '@/storage/mmkv';
import WorkoutLiveActivity from '@/widgets/WorkoutLiveActivity';
import WorkoutOngoingNotification from '@/widgets/WorkoutOngoingNotification';

const ACTIVE_WORKOUT_DEEP_LINK = 'fitpingi://workout/active';
const ANDROID_ONGOING_NOTIFICATION_ID = 'fitpingi-active-workout';

let liveSurfaceSyncSeq = 0;

/**
 * Updates (or starts) the iOS ActivityKit Live Activity / Dynamic Island or
 * Android Ongoing Workout Notification for an active `in_progress` session.
 */
export async function syncActiveWorkoutLiveSurface(
  session: ActiveSessionDetail | null,
  nowMs: number = Date.now(),
): Promise<void> {
  const seq = (liveSurfaceSyncSeq += 1);

  if (!session || session.status !== 'in_progress') {
    await endActiveWorkoutLiveSurface();
    return;
  }

  const props: WorkoutLiveActivityProps = buildWorkoutLiveActivitySnapshot({
    sessionId: session.id,
    workoutTitle: session.title,
    timerKind: session.timerKind,
    timerEndsAtMs: session.timerEndsAtMs,
    timerTotalSeconds: session.timerTotalSeconds,
    exercises: session.exercises.map((ex) => ({
      id: ex.id,
      exerciseNameSnapshot: ex.exerciseNameSnapshot,
      loadMode: ex.loadMode,
      sideMode: ex.sideMode,
      sets: ex.sets.map((s) => ({
        id: s.id,
        setNumber: s.setNumber,
        side: s.side,
        weightKg: s.weightKg,
        reps: s.reps,
        isCompleted: s.isCompleted,
      })),
    })),
    nowMs,
    hueAngle: getHueAngle(),
  });

  if (Platform.OS === 'ios') {
    try {
      const existing = WorkoutLiveActivity.getInstances();
      if (seq !== liveSurfaceSyncSeq) {
        return;
      }
      if (existing.length > 0) {
        await existing[0].update(props);
        for (let i = 1; i < existing.length; i += 1) {
          await existing[i].end('immediate');
        }
      } else {
        WorkoutLiveActivity.start(props, ACTIVE_WORKOUT_DEEP_LINK);
      }
    } catch {
      // Non-fatal on simulators without Live Activity support or Expo Go.
    }
    return;
  }

  if (Platform.OS === 'android') {
    try {
      const copy = buildAndroidOngoingNotificationCopy(props, nowMs);
      if (seq !== liveSurfaceSyncSeq) {
        return;
      }
      await WorkoutOngoingNotification.post(props, {
        id: ANDROID_ONGOING_NOTIFICATION_ID,
        ongoing: true,
        alertOnlyOnce: true,
        url: ACTIVE_WORKOUT_DEEP_LINK,
        title: copy.title,
        text: copy.text,
        color: props.accentLightHex,
      });
    } catch {
      // Non-fatal if notifications are disabled or runtime lacks custom notifications.
    }
  }
}

/**
 * Convenience helper that loads the current active session for `userId` from
 * SQLite and refreshes the Live Activity / Android Ongoing Notification.
 */
export async function syncActiveWorkoutLiveSurfaceForUser(
  userId: string,
  nowMs: number = Date.now(),
): Promise<void> {
  if (!userId) return;
  try {
    const session = await getActiveSession(userId);
    await syncActiveWorkoutLiveSurface(session, nowMs);
  } catch {
    // Non-fatal on unsupported runtimes.
  }
}

/**
 * Ends all active iOS Live Activities and cancels all Android Ongoing Workout
 * Notifications immediately.
 */
export async function endActiveWorkoutLiveSurface(): Promise<void> {
  liveSurfaceSyncSeq += 1;

  if (Platform.OS === 'ios') {
    try {
      const active = WorkoutLiveActivity.getInstances();
      for (const instance of active) {
        await instance.end('immediate');
      }
    } catch {
      // Ignore on unsupported runtimes.
    }
    return;
  }

  if (Platform.OS === 'android') {
    try {
      await WorkoutOngoingNotification.cancelAll();
    } catch {
      // Ignore on unsupported runtimes.
    }
  }
}
