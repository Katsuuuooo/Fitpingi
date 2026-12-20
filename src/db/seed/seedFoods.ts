import { runInTransaction, sqliteDb } from '../client';

import {
  FOOD_SEED_TIMESTAMP_MS,
  loadBundledFoodSeed,
  seedFoodsIntoSqlite,
  type FoodSeedExecutor,
  type FoodSeedItem,
  type SeedFoodsResult,
} from './seedFoodsCore';

export {
  FOOD_SEED_TIMESTAMP_MS,
  loadBundledFoodSeed,
  seedFoodsIntoSqlite,
  type FoodSeedExecutor,
  type FoodSeedItem,
  type SeedFoodsResult,
};

const inFlightByUser = new Map<string, Promise<SeedFoodsResult>>();
const completedUsers = new Set<string>();

/**
 * Seeds the bundled German staple foods for `userId` idempotently inside a
 * single serialized transaction (`INSERT OR IGNORE`). Safe to call repeatedly
 * after initial cloud pull or tracking reset.
 */
export async function seedFoodsForUser(
  userId: string,
  options?: { force?: boolean },
): Promise<SeedFoodsResult> {
  if (!userId) {
    return { totalSeedItems: loadBundledFoodSeed().length, skipped: true };
  }
  if (!options?.force && completedUsers.has(userId)) {
    return { totalSeedItems: loadBundledFoodSeed().length, skipped: true };
  }

  const active = inFlightByUser.get(userId);
  if (active) {
    return active;
  }

  const promise = runInTransaction(() => seedFoodsIntoSqlite(sqliteDb, userId))
    .then((result) => {
      completedUsers.add(userId);
      inFlightByUser.delete(userId);
      return result;
    })
    .catch((error: unknown) => {
      inFlightByUser.delete(userId);
      throw error;
    });

  inFlightByUser.set(userId, promise);
  return promise;
}

export function resetFoodSeedCache(userId?: string): void {
  if (userId) {
    completedUsers.delete(userId);
    inFlightByUser.delete(userId);
  } else {
    completedUsers.clear();
    inFlightByUser.clear();
  }
}
