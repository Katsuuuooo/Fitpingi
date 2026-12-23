import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';

import { db, runInTransaction } from '@/db/client';
import { searchFoodItemsFts } from '@/db/fts';
import {
  foodItems,
  nutritionEntries,
  type AmountUnit,
  type NutritionSource,
  type UnitBase,
  type VerificationStatus,
} from '@/db/schema';
import { computeLogicalDate } from '@/domain/date/logicalDate';
import {
  derivePer100FromAiItem,
  type ParsedAiFoodItem,
} from '@/domain/nutrition/aiParseValidator';
import { calculateEntryNutrients } from '@/domain/nutrition/nutritionMath';
import {
  canOverwriteFoodItemWithOff,
  normalizeBarcode,
} from '@/domain/nutrition/openFoodFactsParser';
import { enqueueOutboxItem, nextMonotonicUpdatedAt } from '@/sync/outbox';
import { triggerBackgroundSync } from '@/sync/syncEngine';

export interface FoodItemRecord {
  id: string;
  userId: string;
  seedKey: string | null;
  barcode: string | null;
  name: string;
  brand: string | null;
  kcalPer100: number;
  proteinPer100: number;
  carbsPer100: number;
  fatPer100: number;
  unitBase: UnitBase;
  servingName: string | null;
  servingSizeBaseUnits: number | null;
  source: NutritionSource;
  verificationStatus: VerificationStatus;
  lastUsedAt: number | null;
  updatedAt: number;
}

export interface NutritionEntryRecord {
  id: string;
  userId: string;
  foodItemId: string | null;
  itemName: string;
  brandSnapshot: string | null;
  amountValue: number;
  amountUnit: AmountUnit;
  gramsEquivalent: number | null;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  source: NutritionSource;
  verificationStatus: VerificationStatus;
  loggedAt: number;
  logicalDate: string;
  updatedAt: number;
}

export interface UpsertFoodItemInput {
  id?: string;
  barcode?: string | null;
  name: string;
  brand?: string | null;
  kcalPer100: number;
  proteinPer100: number;
  carbsPer100: number;
  fatPer100: number;
  unitBase: UnitBase;
  servingName?: string | null;
  servingSizeBaseUnits?: number | null;
  source: NutritionSource;
  verificationStatus: VerificationStatus;
}

export interface LogFoodEntryInput {
  foodItemId: string;
  amountValue: number;
  amountUnit: AmountUnit;
  loggedAt: number;
}

export interface SnapshotLogItemInput extends ParsedAiFoodItem {
  saveToCatalog?: boolean;
  source?: NutritionSource;
  verificationStatus?: VerificationStatus;
}

export interface UpdateNutritionEntryPatch {
  itemName?: string;
  amountValue: number;
  amountUnit: AmountUnit;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  gramsEquivalent?: number | null;
  loggedAt: number;
}

function generateId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') {
    return c.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function refreshNutritionWidgetInBackground(userId: string): void {
  void import('@/features/widgets/widgetBridge')
    .then((mod) => mod.syncNutritionWidget(userId))
    .catch(() => undefined);
  void import('@/features/social/socialService')
    .then((mod) => mod.publishDailySummaryProjection(userId))
    .catch(() => undefined);
}

function foodItemToRow(
  row: typeof foodItems.$inferSelect,
  overrides?: Partial<Record<string, unknown>>,
): Record<string, unknown> {
  return {
    id: row.id,
    user_id: row.userId,
    seed_key: row.seedKey,
    barcode: row.barcode,
    name: row.name,
    brand: row.brand,
    kcal_per_100: row.kcalPer100,
    protein_per_100: row.proteinPer100,
    carbs_per_100: row.carbsPer100,
    fat_per_100: row.fatPer100,
    unit_base: row.unitBase,
    serving_name: row.servingName,
    serving_size_base_units: row.servingSizeBaseUnits,
    source: row.source,
    verification_status: row.verificationStatus,
    last_used_at: row.lastUsedAt,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    ...overrides,
  };
}

