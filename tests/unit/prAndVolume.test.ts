import { describe, expect, it } from 'vitest';

import {
  calculateEpley1RM,
  calculateExerciseVolumeKg,
  detectSetPrs,
  evaluateSessionExercisePrs,
  resolveRestSeconds,
  type PrComparableSet,
} from '@/domain/workouts/prAndVolume';

describe('prAndVolume', () => {
  it('computes Epley 1RM strictly for 1..12 reps with exact 1-rep weight', () => {
    expect(calculateEpley1RM(100, 1)).toBe(100);
    expect(calculateEpley1RM(100, 6)).toBeCloseTo(120, 2);
    expect(calculateEpley1RM(90, 12)).toBeCloseTo(126, 2);
    expect(calculateEpley1RM(100, 13)).toBeNull();
    expect(calculateEpley1RM(100, 0)).toBeNull();
    expect(calculateEpley1RM(0, 5)).toBeNull();
    expect(calculateEpley1RM(null, 5)).toBeNull();
  });

  it('excludes warmups and incomplete sets from PRs and volume', () => {
    const history: PrComparableSet[] = [
      { id: 'h1', side: 'both', setType: 'working', weightKg: 100, reps: 5, isCompleted: true },
    ];
    expect(
      detectSetPrs(
        { id: 'w1', side: 'both', setType: 'warmup', weightKg: 120, reps: 5, isCompleted: true },
        history,
        'external_weight',
      ),
    ).toEqual([]);
    expect(
      detectSetPrs(
        { id: 'i1', side: 'both', setType: 'working', weightKg: 120, reps: 5, isCompleted: false },
        history,
        'external_weight',
      ),
    ).toEqual([]);
    expect(
      calculateExerciseVolumeKg(
        [
          { id: 'w1', side: 'both', setType: 'warmup', weightKg: 60, reps: 10, isCompleted: true },
          { id: 's1', side: 'both', setType: 'working', weightKg: 100, reps: 5, isCompleted: true },
        ],
        'external_weight',
      ),
    ).toBe(500);
  });

  it('evaluates unilateral L|R PRs on best single side while summing L+R for volume', () => {
    const history: PrComparableSet[] = [
      { id: 'h-l', side: 'left', setType: 'working', weightKg: 24, reps: 10, isCompleted: true },
      { id: 'h-r', side: 'right', setType: 'working', weightKg: 24, reps: 10, isCompleted: true },
    ];
    const current: PrComparableSet[] = [
      { id: 'c-l', side: 'left', setType: 'working', weightKg: 24, reps: 10, isCompleted: true },
      { id: 'c-r', side: 'right', setType: 'working', weightKg: 26, reps: 10, isCompleted: true },
    ];

    const prMap = evaluateSessionExercisePrs(current, history, 'external_weight');
    expect(prMap.get('c-l')).toBeUndefined();
    const rightPrs = prMap.get('c-r') ?? [];
    expect(rightPrs.map((p) => p.metric)).toEqual([
      'max_weight',
      'epley_1rm',
      'max_set_volume',
    ]);
    // Must be single-side 26 kg, NEVER 24+26=50 kg.
    expect(rightPrs.find((p) => p.metric === 'max_weight')?.value).toBe(26);
    // Total volume sums both sides: 24*10 + 26*10 = 500 kg.
    expect(calculateExerciseVolumeKg(current, 'external_weight')).toBe(500);
  });

  it('applies exact PR rules for weighted_bodyweight, bodyweight, and assisted_bodyweight', () => {
    const wbwHistory: PrComparableSet[] = [
      { id: 'h1', side: 'both', setType: 'working', weightKg: 10, reps: 8, isCompleted: true },
    ];
    const wbwPrs = detectSetPrs(
      { id: 'c1', side: 'both', setType: 'working', weightKg: 15, reps: 10, isCompleted: true },
      wbwHistory,
      'weighted_bodyweight',
    );
    expect(wbwPrs.map((p) => p.metric)).toEqual(['max_added_weight', 'max_reps']);

    const bwHistory: PrComparableSet[] = [
      { id: 'h2', side: 'both', setType: 'working', weightKg: 0, reps: 12, isCompleted: true },
    ];
    const bwPrs = detectSetPrs(
      { id: 'c2', side: 'both', setType: 'working', weightKg: 0, reps: 15, isCompleted: true },
      bwHistory,
      'bodyweight',
    );
    expect(bwPrs.map((p) => p.metric)).toEqual(['max_reps']);
    expect(calculateExerciseVolumeKg(bwHistory, 'bodyweight')).toBeNull();

    // assisted_bodyweight never generates PRs or kg volume.
    expect(
      detectSetPrs(
        { id: 'c3', side: 'both', setType: 'working', weightKg: 10, reps: 20, isCompleted: true },
        [{ id: 'h3', side: 'both', setType: 'working', weightKg: 30, reps: 8, isCompleted: true }],
        'assisted_bodyweight',
      ),
    ).toEqual([]);
    expect(calculateExerciseVolumeKg(bwHistory, 'assisted_bodyweight')).toBeNull();
  });

  it('enforces rest duration priority: set > exercise > global', () => {
    expect(
      resolveRestSeconds({
        setRestOverrideSec: 45,
        exerciseRestSec: 90,
        setType: 'warmup',
      }),
    ).toBe(45);
    expect(
      resolveRestSeconds({
        setRestOverrideSec: null,
        exerciseRestSec: 90,
        setType: 'warmup',
      }),
    ).toBe(90);
    expect(
      resolveRestSeconds({
        setRestOverrideSec: null,
        exerciseRestSec: null,
        setType: 'warmup',
      }),
    ).toBe(120);
    expect(
      resolveRestSeconds({
        setRestOverrideSec: null,
        exerciseRestSec: null,
        setType: 'dropset',
        globalDefaults: { dropset: 50 },
      }),
    ).toBe(50);
  });
});
