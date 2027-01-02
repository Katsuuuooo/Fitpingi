export type SheetAnchorSide = 'bottom' | 'top';

export const DISMISS_OVERSCROLL_PX = 48;
export const DISMISS_VELOCITY_THRESHOLD = 0.6;
export const DISMISS_VELOCITY_MIN_OVERSCROLL_PX = 14;

/**
 * Pure helper deciding whether an edge overscroll gesture should dismiss a
 * secondary sheet anchored at `side`.
 * - `bottom`: dismiss when pulling down past the top edge (`overscrollPx < 0`)
 * - `top`: dismiss when pulling up past the bottom edge (`overscrollPx > 0`)
 */
export function shouldDismissOnEdgeOverscroll(params: {
  side: SheetAnchorSide;
  startedAtEdge: boolean;
  overscrollPx: number;
  velocityY?: number;
}): boolean {
  if (!params.startedAtEdge) return false;
  const dist =
    params.side === 'bottom' ? -params.overscrollPx : params.overscrollPx;
  if (dist >= DISMISS_OVERSCROLL_PX) {
    return true;
  }
  const v = params.velocityY ?? 0;
  const velTowardClose = params.side === 'bottom' ? -v : v;
  return (
    dist >= DISMISS_VELOCITY_MIN_OVERSCROLL_PX &&
    velTowardClose >= DISMISS_VELOCITY_THRESHOLD
  );
}
