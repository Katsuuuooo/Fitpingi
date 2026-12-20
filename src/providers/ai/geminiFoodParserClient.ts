import {
  validateAiParseResponse,
  type ParsedAiFoodItem,
} from '../../domain/nutrition/aiParseValidator';
import { getAiConsent } from '../../storage/mmkv';
import { getSupabaseClientOrNull } from '../../sync/supabaseClient';

const MAX_AI_INPUT_LENGTH = 500;

/**
 * Calls the authenticated `parse-food` Supabase Edge Function (`gemini-3.5-flash-lite`,
 * `store: false`). Requires explicit prior user consent in `fitpingi.user-state`.
 * Never stores or logs the raw prompt text.
 */
export async function parseFoodFreeText(
  rawText: string,
): Promise<ParsedAiFoodItem[]> {
  if (!getAiConsent().granted) {
    throw new Error('Bitte stimme zuerst der KI-Verarbeitung zu.');
  }

  const trimmed = rawText.trim();
  if (trimmed.length === 0) {
    throw new Error('Bitte gib eine Beschreibung deiner Mahlzeit ein.');
  }
  if (trimmed.length > MAX_AI_INPUT_LENGTH) {
    throw new Error(`Die Beschreibung darf maximal ${MAX_AI_INPUT_LENGTH} Zeichen lang sein.`);
  }

  const supabase = getSupabaseClientOrNull();
  if (!supabase) {
    throw new Error('Supabase ist nicht konfiguriert. KI-Schätzung nicht verfügbar.');
  }

  const { data, error } = await supabase.functions.invoke('parse-food', {
    body: { text: trimmed },
  });

  if (error) {
    const status =
      typeof error === 'object' && error !== null && 'context' in error
        ? Number(
            (error as { context?: { status?: number } }).context?.status ?? NaN,
          )
        : NaN;
    if (status === 401) {
      throw new Error('Bitte melde dich erneut an, um die KI-Schätzung zu nutzen.');
    }
    if (status === 429) {
      throw new Error('Tageslimit für KI-Schätzungen erreicht. Bitte manuell erfassen.');
    }
    if (status === 503) {
      throw new Error('KI-Schätzung ist auf dem Server noch nicht eingerichtet.');
    }
    throw new Error('KI-Schätzung aktuell nicht erreichbar. Bitte prüfe deine Verbindung.');
  }

  return validateAiParseResponse(data);
}