function nutritionEntryToRow(
  row: typeof nutritionEntries.$inferSelect,
  overrides?: Partial<Record<string, unknown>>,
): Record<string, unknown> {
  return {
    id: row.id,
    user_id: row.userId,
    food_item_id: row.foodItemId,
    item_name: row.itemName,
    brand_snapshot: row.brandSnapshot,
    amount_value: row.amountValue,
    amount_unit: row.amountUnit,
    grams_equivalent: row.gramsEquivalent,
    kcal: row.kcal,
    protein_g: row.proteinG,
    carbs_g: row.carbsG,
    fat_g: row.fatG,
    source: row.source,
    verification_status: row.verificationStatus,
    logged_at: row.loggedAt,
    logical_date: row.logicalDate,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    ...overrides,
  };
}

function toFoodRecord(row: typeof foodItems.$inferSelect): FoodItemRecord {
  return {
    id: row.id,
    userId: row.userId,
    seedKey: row.seedKey,
    barcode: row.barcode,
    name: row.name,
    brand: row.brand,
    kcalPer100: row.kcalPer100,
    proteinPer100: row.proteinPer100,
    carbsPer100: row.carbsPer100,
    fatPer100: row.fatPer100,
    unitBase: row.unitBase,
    servingName: row.servingName,
    servingSizeBaseUnits: row.servingSizeBaseUnits,
    source: row.source,
    verificationStatus: row.verificationStatus,
    lastUsedAt: row.lastUsedAt,
    updatedAt: row.updatedAt,
  };
}

function toEntryRecord(
  row: typeof nutritionEntries.$inferSelect,
): NutritionEntryRecord {
  return {
    id: row.id,
    userId: row.userId,
    foodItemId: row.foodItemId,
    itemName: row.itemName,
    brandSnapshot: row.brandSnapshot,
    amountValue: row.amountValue,
    amountUnit: row.amountUnit,
    gramsEquivalent: row.gramsEquivalent,
    kcal: row.kcal,
    proteinG: row.proteinG,
    carbsG: row.carbsG,
    fatG: row.fatG,
    source: row.source,
    verificationStatus: row.verificationStatus,
    loggedAt: row.loggedAt,
    logicalDate: row.logicalDate,
    updatedAt: row.updatedAt,
  };
}

export async function listEntriesForLogicalDate(
  userId: string,
  logicalDate: string,
): Promise<NutritionEntryRecord[]> {
  const rows = await db
    .select()
    .from(nutritionEntries)
    .where(
      and(
        eq(nutritionEntries.userId, userId),
        eq(nutritionEntries.logicalDate, logicalDate),
        isNull(nutritionEntries.deletedAt),
      ),
    )
    .orderBy(asc(nutritionEntries.loggedAt));
  return rows.map(toEntryRecord);
}

export async function listRecentFoodItems(
  userId: string,
  limit = 30,
): Promise<FoodItemRecord[]> {
  const rows = await db
    .select()
    .from(foodItems)
    .where(and(eq(foodItems.userId, userId), isNull(foodItems.deletedAt)))
    .orderBy(desc(foodItems.lastUsedAt), asc(foodItems.name))
    .limit(limit);
  return rows.map(toFoodRecord);
}

export async function searchFoodItems(
  userId: string,
  rawQuery: string,
  limit = 50,
): Promise<FoodItemRecord[]> {
  if (!rawQuery.trim()) {
    return listRecentFoodItems(userId, Math.min(limit, 30));
  }
  const hits = searchFoodItemsFts(db, userId, rawQuery, limit);
  if (hits.length === 0) {
    return [];
  }
  const hitIds = hits.map((h) => h.foodItemId);
  const rows = await db
    .select()
    .from(foodItems)
    .where(
      and(
        eq(foodItems.userId, userId),
        inArray(foodItems.id, hitIds),
        isNull(foodItems.deletedAt),
      ),
    );
  const byId = new Map<string, FoodItemRecord>();
  for (const row of rows) {
    byId.set(row.id, toFoodRecord(row));
  }
  const ordered: FoodItemRecord[] = [];
  for (const hit of hits) {
    const item = byId.get(hit.foodItemId);
    if (item) {
      ordered.push(item);
    }
  }
  return ordered;
}

