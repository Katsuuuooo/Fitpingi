// ============================================================================
// Pure Nutrition Timeline Grouping / Stacking (zero RN / Expo imports)
// ============================================================================

export interface StackableNutritionEntry {
  id: string;
  foodItemId: string | null;
  itemName: string;
  brandSnapshot: string | null;
  amountValue: number;
  amountUnit: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  loggedAt: number;
}

export interface NutritionTimelineGroup<T extends StackableNutritionEntry> {
  stackKey: string;
  entries: T[];
  count: number;
  representative: T;
  firstLoggedAt: number;
  lastLoggedAt: number;
  totalKcal: number;
  totalProteinG: number;
  totalCarbsG: number;
  totalFatG: number;
}

/**
 * Deterministic key grouping identical entries on the same logical day
 * (same food item / name+brand, amount, unit, and rounded macros).
 */
export function getEntryStackKey(entry: StackableNutritionEntry): string {
  const identity = entry.foodItemId
    ? `food:${entry.foodItemId}`
    : `name:${entry.itemName.trim().toLowerCase()}|brand:${(entry.brandSnapshot ?? '').trim().toLowerCase()}`;
  const amount = `${Math.round(entry.amountValue * 10)}|${entry.amountUnit}`;
  const macros = `${Math.round(entry.kcal)}|${Math.round(entry.proteinG * 10)}|${Math.round(entry.carbsG * 10)}|${Math.round(entry.fatG * 10)}`;
  return `${identity}||${amount}||${macros}`;
}

/**
 * Collapses identical nutrition entries into expandable stacks ordered by each
 * stack's earliest `loggedAt` timestamp. Entries inside every stack are sorted
 * chronologically (`loggedAt ASC`, tie-break `id ASC`).
 */
export function buildNutritionTimelineGroups<T extends StackableNutritionEntry>(
  entries: readonly T[],
): NutritionTimelineGroup<T>[] {
  const map = new Map<string, T[]>();
  for (const entry of entries) {
    const key = getEntryStackKey(entry);
    const list = map.get(key);
    if (list) {
      list.push(entry);
    } else {
      map.set(key, [entry]);
    }
  }

  const groups: NutritionTimelineGroup<T>[] = [];
  for (const [stackKey, list] of map.entries()) {
    list.sort((a, b) => {
      if (a.loggedAt !== b.loggedAt) {
        return a.loggedAt - b.loggedAt;
      }
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

    let totalKcal = 0;
    let totalProteinG = 0;
    let totalCarbsG = 0;
    let totalFatG = 0;
    for (const item of list) {
      totalKcal += item.kcal;
      totalProteinG += item.proteinG;
      totalCarbsG += item.carbsG;
      totalFatG += item.fatG;
    }

    groups.push({
      stackKey,
      entries: list,
      count: list.length,
      representative: list[0],
      firstLoggedAt: list[0].loggedAt,
      lastLoggedAt: list[list.length - 1].loggedAt,
      totalKcal,
      totalProteinG,
      totalCarbsG,
      totalFatG,
    });
  }

  groups.sort((a, b) => {
    if (a.firstLoggedAt !== b.firstLoggedAt) {
      return a.firstLoggedAt - b.firstLoggedAt;
    }
    return a.stackKey < b.stackKey ? -1 : a.stackKey > b.stackKey ? 1 : 0;
  });

  return groups;
}
