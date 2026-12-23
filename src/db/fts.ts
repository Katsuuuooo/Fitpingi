import { sql } from 'drizzle-orm';

export interface ExerciseFtsHit {
  exerciseKey: string;
  source: 'catalog' | 'custom';
  userId: string;
  nameDe: string;
  nameEn: string;
  aliases: string;
  equipment: string;
  musclesText: string;
  rank: number;
}

export interface FoodItemFtsHit {
  foodItemId: string;
  userId: string;
  name: string;
  brand: string;
  rank: number;
}

/**
 * Minimal Drizzle/SQLite reader interface so search helpers remain usable
 * without forcing top-level native `expo-sqlite` imports in pure Node tests.
 */
export interface FtsQueryClient {
  all<T = Record<string, unknown>>(query: ReturnType<typeof sql>): T[];
}

function escapeFtsPhrase(token: string): string {
  return token.replaceAll('"', '""');
}

function foldEszett(token: string): string {
  return token.replaceAll('ß', 'ss').replaceAll('ẞ', 'ss');
}

/**
 * Builds a safe FTS5 `MATCH` expression from arbitrary user input:
 * - strips NUL bytes (`\0`) so pasted clipboard text never triggers `unterminated string`
 * - splits on whitespace and discards empty tokens (returns `null` if blank)
 * - escapes `"` -> `""` inside every token and quotes as prefix `"tok"*`
 *   (prevents FTS5 syntax errors on `12"`, `T-Bar`, `0,33l`, `90°`, `NOT/AND/OR`)
 * - expands tokens containing `ß`/`ẞ` to `("tok"* OR "folded_tok"*)` so mixed
 *   or Swiss DB spellings (e.g. `Weissbrot`, `Sueßkartoffel`) also match
 * - joins token clauses with explicit `AND` because FTS5 rejects implicit
 *   adjacency next to parenthesized `OR` groups.
 */
export function buildFtsMatchQuery(rawQuery: string): string | null {
  if (typeof rawQuery !== 'string') {
    return null;
  }
  const sanitized = rawQuery.replaceAll('\0', '');
  const tokens = sanitized.trim().split(/\s+/).filter((tok) => tok.length > 0);
  if (tokens.length === 0) {
    return null;
  }

  const clauses = tokens.map((token) => {
    const escaped = escapeFtsPhrase(token);
    if (token.includes('ß') || token.includes('ẞ')) {
      const folded = escapeFtsPhrase(foldEszett(token));
      return `("${escaped}"* OR "${folded}"*)`;
    }
    return `"${escaped}"*`;
  });

  return clauses.join(' AND ');
}

function clampLimit(limit: number | undefined, fallback: number): number {
  if (typeof limit !== 'number' || !Number.isFinite(limit)) {
    return fallback;
  }
  return Math.max(1, Math.min(500, Math.floor(limit)));
}

/**
 * Searches `exercises_fts` scoped to bundled catalog entries (`user_id = ''`)
 * plus the specified user's `custom_exercises`.
 */
export function searchExercisesFts(
  db: FtsQueryClient,
  userId: string,
  rawQuery: string,
  limit = 50,
): ExerciseFtsHit[] {
  const matchQuery = buildFtsMatchQuery(rawQuery);
  if (!matchQuery) {
    return [];
  }
  const safeLimit = clampLimit(limit, 50);

  return db.all<ExerciseFtsHit>(sql`
    SELECT
      exercise_key AS exerciseKey,
      source AS source,
      user_id AS userId,
      name_de AS nameDe,
      name_en AS nameEn,
      aliases AS aliases,
      equipment AS equipment,
      muscles_text AS musclesText,
      bm25(exercises_fts) AS rank
    FROM exercises_fts
    WHERE exercises_fts MATCH ${matchQuery}
      AND (source = 'catalog' OR (source = 'custom' AND user_id = ${userId}))
    ORDER BY rank ASC, name_de ASC
    LIMIT ${safeLimit}
  `);
}

/**
 * Searches `food_items_fts` strictly scoped to the specified `user_id`.
 */
export function searchFoodItemsFts(
  db: FtsQueryClient,
  userId: string,
  rawQuery: string,
  limit = 50,
): FoodItemFtsHit[] {
  const matchQuery = buildFtsMatchQuery(rawQuery);
  if (!matchQuery) {
    return [];
  }
  const safeLimit = clampLimit(limit, 50);

  return db.all<FoodItemFtsHit>(sql`
    SELECT
      food_item_id AS foodItemId,
      user_id AS userId,
      name AS name,
      brand AS brand,
      bm25(food_items_fts) AS rank
    FROM food_items_fts
    WHERE food_items_fts MATCH ${matchQuery}
      AND user_id = ${userId}
    ORDER BY rank ASC, name ASC
    LIMIT ${safeLimit}
  `);
}