export async function getFoodItemByBarcode(
  userId: string,
  rawBarcode: string,
): Promise<FoodItemRecord | null> {
  const normalized = normalizeBarcode(rawBarcode);
  if (!normalized) {
    return null;
  }
  const rows = await db
    .select()
    .from(foodItems)
    .where(
      and(
        eq(foodItems.userId, userId),
        eq(foodItems.barcode, normalized),
        isNull(foodItems.deletedAt),
      ),
    )
    .limit(1);
  return rows.length > 0 ? toFoodRecord(rows[0]) : null;
}

export async function upsertFoodItem(
  userId: string,
  input: UpsertFoodItemInput,
  nowMs: number = Date.now(),
): Promise<FoodItemRecord> {
  const cleanName = input.name.trim();
  if (!cleanName) {
    throw new Error('Bitte gib einen Namen für das Lebensmittel ein.');
  }
  if (
    !Number.isFinite(input.kcalPer100) ||
    input.kcalPer100 < 0 ||
    !Number.isFinite(input.proteinPer100) ||
    input.proteinPer100 < 0 ||
    !Number.isFinite(input.carbsPer100) ||
    input.carbsPer100 < 0 ||
    !Number.isFinite(input.fatPer100) ||
    input.fatPer100 < 0
  ) {
    throw new Error('Nährwerte müssen gültige Zahlen >= 0 sein.');
  }

  const normalizedBarcode =
    input.barcode && input.barcode.trim().length > 0
      ? normalizeBarcode(input.barcode)
      : null;
  if (input.barcode && input.barcode.trim().length > 0 && !normalizedBarcode) {
    throw new Error('Ungültiger Barcode (nur Ziffern erlaubt).');
  }

  const servingSize =
    input.servingSizeBaseUnits !== undefined &&
    input.servingSizeBaseUnits !== null &&
    Number.isFinite(input.servingSizeBaseUnits) &&
    input.servingSizeBaseUnits > 0
      ? Math.round(input.servingSizeBaseUnits * 10) / 10
      : null;
  const servingName =
    servingSize !== null ? (input.servingName?.trim() || 'Portion') : null;
  const brand = input.brand?.trim() || null;

  let existing: typeof foodItems.$inferSelect | null = null;
  if (input.id) {
    const found = await db
      .select()
      .from(foodItems)
      .where(
        and(
          eq(foodItems.id, input.id),
          eq(foodItems.userId, userId),
          isNull(foodItems.deletedAt),
        ),
      )
      .limit(1);
    existing = found[0] ?? null;
  }
  if (!existing && normalizedBarcode) {
    const found = await db
      .select()
      .from(foodItems)
      .where(
        and(
          eq(foodItems.userId, userId),
          eq(foodItems.barcode, normalizedBarcode),
          isNull(foodItems.deletedAt),
        ),
      )
      .limit(1);
    existing = found[0] ?? null;
  }

  // Never silently overwrite user-verified manual catalog entries with OFF data.
  if (
    existing &&
    input.source === 'open_food_facts' &&
    !canOverwriteFoodItemWithOff(existing)
  ) {
    return toFoodRecord(existing);
  }

  const round1 = (v: number) => Math.round(Math.max(0, v) * 10) / 10;
  const kcalPer100 = Math.round(Math.max(0, input.kcalPer100));
  const proteinPer100 = round1(input.proteinPer100);
  const carbsPer100 = round1(input.carbsPer100);
  const fatPer100 = round1(input.fatPer100);

  let saved!: FoodItemRecord;

  await runInTransaction(async () => {
    if (existing) {
      const updatedAt = nextMonotonicUpdatedAt(existing.updatedAt, nowMs);
      await db
        .update(foodItems)
        .set({
          barcode: normalizedBarcode ?? existing.barcode,
          name: cleanName,
          brand,
          kcalPer100,
          proteinPer100,
          carbsPer100,
          fatPer100,
          unitBase: input.unitBase,
          servingName,
          servingSizeBaseUnits: servingSize,
          source: input.source,
          verificationStatus: input.verificationStatus,
          updatedAt,
        })
        .where(and(eq(foodItems.id, existing.id), eq(foodItems.userId, userId)));

      await enqueueOutboxItem(db, {
        userId,
        tableName: 'food_items',
        recordId: existing.id,
        operation: 'upsert',
        structural: true,
        nowMs: updatedAt,
        row: foodItemToRow(existing, {
          barcode: normalizedBarcode ?? existing.barcode,
          name: cleanName,
          brand,
          kcal_per_100: kcalPer100,
          protein_per_100: proteinPer100,
          carbs_per_100: carbsPer100,
          fat_per_100: fatPer100,
          unit_base: input.unitBase,
          serving_name: servingName,
          serving_size_base_units: servingSize,
          source: input.source,
          verification_status: input.verificationStatus,
          updated_at: updatedAt,
        }),
      });

      saved = {
        ...toFoodRecord(existing),
        barcode: normalizedBarcode ?? existing.barcode,
        name: cleanName,
        brand,
        kcalPer100,
        proteinPer100,
        carbsPer100,
        fatPer100,
        unitBase: input.unitBase,
        servingName,
        servingSizeBaseUnits: servingSize,
        source: input.source,
        verificationStatus: input.verificationStatus,
        updatedAt,
      };
    } else {
      const id = input.id ?? generateId();
      await db.insert(foodItems).values({
        id,
        userId,
        seedKey: null,
        barcode: normalizedBarcode,
        name: cleanName,
        brand,
        kcalPer100,
        proteinPer100,
        carbsPer100,
        fatPer100,
        unitBase: input.unitBase,
        servingName,
        servingSizeBaseUnits: servingSize,
        source: input.source,
        verificationStatus: input.verificationStatus,
        lastUsedAt: null,
        createdAt: nowMs,
        updatedAt: nowMs,
        deletedAt: null,
      });

      await enqueueOutboxItem(db, {
        userId,
        tableName: 'food_items',
        recordId: id,
        operation: 'upsert',
        structural: true,
        nowMs,
        row: {
          id,
          user_id: userId,
          seed_key: null,
          barcode: normalizedBarcode,
          name: cleanName,
          brand,
          kcal_per_100: kcalPer100,
          protein_per_100: proteinPer100,
          carbs_per_100: carbsPer100,
          fat_per_100: fatPer100,
          unit_base: input.unitBase,
          serving_name: servingName,
          serving_size_base_units: servingSize,
          source: input.source,
          verification_status: input.verificationStatus,
          last_used_at: null,
          created_at: nowMs,
          updated_at: nowMs,
          deleted_at: null,
        },
      });

      saved = {
        id,
        userId,
        seedKey: null,
        barcode: normalizedBarcode,
        name: cleanName,
        brand,
        kcalPer100,
        proteinPer100,
        carbsPer100,
        fatPer100,
        unitBase: input.unitBase,
        servingName,
        servingSizeBaseUnits: servingSize,
        source: input.source,
        verificationStatus: input.verificationStatus,
        lastUsedAt: null,
        updatedAt: nowMs,
      };
    }
  });

  triggerBackgroundSync(userId);
  return saved;
}

