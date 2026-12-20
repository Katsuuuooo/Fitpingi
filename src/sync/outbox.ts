import { isMuscleGroup15 } from '../domain/muscles';

// ============================================================================
// Pure Sync Topology Constants & Tuning Defaults (zero RN/Expo imports)
// ============================================================================

export const DEBOUNCE_MS_WORKOUT_SETS = 2500;
export const BACKOFF_BASE_MS = 2000;
export const BACKOFF_CAP_MS = 300_000;
export const MAX_SYNC_ATTEMPTS = 10;
export const PULL_PAGE_SIZE = 500;

/**
 * Acyclic 6-rank FK-DAG covering strictly the 14 synchronized Phase-1 user tables.
 */
export const SYNC_TABLE_RANKS = {
  // Rank 0
  profiles: 0,
  // Rank 1
  custom_exercises: 1,
  workout_templates: 1,
  training_plans: 1,
  food_items: 1,
  // Rank 2
  template_exercises: 2,
  plan_revisions: 2,
  nutrition_entries: 2,
  // Rank 3
  template_sets: 3,
  plan_revision_slots: 3,
  plan_overrides: 3,
  workout_sessions: 3,
  // Rank 4
  session_exercises: 4,
  // Rank 5
  workout_sets: 5,
} as const;

export type SyncTableName = keyof typeof SYNC_TABLE_RANKS;

export const SYNC_TABLES_RANK_ASC: readonly SyncTableName[] = [
  'profiles',
  'custom_exercises',
  'workout_templates',
  'training_plans',
  'food_items',
  'template_exercises',
  'plan_revisions',
  'nutrition_entries',
  'template_sets',
  'plan_revision_slots',
  'plan_overrides',
  'workout_sessions',
  'session_exercises',
  'workout_sets',
];

/**
 * Strict Rank 5 -> 0 deletion order matching child -> parent FK dependencies
 * (used by `logout()` and `deleteAccount()`).
 */
export const SYNC_TABLES_RANK_DESC: readonly SyncTableName[] = [
  'workout_sets',
  'session_exercises',
  'workout_sessions',
  'plan_overrides',
  'plan_revision_slots',
  'plan_revisions',
  'training_plans',
  'template_sets',
  'template_exercises',
  'workout_templates',
  'custom_exercises',
  'nutrition_entries',
  'food_items',
  'profiles',
];

/**
 * Exact 13-table child -> parent wipe order matching `public.reset_user_tracking_data()`.
 * Deliberately preserves `profiles`.
 */
export const TRACKING_TABLES_RANK_DESC: readonly SyncTableName[] = [
  'workout_sets',
  'session_exercises',
  'workout_sessions',
  'plan_overrides',
  'plan_revision_slots',
  'plan_revisions',
  'training_plans',
  'template_sets',
  'template_exercises',
  'workout_templates',
  'custom_exercises',
  'nutrition_entries',
  'food_items',
];

export function isSyncTableName(value: unknown): value is SyncTableName {
  return (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(SYNC_TABLE_RANKS, value)
  );
}

// ============================================================================
// Pure Column Metadata (snake_case SQLite <-> Postgres mapping)
// ============================================================================

const TIMESTAMP_COLUMNS: Readonly<Record<SyncTableName, readonly string[]>> = {
  profiles: ['onboarding_completed_at', 'created_at', 'updated_at', 'deleted_at'],
  custom_exercises: ['created_at', 'updated_at', 'deleted_at'],
  workout_templates: ['created_at', 'updated_at', 'deleted_at'],
  training_plans: ['created_at', 'updated_at', 'deleted_at'],
  food_items: ['last_used_at', 'created_at', 'updated_at', 'deleted_at'],
  template_exercises: ['created_at', 'updated_at', 'deleted_at'],
  plan_revisions: ['created_at', 'updated_at', 'deleted_at'],
  nutrition_entries: ['logged_at', 'created_at', 'updated_at', 'deleted_at'],
  template_sets: ['created_at', 'updated_at', 'deleted_at'],
  plan_revision_slots: ['created_at', 'updated_at', 'deleted_at'],
  plan_overrides: ['reverted_at', 'created_at', 'updated_at', 'deleted_at'],
  // Note: `timer_ends_at_ms` is intentionally NOT here — it stays integer bigint in Postgres.
  workout_sessions: ['started_at', 'completed_at', 'created_at', 'updated_at', 'deleted_at'],
  session_exercises: ['created_at', 'updated_at', 'deleted_at'],
  workout_sets: ['completed_at', 'created_at', 'updated_at', 'deleted_at'],
};

