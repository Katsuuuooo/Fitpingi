export type WorkoutLoadMode =
  | 'external_weight'
  | 'weighted_bodyweight'
  | 'bodyweight'
  | 'assisted_bodyweight';

export type WorkoutSetType = 'warmup' | 'working' | 'dropset' | 'failure';
export type WorkoutSetSide = 'both' | 'left' | 'right';

export type PrMetric =
  | 'max_weight'
  | 'epley_1rm'
  | 'max_set_volume'
  | 'max_added_weight'
  | 'max_reps';

export interface PrComparableSet {
  id: string;
  side: WorkoutSetSide;
  setType: WorkoutSetType;
  weightKg: number | null;
  reps: number | null;
  isCompleted: boolean;
}

export interface DetectedPr {
  metric: PrMetric;
  value: number;
  previousBest: number;
}

export interface GlobalRestDefaults {
  warmup: number;
  working: number;
  dropset: number;
  failure: number;
}

export const DEFAULT_GLOBAL_REST_SECONDS: Readonly<GlobalRestDefaults> = {
  warmup: 120,
  working: 120,
  dropset: 60,
  failure: 150,
};

/**
 * Calculates Epley estimated 1RM strictly for `1 <= reps <= 12` and positive
 * weight. At `reps === 1`, returns the exact lifted weight.
 */
export function calculateEpley1RM(
  weightKg: number | null,
  reps: number | null,
): number | null {
  if (
    weightKg === null ||
    reps === null ||
    !Number.isFinite(weightKg) ||
    weightKg <= 0 ||
    !Number.isInteger(reps) ||
    reps < 1 ||
    reps > 12
  ) {
    return null;
  }
  if (reps === 1) {
    return Math.round(weightKg * 100) / 100;
  }
  return Math.round(weightKg * (1 + reps / 30) * 100) / 100;
}

function isEligibleForPr(set: PrComparableSet): boolean {
  return set.isCompleted && set.setType !== 'warmup';
}

function computeMetricValue(
  set: PrComparableSet,
  metric: PrMetric,
): number | null {
  if (!isEligibleForPr(set)) {
    return null;
  }
  switch (metric) {
    case 'max_weight':
    case 'max_added_weight':
      return set.weightKg !== null &&
        Number.isFinite(set.weightKg) &&
        set.weightKg > 0 &&
        set.reps !== null &&
        set.reps >= 1
        ? Math.round(set.weightKg * 100) / 100
        : null;
    case 'epley_1rm':
      return calculateEpley1RM(set.weightKg, set.reps);
    case 'max_set_volume':
      return set.weightKg !== null &&
        Number.isFinite(set.weightKg) &&
        set.weightKg > 0 &&
        set.reps !== null &&
        Number.isInteger(set.reps) &&
        set.reps >= 1
        ? Math.round(set.weightKg * set.reps * 100) / 100
        : null;
    case 'max_reps':
      return set.reps !== null && Number.isInteger(set.reps) && set.reps >= 1
        ? set.reps
        : null;
  }
}

export function getPrMetricsForLoadMode(
  loadMode: WorkoutLoadMode,
): readonly PrMetric[] {
  switch (loadMode) {
    case 'external_weight':
      return ['max_weight', 'epley_1rm', 'max_set_volume'];
    case 'weighted_bodyweight':
      return ['max_added_weight', 'max_reps'];
    case 'bodyweight':
      return ['max_reps'];
    case 'assisted_bodyweight':
      return [];
  }
}

function computeHistoricalBests(
  historicalSets: readonly PrComparableSet[],
  metrics: readonly PrMetric[],
): Partial<Record<PrMetric, number>> {
  const bests: Partial<Record<PrMetric, number>> = {};
  for (const set of historicalSets) {
    if (!isEligibleForPr(set)) {
      continue;
    }
    for (const metric of metrics) {
      const val = computeMetricValue(set, metric);
      if (val === null) {
        continue;
      }
      const prev = bests[metric];
      if (prev === undefined || val > prev) {
        bests[metric] = val;
      }
    }
  }
  return bests;
}

/**
 * Detects PRs achieved by a single candidate set against prior completed
 * non-warmup sets. Each unilateral side (`left` / `right`) is evaluated as its
 * own single-side set — NEVER summed as `L + R`.
 */