/**
 * Logs a nutrition entry from a catalog `food_items` row, atomically updating
 * `last_used_at` and enqueuing BOTH `food_items` (Rank 1) and `nutrition_entries`
 * (Rank 2) so even un-synced seeded staples satisfy Supabase FK constraints.
 */
export async function logEntryFromFoodItem(
  userId: string,
  input: LogFoodEntryInput,
  nowMs: number = Date.now(),
): Promise<NutritionEntryRecord> {
  const rows = await db
    .select()
    .from(foodItems)
    .where(
      and(
        eq(foodItems.id, input.foodItemId),
        eq(foodItems.userId, userId),
        isNull(foodItems.deletedAt),
      ),
    )
    .limit(1);

  const food = rows[0];
  if (!food) {
    throw new Error('Lebensmittel wurde nicht gefunden.');
  }

  const nutrients = calculateEntryNutrients(
    {
      kcalPer100: food.kcalPer100,
      proteinPer100: food.proteinPer100,
      carbsPer100: food.carbsPer100,
      fatPer100: food.fatPer100,
      unitBase: food.unitBase,
      servingSizeBaseUnits: food.servingSizeBaseUnits,
    },
    input.amountValue,
    input.amountUnit,
  );

  const entryId = generateId();
  const logicalDate = computeLogicalDate(input.loggedAt);
  const foodUpdatedAt = nextMonotonicUpdatedAt(food.updatedAt, nowMs);

  await runInTransaction(async () => {
    await db
      .update(foodItems)
      .set({ lastUsedAt: nowMs, updatedAt: foodUpdatedAt })
      .where(and(eq(foodItems.id, food.id), eq(foodItems.userId, userId)));

    await enqueueOutboxItem(db, {
      userId,
      tableName: 'food_items',
      recordId: food.id,
      operation: 'upsert',
      structural: true,
      nowMs: foodUpdatedAt,
      row: foodItemToRow(food, {
        last_used_at: nowMs,
        updated_at: foodUpdatedAt,
      }),
    });

    await db.insert(nutritionEntries).values({
      id: entryId,
      userId,
      foodItemId: food.id,
      itemName: food.name,
      brandSnapshot: food.brand,
      amountValue: input.amountValue,
      amountUnit: input.amountUnit,
      gramsEquivalent: nutrients.gramsEquivalent,
      kcal: nutrients.kcal,
      proteinG: nutrients.proteinG,
      carbsG: nutrients.carbsG,
      fatG: nutrients.fatG,
      source: food.source,
      verificationStatus: food.verificationStatus,
      loggedAt: input.loggedAt,
      logicalDate,
      createdAt: nowMs,
      updatedAt: nowMs,
      deletedAt: null,
    });

    await enqueueOutboxItem(db, {
      userId,
      tableName: 'nutrition_entries',
      recordId: entryId,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: {
        id: entryId,
        user_id: userId,
        food_item_id: food.id,
        item_name: food.name,
        brand_snapshot: food.brand,
        amount_value: input.amountValue,
        amount_unit: input.amountUnit,
        grams_equivalent: nutrients.gramsEquivalent,
        kcal: nutrients.kcal,
        protein_g: nutrients.proteinG,
        carbs_g: nutrients.carbsG,
        fat_g: nutrients.fatG,
        source: food.source,
        verification_status: food.verificationStatus,
        logged_at: input.loggedAt,
        logical_date: logicalDate,
        created_at: nowMs,
        updated_at: nowMs,
        deleted_at: null,
      },
    });
  });

  triggerBackgroundSync(userId);
  refreshNutritionWidgetInBackground(userId);
  return {
    id: entryId,
    userId,
    foodItemId: food.id,
    itemName: food.name,
    brandSnapshot: food.brand,
    amountValue: input.amountValue,
    amountUnit: input.amountUnit,
    gramsEquivalent: nutrients.gramsEquivalent,
    kcal: nutrients.kcal,
    proteinG: nutrients.proteinG,
    carbsG: nutrients.carbsG,
    fatG: nutrients.fatG,
    source: food.source,
    verificationStatus: food.verificationStatus,
    loggedAt: input.loggedAt,
    logicalDate,
    updatedAt: nowMs,
  };
}

