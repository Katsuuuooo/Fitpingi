import { describe, expect, it } from 'vitest';

import {
  computePositivePriorDelta,
  formatPriorCompact,
  matchPriorSets,
  type PriorMatchableSet,
} from '@/domain/workouts/priorMatching';

describe('priorMatching', () => {
  it('matches warmup and working sets independently so extra warmups never shift work priors', () => {
    const history: PriorMatchableSet[] = [
      { id: 'h-w1', setNumber: 1, side: 'both', setType: 'warmup', weightKg: 40, reps: 10 },
      { id: 'h-s1', setNumber: 2, side: 'both', setType: 'working', weightKg: 80, reps: 8 },
      { id: 'h-s2', setNumber: 3, side: 'both', setType: 'working', weightKg: 80, reps: 7 },
    ];

    // Today has TWO warmup sets before working sets.
    const current: PriorMatchableSet[] = [
      { id: 'c-w1', setNumber: 1, side: 'both', setType: 'warmup', weightKg: 40, reps: 10 },
      { id: 'c-w2', setNumber: 2, side: 'both', setType: 'warmup', weightKg: 60, reps: 5 },
      { id: 'c-s1', setNumber: 3, side: 'both', setType: 'working', weightKg: 82.5, reps: 8 },
      { id: 'c-s2', setNumber: 4, side: 'both', setType: 'working', weightKg: 82.5, reps: 7 },
    ];

    const matched = matchPriorSets(current, history);
    expect(matched.get('c-w1')?.weightKg).toBe(40);
    expect(matched.get('c-w2')).toBeUndefined();
    expect(matched.get('c-s1')?.weightKg).toBe(80);
    expect(matched.get('c-s1')?.reps).toBe(8);
    expect(matched.get('c-s2')?.weightKg).toBe(80);
    expect(matched.get('c-s2')?.reps).toBe(7);
  });

  it('matches left and right unilateral sides strictly separately', () => {
    const history: PriorMatchableSet[] = [
      { id: 'h-1l', setNumber: 1, side: 'left', setType: 'working', weightKg: 24, reps: 10 },
      { id: 'h-1r', setNumber: 1, side: 'right', setType: 'working', weightKg: 26, reps: 12 },
    ];
    const current: PriorMatchableSet[] = [
      { id: 'c-1l', setNumber: 1, side: 'left', setType: 'working', weightKg: 24, reps: 11 },
      { id: 'c-1r', setNumber: 1, side: 'right', setType: 'working', weightKg: 26, reps: 12 },
    ];

    const matched = matchPriorSets(current, history);
    expect(matched.get('c-1l')).toMatchObject({ weightKg: 24, reps: 10, side: 'left' });
    expect(matched.get('c-1r')).toMatchObject({ weightKg: 26, reps: 12, side: 'right' });
  });

  it('formats compact prior values and computes positive deltas across all 4 load modes', () => {
    expect(
      formatPriorCompact({ weightKg: 102.5, reps: 12 }, 'external_weight'),
    ).toBe('102,5×12');
    expect(
      formatPriorCompact({ weightKg: 15, reps: 8 }, 'weighted_bodyweight'),
    ).toBe('+15×8');
    expect(formatPriorCompact({ weightKg: null, reps: 14 }, 'bodyweight')).toBe(
      '14 Wdh',
    );
    expect(
      formatPriorCompact({ weightKg: 25, reps: 10 }, 'assisted_bodyweight'),
    ).toBe('-25×10');

    expect(
      computePositivePriorDelta(
        { weightKg: 82.5, reps: 8 },
        { weightKg: 80, reps: 8 },
        'external_weight',
      ),
    ).toBe('+2,5 kg');
    expect(
      computePositivePriorDelta(
        { weightKg: 80, reps: 10 },
        { weightKg: 80, reps: 8 },
        'external_weight',
      ),
    ).toBe('+2 Wdh');
    expect(
      computePositivePriorDelta(
        { weightKg: null, reps: 16 },
        { weightKg: null, reps: 14 },
        'bodyweight',
      ),
    ).toBe('+2 Wdh');
    // For assisted_bodyweight, LESS assistance weight is a positive delta.
    expect(
      computePositivePriorDelta(
        { weightKg: 20, reps: 10 },
        { weightKg: 25, reps: 10 },
        'assisted_bodyweight',
      ),
    ).toBe('-5 kg');
    expect(
      computePositivePriorDelta(
        { weightKg: 30, reps: 10 },
        { weightKg: 25, reps: 10 },
        'assisted_bodyweight',
      ),
    ).toBeNull();
  });
});
