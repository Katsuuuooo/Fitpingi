import { Directory, File } from 'expo-file-system';
import { addUserInteractionListener, widgetsDirectory } from 'expo-widgets';
import { Platform } from 'react-native';

import {
  buildAndroidOngoingNotificationCopy,
  buildWorkoutLiveActivitySnapshot,
  resolveFocusedLiveExercise,
  type WorkoutLiveActivityProps,
} from '@/domain/widgets/widgetSnapshots';
import {
  getActiveSession,
  type ActiveSessionDetail,
} from '@/features/workouts/workoutRepo';
import {
  getCachedMediaUri,
  resolveOrCacheMedia,
} from '@/providers/exercise/exerciseMediaCache';
import { resolveExerciseMedia } from '@/providers/exercise/exerciseMediaResolver';
import {
  getExerciseMediaSource,
  getHueAngle,
  isSessionPendingStart,
} from '@/storage/mmkv';
import WorkoutLiveActivity from '@/widgets/WorkoutLiveActivity';
import WorkoutOngoingNotification from '@/widgets/WorkoutOngoingNotification';

const ACTIVE_WORKOUT_DEEP_LINK = 'fitpingi://workout/active';
const ANDROID_ONGOING_NOTIFICATION_ID = 'fitpingi-active-workout';

let liveSurfaceSyncSeq = 0;

/**
 * Copies the focused exercise's thumbnail into the iOS App Group `ExpoWidgets`
 * container so the Live Activity extension can read it synchronously via `uiImage`.
 */
async function prepareLiveActivityExerciseImage(
  catalogExerciseId: string | null,
  fallbackGifUrl: string | null,
): Promise<string | null> {
  if (Platform.OS !== 'ios' || !widgetsDirectory || !catalogExerciseId) {
    return null;
  }
  try {
    const resolved = resolveExerciseMedia(
      catalogExerciseId,
      fallbackGifUrl,
      getExerciseMediaSource(),
    );
    if (!resolved.thumbnailCacheKey) {
      return null;
    }
    const localUri =
      getCachedMediaUri(resolved.thumbnailCacheKey) ??
      (await resolveOrCacheMedia(
        resolved.thumbnailCacheKey,
        resolved.thumbnailUrl,
      ));
    if (!localUri) {
      return null;
    }
    const safeName = `live_ex_${resolved.thumbnailCacheKey.replace(/[^a-zA-Z0-9._-]/g, '')}`;
    const targetDir = new Directory(widgetsDirectory);
    if (!targetDir.exists) {
      targetDir.create({ intermediates: true, idempotent: true });
    }
    const targetFile = new File(targetDir, safeName);
    if (!targetFile.exists || targetFile.size === 0) {
      const srcFile = new File(localUri);
      srcFile.copy(targetFile);
    }
    return targetFile.exists && targetFile.size > 0 ? targetFile.uri : null;
  } catch {
    return null;
  }
}

/**
 * Updates (or starts) the iOS ActivityKit Live Activity / Dynamic Island or
 * Android Ongoing Workout Notification for an active `in_progress` session.
 */
export async function syncActiveWorkoutLiveSurface(
  session: ActiveSessionDetail | null,
  nowMs: number = Date.now(),
): Promise<void> {
  const seq = (liveSurfaceSyncSeq += 1);

  if (
    !session ||
    session.status !== 'in_progress' ||
    isSessionPendingStart(session.id)
  ) {
    await endActiveWorkoutLiveSurface();
    return;
  }

  const focusedExercise = resolveFocusedLiveExercise(session.exercises);
  const exerciseImageUri = focusedExercise
    ? await prepareLiveActivityExerciseImage(
        focusedExercise.exerciseSource === 'catalog'
          ? focusedExercise.catalogExerciseId
          : null,
        focusedExercise.gifUrl,
      )
    : null;

  if (seq !== liveSurfaceSyncSeq) {
    return;
  }

  const props: WorkoutLiveActivityProps = buildWorkoutLiveActivitySnapshot({
    sessionId: session.id,
    workoutTitle: session.title,
    workoutStartedAtMs: session.startedAt,
    exerciseImageUri,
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
        completedAt: s.completedAt,
        prior: s.prior ? { weightKg: s.prior.weightKg, reps: s.prior.reps } : null,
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
    } catch (error) {
      if (__DEV__) {
        console.warn('[Fitpingi LiveActivity] sync failed:', error);
      }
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
    } catch (error) {
      if (__DEV__) {
        console.warn('[Fitpingi LiveActivity] end failed:', error);
      }
    }
  }
}

export const LIVE_ACTIVITY_FINISH_TARGET = 'finish-workout';

/**
 * Listens for native button taps inside the iOS Live Activity (e.g. "Beenden").
 * Returns an unsubscribe function.
 */
export function subscribeLiveActivityActions(
  onFinishWorkout: () => void,
): () => void {
  if (Platform.OS !== 'ios') {
    return () => undefined;
  }
  try {
    const sub = addUserInteractionListener((event) => {
      if (event.target === LIVE_ACTIVITY_FINISH_TARGET) {
        onFinishWorkout();
      }
    });
    return () => {
      sub.remove();
    };
  } catch (error) {
    if (__DEV__) {
      console.warn('[Fitpingi LiveActivity] listener failed:', error);
    }
    return () => undefined;
  }
}
