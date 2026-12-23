import { describe, expect, it } from 'vitest';

import { formatCollapsedExerciseSummary } from '@/domain/workouts/exerciseSummary';

describe('exerciseSummary', () => {
  it('formats same-weight completed bilateral sets concisely', () => {
    const summary = formatCollapsedExerciseSummary({
      sideMode: 'bilateral',
      loadMode: 'external_weight',
      sets: [
        { setNumber: 1, side: 'both', weightKg: 80, reps: 8, isCompleted: true },
        { setNumber: 2, side: 'both', weightKg: 80, reps: 8, isCompleted: true },
        { setNumber: 3, side: 'both', weightKg: 80, reps: 7, isCompleted: true },
        { setNumber: 4, side: 'both', weightKg: 80, reps: 7, isCompleted: false },
      ],
    });
    expect(summary).toBe('3/4 Sätze · 80 kg × 8, 8, 7');
  });

  it('groups consecutive equal weights in multi-weight sessions', () => {
    const summary = formatCollapsedExerciseSummary({
      sideMode: 'bilateral',
      loadMode: 'external_weight',
      sets: [
        { setNumber: 1, side: 'both', weightKg: 60, reps: 10, isCompleted: true },
        { setNumber: 2, side: 'both', weightKg: 82.5, reps: 8, isCompleted: true },
        { setNumber: 3, side: 'both', weightKg: 82.5, reps: 7, isCompleted: true },
      ],
    });
    expect(summary).toBe('3/3 Sätze · 60 kg × 10 · 82,5 kg × 8, 7');
  });

  it('formats bodyweight, weighted bodyweight, and assisted bodyweight modes cleanly', () => {
    expect(
      formatCollapsedExerciseSummary({
        sideMode: 'bilateral',
        loadMode: 'bodyweight',
        sets: [
          { setNumber: 1, side: 'both', weightKg: null, reps: 12, isCompleted: true },
          { setNumber: 2, side: 'both', weightKg: null, reps: 10, isCompleted: true },
          { setNumber: 3, side: 'both', weightKg: null, reps: 9, isCompleted: false },
        ],
      }),
    ).toBe('2/3 Sätze · 12, 10 Wdh.');

    expect(
      formatCollapsedExerciseSummary({
        sideMode: 'bilateral',
        loadMode: 'weighted_bodyweight',
        sets: [
          { setNumber: 1, side: 'both', weightKg: 15, reps: 8, isCompleted: true },
          { setNumber: 2, side: 'both', weightKg: 15, reps: 7, isCompleted: true },
        ],
      }),
    ).toBe('2/2 Sätze · +15 kg × 8, 7');

    expect(
      formatCollapsedExerciseSummary({
        sideMode: 'bilateral',
        loadMode: 'assisted_bodyweight',
        sets: [
          { setNumber: 1, side: 'both', weightKg: 20, reps: 10, isCompleted: true },
        ],
      }),
    ).toBe('1/1 Satz · -20 kg × 10');
  });

  it('formats unilateral split sets cleanly when symmetric or asymmetric', () => {
    expect(
      formatCollapsedExerciseSummary({
        sideMode: 'unilateral_split',
        loadMode: 'external_weight',
        sets: [
          { setNumber: 1, side: 'left', weightKg: 20, reps: 10, isCompleted: true },
          { setNumber: 1, side: 'right', weightKg: 20, reps: 10, isCompleted: true },
          { setNumber: 2, side: 'left', weightKg: 20, reps: 9, isCompleted: true },
          { setNumber: 2, side: 'right', weightKg: 20, reps: 8, isCompleted: true },
        ],
      }),
    ).toBe('2/2 Sätze · 20 kg × 10, 9/8');
  });

  it('shows just set count when no sets are completed yet', () => {
    expect(
      formatCollapsedExerciseSummary({
        sideMode: 'bilateral',
        loadMode: 'external_weight',
        sets: [
          { setNumber: 1, side: 'both', weightKg: 80, reps: 8, isCompleted: false },
          { setNumber: 2, side: 'both', weightKg: 80, reps: 8, isCompleted: false },
          { setNumber: 3, side: 'both', weightKg: 80, reps: 8, isCompleted: false },
        ],
      }),
    ).toBe('0/3 Sätze');
  });
});
