import { describe, expect, it } from 'vitest';

import { computeWorkoutMuscleHeatmap } from '@/domain/workouts/muscleHeatmap';

describe('computeWorkoutMuscleHeatmap', () => {
  it('excludes exercises with zero completed sets so skipped muscles stay gray', () => {
    const res = computeWorkoutMuscleHeatmap([
      {
        primaryMuscles: ['chest'],
        secondaryMuscles: ['triceps'],
        sets: [
          { side: 'both', setType: 'working', isCompleted: false },
          { side: 'both', setType: 'working', isCompleted: false },
        ],
      },
      {
        primaryMuscles: ['quads'],
        secondaryMuscles: ['glutes'],
        sets: [
          { side: 'both', setType: 'working', isCompleted: true },
          { side: 'both', setType: 'working', isCompleted: true },
        ],
      },
    ]);

    expect(res.primaryMuscles).toEqual(['quads']);
    expect(res.secondaryMuscles).toEqual(['glutes']);
    expect(res.muscleIntensities.chest).toBeUndefined();
    expect(res.muscleIntensities.triceps).toBeUndefined();
    expect(res.muscleIntensities.quads).toBe(1);
    expect(res.muscleIntensities.glutes).toBe(0.4);
  });

  it('scales saturation proportionally to completed set volume across muscles', () => {
    const res = computeWorkoutMuscleHeatmap([
      {
        primaryMuscles: ['chest'],
        secondaryMuscles: ['front_delts'],
        sets: [
          { side: 'both', setType: 'working', isCompleted: true },
          { side: 'both', setType: 'working', isCompleted: true },
          { side: 'both', setType: 'working', isCompleted: true },
          { side: 'both', setType: 'working', isCompleted: true },
        ],
      },
      {
        primaryMuscles: ['front_delts'],
        secondaryMuscles: [],
        sets: [{ side: 'both', setType: 'working', isCompleted: true }],
      },
    ]);

    // chest: 4.0 (max -> 1.0)
    // front_delts: 4 * 0.4 + 1 * 1.0 = 2.6 -> 2.6 / 4.0 = 0.65
    expect(res.muscleIntensities.chest).toBe(1);
    expect(res.muscleIntensities.front_delts).toBe(0.65);
    expect(res.muscleIntensities.chest!).toBeGreaterThan(
      res.muscleIntensities.front_delts!,
    );
    // front_delts was primary in at least one completed exercise
    expect(res.primaryMuscles).toContain('front_delts');
    expect(res.secondaryMuscles).not.toContain('front_delts');
  });

  it('weights unilateral split L/R sides at 0.5 each so a block equals one bilateral set', () => {
    const res = computeWorkoutMuscleHeatmap([
      {
        primaryMuscles: ['biceps'],
        secondaryMuscles: [],
        sets: [
          { side: 'left', setType: 'working', isCompleted: true },
          { side: 'right', setType: 'working', isCompleted: true },
        ],
      },
      {
        primaryMuscles: ['triceps'],
        secondaryMuscles: [],
        sets: [
          { side: 'both', setType: 'working', isCompleted: true },
          { side: 'both', setType: 'working', isCompleted: true },
        ],
      },
    ]);

    // biceps: 0.5 + 0.5 = 1.0, triceps: 2.0
    expect(res.muscleIntensities.triceps).toBe(1);
    expect(res.muscleIntensities.biceps).toBe(0.5);
  });

  it('weights warmup sets lightly and ignores uncompleted sets inside a mixed exercise', () => {
    const res = computeWorkoutMuscleHeatmap([
      {
        primaryMuscles: ['lats'],
        secondaryMuscles: ['biceps'],
        sets: [
          { side: 'both', setType: 'warmup', isCompleted: true }, // 0.25
          { side: 'both', setType: 'working', isCompleted: true }, // 1.0
          { side: 'both', setType: 'working', isCompleted: false }, // 0
        ],
      },
      {
        primaryMuscles: ['chest'],
        secondaryMuscles: [],
        sets: [
          { side: 'both', setType: 'warmup', isCompleted: true }, // 0.25
        ],
      },
    ]);

    // lats: 1.25 (max -> 1.0), biceps: 0.5 (0.4), chest: 0.25 (0.2)
    expect(res.muscleIntensities.lats).toBe(1);
    expect(res.muscleIntensities.biceps).toBe(0.4);
    expect(res.muscleIntensities.chest).toBe(0.2);
  });

  it('returns empty results when no sets are completed', () => {
    const res = computeWorkoutMuscleHeatmap([
      {
        primaryMuscles: ['chest'],
        secondaryMuscles: ['triceps'],
        sets: [],
      },
    ]);

    expect(res.primaryMuscles).toEqual([]);
    expect(res.secondaryMuscles).toEqual([]);
    expect(res.muscleIntensities).toEqual({});
  });
});