/**
 * Persists 1..N confirmed AI-estimated snapshots in a single atomic transaction.
 * Defaults to `food_item_id = NULL` so one-off restaurant meals never pollute
 * local catalog search; optionally creates a linked `food_items` row when
 * `item.saveToCatalog === true`.
 */
export async function logSnapshotEntries(
  userId: string,
  items: readonly SnapshotLogItemInput[],
  loggedAt: number,
  nowMs: number = Date.now(),
): Promise<string[]> {
  if (items.length === 0) {
    return [];
  }
  const logicalDate = computeLogicalDate(loggedAt);
  const createdIds: string[] = [];

  await runInTransaction(async () => {
    for (const item of items) {
      const source: NutritionSource = item.source ?? 'ai';
      const verificationStatus: VerificationStatus =
        item.verificationStatus ?? 'unverified_estimate';
      let linkedFoodItemId: string | null = null;

      if (item.saveToCatalog) {
        const derived = derivePer100FromAiItem(item);
        const foodId = generateId();
        linkedFoodItemId = foodId;
        await db.insert(foodItems).values({
          id: foodId,
          userId,
          seedKey: null,
          barcode: null,
          name: derived.name,
          brand: null,
          kcalPer100: derived.kcalPer100,
          proteinPer100: derived.proteinPer100,
          carbsPer100: derived.carbsPer100,
          fatPer100: derived.fatPer100,
          unitBase: derived.unitBase,
          servingName: derived.servingName,
          servingSizeBaseUnits: derived.servingSizeBaseUnits,
          source,
          verificationStatus,
          lastUsedAt: nowMs,
          createdAt: nowMs,
          updatedAt: nowMs,
          deletedAt: null,
        });
        await enqueueOutboxItem(db, {
          userId,
          tableName: 'food_items',
          recordId: foodId,
          operation: 'upsert',
          structural: true,
          nowMs,
          row: {
            id: foodId,
            user_id: userId,
            seed_key: null,
            barcode: null,
            name: derived.name,
            brand: null,
            kcal_per_100: derived.kcalPer100,
            protein_per_100: derived.proteinPer100,
            carbs_per_100: derived.carbsPer100,
            fat_per_100: derived.fatPer100,
            unit_base: derived.unitBase,
            serving_name: derived.servingName,
            serving_size_base_units: derived.servingSizeBaseUnits,
            source,
            verification_status: verificationStatus,
            last_used_at: nowMs,
            created_at: nowMs,
            updated_at: nowMs,
            deleted_at: null,
          },
        });
      }

      const entryId = generateId();
      createdIds.push(entryId);
      const cleanName = item.itemName.trim();
      const round1 = (v: number) => Math.round(Math.max(0, v) * 10) / 10;

      await db.insert(nutritionEntries).values({
        id: entryId,
        userId,
        foodItemId: linkedFoodItemId,
        itemName: cleanName,
        brandSnapshot: null,
        amountValue: Math.max(0.1, item.amountValue),
        amountUnit: item.amountUnit,
        gramsEquivalent:
          item.gramsEquivalent !== null && item.gramsEquivalent >= 0
            ? round1(item.gramsEquivalent)
            : null,
        kcal: Math.round(Math.max(0, item.kcal)),
        proteinG: round1(item.proteinG),
        carbsG: round1(item.carbsG),
        fatG: round1(item.fatG),
        source,
        verificationStatus,
        loggedAt,
        logicalDate,
        createdAt: nowMs,
        updatedAt: nowMs,
        deletedAt: null,
      });

      await enqueueOutboxItem(db, {
        userId,
        tableName: 'nutrition_entries',
        recordId: entryId,
        operation: 'upsert',
        structural: true,
        nowMs,
        row: {
          id: entryId,
          user_id: userId,
          food_item_id: linkedFoodItemId,
          item_name: cleanName,
          brand_snapshot: null,
          amount_value: Math.max(0.1, item.amountValue),
          amount_unit: item.amountUnit,
          grams_equivalent:
            item.gramsEquivalent !== null && item.gramsEquivalent >= 0
              ? round1(item.gramsEquivalent)
              : null,
          kcal: Math.round(Math.max(0, item.kcal)),
          protein_g: round1(item.proteinG),
          carbs_g: round1(item.carbsG),
          fat_g: round1(item.fatG),
          source,
          verification_status: verificationStatus,
          logged_at: loggedAt,
          logical_date: logicalDate,
          created_at: nowMs,
          updated_at: nowMs,
          deleted_at: null,
        },
      });
    }
  });

  triggerBackgroundSync(userId);
  refreshNutritionWidgetInBackground(userId);
  return createdIds;
}

