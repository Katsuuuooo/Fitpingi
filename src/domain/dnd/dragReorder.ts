/**
 * Pure dynamic drag-and-drop reorder math (zero RN / Expo / Reanimated imports).
 *
 * Used by both:
 * - Calendar day dynamic drag-and-drop (`app/(tabs)/index.tsx`)
 * - Active workout exercise drag-and-drop (`app/workout/active.tsx`)
 *
 * Model: "dynamic gap" insertion — removing the dragged item at `fromIndex`
 * immediately frees its slot; neighboring items smoothly drift by the height
 * (plus gap) of the dragged item so an empty placeholder slot opens at
 * `targetIndex` while the user drags.
 */

export interface SlotBounds {
  top: number;
  bottom: number;
  center: number;
  height: number;
}

/**
 * Computes vertical top/bottom/center layout bounds for each item given its
 * measured height and uniform inter-item `gap`.
 */
export function computeSlotBounds(
  heights: readonly number[],
  gap = 0,
  fallbackHeight = 56,
): SlotBounds[] {
  const safeGap = Math.max(0, Number.isFinite(gap) ? gap : 0);
  const out: SlotBounds[] = [];
  let cursor = 0;

  for (let i = 0; i < heights.length; i += 1) {
    const raw = heights[i];
    const height =
      typeof raw === 'number' && Number.isFinite(raw) && raw > 0
        ? raw
        : fallbackHeight;
    const top = cursor;
    const bottom = top + height;
    out.push({
      top,
      bottom,
      center: top + height / 2,
      height,
    });
    cursor = bottom + safeGap;
  }
  return out;
}

/**
 * Resolves the dynamic insertion index (`0..length-1`) while dragging item
 * `fromIndex` vertically by `translationY` pixels.
 *
 * Uses item midpoints of the *resting* layout so swapping across neighbors is
 * symmetric, jitter-free, and handles variable-height cards accurately.
 */
export function resolveInsertionIndex(
  fromIndex: number,
  translationY: number,
  heights: readonly number[],
  gap = 0,
  fallbackHeight = 56,
): number {
  const len = heights.length;
  if (len <= 1 || fromIndex < 0 || fromIndex >= len) {
    return Math.max(0, Math.min(len - 1, fromIndex));
  }

  const bounds = computeSlotBounds(heights, gap, fallbackHeight);
  const dragged = bounds[fromIndex]!;
  const safeDelta = Number.isFinite(translationY) ? translationY : 0;
  const draggedCenter = dragged.center + safeDelta;

  if (draggedCenter <= bounds[0]!.center) {
    return 0;
  }
  if (draggedCenter >= bounds[len - 1]!.center) {
    return len - 1;
  }

  // Find the resting slot whose center is closest, biasing gently by direction
  // of travel so crossing the midpoint immediately opens the target slot.
  let target = fromIndex;
  if (safeDelta > 0) {
    for (let i = fromIndex + 1; i < len; i += 1) {
      if (draggedCenter >= bounds[i]!.center) {
        target = i;
      } else {
        break;
      }
    }
  } else if (safeDelta < 0) {
    for (let i = fromIndex - 1; i >= 0; i -= 1) {
      if (draggedCenter <= bounds[i]!.center) {
        target = i;
      } else {
        break;
      }
    }
  }
  return target;
}

/**
 * Returns the animated `translateY` offset for every item in the list when
 * `fromIndex` is dragged and currently hovering over `targetIndex`.
 *
 * - Items between `fromIndex` and `targetIndex` drift smoothly to fill the
 *   freed space and leave an empty marked placeholder slot at `targetIndex`.
 * - The dragged item itself returns `0` here (callers drive it directly with
 *   the live gesture `translationY`).
 */
export function computeItemShifts(
  fromIndex: number,
  targetIndex: number,
  heights: readonly number[],
  gap = 0,
  fallbackHeight = 56,
): number[] {
  const len = heights.length;
  const shifts = new Array<number>(len).fill(0);
  if (
    len <= 1 ||
    fromIndex < 0 ||
    fromIndex >= len ||
    targetIndex < 0 ||
    targetIndex >= len ||
    fromIndex === targetIndex
  ) {
    return shifts;
  }

  const bounds = computeSlotBounds(heights, gap, fallbackHeight);
  const step = bounds[fromIndex]!.height + Math.max(0, Number.isFinite(gap) ? gap : 0);

  if (fromIndex < targetIndex) {
    // Dragging downward: items in (fromIndex, targetIndex] shift UP by 1 slot.
    for (let i = fromIndex + 1; i <= targetIndex; i += 1) {
      shifts[i] = -step;
    }
  } else {
    // Dragging upward: items in [targetIndex, fromIndex) shift DOWN by 1 slot.
    for (let i = targetIndex; i < fromIndex; i += 1) {
      shifts[i] = step;
    }
  }

  return shifts;
}