const BOOLEAN_COLUMNS: Readonly<Record<SyncTableName, readonly string[]>> = {
  profiles: [
    'is_calorie_manual_override',
    'is_protein_fixed',
    'is_carbs_fixed',
    'is_fat_fixed',
  ],
  custom_exercises: [],
  workout_templates: ['is_archived'],
  training_plans: ['is_active'],
  food_items: [],
  template_exercises: [],
  plan_revisions: [],
  nutrition_entries: [],
  template_sets: [],
  plan_revision_slots: [],
  plan_overrides: [],
  workout_sessions: [],
  session_exercises: [],
  workout_sets: ['is_completed'],
};

export const TABLE_SQLITE_COLUMNS: Readonly<Record<SyncTableName, readonly string[]>> = {
  profiles: [
    'id',
    'user_id',
    'display_name',
    'height_cm',
    'weight_kg',
    'birth_date',
    'birth_date_precision',
    'mifflin_variant',
    'activity_level',
    'activity_factor',
    'goal_type',
    'goal_offset_kcal',
    'calorie_target_kcal',
    'is_calorie_manual_override',
    'protein_g',
    'carbs_g',
    'fat_g',
    'is_protein_fixed',
    'is_carbs_fixed',
    'is_fat_fixed',
    'default_warmup_rest_sec',
    'default_working_rest_sec',
    'default_dropset_rest_sec',
    'default_failure_rest_sec',
    'onboarding_completed_at',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
  custom_exercises: [
    'id',
    'user_id',
    'name',
    'aliases',
    'equipment',
    'primary_muscles_json',
    'secondary_muscles_json',
    'default_load_mode',
    'default_side_mode',
    'default_coupling_mode',
    'notes',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
  workout_templates: [
    'id',
    'user_id',
    'name',
    'description',
    'is_archived',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
  training_plans: [
    'id',
    'user_id',
    'name',
    'is_active',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
  food_items: [
    'id',
    'user_id',
    'seed_key',
    'barcode',
    'name',
    'brand',
    'kcal_per_100',
    'protein_per_100',
    'carbs_per_100',
    'fat_per_100',
    'unit_base',
    'serving_name',
    'serving_size_base_units',
    'source',
    'verification_status',
    'last_used_at',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
  template_exercises: [
    'id',
    'user_id',
    'template_id',
    'exercise_source',
    'catalog_exercise_id',
    'custom_exercise_id',
    'sort_order',
    'default_load_mode',
    'default_side_mode',
    'default_coupling_mode',
    'rest_seconds',
    'side_switch_rest_seconds',
    'notes',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
  plan_revisions: [
    'id',
    'user_id',
    'training_plan_id',
    'revision_number',
    'effective_from_date',
    'cycle_start_date',
    'planned_time_local',
    'cycle_length_days',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
  nutrition_entries: [
    'id',
    'user_id',
    'food_item_id',
    'item_name',
    'brand_snapshot',
    'amount_value',
    'amount_unit',
    'grams_equivalent',
    'kcal',
    'protein_g',
    'carbs_g',
    'fat_g',
    'source',
    'verification_status',
    'logged_at',
    'logical_date',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
  template_sets: [
    'id',
    'user_id',
    'template_exercise_id',
    'set_number',
    'side',
    'set_type',
    'target_weight_kg',
    'target_reps',
    'rest_seconds_override',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
  plan_revision_slots: [
    'id',
    'user_id',
    'plan_revision_id',
    'slot_index',
    'slot_type',
    'template_id',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
  plan_overrides: [
    'id',
    'user_id',
    'training_plan_id',
    'revision_id',
    'logical_date',
    'override_type',
    'origin_date',
    'shift_days',
    'swapped_with_date',
    'target_slot_index',
    'target_template_id',
    'shift_batch_id',
    'reverted_at',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
  workout_sessions: [
    'id',
    'user_id',
    'template_id',
    'plan_revision_id',
    'plan_slot_index',
    'title',
    'status',
    'started_at',
    'logical_date',
    'completed_at',
    'timer_ends_at_ms',
    'timer_total_seconds',
    'timer_active_set_id',
    'timer_kind',
    'notes',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
  session_exercises: [
    'id',
    'user_id',
    'session_id',
    'exercise_source',
    'catalog_exercise_id',
    'custom_exercise_id',
    'exercise_name_snapshot',
    'sort_order',
    'load_mode',
    'side_mode',
    'coupling_mode',
    'rest_seconds',
    'side_switch_rest_seconds',
    'notes',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
  workout_sets: [
    'id',
    'user_id',
    'session_exercise_id',
    'set_number',
    'side',
    'set_type',
    'weight_kg',
    'reps',
    'rest_seconds_override',
    'is_completed',
    'completed_at',
    'created_at',
    'updated_at',
    'deleted_at',
  ],
};

// ============================================================================
// Pure Outbox Helpers
// ============================================================================

export interface AvailableAtOptions {
  /** Structural mutations (e.g. mode switches, check-offs, deletes) flush immediately. */
  structural?: boolean;
  /** Soft-delete tombstones flush immediately to prevent partial-unique collisions. */
  isTombstone?: boolean;
}

export function computeAvailableAtMs(
  tableName: SyncTableName,
  nowMs: number,
  options?: AvailableAtOptions,
): number {
  if (
    tableName === 'workout_sets' &&
    !options?.structural &&
    !options?.isTombstone
  ) {
    return nowMs + DEBOUNCE_MS_WORKOUT_SETS;
  }
  return nowMs;
}

export interface SortableSyncRow {
  table_name?: string;
  priority_rank?: number;
  deleted_at?: number | string | null;
  status?: string | null;
  is_active?: boolean | number | null;
  available_at_ms?: number;
  created_at?: number;
  payload_json?: string;
}

function resolveSortFields(
  row: SortableSyncRow,
  explicitTableName?: SyncTableName,
): {
  tableName: string | undefined;
  deletedAt: unknown;
  status: unknown;
  isActive: unknown;
} {
  let payload: Record<string, unknown> | null = null;
  if (typeof row.payload_json === 'string') {
    try {
      const parsed: unknown = JSON.parse(row.payload_json);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        payload = parsed as Record<string, unknown>;
      }
    } catch {
      payload = null;
    }
  }

  return {
    tableName: explicitTableName ?? row.table_name,
    deletedAt:
      payload !== null && 'deleted_at' in payload
        ? payload.deleted_at
        : row.deleted_at,
    status: payload !== null && 'status' in payload ? payload.status : row.status,
    isActive:
      payload !== null && 'is_active' in payload
        ? payload.is_active
        : row.is_active,
  };
}

function resolvePriorityRank(
  row: SortableSyncRow,
  explicitTableName?: SyncTableName,
): number {
  if (typeof row.priority_rank === 'number' && Number.isFinite(row.priority_rank)) {
    return row.priority_rank;
  }
  const tableName = explicitTableName ?? row.table_name;
  if (tableName && isSyncTableName(tableName)) {
    return SYNC_TABLE_RANKS[tableName];
  }
  return 0;
}

function getTombstoneSortTier(
  row: SortableSyncRow,
  explicitTableName?: SyncTableName,
): number {
  const { tableName, deletedAt, status, isActive } = resolveSortFields(
    row,
    explicitTableName,
  );

  // Tier 0: soft-delete tombstones always flush first.
  if (deletedAt !== null && deletedAt !== undefined) {
    return 0;
  }

  // Tier 1: deactivated rows that release partial UNIQUE slots.
  if (tableName === 'workout_sessions') {
    if (typeof status === 'string' && status !== 'in_progress') {
      return 1;
    }
  } else if (tableName === 'training_plans') {
    if (isActive === false || isActive === 0) {
      return 1;
    }
  } else if (tableName === undefined) {
    if (status === 'completed' || status === 'discarded') {
      return 1;
    }
    if (isActive === false || isActive === 0) {
      return 1;
    }
  }

  // Tier 2: active rows.
  return 2;
}

/**
 * Returns a new array sorted:
 * 1. `priority_rank` ASC (falling back to `SYNC_TABLE_RANKS[table_name]` when omitted)
 * 2. Tier 0 tombstones (`deleted_at != null`) -> Tier 1 deactivated rows -> Tier 2 active rows
 * 3. `available_at_ms` ASC, then `created_at` ASC
 */
export function sortRowsTombstoneFirst<T extends SortableSyncRow>(
  rows: readonly T[],
  tableName?: SyncTableName,
): T[] {
  return [...rows].sort((a, b) => {
    const rankA = resolvePriorityRank(a, tableName);
    const rankB = resolvePriorityRank(b, tableName);
    if (rankA !== rankB) {
      return rankA - rankB;
    }

    const tierA = getTombstoneSortTier(a, tableName);
    const tierB = getTombstoneSortTier(b, tableName);
    if (tierA !== tierB) {
      return tierA - tierB;
    }

    const availA = typeof a.available_at_ms === 'number' ? a.available_at_ms : 0;
    const availB = typeof b.available_at_ms === 'number' ? b.available_at_ms : 0;
    if (availA !== availB) {
      return availA - availB;
    }

    const createdA = typeof a.created_at === 'number' ? a.created_at : 0;
    const createdB = typeof b.created_at === 'number' ? b.created_at : 0;
    return createdA - createdB;
  });
}

export function computeBackoffMs(attemptCount: number): number {
  if (!Number.isFinite(attemptCount) || attemptCount <= 1) {
    return BACKOFF_BASE_MS;
  }
  const exponent = Math.min(30, Math.floor(attemptCount) - 1);
  return Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * Math.pow(2, exponent));
}

export function nextMonotonicUpdatedAt(
  prevUpdatedAtMs: number | null | undefined,
  nowMs: number = Date.now(),
): number {
  const prev =
    typeof prevUpdatedAtMs === 'number' && Number.isFinite(prevUpdatedAtMs)
      ? prevUpdatedAtMs
      : -Infinity;
  return Math.max(nowMs, prev + 1);
}

// ============================================================================
// Pure Serialization / Deserialization (SQLite snake_case <-> Postgres JSON)
// ============================================================================

function toIsoTimestamp(value: unknown, fieldName: string): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new RangeError(`Invalid epoch timestamp for ${fieldName}`);
    }
    return new Date(value).toISOString();
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (!Number.isFinite(parsed)) {
      throw new RangeError(`Invalid ISO timestamp for ${fieldName}: ${value}`);
    }
    return new Date(parsed).toISOString();
  }
  throw new TypeError(`Unsupported timestamp type for ${fieldName}`);
}

function toEpochMs(value: unknown, fieldName: string): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new RangeError(`Invalid epoch timestamp for ${fieldName}`);
    }
    return Math.trunc(value);
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (!Number.isFinite(parsed)) {
      throw new RangeError(`Invalid ISO timestamp for ${fieldName}: ${value}`);
    }
    return parsed;
  }
  throw new TypeError(`Unsupported timestamp type for ${fieldName}`);
}

function toBoolean(value: unknown, fieldName: string): boolean {
  if (typeof value === 'boolean') {
    return value;
  }
  if (value === 0) {
    return false;
  }
  if (value === 1) {
    return true;
  }
  throw new TypeError(`Invalid boolean value for ${fieldName}: ${String(value)}`);
}

function toSqliteBoolInt(value: unknown, fieldName: string): 0 | 1 {
  return toBoolean(value, fieldName) ? 1 : 0;
}

function parseMuscleArray(
  value: unknown,
  fieldName: string,
  requireNonEmpty: boolean,
): string[] {
  let raw: unknown = value;
  if (typeof value === 'string') {
    raw = JSON.parse(value);
  }
  if (!Array.isArray(raw)) {
    throw new TypeError(`Expected muscle array for ${fieldName}`);
  }
  if (requireNonEmpty && raw.length < 1) {
    throw new RangeError(`${fieldName} must contain at least one muscle group`);
  }
  for (const item of raw) {
    if (!isMuscleGroup15(item)) {
      throw new RangeError(`Invalid muscle group in ${fieldName}: ${String(item)}`);
    }
  }
  return [...raw];
}

function toSafeIntegerOrNull(value: unknown, fieldName: string): number | null {
  if (value === null) {
    return null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      throw new RangeError(`${fieldName} must be a safe integer`);
    }
    const numeric = Number(trimmed);
    if (!Number.isSafeInteger(numeric)) {
      throw new RangeError(`${fieldName} must be a safe integer`);
    }
    return numeric;
  }
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new RangeError(`${fieldName} must be a safe integer`);
    }
    return value;
  }
  throw new RangeError(`${fieldName} must be a safe integer`);
}

/**
 * Converts a SQLite row (snake_case columns) into the Postgres REST JSON contract:
 * - Epoch ms timestamps -> ISO-8601 (`timer_ends_at_ms` stays integer `bigint`)
 * - SQLite `0/1` booleans -> JS `boolean`
 * - `custom_exercises.primary_muscles_json` -> `primary_muscles` (`secondary_*`)
 * - `*_date` stays `'YYYY-MM-DD'`; drops `server_synced_at` if present.
 */
export function serializeRowForPostgres(
  tableName: SyncTableName,
  row: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  delete out.server_synced_at;

  for (const col of TIMESTAMP_COLUMNS[tableName]) {
    if (Object.prototype.hasOwnProperty.call(out, col)) {
      out[col] = toIsoTimestamp(out[col], `${tableName}.${col}`);
    }
  }

  for (const col of BOOLEAN_COLUMNS[tableName]) {
    if (Object.prototype.hasOwnProperty.call(out, col)) {
      out[col] = toBoolean(out[col], `${tableName}.${col}`);
    }
  }

  if (tableName === 'workout_sessions' && out.timer_ends_at_ms !== undefined) {
    out.timer_ends_at_ms = toSafeIntegerOrNull(
      out.timer_ends_at_ms,
      'workout_sessions.timer_ends_at_ms',
    );
  }

  if (tableName === 'custom_exercises') {
    if (Object.prototype.hasOwnProperty.call(out, 'primary_muscles_json')) {
      out.primary_muscles = parseMuscleArray(
        out.primary_muscles_json,
        'custom_exercises.primary_muscles',
        true,
      );
      delete out.primary_muscles_json;
    } else if (Object.prototype.hasOwnProperty.call(out, 'primary_muscles')) {
      out.primary_muscles = parseMuscleArray(
        out.primary_muscles,
        'custom_exercises.primary_muscles',
        true,
      );
    }

    if (Object.prototype.hasOwnProperty.call(out, 'secondary_muscles_json')) {
      out.secondary_muscles = parseMuscleArray(
        out.secondary_muscles_json,
        'custom_exercises.secondary_muscles',
        false,
      );
      delete out.secondary_muscles_json;
    } else if (Object.prototype.hasOwnProperty.call(out, 'secondary_muscles')) {
      out.secondary_muscles = parseMuscleArray(
        out.secondary_muscles,
        'custom_exercises.secondary_muscles',
        false,
      );
    }
  }

  return out;
}

/**
 * Inverse of `serializeRowForPostgres()`: converts a Postgres row (snake_case)
 * into a SQLite row (epoch ms integers, `0/1` booleans, `*_muscles_json`,
 * `timer_ends_at_ms` integer, `server_synced_at` stripped).
 */
export function deserializeRowForSqlite(
  tableName: SyncTableName,
  row: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  delete out.server_synced_at;

  for (const col of TIMESTAMP_COLUMNS[tableName]) {
    if (Object.prototype.hasOwnProperty.call(out, col)) {
      out[col] = toEpochMs(out[col], `${tableName}.${col}`);
    }
  }

  for (const col of BOOLEAN_COLUMNS[tableName]) {
    if (Object.prototype.hasOwnProperty.call(out, col)) {
      out[col] = toSqliteBoolInt(out[col], `${tableName}.${col}`);
    }
  }

  if (tableName === 'workout_sessions' && out.timer_ends_at_ms !== undefined) {
    out.timer_ends_at_ms = toSafeIntegerOrNull(
      out.timer_ends_at_ms,
      'workout_sessions.timer_ends_at_ms',
    );
  }

  if (tableName === 'custom_exercises') {
    if (Object.prototype.hasOwnProperty.call(out, 'primary_muscles')) {
      out.primary_muscles_json = JSON.stringify(
        parseMuscleArray(out.primary_muscles, 'custom_exercises.primary_muscles', true),
      );
      delete out.primary_muscles;
    } else if (Object.prototype.hasOwnProperty.call(out, 'primary_muscles_json')) {
      out.primary_muscles_json = JSON.stringify(
        parseMuscleArray(
          out.primary_muscles_json,
          'custom_exercises.primary_muscles_json',
          true,
        ),
      );
    }

    if (Object.prototype.hasOwnProperty.call(out, 'secondary_muscles')) {
      out.secondary_muscles_json = JSON.stringify(
        parseMuscleArray(
          out.secondary_muscles,
          'custom_exercises.secondary_muscles',
          false,
        ),
      );
      delete out.secondary_muscles;
    } else if (Object.prototype.hasOwnProperty.call(out, 'secondary_muscles_json')) {
      out.secondary_muscles_json = JSON.stringify(
        parseMuscleArray(
          out.secondary_muscles_json,
          'custom_exercises.secondary_muscles_json',
          false,
        ),
      );
    }
  }

  return out;
}

// ============================================================================
// SQLite Transactional Outbox Helpers (structural interface for Node tests)
// ============================================================================

export type SqliteBindValue = string | number | null | Uint8Array;

export interface SqliteExecutorLike {
  runAsync(source: string, ...params: SqliteBindValue[]): Promise<unknown>;
  getFirstAsync<T = Record<string, unknown>>(
    source: string,
    ...params: SqliteBindValue[]
  ): Promise<T | null>;
}

export type DrizzleOrSqliteLike =
  | SqliteExecutorLike
  | { $client: SqliteExecutorLike };

function unwrapSqlite(target: DrizzleOrSqliteLike): SqliteExecutorLike {
  return '$client' in target ? target.$client : target;
}

function generateUuidFallback(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export interface EnqueueOutboxInput {
  id?: string;
  userId: string;
  tableName: SyncTableName;
  recordId: string;
  operation?: 'upsert' | 'delete';
  row: Readonly<Record<string, unknown>>;
  nowMs?: number;
  structural?: boolean;
}

/**
 * Enqueues (or coalesces) a row snapshot inside the caller's active SQLite
 * transaction using `uq_sync_outbox_pending` (`status = 'pending'`).
 * Uses `MIN(available_at_ms)` so an immediate structural edit always cancels
 * an earlier 2500 ms `workout_sets` debounce window.
 */
export async function enqueueOutboxItem(
  tx: DrizzleOrSqliteLike,
  input: EnqueueOutboxInput,
): Promise<void> {
  const sqlite = unwrapSqlite(tx);
  if (!isSyncTableName(input.tableName)) {
    throw new RangeError(`Unsupported sync table: ${String(input.tableName)}`);
  }

  const nowMs = input.nowMs ?? Date.now();
  const operation = input.operation ?? 'upsert';
  const priorityRank = SYNC_TABLE_RANKS[input.tableName];
  const isTombstone = operation === 'delete' || input.row.deleted_at != null;
  const availableAtMs = computeAvailableAtMs(input.tableName, nowMs, {
    structural: input.structural,
    isTombstone,
  });

  const payload = serializeRowForPostgres(input.tableName, input.row);
  const payloadJson = JSON.stringify(payload);
  const outboxId = input.id ?? generateUuidFallback();

  await sqlite.runAsync(
    `INSERT INTO sync_outbox (
       id, user_id, table_name, record_id, operation, payload_json,
       priority_rank, available_at_ms, attempt_count, next_retry_at_ms,
       last_error, status, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, NULL, 'pending', ?, ?)
     ON CONFLICT(user_id, table_name, record_id) WHERE status = 'pending'
     DO UPDATE SET
       operation = excluded.operation,
       payload_json = excluded.payload_json,
       priority_rank = excluded.priority_rank,
       available_at_ms = MIN(sync_outbox.available_at_ms, excluded.available_at_ms),
       updated_at = excluded.updated_at`,
    outboxId,
    input.userId,
    input.tableName,
    input.recordId,
    operation,
    payloadJson,
    priorityRank,
    availableAtMs,
    nowMs,
    nowMs,
  );
}

/**
 * Counts ALL unsynced outbox entries (`pending`, `in_flight`, `failed_permanent`)
 * for `userId` so `logout()` warns about any data not yet safely pushed.
 */
export async function getPendingOutboxCount(
  dbOrSqlite: DrizzleOrSqliteLike,
  userId: string,
): Promise<number> {
  const sqlite = unwrapSqlite(dbOrSqlite);
  const row = await sqlite.getFirstAsync<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt
     FROM sync_outbox
     WHERE user_id = ?
       AND status IN ('pending', 'in_flight', 'failed_permanent')`,
    userId,
  );
  return row ? Number(row.cnt) : 0;
}
