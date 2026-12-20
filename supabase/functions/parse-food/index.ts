import { createClient } from 'jsr:@supabase/supabase-js@2';
import { z } from 'npm:zod@3.24.2';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const MAX_INPUT_CHARS = 500;
const DAILY_LIMIT = 30;
const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_INTERACTIONS_URL =
  'https://generativelanguage.googleapis.com/v1beta/interactions';

const RequestBodySchema = z.object({
  text: z.string().trim().min(1).max(MAX_INPUT_CHARS),
});

const ParsedItemSchema = z.object({
  itemName: z.string().trim().min(1).max(160),
  amountValue: z.number().finite().positive().max(10000),
  amountUnit: z.enum(['g', 'ml', 'serving']),
  gramsEquivalent: z.number().finite().nonnegative().max(10000).nullable().optional(),
  kcal: z.number().finite().nonnegative().max(15000),
  proteinG: z.number().finite().nonnegative().max(1000),
  carbsG: z.number().finite().nonnegative().max(2000),
  fatG: z.number().finite().nonnegative().max(1000),
  assumptionNote: z.string().trim().max(200).optional(),
});

const ParsedResponseSchema = z.object({
  items: z.array(ParsedItemSchema).min(1).max(20),
});

const RESPONSE_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      minItems: 1,
      maxItems: 20,
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'itemName',
          'amountValue',
          'amountUnit',
          'gramsEquivalent',
          'kcal',
          'proteinG',
          'carbsG',
          'fatG',
        ],
        properties: {
          itemName: { type: 'string' },
          amountValue: { type: 'number' },
          amountUnit: { type: 'string', enum: ['g', 'ml', 'serving'] },
          gramsEquivalent: { type: ['number', 'null'] },
          kcal: { type: 'number' },
          proteinG: { type: 'number' },
          carbsG: { type: 'number' },
          fatG: { type: 'number' },
          assumptionNote: { type: 'string' },
        },
      },
    },
  },
};

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function extractModelOutputText(interaction: unknown): string | null {
  if (!interaction || typeof interaction !== 'object' || Array.isArray(interaction)) {
    return null;
  }
  const steps = (interaction as Record<string, unknown>).steps;
  if (!Array.isArray(steps)) {
    return null;
  }

  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i];
    if (!step || typeof step !== 'object' || Array.isArray(step)) {
      continue;
    }
    const s = step as Record<string, unknown>;
    if (s.type !== 'model_output') {
      continue;
    }
    if (typeof s.text === 'string' && s.text.trim().length > 0) {
      return s.text;
    }
    if (Array.isArray(s.content)) {
      const joined = s.content
        .map((part) => {
          if (typeof part === 'string') return part;
          if (part && typeof part === 'object' && 'text' in part) {
            const t = (part as { text?: unknown }).text;
            return typeof t === 'string' ? t : '';
          }
          return '';
        })
        .join('')
        .trim();
      if (joined.length > 0) {
        return joined;
      }
    }
  }
  return null;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Methode nicht erlaubt.' }, 405);
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Nicht angemeldet.' }, 401);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !supabaseAnonKey) {
    return jsonResponse({ error: 'Serverkonfiguration unvollständig.' }, 500);
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) {
    return jsonResponse({ error: 'Ungültige oder abgelaufene Sitzung.' }, 401);
  }

  let parsedBody: z.infer<typeof RequestBodySchema>;
  try {
    const rawJson: unknown = await req.json();
    parsedBody = RequestBodySchema.parse(rawJson);
  } catch {
    return jsonResponse(
      { error: `Bitte gib eine Beschreibung zwischen 1 und ${MAX_INPUT_CHARS} Zeichen ein.` },
      400,
    );
  }

  const { data: quotaRows, error: quotaError } = await supabase.rpc(
    'consume_ai_daily_quota',
    { p_daily_limit: DAILY_LIMIT },
  );
  if (quotaError) {
    return jsonResponse({ error: 'Tageslimit konnte nicht geprüft werden.' }, 500);
  }
  const quota = Array.isArray(quotaRows) ? quotaRows[0] : quotaRows;
  if (!quota || quota.allowed !== true) {
    return jsonResponse(
      { error: `Tageslimit erreicht (${DAILY_LIMIT} KI-Schätzungen pro Tag).` },
      429,
    );
  }

  const geminiApiKey = Deno.env.get('GEMINI_API_KEY');
  if (!geminiApiKey) {
    return jsonResponse(
      { error: 'KI-Schätzung ist auf dem Server noch nicht konfiguriert.' },
      503,
    );
  }

  // Note: NEVER log parsedBody.text or raw user prompts.
  const prompt = [
    'Zerlege die folgende deutsche Mahlzeitenbeschreibung in 1 bis 20 einzelne Lebensmittel-Posten.',
    'Schätze realistische Mengen und Nährwerte (kcal, proteinG, carbsG, fatG) für jeden Posten.',
    'Nutze als amountUnit ausschließlich "g", "ml" oder "serving" und gib gramsEquivalent an.',
    'Markiere Annahmen kurz auf Deutsch in assumptionNote.',
    '',
    `Beschreibung: ${parsedBody.text}`,
  ].join('\n');

  let geminiRes: Response;
  try {
    geminiRes = await fetch(GEMINI_INTERACTIONS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': geminiApiKey,
      },
      body: JSON.stringify({
        model: GEMINI_MODEL,
        store: false,
        input: prompt,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: RESPONSE_JSON_SCHEMA,
        },
      }),
    });
  } catch {
    return jsonResponse({ error: 'KI-Dienst aktuell nicht erreichbar.' }, 502);
  }

  if (!geminiRes.ok) {
    return jsonResponse({ error: 'KI-Schätzung fehlgeschlagen.' }, 502);
  }

  let interactionPayload: unknown;
  try {
    interactionPayload = await geminiRes.json();
  } catch {
    return jsonResponse({ error: 'Ungültige Antwort vom KI-Dienst.' }, 502);
  }

  const outputText = extractModelOutputText(interactionPayload);
  if (!outputText) {
    return jsonResponse({ error: 'KI-Dienst hat keine strukturierte Ausgabe geliefert.' }, 502);
  }

  let validated: z.infer<typeof ParsedResponseSchema>;
  try {
    const parsedJson: unknown = JSON.parse(outputText);
    validated = ParsedResponseSchema.parse(parsedJson);
  } catch {
    return jsonResponse({ error: 'KI-Ausgabe konnte nicht validiert werden.' }, 502);
  }

  return jsonResponse({ items: validated.items }, 200);
});
