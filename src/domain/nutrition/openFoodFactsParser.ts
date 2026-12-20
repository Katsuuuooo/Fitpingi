// ============================================================================
// Pure Open Food Facts v2 Barcode Parser (zero RN / Expo / fetch imports)
// ============================================================================

import type { FoodUnitBase } from './nutritionMath';

export type NutritionSource = 'seed' | 'open_food_facts' | 'manual' | 'ai';
export type VerificationStatus = 'verified' | 'unverified_estimate';

export const OFF_USER_AGENT = 'Fitpingi/1.0 (private-personal-app)';

const BARCODE_DIGITS_REGEX = /^\d{4,32}$/;

export interface ParsedOffProduct {
  barcode: string;
  name: string;
  brand: string | null;
  unitBase: FoodUnitBase;
  kcalPer100: number;
  proteinPer100: number;
  carbsPer100: number;
  fatPer100: number;
  servingName: string | null;
  servingSizeBaseUnits: number | null;
}

export interface PartialOffProduct {
  barcode: string;
  name: string;
  brand: string | null;
  unitBase: FoodUnitBase;
  kcalPer100: number | null;
  proteinPer100: number | null;
  carbsPer100: number | null;
  fatPer100: number | null;
  servingName: string | null;
  servingSizeBaseUnits: number | null;
}

export type OffMissingField = 'name' | 'kcal' | 'protein' | 'carbs' | 'fat';

export type OpenFoodFactsParseResult =
  | { kind: 'invalid_barcode' }
  | { kind: 'not_found'; barcode: string }
  | { kind: 'complete'; product: ParsedOffProduct }
  | {
      kind: 'incomplete';
      barcode: string;
      partial: PartialOffProduct;
      missingFields: OffMissingField[];
    };

/**
 * Strips whitespace/hyphens and validates numeric barcode while strictly
 * preserving leading zeros (e.g. `0049000042566`).
 */
export function normalizeBarcode(raw: string): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const cleaned = raw.trim().replace(/[\s-]+/g, '');
  if (!BARCODE_DIGITS_REGEX.test(cleaned)) {
    return null;
  }
  return cleaned;
}

/**
 * Protects user-verified manual catalog entries from being silently overwritten
 * by Open Food Facts imports.
 */
export function canOverwriteFoodItemWithOff(
  existing:
    | {
        source: NutritionSource;
        verificationStatus: VerificationStatus;
      }
    | null
    | undefined,
): boolean {
  if (!existing) {
    return true;
  }
  return !(
    existing.source === 'manual' && existing.verificationStatus === 'verified'
  );
}

function readNonNegativeNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  if (typeof value === 'string') {
    const cleaned = value.trim().replace(',', '.');
    if (!cleaned) {
      return null;
    }
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function detectUnitBase(product: Record<string, unknown>): FoodUnitBase {
  const per = readNonEmptyString(product.nutrition_data_per)?.toLowerCase();
  if (per === '100ml') {
    return '100ml';
  }
  if (per === '100g') {
    return '100g';
  }
  const quantity = readNonEmptyString(product.quantity)?.toLowerCase() ?? '';
  const servingSize =
    readNonEmptyString(product.serving_size)?.toLowerCase() ?? '';
  const probe = `${quantity} ${servingSize}`;
  if (/\b\d+(?:[.,]\d+)?\s*(?:ml|cl|l)\b/.test(probe)) {
    return '100ml';
  }
  return '100g';
}

function extractServing(product: Record<string, unknown>): {
  servingName: string | null;
  servingSizeBaseUnits: number | null;
} {
  const servingQty = readNonNegativeNumber(product.serving_quantity);
  const rawServingSize = readNonEmptyString(product.serving_size);
  if (servingQty !== null && servingQty > 0) {
    return {
      servingName: rawServingSize ? 'Portion' : 'Portion',
      servingSizeBaseUnits: round1(servingQty),
    };
  }
  if (rawServingSize) {
    const match = /(\d+(?:[.,]\d+)?)\s*(g|ml)/i.exec(rawServingSize);
    if (match) {
      const qty = readNonNegativeNumber(match[1]);
      if (qty !== null && qty > 0) {
        return {
          servingName: 'Portion',
          servingSizeBaseUnits: round1(qty),
        };
      }
    }
  }
  return { servingName: null, servingSizeBaseUnits: null };
}

function extractKcalPer100(nutriments: Record<string, unknown>): number | null {
  // 1. Direct kcal value.
  const kcalDirect = readNonNegativeNumber(nutriments['energy-kcal_100g']);
  if (kcalDirect !== null) {
    return Math.round(kcalDirect);
  }
  // 2. Explicit kJ field -> convert to kcal.
  const kjDirect = readNonNegativeNumber(nutriments['energy-kj_100g']);
  if (kjDirect !== null) {
    return Math.round(kjDirect / 4.184);
  }
  // 3. Generic energy_100g fallback based on `energy_unit`.
  const energyGeneric = readNonNegativeNumber(nutriments.energy_100g);
  if (energyGeneric !== null) {
    const unit = readNonEmptyString(nutriments.energy_unit)?.toLowerCase() ?? '';
    if (unit === 'kcal') {
      return Math.round(energyGeneric);
    }
    return Math.round(energyGeneric / 4.184);
  }
  return null;
}

/**
 * Parses an Open Food Facts v2 `/api/v2/product/{barcode}.json` response payload
 * with `kJ -> kcal` conversion and strict missing-macro detection.
 */
export function parseOpenFoodFactsProduct(
  rawBarcode: string,
  payload: unknown,
): OpenFoodFactsParseResult {
  const barcode = normalizeBarcode(rawBarcode);
  if (!barcode) {
    return { kind: 'invalid_barcode' };
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { kind: 'not_found', barcode };
  }

  const root = payload as Record<string, unknown>;
  const productRaw = root.product;
  if (
    root.status === 0 ||
    !productRaw ||
    typeof productRaw !== 'object' ||
    Array.isArray(productRaw)
  ) {
    return { kind: 'not_found', barcode };
  }

  const product = productRaw as Record<string, unknown>;
  const name =
    readNonEmptyString(product.product_name_de) ??
    readNonEmptyString(product.product_name) ??
    readNonEmptyString(product.generic_name_de) ??
    readNonEmptyString(product.generic_name) ??
    '';
  const brand = readNonEmptyString(product.brands);
  const unitBase = detectUnitBase(product);
  const { servingName, servingSizeBaseUnits } = extractServing(product);

  const nutriments =
    product.nutriments &&
    typeof product.nutriments === 'object' &&
    !Array.isArray(product.nutriments)
      ? (product.nutriments as Record<string, unknown>)
      : {};

  const kcalPer100 = extractKcalPer100(nutriments);
  const rawProtein = readNonNegativeNumber(nutriments.proteins_100g);
  const rawCarbs = readNonNegativeNumber(nutriments.carbohydrates_100g);
  const rawFat = readNonNegativeNumber(nutriments.fat_100g);

  const proteinPer100 = rawProtein !== null ? round1(rawProtein) : null;
  const carbsPer100 = rawCarbs !== null ? round1(rawCarbs) : null;
  const fatPer100 = rawFat !== null ? round1(rawFat) : null;

  const missingFields: OffMissingField[] = [];
  if (!name) missingFields.push('name');
  if (kcalPer100 === null) missingFields.push('kcal');
  if (proteinPer100 === null) missingFields.push('protein');
  if (carbsPer100 === null) missingFields.push('carbs');
  if (fatPer100 === null) missingFields.push('fat');

  if (missingFields.length > 0) {
    return {
      kind: 'incomplete',
      barcode,
      partial: {
        barcode,
        name,
        brand,
        unitBase,
        kcalPer100,
        proteinPer100,
        carbsPer100,
        fatPer100,
        servingName,
        servingSizeBaseUnits,
      },
      missingFields,
    };
  }

  return {
    kind: 'complete',
    product: {
      barcode,
      name,
      brand,
      unitBase,
      kcalPer100: kcalPer100 as number,
      proteinPer100: proteinPer100 as number,
      carbsPer100: carbsPer100 as number,
      fatPer100: fatPer100 as number,
      servingName,
      servingSizeBaseUnits,
    },
  };
}
