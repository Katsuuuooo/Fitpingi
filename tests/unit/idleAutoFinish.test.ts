import { describe, expect, it } from 'vitest';

import {
  formatIdleCountdown,
  IDLE_AUTO_FINISH_AFTER_MS,
  IDLE_WARNING_AFTER_MS,
  resolveIdleAutoFinishState,
} from '../../src/domain/workouts/idleAutoFinish';

describe('resolveIdleAutoFinishState', () => {
  const start = 1_000_000;

  it('uses 30s warning and 60s auto-finish test thresholds', () => {
    expect(IDLE_WARNING_AFTER_MS).toBe(30_000);
    expect(IDLE_AUTO_FINISH_AFTER_MS).toBe(60_000);
  });

  it('stays inactive before warning threshold', () => {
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

  it('activates warning countdown between warning and auto-finish thresholds', () => {
    const mid = start + (IDLE_WARNING_AFTER_MS + IDLE_AUTO_FINISH_AFTER_MS) / 2;
    const state = resolveIdleAutoFinishState(start, [], mid);
    expect(state.isWarningActive).toBe(true);
    expect(state.shouldAutoFinish).toBe(false);
    expect(state.remainingFraction).toBeCloseTo(0.5, 4);
  });

  it('triggers auto-finish at threshold using last tracked set timestamp', () => {
    const lastSet = start + 15 * 1000;
    const state = resolveIdleAutoFinishState(
      start,
      [
        {
          sets: [
            { isCompleted: true, completedAt: start + 5 * 1000 },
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
    const recentSet = start + IDLE_WARNING_AFTER_MS + 10 * 1000;
    const state = resolveIdleAutoFinishState(
      start,
      [{ sets: [{ isCompleted: true, completedAt: recentSet }] }],
      recentSet + 10 * 1000,
    );
    expect(state.isWarningActive).toBe(false);
    expect(state.shouldAutoFinish).toBe(false);
    expect(state.anchorMs).toBe(recentSet);
  });
});

describe('formatIdleCountdown', () => {
  it('shows exact seconds when under 1 minute', () => {
    expect(formatIdleCountdown(0)).toBe('0s');
    expect(formatIdleCountdown(500)).toBe('1s');
    expect(formatIdleCountdown(12_000)).toBe('12s');
    expect(formatIdleCountdown(30_000)).toBe('30s');
    expect(formatIdleCountdown(59_000)).toBe('59s');
  });

  it('shows minutes (and optional seconds) at or above 1 minute', () => {
    expect(formatIdleCountdown(60_000)).toBe('1m');
    expect(formatIdleCountdown(90_000)).toBe('1:30m');
    expect(formatIdleCountdown(120_000)).toBe('2m');
  });
});
