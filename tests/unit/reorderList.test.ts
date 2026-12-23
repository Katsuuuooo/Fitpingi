import { describe, expect, it } from 'vitest';
import {
  moveItemByIndex,
  resolveDropIndex,
} from '@/domain/workouts/reorderList';

describe('reorderList', () => {
  it('verschiebt Element nach unten und oben', () => {
    expect(moveItemByIndex(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moveItemByIndex(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
  });

  it('klemmt Zielindex auf Grenzen', () => {
    expect(moveItemByIndex(['a', 'b', 'c'], 1, 99)).toEqual(['a', 'c', 'b']);
    expect(moveItemByIndex(['a', 'b', 'c'], 1, -5)).toEqual(['b', 'a', 'c']);
  });

  it('berechnet Drop-Index anhand vertikaler Verschiebung', () => {
    const h = [100, 100, 100];
    expect(resolveDropIndex(0, 0, h)).toBe(0);
    expect(resolveDropIndex(0, 110, h)).toBe(1);
    expect(resolveDropIndex(0, 210, h)).toBe(2);
    expect(resolveDropIndex(2, -110, h)).toBe(1);
    expect(resolveDropIndex(2, -210, h)).toBe(0);
    expect(resolveDropIndex(1, 1000, h)).toBe(2);
  });
});
