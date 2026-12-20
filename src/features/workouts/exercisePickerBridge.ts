import type { CouplingMode, ExerciseSource, LoadMode, SideMode } from '@/db/schema';

export interface PickedExercisePayload {
  source: ExerciseSource;
  id: string;
  nameDe: string;
  nameEn: string;
  defaultLoadMode: LoadMode;
  defaultSideMode: SideMode;
  defaultCouplingMode: CouplingMode;
}

type PickerHandler = (picked: PickedExercisePayload) => void | Promise<void>;

let pendingHandler: PickerHandler | null = null;
let lastPickedForContext: Map<string, PickedExercisePayload> = new Map();

/**
 * Registers a transient selection callback before pushing `/exercises/picker`.
 * Keeps route params minimal and avoids serializing exercise DTOs in URLs.
 */
export function registerExercisePickerCallback(handler: PickerHandler): void {
  pendingHandler = handler;
}

export function clearExercisePickerCallback(): void {
  pendingHandler = null;
}

export function deliverPickedExercise(
  payload: PickedExercisePayload,
  contextKey?: string,
): boolean {
  if (contextKey) {
    lastPickedForContext.set(contextKey, payload);
  }
  if (pendingHandler) {
    const fn = pendingHandler;
    pendingHandler = null;
    void fn(payload);
    return true;
  }
  return false;
}

export function consumePickedExerciseForContext(
  contextKey: string,
): PickedExercisePayload | null {
  const value = lastPickedForContext.get(contextKey) ?? null;
  if (value) {
    lastPickedForContext.delete(contextKey);
  }
  return value;
}

export function resetExercisePickerBridge(): void {
  pendingHandler = null;
  lastPickedForContext = new Map();
}
