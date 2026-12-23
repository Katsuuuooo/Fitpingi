/**
 * Pure math helpers for `RulerPicker` snapping, clamping, precision rounding,
 * and scroll-offset mapping. Kept free of React Native imports so unit tests
 * run directly in Node/Vitest.
 */

/**
 * Returns the number of decimal places needed to represent `step` (and `min`)
 * without floating-point drift (e.g. `0.5 -> 1`, `0.25 -> 2`, `5 -> 0`).
 */
export function getStepPrecision(step: number, min = 0): number {
  const decimalsOf = (n: number): number => {
    if (!Number.isFinite(n)) return 0;
    const str = n.toString().toLowerCase();
    if (str.includes('e-')) {
      const [coeff, expPart] = str.split('e-');
      const exp = Number.parseInt(expPart ?? '0', 10);
      const frac = coeff?.split('.')[1]?.length ?? 0;
      return exp + frac;
    }
    const dotIdx = str.indexOf('.');
    return dotIdx === -1 ? 0 : str.length - dotIdx - 1;
  };
  return Math.min(6, Math.max(decimalsOf(step), decimalsOf(min)));
}

/**
 * Rounds `value` to `precision` decimal places and normalizes `-0` to `0`.
 */
export function roundToPrecision(value: number, precision: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** Math.max(0, Math.min(6, Math.trunc(precision)));
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Clamps `value` to `[min, max]`, safely handling inverted bounds or non-finite inputs.
 */
export function clampValue(value: number, min: number, max: number): number {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  if (!Number.isFinite(value)) return lo;
  if (value < lo) return lo;
  if (value > hi) return hi;
  return value;
}

/**
 * Returns the total number of discrete step intervals between `min` and `max`.
 * There are `stepCount + 1` selectable tick positions (`0..stepCount`).
 */
export function getStepCount(min: number, max: number, step: number): number {
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(step)) {
    return 0;
  }
  if (step <= 0 || max <= min) {
    return 0;
  }
  const rawSteps = (max - min) / step;
  const rounded = Math.round(rawSteps);
  // If `(max - min)` is practically an exact multiple of `step`, keep `rounded`,
  // otherwise use `floor` so `min + index * step` never exceeds `max`.
  if (Math.abs(rawSteps - rounded) < 1e-9) {
    return Math.max(0, rounded);
  }
  return Math.max(0, Math.floor(rawSteps + 1e-9));
}

/**
 * Clamps `value` to `[min, max]` and snaps it to the nearest valid step grid value.
 */
export function clampAndSnap(
  value: number,
  min: number,
  max: number,
  step: number,
): number {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return 0;
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  const clamped = clampValue(value, lo, hi);
  if (!Number.isFinite(step) || step <= 0 || hi <= lo) {
    return clamped;
  }

  const precision = getStepPrecision(step, lo);
  const stepCount = getStepCount(lo, hi, step);
  const rawIndex = Math.round((clamped - lo) / step);
  const clampedIndex = Math.max(0, Math.min(stepCount, rawIndex));
  const snapped = roundToPrecision(lo + clampedIndex * step, precision);
  return clampValue(snapped, lo, hi);
}

/**
 * Maps a numeric value to its nearest valid integer step index (`0..stepCount`).
 */
export function valueToStepIndex(
  value: number,
  min: number,
  max: number,
  step: number,
): number {
  const stepCount = getStepCount(min, max, step);
  if (stepCount === 0 || step <= 0) return 0;
  const clamped = clampValue(value, min, max);
  const idx = Math.round((clamped - min) / step);
  return Math.max(0, Math.min(stepCount, idx));
}

/**
 * Maps an integer step index (`0..stepCount`) to its snapped, rounded numeric value.
 */
export function stepIndexToValue(
  index: number,
  min: number,
  max: number,
  step: number,
): number {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return 0;
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  if (!Number.isFinite(step) || step <= 0 || hi <= lo) {
    return lo;
  }
  const stepCount = getStepCount(lo, hi, step);
  const clampedIndex = Math.max(0, Math.min(stepCount, Math.round(index)));
  const precision = getStepPrecision(step, lo);
  const val = roundToPrecision(lo + clampedIndex * step, precision);
  return clampValue(val, lo, hi);
}

/**
 * Converts a horizontal scroll offset (in px) to the nearest clamped step index.
 */
export function offsetToStepIndex(
  offsetX: number,
  tickSpacing: number,
  stepCount: number,
): number {
  if (
    !Number.isFinite(offsetX) ||
    !Number.isFinite(tickSpacing) ||
    tickSpacing <= 0 ||
    stepCount <= 0
  ) {
    return 0;
  }
  const idx = Math.round(offsetX / tickSpacing);
  return Math.max(0, Math.min(stepCount, idx));
}

/**
 * Converts a step index to its exact horizontal scroll offset (in px).
 */
export function stepIndexToOffset(
  index: number,
  tickSpacing: number,
  stepCount: number,
): number {
  if (!Number.isFinite(tickSpacing) || tickSpacing <= 0 || stepCount <= 0) {
    return 0;
  }
  const clampedIndex = Math.max(0, Math.min(stepCount, Math.round(index)));
  return clampedIndex * tickSpacing;
}

/**
 * Picks a sensible default interval for major labeled ticks based on total step count.
 */
export function getDefaultMajorTickEvery(stepCount: number): number {
  if (stepCount <= 10) return 1;
  if (stepCount <= 80) return 5;
  return 10;
}

/**
 * Picks tactile horizontal spacing between adjacent ticks so both short ranges
 * (e.g. 1..7 days) and long ranges (e.g. 0..300s, 30..200kg) scrub comfortably.
 */
export function getTickSpacing(stepCount: number, compact = false): number {
  if (stepCount <= 10) return compact ? 26 : 32;
  if (stepCount <= 25) return compact ? 16 : 20;
  return compact ? 10 : 12;
}

/**
 * Formats a ruler numeric value using German decimal comma when fractional.
 */
export function formatRulerNumber(value: number, precision: number): string {
  const rounded = roundToPrecision(value, precision);
  return String(rounded).replace('.', ',');
}
