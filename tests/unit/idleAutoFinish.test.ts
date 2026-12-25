import { describe, expect, it } from 'vitest';

import {
  IDLE_AUTO_FINISH_AFTER_MS,
  IDLE_WARNING_AFTER_MS,
  resolveIdleAutoFinishState,
} from '../../src/domain/workouts/idleAutoFinish';

describe('resolveIdleAutoFinishState', () => {
  const start = 1_000_000;

  it('stays inactive before 30 minutes', () => {
    const state = resolveIdleAutoFinishState(
      start,
      [],
      start + IDLE_WARNING_AFTER_MS - 1000,
    );
    expect(state.isWarningActive).toBe(false);
    expect(state.shouldAutoFinish).toBe(false);
    expect(state.remainingFraction).toBe(1);
    expect(state.finishCompletedAtMs).toBe(start);
  });

  it('activates warning countdown between 30m and 2h', () => {
    const mid = start + (IDLE_WARNING_AFTER_MS + IDLE_AUTO_FINISH_AFTER_MS) / 2;
    const state = resolveIdleAutoFinishState(start, [], mid);
    expect(state.isWarningActive).toBe(true);
    expect(state.shouldAutoFinish).toBe(false);
    expect(state.remainingFraction).toBeCloseTo(0.5, 4);
  });

  it('triggers auto-finish at 2h using last tracked set timestamp', () => {
    const lastSet = start + 12 * 60 * 1000;
    const state = resolveIdleAutoFinishState(
      start,
      [
        {
          sets: [
            { isCompleted: true, completedAt: start + 5 * 60 * 1000 },
            { isCompleted: true, completedAt: lastSet },
            { isCompleted: false, completedAt: null },
          ],
        },
      ],
      lastSet + IDLE_AUTO_FINISH_AFTER_MS,
    );
    expect(state.shouldAutoFinish).toBe(true);
    expect(state.isWarningActive).toBe(false);
    expect(state.remainingFraction).toBe(0);
    expect(state.finishCompletedAtMs).toBe(lastSet);
  });

  it('resets idle anchor when a newer set is tracked', () => {
    const recentSet = start + 40 * 60 * 1000;
    const state = resolveIdleAutoFinishState(
      start,
      [{ sets: [{ isCompleted: true, completedAt: recentSet }] }],
      recentSet + 10 * 60 * 1000,
    );
    expect(state.isWarningActive).toBe(false);
    expect(state.shouldAutoFinish).toBe(false);
    expect(state.anchorMs).toBe(recentSet);
  });
});
