import { describe, expect, it } from 'vitest';

import {
  canOverwriteFoodItemWithOff,
  normalizeBarcode,
  parseOpenFoodFactsProduct,
} from '../../src/domain/nutrition/openFoodFactsParser';

describe('openFoodFactsParser', () => {
  it('normalizes barcodes while strictly preserving leading zeros', () => {
    expect(normalizeBarcode('0049000042566')).toBe('0049000042566');
    expect(normalizeBarcode(' 0049-0000 42566 ')).toBe('0049000042566');
    expect(normalizeBarcode('4001724819202')).toBe('4001724819202');
    expect(normalizeBarcode('123')).toBeNull();
    expect(normalizeBarcode('abc4001724')).toBeNull();
  });

  it('parses direct energy-kcal_100g with serving size', () => {
    const res = parseOpenFoodFactsProduct('0049000042566', {
      status: 1,
      product: {
        product_name_de: 'Skyr Natur',
        brands: 'Testmarke',
        nutrition_data_per: '100g',
        serving_quantity: 150,
        serving_size: '150 g',
        nutriments: {
          'energy-kcal_100g': 64,
          proteins_100g: 11,
          carbohydrates_100g: 4,
          fat_100g: 0.2,
        },
      },
    });

    expect(res.kind).toBe('complete');
    if (res.kind === 'complete') {
      expect(res.product.barcode).toBe('0049000042566');
      expect(res.product.name).toBe('Skyr Natur');
      expect(res.product.kcalPer100).toBe(64);
      expect(res.product.proteinPer100).toBe(11);
      expect(res.product.carbsPer100).toBe(4);
      expect(res.product.fatPer100).toBe(0.2);
      expect(res.product.unitBase).toBe('100g');
      expect(res.product.servingSizeBaseUnits).toBe(150);
    }
  });

  it('converts energy-kj_100g to kcal when kcal is missing', () => {
    const res = parseOpenFoodFactsProduct('4008400404127', {
      status: 1,
      product: {
        product_name: 'Haferdrink',
        quantity: '1 l',
        nutriments: {
          'energy-kj_100g': 192.5,
          proteins_100g: 0.8,
          carbohydrates_100g: 6.9,
          fat_100g: 1.5,
        },
      },
    });

    expect(res.kind).toBe('complete');
    if (res.kind === 'complete') {
      expect(res.product.unitBase).toBe('100ml');
      expect(res.product.kcalPer100).toBe(Math.round(192.5 / 4.184));
    }
  });

  it('falls back to energy_100g respecting energy_unit (kJ vs kcal)', () => {
    const kjRes = parseOpenFoodFactsProduct('4000000000011', {
      status: 1,
      product: {
        product_name: 'Keks kJ',
        nutriments: {
          energy_100g: 2092,
          energy_unit: 'kJ',
          proteins_100g: 6,
          carbohydrates_100g: 65,
          fat_100g: 24,
        },
      },
    });
    expect(kjRes.kind).toBe('complete');
    if (kjRes.kind === 'complete') {
      expect(kjRes.product.kcalPer100).toBe(Math.round(2092 / 4.184));
    }

    const kcalRes = parseOpenFoodFactsProduct('4000000000028', {
      status: 1,
      product: {
        product_name: 'Keks kcal',
        nutriments: {
          energy_100g: 495,
          energy_unit: 'kcal',
          proteins_100g: 6,
          carbohydrates_100g: 65,
          fat_100g: 24,
        },
      },
    });
    expect(kcalRes.kind).toBe('complete');
    if (kcalRes.kind === 'complete') {
      expect(kcalRes.product.kcalPer100).toBe(495);
    }
  });

  it('returns incomplete with missingFields when mandatory macros are absent', () => {
    const res = parseOpenFoodFactsProduct('4000000000035', {
      status: 1,
      product: {
        product_name: 'Riegel ohne Fettangabe',
        nutriments: {
          'energy-kcal_100g': 380,
          proteins_100g: 30,
          carbohydrates_100g: '35,5',
        },
      },
    });

    expect(res.kind).toBe('incomplete');
    if (res.kind === 'incomplete') {
      expect(res.missingFields).toEqual(['fat']);
      expect(res.partial.carbsPer100).toBe(35.5);
      expect(res.partial.fatPer100).toBeNull();
    }
  });

  it('returns not_found for status 0 and invalid_barcode for bad input', () => {
    expect(parseOpenFoodFactsProduct('4000000000042', { status: 0 })).toEqual({
      kind: 'not_found',
      barcode: '4000000000042',
    });
    expect(parseOpenFoodFactsProduct('bad!', { status: 1 })).toEqual({
      kind: 'invalid_barcode',
    });
  });

  it('protects manual + verified entries from OFF overwrites', () => {
    expect(
      canOverwriteFoodItemWithOff({
        source: 'manual',
        verificationStatus: 'verified',
      }),
    ).toBe(false);
    expect(
      canOverwriteFoodItemWithOff({
        source: 'open_food_facts',
        verificationStatus: 'verified',
      }),
    ).toBe(true);
    expect(
      canOverwriteFoodItemWithOff({
        source: 'manual',
        verificationStatus: 'unverified_estimate',
      }),
    ).toBe(true);
    expect(canOverwriteFoodItemWithOff(null)).toBe(true);
  });
});
