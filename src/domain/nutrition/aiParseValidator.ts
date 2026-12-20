// ============================================================================
// Pure AI Food Parsing Validator (zero RN / Expo / Supabase imports)
// ============================================================================

import type { FoodUnitBase, NutritionAmountUnit } from './nutritionMath';

export interface ParsedAiFoodItem {
  itemName: string;
  amountValue: number;
  amountUnit: NutritionAmountUnit;
  gramsEquivalent: number | null;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  assumptionNote?: string;
}

export interface DerivedFoodCatalogEntry {
  name: string;
  unitBase: FoodUnitBase;
  kcalPer100: number;
  proteinPer100: number;
  carbsPer100: number;
  fatPer100: number;
  servingName: string | null;
  servingSizeBaseUnits: number | null;
}

const VALID_AMOUNT_UNITS = new Set<NutritionAmountUnit>(['g', 'ml', 'serving']);

function isFiniteNonNeg(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function round1(value: number): number {
  return Math.round(Math.max(0, value) * 10) / 10;
}

/**
 * Validates the structured `{ items: [...] }` response returned by the
 * `parse-food` Supabase Edge Function before showing the confirmation sheet.
 */
export function validateAiParseResponse(payload: unknown): ParsedAiFoodItem[] {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Ungültige Antwort der KI-Schätzung erhalten.');
  }

  const rawItems = (payload as Record<string, unknown>).items;
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new Error('Es konnten keine Lebensmittel aus deiner Eingabe erkannt werden.');
  }
  if (rawItems.length > 20) {
    throw new Error('Zu viele erkannte Posten in einer einzelnen Anfrage (max. 20).');
  }

  const validated: ParsedAiFoodItem[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('Fehlerhafter Posten in der KI-Antwort.');
    }
    const obj = raw as Record<string, unknown>;
    const itemName =
      typeof obj.itemName === 'string' ? obj.itemName.trim() : '';
    const amountValue = obj.amountValue;
    const amountUnit = obj.amountUnit as NutritionAmountUnit;
    const gramsEquivalent =
      obj.gramsEquivalent === null || obj.gramsEquivalent === undefined
        ? null
        : isFiniteNonNeg(obj.gramsEquivalent)
          ? round1(obj.gramsEquivalent)
          : null;

    if (!itemName) {
      throw new Error('Ein erkannter Posten hat keinen Namen.');
    }
    if (
      typeof amountValue !== 'number' ||
      !Number.isFinite(amountValue) ||
      amountValue <= 0
    ) {
      throw new Error(`Ungültige Menge für „${itemName}“.`);
    }
    if (!VALID_AMOUNT_UNITS.has(amountUnit)) {
      throw new Error(`Ungültige Einheit für „${itemName}“.`);
    }
    if (
      !isFiniteNonNeg(obj.kcal) ||
      !isFiniteNonNeg(obj.proteinG) ||
      !isFiniteNonNeg(obj.carbsG) ||
      !isFiniteNonNeg(obj.fatG)
    ) {
      throw new Error(`Ungültige Nährwerte für „${itemName}“.`);
    }

    const note =
      typeof obj.assumptionNote === 'string' && obj.assumptionNote.trim().length > 0
        ? obj.assumptionNote.trim()
        : undefined;

    validated.push({
      itemName,
      amountValue: round1(amountValue),
      amountUnit,
      gramsEquivalent,
      kcal: Math.round(obj.kcal),
      proteinG: round1(obj.proteinG),
      carbsG: round1(obj.carbsG),
      fatG: round1(obj.fatG),
      ...(note ? { assumptionNote: note } : {}),
    });
  }

  return validated;
}

/**
 * Normalizes an AI-estimated item to per-100g/ml values when the user opts into
 * *"Auch in meinen Lebensmitteln speichern"*.
 */
export function derivePer100FromAiItem(
  item: ParsedAiFoodItem,
): DerivedFoodCatalogEntry {
  const unitBase: FoodUnitBase = item.amountUnit === 'ml' ? '100ml' : '100g';
  const baseQty =
    item.gramsEquivalent !== null && item.gramsEquivalent > 0
      ? item.gramsEquivalent
      : item.amountUnit === 'serving'
        ? 100 * item.amountValue
        : item.amountValue;
  const factor = 100 / Math.max(1, baseQty);

  const servingSizeBaseUnits =
    item.amountUnit === 'serving' && item.gramsEquivalent && item.gramsEquivalent > 0
      ? round1(item.gramsEquivalent / Math.max(1, item.amountValue))
      : null;

  return {
    name: item.itemName.trim(),
    unitBase,
    kcalPer100: Math.round(Math.max(0, item.kcal * factor)),
    proteinPer100: round1(item.proteinG * factor),
    carbsPer100: round1(item.carbsG * factor),
    fatPer100: round1(item.fatG * factor),
    servingName: servingSizeBaseUnits !== null ? 'Portion' : null,
    servingSizeBaseUnits,
  };
}
