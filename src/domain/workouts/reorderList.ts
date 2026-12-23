export function moveItemByIndex<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number,
): T[] {
  if (
    fromIndex < 0 ||
    fromIndex >= items.length ||
    items.length <= 1
  ) {
    return [...items];
  }
  const clampedTo = Math.max(0, Math.min(items.length - 1, toIndex));
  if (clampedTo === fromIndex) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(clampedTo, 0, moved!);
  return next;
}

/**
 * Computes the target list index after dragging the item at `fromIndex`
 * vertically by `deltaY` pixels across items with the given `heights`.
 */
export function resolveDropIndex(
  fromIndex: number,
  deltaY: number,
  heights: readonly number[],
  fallbackHeight = 84,
): number {
  const len = heights.length;
  if (len <= 1 || fromIndex < 0 || fromIndex >= len) {
    return Math.max(0, Math.min(len - 1, fromIndex));
  }
  const itemHeight = (i: number) => Math.max(40, heights[i] ?? fallbackHeight);

  // Midpoint of dragged item at start and after drag.
  let startTop = 0;
  for (let i = 0; i < fromIndex; i += 1) {
    startTop += itemHeight(i);
  }
  const targetMid = startTop + itemHeight(fromIndex) / 2 + deltaY;

  let cursor = 0;
  for (let i = 0; i < len; i += 1) {
    const h = itemHeight(i);
    if (targetMid <= cursor + h) {
      return i;
    }
    cursor += h;
  }
  return len - 1;
}