export async function updateNutritionEntry(
  userId: string,
  entryId: string,
  patch: UpdateNutritionEntryPatch,
  nowMs: number = Date.now(),
): Promise<void> {
  const rows = await db
    .select()
    .from(nutritionEntries)
    .where(
      and(
        eq(nutritionEntries.id, entryId),
        eq(nutritionEntries.userId, userId),
        isNull(nutritionEntries.deletedAt),
      ),
    )
    .limit(1);

  const existing = rows[0];
  if (!existing) {
    throw new Error('Eintrag wurde nicht gefunden.');
  }
  if (!Number.isFinite(patch.amountValue) || patch.amountValue <= 0) {
    throw new Error('Die Menge muss größer als 0 sein.');
  }

  const round1 = (v: number) => Math.round(Math.max(0, v) * 10) / 10;
  const itemName = patch.itemName?.trim() || existing.itemName;
  const logicalDate = computeLogicalDate(patch.loggedAt);
  const updatedAt = nextMonotonicUpdatedAt(existing.updatedAt, nowMs);
  const kcal = Math.round(Math.max(0, patch.kcal));
  const proteinG = round1(patch.proteinG);
  const carbsG = round1(patch.carbsG);
  const fatG = round1(patch.fatG);
  const gramsEquivalent =
    patch.gramsEquivalent === undefined
      ? existing.gramsEquivalent
      : patch.gramsEquivalent !== null
        ? round1(patch.gramsEquivalent)
        : null;

  await runInTransaction(async () => {
    await db
      .update(nutritionEntries)
      .set({
        itemName,
        amountValue: patch.amountValue,
        amountUnit: patch.amountUnit,
        gramsEquivalent,
        kcal,
        proteinG,
        carbsG,
        fatG,
        loggedAt: patch.loggedAt,
        logicalDate,
        updatedAt,
      })
      .where(
        and(
          eq(nutritionEntries.id, entryId),
          eq(nutritionEntries.userId, userId),
        ),
      );

    await enqueueOutboxItem(db, {
      userId,
      tableName: 'nutrition_entries',
      recordId: entryId,
      operation: 'upsert',
      structural: true,
      nowMs: updatedAt,
      row: nutritionEntryToRow(existing, {
        item_name: itemName,
        amount_value: patch.amountValue,
        amount_unit: patch.amountUnit,
        grams_equivalent: gramsEquivalent,
        kcal,
        protein_g: proteinG,
        carbs_g: carbsG,
        fat_g: fatG,
        logged_at: patch.loggedAt,
        logical_date: logicalDate,
        updated_at: updatedAt,
      }),
    });
  });

  triggerBackgroundSync(userId);
  refreshNutritionWidgetInBackground(userId);
}