export function detectSetPrs(
  candidateSet: PrComparableSet,
  historicalSets: readonly PrComparableSet[],
  loadMode: WorkoutLoadMode,
): DetectedPr[] {
  if (!isEligibleForPr(candidateSet)) {
    return [];
  }
  const metrics = getPrMetricsForLoadMode(loadMode);
  if (metrics.length === 0) {
    return [];
  }
  const bests = computeHistoricalBests(historicalSets, metrics);
  const results: DetectedPr[] = [];
  for (const metric of metrics) {
    const previousBest = bests[metric];
    if (previousBest === undefined) {
      continue;
    }
    const candidateVal = computeMetricValue(candidateSet, metric);
    if (candidateVal !== null && candidateVal > previousBest) {
      results.push({ metric, value: candidateVal, previousBest });
    }
  }
  return results;
}

/**
 * Evaluates all sets in a session exercise against historical sets.
 * Only the single best beating set per metric is marked as the session's PR
 * (and for `L | R` split blocks, strictly the best individual side wins).
 */
export function evaluateSessionExercisePrs(
  sessionSets: readonly PrComparableSet[],
  historicalSets: readonly PrComparableSet[],
  loadMode: WorkoutLoadMode,
): Map<string, DetectedPr[]> {
  const map = new Map<string, DetectedPr[]>();
  const metrics = getPrMetricsForLoadMode(loadMode);
  if (metrics.length === 0) {
    return map;
  }

  const bests = computeHistoricalBests(historicalSets, metrics);

  for (const metric of metrics) {
    const baseline = bests[metric];
    if (baseline === undefined) {
      continue;
    }
    let bestSetId: string | null = null;
    let bestVal = baseline;

    for (const set of sessionSets) {
      const val = computeMetricValue(set, metric);
      if (val !== null && val > bestVal) {
        bestVal = val;
        bestSetId = set.id;
      }
    }

    if (bestSetId !== null) {
      const existing = map.get(bestSetId) ?? [];
      existing.push({ metric, value: bestVal, previousBest: baseline });
      map.set(bestSetId, existing);
    }
  }

  return map;
}

/**
 * Computes total completed non-warmup exercise volume in kg (automatically
 * summing both `L + R` for unilateral split blocks).
 * Returns `null` for `bodyweight` and `assisted_bodyweight` where kg volume
 * is meaningless.
 */
export function calculateExerciseVolumeKg(
  sets: readonly PrComparableSet[],
  loadMode: WorkoutLoadMode,
): number | null {
  if (loadMode === 'bodyweight' || loadMode === 'assisted_bodyweight') {
    return null;
  }
  let total = 0;
  for (const set of sets) {
    if (!isEligibleForPr(set)) {
      continue;
    }
    if (
      set.weightKg !== null &&
      Number.isFinite(set.weightKg) &&
      set.weightKg > 0 &&
      set.reps !== null &&
      Number.isInteger(set.reps) &&
      set.reps > 0
    ) {
      total += set.weightKg * set.reps;
    }
  }
  return Math.round(total * 100) / 100;
}

/**
 * Resolves rest duration in seconds with strict priority:
 * `setRestOverrideSec > exerciseRestSec > globalDefaults[setType]`.
 */
export function resolveRestSeconds(params: {
  setRestOverrideSec: number | null | undefined;
  exerciseRestSec: number | null | undefined;
  setType: WorkoutSetType;
  globalDefaults?: Partial<GlobalRestDefaults>;
}): number {
  if (
    params.setRestOverrideSec !== null &&
    params.setRestOverrideSec !== undefined &&
    Number.isFinite(params.setRestOverrideSec) &&
    params.setRestOverrideSec >= 0
  ) {
    return Math.round(params.setRestOverrideSec);
  }
  if (
    params.exerciseRestSec !== null &&
    params.exerciseRestSec !== undefined &&
    Number.isFinite(params.exerciseRestSec) &&
    params.exerciseRestSec >= 0
  ) {
    return Math.round(params.exerciseRestSec);
  }
  const fallback =
    params.globalDefaults?.[params.setType] ??
    DEFAULT_GLOBAL_REST_SECONDS[params.setType];
  return Math.max(0, Math.round(fallback));
}

export function formatPrBadgeLabel(pr: DetectedPr): string {
  const num = String(Math.round(pr.value * 100) / 100).replace('.', ',');
  switch (pr.metric) {
    case 'epley_1rm':
      return `PR · 1RM ${num} kg`;
    case 'max_weight':
      return `PR · ${num} kg`;
    case 'max_added_weight':
      return `PR · +${num} kg`;
    case 'max_set_volume':
      return `PR · Vol ${num} kg`;
    case 'max_reps':
      return `PR · ${num} Wdh`;
  }
}

export function formatRestDuration(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
