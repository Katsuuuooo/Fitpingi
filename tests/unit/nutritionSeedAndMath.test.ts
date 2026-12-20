import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it } from 'vitest';

import { buildFtsMatchQuery } from '../../src/db/fts';
import {
  loadBundledFoodSeed,
  seedFoodsIntoSqlite,
} from '../../src/db/seed/seedFoodsCore';
import { computeLogicalDate } from '../../src/domain/date/logicalDate';
import {
  derivePer100FromAiItem,
  validateAiParseResponse,
} from '../../src/domain/nutrition/aiParseValidator';
import {
  calculateEntryNutrients,
  resolveLoggedAtForLogicalDate,
  summarizeNutritionDay,
} from '../../src/domain/nutrition/nutritionMath';
import { foodSeedUuid } from '../../src/domain/nutrition/uuidv5';

function openMigratedMemoryDb(): DatabaseSync {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA recursive_triggers = ON;');
  const migDir = path.resolve(process.cwd(), 'src/db/migrations');
  const m0 = fs.readFileSync(path.join(migDir, '0000_shiny_tarantula.sql'), 'utf8');
  const m1 = fs.readFileSync(path.join(migDir, '0001_fts5_dual_folded.sql'), 'utf8');
  sqlite.exec(m0.replaceAll('--> statement-breakpoint', ''));
  sqlite.exec(m1);
  return sqlite;
}

