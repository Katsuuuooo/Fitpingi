import { describe, expect, it } from 'vitest';

import {
  clampAndSnap,
  clampValue,
  formatRulerNumber,
  getDefaultMajorTickEvery,
  getStepCount,
  getStepPrecision,
  getTickSpacing,
  offsetToStepIndex,
  roundToPrecision,
  stepIndexToOffset,
  stepIndexToValue,
  valueToStepIndex,
} from '@/components/ui/rulerPickerMath';

describe('rulerPickerMath', () => {
  it('computes decimal precision cleanly for integer, fractional, and scientific steps', () => {
    expect(getStepPrecision(5, 0)).toBe(0);
    expect(getStepPrecision(0.5, 35)).toBe(1);
    expect(getStepPrecision(0.05, 1.0)).toBe(2);
    expect(getStepPrecision(0.25, 0)).toBe(2);
    expect(getStepPrecision(1e-3, 0)).toBe(3);
  });

  it('rounds values without -0 artifacts', () => {
    expect(roundToPrecision(70.30000000000001, 1)).toBe(70.3);
    expect(Object.is(roundToPrecision(-0.0001, 2), 0)).toBe(true);
  });

  it('clamps and snaps rest timer values (0..300s in 5s steps)', () => {
    expect(getStepCount(0, 300, 5)).toBe(60);
    expect(clampAndSnap(-15, 0, 300, 5)).toBe(0);
    expect(clampAndSnap(350, 0, 300, 5)).toBe(300);
    expect(clampAndSnap(92, 0, 300, 5)).toBe(90);
    expect(clampAndSnap(93, 0, 300, 5)).toBe(95);
    expect(clampAndSnap(120, 0, 300, 5)).toBe(120);
  });

  it('handles fractional and negative ranges without floating-point drift', () => {
    // Activity factor: 1.0 .. 2.5 in 0.05 steps
    expect(getStepCount(1.0, 2.5, 0.05)).toBe(30);
    expect(clampAndSnap(1.53, 1.0, 2.5, 0.05)).toBe(1.55);
    expect(stepIndexToValue(11, 1.0, 2.5, 0.05)).toBe(1.55);
    expect(valueToStepIndex(1.55, 1.0, 2.5, 0.05)).toBe(11);

    // Body weight: 35 .. 200 in 0.5 steps
    expect(getStepCount(35, 200, 0.5)).toBe(330);
    expect(clampAndSnap(78.3, 35, 200, 0.5)).toBe(78.5);

    // Calorie offset: -1000 .. 1000 in 50 steps
    expect(getStepCount(-1000, 1000, 50)).toBe(40);
    expect(clampAndSnap(-230, -1000, 1000, 50)).toBe(-250);
    expect(clampAndSnap(0, -1000, 1000, 50)).toBe(0);
    expect(valueToStepIndex(0, -1000, 1000, 50)).toBe(20);
    expect(stepIndexToValue(20, -1000, 1000, 50)).toBe(0);
  });

  it('never exceeds max when (max - min) is not an exact multiple of step', () => {
    expect(getStepCount(10, 25, 10)).toBe(1);
    expect(clampAndSnap(24, 10, 25, 10)).toBe(20);
    expect(stepIndexToValue(5, 10, 25, 10)).toBe(20);
  });

  it('maps scroll offsets and step indices symmetrically and safely', () => {
    const stepCount = 60;
    const tickSpacing = 12;

    expect(stepIndexToOffset(0, tickSpacing, stepCount)).toBe(0);
    expect(stepIndexToOffset(18, tickSpacing, stepCount)).toBe(216);
    expect(stepIndexToOffset(999, tickSpacing, stepCount)).toBe(720);
    expect(stepIndexToOffset(-5, tickSpacing, stepCount)).toBe(0);

    expect(offsetToStepIndex(-20, tickSpacing, stepCount)).toBe(0);
    expect(offsetToStepIndex(215, tickSpacing, stepCount)).toBe(18);
    expect(offsetToStepIndex(221, tickSpacing, stepCount)).toBe(18);
    expect(offsetToStepIndex(223, tickSpacing, stepCount)).toBe(19);
    expect(offsetToStepIndex(9999, tickSpacing, stepCount)).toBe(60);
  });

  it('handles degenerate bounds and non-finite inputs safely', () => {
    expect(clampValue(Number.NaN, 10, 20)).toBe(10);
    expect(getStepCount(10, 10, 1)).toBe(0);
    expect(getStepCount(20, 10, 1)).toBe(0);
    expect(getStepCount(0, 100, 0)).toBe(0);
    expect(clampAndSnap(Number.NaN, 0, 100, 5)).toBe(0);
    expect(offsetToStepIndex(Number.NaN, 12, 60)).toBe(0);
  });

  it('provides sensible tick spacing, major tick defaults, and German decimal formatting', () => {
    expect(getDefaultMajorTickEvery(6)).toBe(1);
    expect(getDefaultMajorTickEvery(60)).toBe(5);
    expect(getDefaultMajorTickEvery(200)).toBe(10);

    expect(getTickSpacing(6, false)).toBeGreaterThan(getTickSpacing(60, false));
    expect(getTickSpacing(60, true)).toBeLessThan(getTickSpacing(60, false));

    expect(formatRulerNumber(78.5, 1)).toBe('78,5');
    expect(formatRulerNumber(120, 0)).toBe('120');
    expect(formatRulerNumber(1.55, 2)).toBe('1,55');
  });
});
