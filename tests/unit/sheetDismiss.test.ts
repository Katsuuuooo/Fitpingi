import { describe, expect, it } from 'vitest';

import { shouldDismissOnEdgeOverscroll } from '@/domain/ui/sheetDismiss';

describe('shouldDismissOnEdgeOverscroll', () => {
  it('dismisses a bottom-anchored sheet when pulling down at the top edge', () => {
    expect(
      shouldDismissOnEdgeOverscroll({
        side: 'bottom',
        startedAtEdge: true,
        overscrollPx: -52,
      }),
    ).toBe(true);
  });

  it('does not dismiss a bottom-anchored sheet when drag did not start at top edge', () => {
    expect(
      shouldDismissOnEdgeOverscroll({
        side: 'bottom',
        startedAtEdge: false,
        overscrollPx: -90,
      }),
    ).toBe(false);
  });

  it('does not dismiss a bottom-anchored sheet on small overscroll or opposite scroll', () => {
    expect(
      shouldDismissOnEdgeOverscroll({
        side: 'bottom',
        startedAtEdge: true,
        overscrollPx: -20,
        velocityY: 0,
      }),
    ).toBe(false);
    expect(
      shouldDismissOnEdgeOverscroll({
        side: 'bottom',
        startedAtEdge: true,
        overscrollPx: 80,
      }),
    ).toBe(false);
  });

  it('dismisses a bottom-anchored sheet on quick downward flick from top edge', () => {
    expect(
      shouldDismissOnEdgeOverscroll({
        side: 'bottom',
        startedAtEdge: true,
        overscrollPx: -18,
        velocityY: -0.9,
      }),
    ).toBe(true);
  });

  it('dismisses a top-anchored sheet when pulling up at the bottom edge (vice versa)', () => {
    expect(
      shouldDismissOnEdgeOverscroll({
        side: 'top',
        startedAtEdge: true,
        overscrollPx: 50,
      }),
    ).toBe(true);
    expect(
      shouldDismissOnEdgeOverscroll({
        side: 'top',
        startedAtEdge: true,
        overscrollPx: 16,
        velocityY: 0.85,
      }),
    ).toBe(true);
    expect(
      shouldDismissOnEdgeOverscroll({
        side: 'top',
        startedAtEdge: true,
        overscrollPx: -60,
      }),
    ).toBe(false);
  });
});
