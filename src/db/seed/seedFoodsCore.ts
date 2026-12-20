import bundledFoodsRaw from '../../../assets/data/foods-de-seed.json';
import { foodSeedUuid } from '../../domain/nutrition/uuidv5';

export interface FoodSeedItem {
  seedKey: string;
  name: string;
  unitBase: '100g' | '100ml';
  kcalPer100: number;
  proteinPer100: number;
  carbsPer100: number;
  fatPer100: number;
  servingName: string | null;
  servingSizeBaseUnits: number | null;
}

type BindVal = string | number | null | Uint8Array;

export interface FoodSeedExecutor {
  runAsync(source: string, ...params: BindVal[]): Promise<unknown>;
  getFirstAsync<T = Record<string, unknown>>(
    source: string,
    ...params: BindVal[]
  ): Promise<T | null>;
}

export interface SeedFoodsResult {
  totalSeedItems: number;
  skipped: boolean;
}

/**
 * Fixed historical timestamp (2023-11-14T22:13:20Z) strictly older than any
 * real user edit or tombstone so LWW sync always lets user changes win.
 */
export const FOOD_SEED_TIMESTAMP_MS = 1_700_000_000_000;

const INSERT_SEED_FOOD_SQL = `INSERT OR IGNORE INTO food_items (
  id, user_id, seed_key, barcode, name, brand,
  kcal_per_100, protein_per_100, carbs_per_100, fat_per_100,
  unit_base, serving_name, serving_size_base_units,
  source, verification_status, last_used_at,
  created_at, updated_at, deleted_at
) VALUES (?, ?, ?, NULL, ?, NULL, ?, ?, ?, ?, ?, ?, ?, 'seed', 'verified', NULL, ?, ?, NULL)`;

export function loadBundledFoodSeed(): FoodSeedItem[] {
  return bundledFoodsRaw as FoodSeedItem[];
}

/**
 * Pure runtime-agnostic idempotent staple-food seeder (`INSERT OR IGNORE`).
 * Deliberately does NOT enqueue rows into `sync_outbox`; `nutritionRepo`
 * enqueues a seeded item (Rank 1) atomically when the user actually logs or
 * edits it, keeping fresh installs at 0 pending outbox items while preserving
 * restored `last_used_at` values and tombstones across reinstalls.
 */
export async function seedFoodsIntoSqlite(
  executor: FoodSeedExecutor,
  userId: string,
  items: readonly FoodSeedItem[] = loadBundledFoodSeed(),
): Promise<SeedFoodsResult> {
  if (!userId) {
    return { totalSeedItems: items.length, skipped: true };
  }

  for (const item of items) {
    const id = foodSeedUuid(userId, item.seedKey);
    await executor.runAsync(
      INSERT_SEED_FOOD_SQL,
      id,
      userId,
      item.seedKey,
      item.name,
      item.kcalPer100,
      item.proteinPer100,
      item.carbsPer100,
      item.fatPer100,
      item.unitBase,
      item.servingName,
      item.servingSizeBaseUnits,
      FOOD_SEED_TIMESTAMP_MS,
      FOOD_SEED_TIMESTAMP_MS,
    );
  }

  return {
    totalSeedItems: items.length,
    skipped: false,
  };
}
