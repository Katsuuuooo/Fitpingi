import { describe, expect, it } from 'vitest';

import {
  buildNutritionTimelineGroups,
  getEntryStackKey,
  type StackableNutritionEntry,
} from '../../src/domain/nutrition/entryStacks';

function makeEntry(
  overrides: Partial<StackableNutritionEntry> & { id: string; loggedAt: number },
): StackableNutritionEntry {
  return {
    foodItemId: 'food-coffee',
    itemName: 'Kaffee mit Hafermilch',
    brandSnapshot: null,
    amountValue: 250,
    amountUnit: 'ml',
    kcal: 45,
    proteinG: 1.2,
    carbsG: 6.5,
    fatG: 1.5,
    ...overrides,
  };
}

describe('nutrition entryStacks', () => {
  it('groups 5 identical coffee entries into a single stack with summed macros and chronological sub-entries', () => {
    const entries = [
      makeEntry({ id: 'e3', loggedAt: 3000 }),
      makeEntry({ id: 'e1', loggedAt: 1000 }),
      makeEntry({ id: 'e5', loggedAt: 5000 }),
      makeEntry({ id: 'e2', loggedAt: 2000 }),
      makeEntry({ id: 'e4', loggedAt: 4000 }),
    ];

    const groups = buildNutritionTimelineGroups(entries);
    expect(groups).toHaveLength(1);
    expect(groups[0].count).toBe(5);
    expect(groups[0].entries.map((e) => e.id)).toEqual([
      'e1',
      'e2',
      'e3',
      'e4',
      'e5',
    ]);
    expect(groups[0].firstLoggedAt).toBe(1000);
    expect(groups[0].lastLoggedAt).toBe(5000);
    expect(groups[0].totalKcal).toBe(225);
    expect(groups[0].totalProteinG).toBeCloseTo(6, 5);
  });

  it('keeps entries with different amounts or different foods separate and orders by earliest timestamp', () => {
    const coffeeSmall = makeEntry({ id: 'c1', loggedAt: 1000, amountValue: 250 });
    const coffeeLarge = makeEntry({
      id: 'c2',
      loggedAt: 1500,
      amountValue: 500,
      kcal: 90,
    });
    const banana = makeEntry({
      id: 'b1',
      loggedAt: 500,
      foodItemId: 'food-banana',
      itemName: 'Banane',
      amountValue: 120,
      amountUnit: 'g',
      kcal: 107,
    });

    expect(getEntryStackKey(coffeeSmall)).not.toBe(getEntryStackKey(coffeeLarge));
    const groups = buildNutritionTimelineGroups([
      coffeeSmall,
      coffeeLarge,
      banana,
    ]);
    expect(groups).toHaveLength(3);
    expect(groups.map((g) => g.representative.id)).toEqual(['b1', 'c1', 'c2']);
  });
});