export async function duplicateNutritionEntry(
  userId: string,
  sourceEntryId: string,
  nowMs: number = Date.now(),
): Promise<NutritionEntryRecord> {
  const rows = await db
    .select()
    .from(nutritionEntries)
    .where(
      and(
        eq(nutritionEntries.id, sourceEntryId),
        eq(nutritionEntries.userId, userId),
        isNull(nutritionEntries.deletedAt),
      ),
    )
    .limit(1);

  const source = rows[0];
  if (!source) {
    throw new Error('Eintrag wurde nicht gefunden.');
  }

  const newId = generateId();
  const isToday = source.logicalDate === computeLogicalDate(nowMs);
  const nextLoggedAt = isToday
    ? Math.max(source.loggedAt + 1000, nowMs)
    : source.loggedAt + 1000;

  await runInTransaction(async () => {
    await db.insert(nutritionEntries).values({
      id: newId,
      userId,
      foodItemId: source.foodItemId,
      itemName: source.itemName,
      brandSnapshot: source.brandSnapshot,
      amountValue: source.amountValue,
      amountUnit: source.amountUnit,
      gramsEquivalent: source.gramsEquivalent,
      kcal: source.kcal,
      proteinG: source.proteinG,
      carbsG: source.carbsG,
      fatG: source.fatG,
      source: source.source,
      verificationStatus: source.verificationStatus,
      loggedAt: nextLoggedAt,
      logicalDate: source.logicalDate,
      createdAt: nowMs,
      updatedAt: nowMs,
      deletedAt: null,
    });

    await enqueueOutboxItem(db, {
      userId,
      tableName: 'nutrition_entries',
      recordId: newId,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: {
        id: newId,
        user_id: userId,
        food_item_id: source.foodItemId,
        item_name: source.itemName,
        brand_snapshot: source.brandSnapshot,
        amount_value: source.amountValue,
        amount_unit: source.amountUnit,
        grams_equivalent: source.gramsEquivalent,
        kcal: source.kcal,
        protein_g: source.proteinG,
        carbs_g: source.carbsG,
        fat_g: source.fatG,
        source: source.source,
        verification_status: source.verificationStatus,
        logged_at: nextLoggedAt,
        logical_date: source.logicalDate,
        created_at: nowMs,
        updated_at: nowMs,
        deleted_at: null,
      },
    });
  });

  triggerBackgroundSync(userId);
  refreshNutritionWidgetInBackground(userId);

  return {
    id: newId,
    userId,
    foodItemId: source.foodItemId,
    itemName: source.itemName,
    brandSnapshot: source.brandSnapshot,
    amountValue: source.amountValue,
    amountUnit: source.amountUnit,
    gramsEquivalent: source.gramsEquivalent,
    kcal: source.kcal,
    proteinG: source.proteinG,
    carbsG: source.carbsG,
    fatG: source.fatG,
    source: source.source,
    verificationStatus: source.verificationStatus,
    loggedAt: nextLoggedAt,
    logicalDate: source.logicalDate,
    updatedAt: nowMs,
  };
}

