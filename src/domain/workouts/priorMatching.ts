export type PriorSetSide = 'both' | 'left' | 'right';
export type PriorSetType = 'warmup' | 'working' | 'dropset' | 'failure';
export type PriorLoadMode =
  | 'external_weight'
  | 'weighted_bodyweight'
  | 'bodyweight'
  | 'assisted_bodyweight';

export type PriorBucket = 'warmup' | 'work';

export interface PriorMatchableSet {
  id: string;
  setNumber: number;
  side: PriorSetSide;
  setType: PriorSetType;
  weightKg: number | null;
  reps: number | null;
}

export interface PriorSetMatch {
  weightKg: number | null;
  reps: number | null;
  setType: PriorSetType;
  bucket: PriorBucket;
  bucketIndex: number;
  side: PriorSetSide;
}

export function getPriorBucket(setType: PriorSetType): PriorBucket {
  return setType === 'warmup' ? 'warmup' : 'work';
}

function sortSetsDeterministically<T extends PriorMatchableSet>(
  sets: readonly T[],
): T[] {
  return [...sets].sort((a, b) => {
    if (a.setNumber !== b.setNumber) {
      return a.setNumber - b.setNumber;
    }
    if (a.side !== b.side) {
      const order: Record<PriorSetSide, number> = {
        both: 0,
        left: 1,
        right: 2,
      };
      return order[a.side] - order[b.side];
    }
    return a.id.localeCompare(b.id);
  });
}

function bucketKey(bucket: PriorBucket, side: PriorSetSide, index: number): string {
  return `${bucket}:${side}:${index}`;
}

/**
 * Matches sets from the current session against sets from the last completed
 * session of the same exercise, indexed separately by `(warmup | work, side)`.
 * Adding an extra warmup set today therefore NEVER shifts working-set priors.
 */
export function matchPriorSets(
  currentSets: readonly PriorMatchableSet[],
  lastCompletedSessionSets: readonly PriorMatchableSet[],
): Map<string, PriorSetMatch> {
  const historyMap = new Map<string, PriorSetMatch>();
  const historyCounters = new Map<string, number>();

  for (const prev of sortSetsDeterministically(lastCompletedSessionSets)) {
    const bucket = getPriorBucket(prev.setType);
    const counterKey = `${bucket}:${prev.side}`;
    const idx = (historyCounters.get(counterKey) ?? 0) + 1;
    historyCounters.set(counterKey, idx);
    historyMap.set(bucketKey(bucket, prev.side, idx), {
      weightKg: prev.weightKg,
      reps: prev.reps,
      setType: prev.setType,
      bucket,
      bucketIndex: idx,
      side: prev.side,
    });
  }

  const matched = new Map<string, PriorSetMatch>();
  const currentCounters = new Map<string, number>();

  for (const curr of sortSetsDeterministically(currentSets)) {
    const bucket = getPriorBucket(curr.setType);
    const counterKey = `${bucket}:${curr.side}`;
    const idx = (currentCounters.get(counterKey) ?? 0) + 1;
    currentCounters.set(counterKey, idx);
    const hit = historyMap.get(bucketKey(bucket, curr.side, idx));
    if (hit) {
      matched.set(curr.id, hit);
    }
  }

  return matched;
}

function formatGermanNumber(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return String(rounded).replace('.', ',');
}

/**
 * Compact German display value for the 2-line prior cell (e.g. `102,5×12`,
 * `+15×8`, `-20×10`, or `12 Wdh` for pure bodyweight sets).
 */
export function formatPriorCompact(
  prior: Pick<PriorSetMatch, 'weightKg' | 'reps'>,
  loadMode: PriorLoadMode,
): string {
  const repsText = prior.reps !== null ? String(prior.reps) : '—';
  if (loadMode === 'bodyweight') {
    return prior.reps !== null ? `${repsText} Wdh` : '—';
  }
  if (prior.weightKg === null) {
    return prior.reps !== null ? `—×${repsText}` : '—';
  }
  const weightText = formatGermanNumber(prior.weightKg);
  if (loadMode === 'weighted_bodyweight') {
    return `+${weightText}×${repsText}`;
  }
  if (loadMode === 'assisted_bodyweight') {
    return `-${weightText}×${repsText}`;
  }
  return `${weightText}×${repsText}`;
}

/**
 * Returns a positive improvement delta string compared against the prior set,
 * or `null` when there is no strict improvement.
 * - For `assisted_bodyweight`, LOWER assistance weight is positive progress.
 * - For `bodyweight`, only repetition increases count.
 */
export function computePositivePriorDelta(
  current: Pick<PriorMatchableSet, 'weightKg' | 'reps'>,
  prior: Pick<PriorSetMatch, 'weightKg' | 'reps'> | undefined,
  loadMode: PriorLoadMode,
): string | null {
  if (!prior) {
    return null;
  }

  if (loadMode === 'bodyweight') {
    if (current.reps !== null && prior.reps !== null && current.reps > prior.reps) {
      return `+${current.reps - prior.reps} Wdh`;
    }
    return null;
  }

  if (loadMode === 'assisted_bodyweight') {
    if (
      current.weightKg !== null &&
      prior.weightKg !== null &&
      current.weightKg < prior.weightKg
    ) {
      const diff = Math.round((prior.weightKg - current.weightKg) * 100) / 100;
      return `-${formatGermanNumber(diff)} kg`;
    }
    if (
      current.reps !== null &&
      prior.reps !== null &&
      current.reps > prior.reps &&
      (current.weightKg === null ||
        prior.weightKg === null ||
        current.weightKg <= prior.weightKg)
    ) {
      return `+${current.reps - prior.reps} Wdh`;
    }
    return null;
  }

  // `external_weight` and `weighted_bodyweight`
  if (
    current.weightKg !== null &&
    prior.weightKg !== null &&
    current.weightKg > prior.weightKg
  ) {
    const diff = Math.round((current.weightKg - prior.weightKg) * 100) / 100;
    return `+${formatGermanNumber(diff)} kg`;
  }

  if (
    current.reps !== null &&
    prior.reps !== null &&
    current.reps > prior.reps &&
    (current.weightKg === null ||
      prior.weightKg === null ||
      current.weightKg >= prior.weightKg)
  ) {
    return `+${current.reps - prior.reps} Wdh`;
  }

  return null;
}