describe('foods-de-seed.json, UUIDv5 & dual-folded food_items_fts', () => {
  it('bundles >= 200 valid unique German staple foods', () => {
    const items = loadBundledFoodSeed();
    expect(items.length).toBeGreaterThanOrEqual(200);

    const keys = new Set<string>();
    for (const item of items) {
      expect(item.seedKey.trim().length).toBeGreaterThan(0);
      expect(keys.has(item.seedKey)).toBe(false);
      keys.add(item.seedKey);

      expect(item.name.trim().length).toBeGreaterThan(0);
      expect(['100g', '100ml']).toContain(item.unitBase);
      expect(item.kcalPer100).toBeGreaterThanOrEqual(0);
      expect(item.proteinPer100).toBeGreaterThanOrEqual(0);
      expect(item.carbsPer100).toBeGreaterThanOrEqual(0);
      expect(item.fatPer100).toBeGreaterThanOrEqual(0);
      if (item.servingSizeBaseUnits !== null) {
        expect(item.servingSizeBaseUnits).toBeGreaterThan(0);
      }
    }
  });

  it('produces deterministic RFC 4122 UUIDv5 keys scoped by userId and seedKey', () => {
    const uidA = '11111111-1111-4111-8111-111111111111';
    const uidB = '22222222-2222-4222-8222-222222222222';
    const v1 = foodSeedUuid(uidA, 'suesskartoffel');
    const v2 = foodSeedUuid(uidA, 'suesskartoffel');
    const otherUser = foodSeedUuid(uidB, 'suesskartoffel');
    const otherFood = foodSeedUuid(uidA, 'haferflocken');

    expect(v1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(v1).toBe(v2);
    expect(v1).not.toBe(otherUser);
    expect(v1).not.toBe(otherFood);
  });

  it('seeds idempotently (preserving last_used_at & tombstones) and searches dual-folded DE umlauts/ß', async () => {
    const sqlite = openMigratedMemoryDb();
    const userId = '11111111-1111-4111-8111-111111111111';
    const executor = {
      async runAsync(sql: string, ...params: unknown[]) {
        sqlite.prepare(sql).run(...(params as SQLInputValue[]));
      },
      async getFirstAsync<T = Record<string, unknown>>(
        sql: string,
        ...params: unknown[]
      ): Promise<T | null> {
        const row = sqlite
          .prepare(sql)
          .get(...(params as SQLInputValue[])) as T | undefined;
        return row ?? null;
      },
    };

    const seed = await seedFoodsIntoSqlite(executor, userId);
    expect(seed.skipped).toBe(false);
    expect(seed.totalSeedItems).toBeGreaterThanOrEqual(200);

    // Modify last_used_at on one item and soft-delete another.
    const usedId = foodSeedUuid(userId, 'haferflocken');
    const deletedId = foodSeedUuid(userId, 'apfel');
    sqlite
      .prepare('UPDATE food_items SET last_used_at = 1790000000000, updated_at = 1790000000000 WHERE id = ?')
      .run(usedId);
    sqlite
      .prepare('UPDATE food_items SET deleted_at = 1790000000000, updated_at = 1790000000000 WHERE id = ?')
      .run(deletedId);

    // Re-seed must preserve both the restored `last_used_at` and the tombstone.
    await seedFoodsIntoSqlite(executor, userId);
    const usedRow = sqlite
      .prepare('SELECT last_used_at FROM food_items WHERE id = ?')
      .get(usedId) as { last_used_at: number };
    const deletedRow = sqlite
      .prepare('SELECT deleted_at FROM food_items WHERE id = ?')
      .get(deletedId) as { deleted_at: number | null };
    expect(usedRow.last_used_at).toBe(1790000000000);
    expect(deletedRow.deleted_at).toBe(1790000000000);

    // Dual-folded FTS5 queries for ß and umlauts.
    for (const q of ['Süßkartoffel', 'Suesskartoffel', 'Susskartoffel']) {
      const m = buildFtsMatchQuery(q);
      const rows = sqlite
        .prepare('SELECT name FROM food_items_fts WHERE food_items_fts MATCH ? AND user_id = ?')
        .all(m!, userId) as { name: string }[];
      expect(rows.some((r) => r.name === 'Süßkartoffel')).toBe(true);
    }
    for (const q of ['Weißbrot', 'Weissbrot']) {
      const m = buildFtsMatchQuery(q);
      const rows = sqlite
        .prepare('SELECT name FROM food_items_fts WHERE food_items_fts MATCH ? AND user_id = ?')
        .all(m!, userId) as { name: string }[];
      expect(rows.some((r) => r.name === 'Weißbrot')).toBe(true);
    }
    for (const q of ['Hähnchen', 'Haehnchen']) {
      const m = buildFtsMatchQuery(q);
      const rows = sqlite
        .prepare('SELECT name FROM food_items_fts WHERE food_items_fts MATCH ? AND user_id = ?')
        .all(m!, userId) as { name: string }[];
      expect(rows.some((r) => r.name.includes('Hähnchen'))).toBe(true);
    }
  });
});

describe('nutritionMath & aiParseValidator', () => {
  it('scales grams/ml and servings accurately and summarizes daily totals', () => {
    const egg = {
      kcalPer100: 155,
      proteinPer100: 12.6,
      carbsPer100: 0.7,
      fatPer100: 11.2,
      unitBase: '100g' as const,
      servingSizeBaseUnits: 55,
    };
    expect(calculateEntryNutrients(egg, 2, 'serving')).toEqual({
      gramsEquivalent: 110,
      kcal: 171,
      proteinG: 13.9,
      carbsG: 0.8,
      fatG: 12.3,
    });
    expect(() => calculateEntryNutrients(egg, 0, 'g')).toThrow();

    const summary = summarizeNutritionDay(
      [
        { kcal: 500, proteinG: 40, carbsG: 50, fatG: 15 },
        { kcal: 700, proteinG: 60, carbsG: 70, fatG: 20 },
      ],
      { calorieTargetKcal: 2000, proteinG: 150, carbsG: 200, fatG: 65 },
    );
    expect(summary.kcal).toBe(1200);
    expect(summary.remainingKcal).toBe(800);
    expect(summary.kcalProgress).toBeCloseTo(0.6);
  });

  it('places backfill times < 04:00 onto the next calendar day so logicalDate matches', () => {
    const tsLateNight = resolveLoggedAtForLogicalDate('2026-12-20', '01:30');
    expect(computeLogicalDate(tsLateNight)).toBe('2026-12-20');

    const tsDaytime = resolveLoggedAtForLogicalDate('2026-12-20', '14:15');
    expect(computeLogicalDate(tsDaytime)).toBe('2026-12-20');

    expect(() => resolveLoggedAtForLogicalDate('2026-12-20', '24:00')).toThrow();
  });

  it('validates AI response items and normalizes per-100g/ml values', () => {
    const items = validateAiParseResponse({
      items: [
        {
          itemName: 'Döner Kebab',
          amountValue: 1,
          amountUnit: 'serving',
          gramsEquivalent: 350,
          kcal: 680,
          proteinG: 35,
          carbsG: 65,
          fatG: 28,
          assumptionNote: 'Standardgröße mit Joghurtsoße',
        },
        {
          itemName: 'Cola Zero',
          amountValue: 330,
          amountUnit: 'ml',
          gramsEquivalent: 330,
          kcal: 0,
          proteinG: 0,
          carbsG: 0,
          fatG: 0,
        },
      ],
    });
    expect(items).toHaveLength(2);

    const per100 = derivePer100FromAiItem(items[0]);
    expect(per100.unitBase).toBe('100g');
    expect(per100.servingSizeBaseUnits).toBe(350);
    expect(per100.kcalPer100).toBe(Math.round((680 * 100) / 350));

    expect(() => validateAiParseResponse({ items: [] })).toThrow();
  });
});
