import { describe, expect, it } from 'vitest';

import {
  applySplitFieldEdit,
  applySplitPriorCopy,
  applyStepperDelta,
  countExerciseSetProgress,
  getSplitCompletionEvent,
  nextCouplingMode,
  type SplitSetPair,
} from '@/domain/workouts/couplingState';

const BASE_PAIR: SplitSetPair = {
  left: { weightKg: 24, reps: 10, isCompleted: false },
  right: { weightKg: 24, reps: 10, isCompleted: false },
};

describe('couplingState', () => {
  it('cycles through all 4 coupling modes deterministically', () => {
    expect(nextCouplingMode('both')).toBe('weight_only');
    expect(nextCouplingMode('weight_only')).toBe('reps_only');
    expect(nextCouplingMode('reps_only')).toBe('none');
    expect(nextCouplingMode('none')).toBe('both');
  });

  it('propagates fields strictly per coupling mode while keeping completion independent', () => {
    const bothW = applySplitFieldEdit(BASE_PAIR, 'left', 'weightKg', 27.5, 'both');
    expect(bothW.left.weightKg).toBe(27.5);
    expect(bothW.right.weightKg).toBe(27.5);

    const bothR = applySplitFieldEdit(bothW, 'right', 'reps', 12, 'both');
    expect(bothR.left.reps).toBe(12);
    expect(bothR.right.reps).toBe(12);

    const kgOnlyW = applySplitFieldEdit(BASE_PAIR, 'left', 'weightKg', 30, 'weight_only');
    expect(kgOnlyW.right.weightKg).toBe(30);
    const kgOnlyR = applySplitFieldEdit(kgOnlyW, 'left', 'reps', 8, 'weight_only');
    expect(kgOnlyR.left.reps).toBe(8);
    expect(kgOnlyR.right.reps).toBe(10);

    const repsOnlyW = applySplitFieldEdit(BASE_PAIR, 'right', 'weightKg', 20, 'reps_only');
    expect(repsOnlyW.left.weightKg).toBe(24);
    expect(repsOnlyW.right.weightKg).toBe(20);
    const repsOnlyR = applySplitFieldEdit(repsOnlyW, 'right', 'reps', 15, 'reps_only');
    expect(repsOnlyR.left.reps).toBe(15);

    const noneEdit = applySplitFieldEdit(BASE_PAIR, 'left', 'weightKg', 32, 'none');
    expect(noneEdit.left.weightKg).toBe(32);
    expect(noneEdit.right.weightKg).toBe(24);

    // Completion flags are never coupled.
    const withLeftDone: SplitSetPair = {
      left: { weightKg: 24, reps: 10, isCompleted: true },
      right: { weightKg: 24, reps: 10, isCompleted: false },
    };
    const propagated = applySplitFieldEdit(
      withLeftDone,
      'left',
      'weightKg',
      26,
      'both',
    );
    expect(propagated.left.isCompleted).toBe(true);
    expect(propagated.right.isCompleted).toBe(false);
  });

  it('applies prior copy according to couplingMode and clamps negatives', () => {
    const copied = applySplitPriorCopy(
      BASE_PAIR,
      'right',
      { weightKg: 28.5, reps: 9 },
      'weight_only',
    );
    expect(copied.right.weightKg).toBe(28.5);
    expect(copied.right.reps).toBe(9);
    expect(copied.left.weightKg).toBe(28.5);
    expect(copied.left.reps).toBe(10);

    const clamped = applySplitFieldEdit(BASE_PAIR, 'left', 'weightKg', -5, 'none');
    expect(clamped.left.weightKg).toBe(0);
    expect(applyStepperDelta(1, -2.5, 'weightKg')).toBe(0);
    expect(applyStepperDelta(20, 1.25, 'weightKg')).toBe(21.25);
    expect(applyStepperDelta(1, -2, 'reps')).toBe(0);
    expect(applyStepperDelta(8, 2, 'reps')).toBe(10);
  });

  it('counts unilateral L|R blocks as 1 set completed only when both sides check off', () => {
    const splitSets = [
      { setNumber: 1, side: 'left' as const, setType: 'working' as const, isCompleted: true },
      { setNumber: 1, side: 'right' as const, setType: 'working' as const, isCompleted: true },
      { setNumber: 2, side: 'left' as const, setType: 'working' as const, isCompleted: true },
      { setNumber: 2, side: 'right' as const, setType: 'working' as const, isCompleted: false },
      { setNumber: 3, side: 'left' as const, setType: 'working' as const, isCompleted: false },
      { setNumber: 3, side: 'right' as const, setType: 'working' as const, isCompleted: false },
    ];
    expect(countExerciseSetProgress(splitSets, 'unilateral_split')).toEqual({
      completedSets: 1,
      totalSets: 3,
      completedWorkingSets: 1,
      totalWorkingSets: 3,
    });
  });

  it('triggers full_set_rest ONLY once both sides of an L|R block are completed', () => {
    expect(getSplitCompletionEvent(false, false, 'left', true, 0)).toBe('none');
    expect(getSplitCompletionEvent(false, false, 'left', true, 30)).toBe(
      'side_switch_rest',
    );
    expect(getSplitCompletionEvent(true, false, 'right', true, 0)).toBe(
      'full_set_rest',
    );
    expect(getSplitCompletionEvent(false, true, 'left', true, 30)).toBe(
      'full_set_rest',
    );
    expect(getSplitCompletionEvent(true, true, 'left', false, 30)).toBe('none');
  });
});