export async function deleteNutritionEntry(
  userId: string,
  entryId: string,
  nowMs: number = Date.now(),
): Promise<void> {
  const rows = await db
    .select()
    .from(nutritionEntries)
    .where(
      and(
        eq(nutritionEntries.id, entryId),
        eq(nutritionEntries.userId, userId),
        isNull(nutritionEntries.deletedAt),
      ),
    )
    .limit(1);

  const existing = rows[0];
  if (!existing) {
    return;
  }

  const updatedAt = nextMonotonicUpdatedAt(existing.updatedAt, nowMs);

  await runInTransaction(async () => {
    await db
      .update(nutritionEntries)
      .set({ deletedAt: updatedAt, updatedAt })
      .where(
        and(
          eq(nutritionEntries.id, entryId),
          eq(nutritionEntries.userId, userId),
        ),
      );

    await enqueueOutboxItem(db, {
      userId,
      tableName: 'nutrition_entries',
      recordId: entryId,
      operation: 'upsert',
      structural: true,
      nowMs: updatedAt,
      row: nutritionEntryToRow(existing, {
        deleted_at: updatedAt,
        updated_at: updatedAt,
      }),
    });
  });

  triggerBackgroundSync(userId);
  refreshNutritionWidgetInBackground(userId);
}

export async function restoreNutritionEntry(
  userId: string,
  entryId: string,
  nowMs: number = Date.now(),
): Promise<void> {
  const rows = await db
    .select()
    .from(nutritionEntries)
    .where(
      and(
        eq(nutritionEntries.id, entryId),
        eq(nutritionEntries.userId, userId),
      ),
    )
    .limit(1);

  const existing = rows[0];
  if (!existing || existing.deletedAt === null) {
    return;
  }

  const updatedAt = nextMonotonicUpdatedAt(existing.updatedAt, nowMs);

  await runInTransaction(async () => {
    await db
      .update(nutritionEntries)
      .set({ deletedAt: null, updatedAt })
      .where(
        and(
          eq(nutritionEntries.id, entryId),
          eq(nutritionEntries.userId, userId),
        ),
      );

    await enqueueOutboxItem(db, {
      userId,
      tableName: 'nutrition_entries',
      recordId: entryId,
      operation: 'upsert',
      structural: true,
      nowMs: updatedAt,
      row: nutritionEntryToRow(existing, {
        deleted_at: null,
        updated_at: updatedAt,
      }),
    });
  });

  triggerBackgroundSync(userId);
  refreshNutritionWidgetInBackground(userId);
}
