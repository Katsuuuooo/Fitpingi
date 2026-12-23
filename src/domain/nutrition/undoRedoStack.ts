export interface UndoRedoState<T> {
  past: T[];
  future: T[];
}

export function createUndoRedoState<T>(): UndoRedoState<T> {
  return { past: [], future: [] };
}

export function pushUndoRedoAction<T>(
  state: UndoRedoState<T>,
  action: T,
  maxSize = 20,
): UndoRedoState<T> {
  const nextPast = [...state.past, action].slice(-maxSize);
  return { past: nextPast, future: [] };
}

export function popUndo<T>(
  state: UndoRedoState<T>,
): { action: T | null; state: UndoRedoState<T> } {
  if (state.past.length === 0) {
    return { action: null, state };
  }
  const action = state.past[state.past.length - 1]!;
  return {
    action,
    state: {
      past: state.past.slice(0, -1),
      future: [action, ...state.future],
    },
  };
}

export function popRedo<T>(
  state: UndoRedoState<T>,
): { action: T | null; state: UndoRedoState<T> } {
  if (state.future.length === 0) {
    return { action: null, state };
  }
  const action = state.future[0]!;
  return {
    action,
    state: {
      past: [...state.past, action],
      future: state.future.slice(1),
    },
  };
}
