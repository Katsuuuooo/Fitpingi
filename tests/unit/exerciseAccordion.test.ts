import { describe, expect, it } from 'vitest';
import {
  resolveCurrentExerciseId,
  resolveOpenExerciseId,
} from '@/domain/workouts/exerciseAccordion';

const ex = (id: string, ...done: boolean[]) => ({
  id,
  sets: done.map((isCompleted) => ({ isCompleted })),
});

describe('exerciseAccordion', () => {
  it('startet mit der ersten Übung', () => {
    expect(resolveCurrentExerciseId([ex('a', false, false), ex('b', false)])).toBe('a');
  });
  it('springt nach dem letzten Satz zur nächsten Übung', () => {
    expect(resolveCurrentExerciseId([ex('a', true, true), ex('b', false)])).toBe('b');
  });
  it('liefert null, wenn alles erledigt ist', () => {
    expect(resolveCurrentExerciseId([ex('a', true)])).toBeNull();
  });
  it('Override gilt nur für die aktuelle Übung', () => {
    const o = { anchor: 'a', openId: 'c' };
    expect(resolveOpenExerciseId('a', o)).toBe('c');
    expect(resolveOpenExerciseId('b', o)).toBe('b');
    expect(resolveOpenExerciseId('a', { anchor: 'a', openId: null })).toBeNull();
  });
});
