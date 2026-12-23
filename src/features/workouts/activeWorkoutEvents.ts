const activeWorkoutListeners = new Set<() => void>();

/**
 * Notifies in-app chrome (e.g. GlobalActiveWorkoutBar) whenever an active
 * workout session starts, begins, updates sets/timer, completes, or discards.
 */
export function emitActiveWorkoutChanged(): void {
  for (const listener of activeWorkoutListeners) {
    listener();
  }
}

export function subscribeActiveWorkoutChanged(listener: () => void): () => void {
  activeWorkoutListeners.add(listener);
  return () => {
    activeWorkoutListeners.delete(listener);
  };
}
