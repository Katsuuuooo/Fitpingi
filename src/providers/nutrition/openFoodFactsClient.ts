import {
  normalizeBarcode,
  OFF_USER_AGENT,
  parseOpenFoodFactsProduct,
  type OpenFoodFactsParseResult,
} from '../../domain/nutrition/openFoodFactsParser';

const OFF_TIMEOUT_MS = 10_000;
const OFF_FIELDS =
  'product_name,product_name_de,generic_name,generic_name_de,brands,quantity,serving_size,serving_quantity,nutrition_data_per,nutriments';

/**
 * Queries Open Food Facts v2 strictly for barcode lookups with mandatory
 * `User-Agent` header. Never used for text search.
 */
export async function lookupOpenFoodFactsBarcode(
  rawBarcode: string,
): Promise<OpenFoodFactsParseResult> {
  const normalized = normalizeBarcode(rawBarcode);
  if (!normalized) {
    return { kind: 'invalid_barcode' };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), OFF_TIMEOUT_MS);

  try {
    const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(normalized)}.json?fields=${OFF_FIELDS}`;
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': OFF_USER_AGENT,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (response.status === 404) {
      return { kind: 'not_found', barcode: normalized };
    }
    if (!response.ok) {
      throw new Error(`Open Food Facts antwortete mit HTTP ${response.status}.`);
    }

    const payload: unknown = await response.json();
    return parseOpenFoodFactsProduct(normalized, payload);
  } catch (error: unknown) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('Zeitüberschreitung bei Open Food Facts. Bitte manuell erfassen.');
    }
    if (error instanceof Error && error.message.startsWith('Open Food Facts')) {
      throw error;
    }
    throw new Error('Keine Verbindung zu Open Food Facts. Bitte manuell erfassen.');
  } finally {
    clearTimeout(timeout);
  }
}