/**
 * Computes the top Y coordinate (relative to list origin) where the empty
 * drop placeholder slot should render while hovering over `targetIndex`.
 */
export function computePlaceholderTop(
  fromIndex: number,
  targetIndex: number,
  heights: readonly number[],
  gap = 0,
  fallbackHeight = 56,
): number {
  const len = heights.length;
  if (len === 0) return 0;

  const clampedFrom = Math.max(0, Math.min(len - 1, fromIndex));
  const clampedTarget = Math.max(0, Math.min(len - 1, targetIndex));
  const bounds = computeSlotBounds(heights, gap, fallbackHeight);
  const safeGap = Math.max(0, Number.isFinite(gap) ? gap : 0);

  if (clampedTarget === clampedFrom) {
    return bounds[clampedFrom]!.top;
  }

  // After removing `fromIndex` and shifting intermediate items, the placeholder
  // occupies the exact vertical slot that the dragged item will snap into.
  if (clampedFrom < clampedTarget) {
    // Sum heights of all items strictly before `targetIndex` in the new order
    // (i.e. 0..from-1 and from+1..target).
    let y = 0;
    for (let i = 0; i <= clampedTarget; i += 1) {
      if (i === clampedFrom) continue;
      y += bounds[i]!.height + safeGap;
    }
    return y;
  }

  return bounds[clampedTarget]!.top;
}

/**
 * Pure immutable array reorder using insertion semantics.
 */
export function reorderArray<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number,
): T[] {
  const len = items.length;
  if (len <= 1 || fromIndex < 0 || fromIndex >= len) {
    return [...items];
  }
  const clampedTo = Math.max(0, Math.min(len - 1, toIndex));
  if (clampedTo === fromIndex) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(clampedTo, 0, moved!);
  return next;
}

/**
 * Converts a calendar day insertion (`fromIndex` -> `toIndex`) into the
 * minimal chronological chain of adjacent pair swaps so that replaying the
 * swaps in `scheduler.ts` produces the exact dynamic shift permutation
 * without losing or duplicating any day.
 *
 * Example: dates = [D0, D1, D2, D3], from=0, to=2
 *   returns [[D0, D1], [D1, D2]]
 *   Resulting assignment: D0<-D1, D1<-D2, D2<-D0, D3<-D3.
 */
export function buildSwapChain<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number,
): [T, T][] {
  const len = items.length;
  if (len <= 1 || fromIndex < 0 || fromIndex >= len) {
    return [];
  }
  const clampedTo = Math.max(0, Math.min(len - 1, toIndex));
  if (clampedTo === fromIndex) {
    return [];
  }

  const swaps: [T, T][] = [];
  if (fromIndex < clampedTo) {
    for (let i = fromIndex; i < clampedTo; i += 1) {
      swaps.push([items[i]!, items[i + 1]!]);
    }
  } else {
    for (let i = fromIndex; i > clampedTo; i -= 1) {
      swaps.push([items[i]!, items[i - 1]!]);
    }
  }
  return swaps;
}

/**
 * Applies an optimistic calendar reorder across fixed chronological dates:
 * each slot keeps its original `date` while the scheduled day payloads shift
 * from `fromIndex` to `toIndex` (matching `buildSwapChain` replay).
 */
export function applyOptimisticCalendarMove<T extends { date: string }>(
  days: readonly T[],
  fromIndex: number,
  toIndex: number,
): T[] {
  const len = days.length;
  if (len <= 1 || fromIndex < 0 || fromIndex >= len) {
    return [...days];
  }
  const clampedTo = Math.max(0, Math.min(len - 1, toIndex));
  if (clampedTo === fromIndex) {
    return [...days];
  }
  const movedPayloads = reorderArray(days, fromIndex, clampedTo);
  return days.map((slot, idx) => ({
    ...movedPayloads[idx]!,
    date: slot.date,
  }));
}

/**
 * Pure state transition helpers for collapsing an expanded exercise card
 * when drag starts and restoring it cleanly after drop.
 */
export interface DragAccordionState {
  draggingId: string | null;
  restoreExpandedId: string | null;
}

export function beginDragCollapse(
  draggedId: string,
  currentlyExpandedId: string | null,
): DragAccordionState {
  return {
    draggingId: draggedId,
    restoreExpandedId:
      currentlyExpandedId === draggedId ? draggedId : currentlyExpandedId,
  };
}

export function endDragRestore(
  state: DragAccordionState,
): { nextExpandedId: string | null; nextState: DragAccordionState } {
  return {
    nextExpandedId: state.restoreExpandedId,
    nextState: {
      draggingId: null,
      restoreExpandedId: null,
    },
  };
}
