import { describe, expect, it } from 'vitest';
import { findNextOpenSet } from '@/domain/workouts/nextSet';

const ex = (id: string, ...sets: [string, boolean][]) => ({
  id,
  sets: sets.map(([sid, isCompleted]) => ({ id: sid, isCompleted })),
});

describe('findNextOpenSet', () => {
  const list = [
    ex('a', ['a1', true], ['a2', false]),
    ex('b', ['b1', false]),
  ];
  it('nächster Satz derselben Übung', () => {
    expect(findNextOpenSet(list, 'a1')).toEqual({ exerciseId: 'a', setId: 'a2' });
  });
  it('wechselt zur nächsten Übung', () => {
    expect(findNextOpenSet(list, 'a2')).toEqual({ exerciseId: 'b', setId: 'b1' });
  });
  it('null am Ende', () => {
    expect(findNextOpenSet(list, 'b1')).toBeNull();
  });
  it('überspringt erledigte Sätze', () => {
    const l = [ex('a', ['a1', true], ['a2', true]), ex('b', ['b1', false])];
    expect(findNextOpenSet(l, 'a1')).toEqual({ exerciseId: 'b', setId: 'b1' });
  });
});
