import { Alert } from 'react-native';

import { cancelRestTimerNotification } from '@/features/workouts/restTimerService';
import {
  completeSession,
  hasTemplateDivergence,
  type ActiveSessionDetail,
} from '@/features/workouts/workoutRepo';
import { getShowWorkoutSummaryAfterFinish } from '@/storage/mmkv';

export interface FinishFlowOptions {
  userId: string;
  session: Pick<ActiveSessionDetail, 'id' | 'templateId' | 'title'>;
  onFinished: (sessionId: string, showSummary: boolean) => void;
  onBusyChange?: (busy: boolean) => void;
  requireSimpleConfirm?: boolean;
}

/**
 * Shared confirmation & completion flow for ending an active workout session
 * (used by active.tsx "Beenden", GlobalActiveWorkoutBar long-press, and active
 * session cards on Heute / Training).
 */
export async function promptFinishActiveWorkout({
  userId,
  session,
  onFinished,
  onBusyChange,
  requireSimpleConfirm = false,
}: FinishFlowOptions): Promise<void> {
  onBusyChange?.(true);

  const finalize = async (saveChangesToTemplate: boolean) => {
    onBusyChange?.(true);
    try {
      await cancelRestTimerNotification();
      await completeSession(userId, session.id, { saveChangesToTemplate });
      onFinished(session.id, getShowWorkoutSummaryAfterFinish());
    } catch (error) {
      Alert.alert(
        'Fehler',
        error instanceof Error ? error.message : 'Abschließen fehlgeschlagen.',
      );
    } finally {
      onBusyChange?.(false);
    }
  };

  try {
    const diverged = await hasTemplateDivergence(userId, session.id);
    if (diverged && session.templateId) {
      onBusyChange?.(false);
      Alert.alert(
        'Training beenden?',
        'Änderungen auch im Template speichern?',
        [
          { text: 'Abbrechen', style: 'cancel' },
          {
            text: 'Nur Training beenden',
            onPress: () => {
              void finalize(false);
            },
          },
          {
            text: 'Im Template speichern',
            onPress: () => {
              void finalize(true);
            },
          },
        ],
      );
      return;
    }

    if (requireSimpleConfirm) {
      onBusyChange?.(false);
      Alert.alert(
        'Training beenden?',
        `Möchtest du „${session.title}“ wirklich beenden?`,
        [
          { text: 'Abbrechen', style: 'cancel' },
          {
            text: 'Beenden',
            onPress: () => {
              void finalize(false);
            },
          },
        ],
      );
      return;
    }

    await finalize(false);
  } catch (error) {
    onBusyChange?.(false);
    Alert.alert(
      'Fehler',
      error instanceof Error ? error.message : 'Abschließen fehlgeschlagen.',
    );
  }
}
