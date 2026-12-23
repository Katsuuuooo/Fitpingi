import { useCallback, useSyncExternalStore } from 'react';

import {
  getExerciseMediaSource,
  setExerciseMediaSource,
  subscribeExerciseMediaSource,
  type ExerciseMediaSource,
} from '@/storage/mmkv';

/**
 * Reactive hook backed by MMKV `appPrefs.exerciseMediaSource`.
 * All mounted thumbnails, detail sheets, and Settings stay in sync immediately.
 */
export function useExerciseMediaSource(): [
  ExerciseMediaSource,
  (next: ExerciseMediaSource) => void,
] {
  const source = useSyncExternalStore(
    subscribeExerciseMediaSource,
    getExerciseMediaSource,
    getExerciseMediaSource,
  );

  const setSource = useCallback((next: ExerciseMediaSource) => {
    setExerciseMediaSource(next);
  }, []);

  return [source, setSource];
}
