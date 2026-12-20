import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

import {
  MUSCLE_GROUPS_15,
  type MuscleGroup15,
} from '../domain/muscles';

export { MUSCLE_GROUPS_15, type MuscleGroup15 };

// Shared enum SQL literals (single source of truth for CHECK constraints).
const LOAD_MODES_SQL =
  "'external_weight', 'weighted_bodyweight', 'bodyweight', 'assisted_bodyweight'";
const SIDE_MODES_SQL = "'bilateral', 'unilateral_split'";
const COUPLING_MODES_SQL = "'both', 'weight_only', 'reps_only', 'none'";
const SIDES_SQL = "'both', 'left', 'right'";
const SET_TYPES_SQL = "'warmup', 'working', 'dropset', 'failure'";
const EXERCISE_SOURCES_SQL = "'catalog', 'custom'";
const NUTRITION_SOURCES_SQL = "'seed', 'open_food_facts', 'manual', 'ai'";
const VERIFICATION_STATUS_SQL = "'verified', 'unverified_estimate'";
const SYNC_TABLE_NAMES_SQL =
  "'profiles', 'custom_exercises', 'workout_templates', 'training_plans', 'food_items', 'template_exercises', 'plan_revisions', 'nutrition_entries', 'template_sets', 'plan_revision_slots', 'plan_overrides', 'workout_sessions', 'session_exercises', 'workout_sets'";

export type LoadMode =
  | 'external_weight'
  | 'weighted_bodyweight'
  | 'bodyweight'
  | 'assisted_bodyweight';
export type SideMode = 'bilateral' | 'unilateral_split';
export type CouplingMode = 'both' | 'weight_only' | 'reps_only' | 'none';
export type SetSide = 'both' | 'left' | 'right';
export type SetType = 'warmup' | 'working' | 'dropset' | 'failure';
export type ExerciseSource = 'catalog' | 'custom';
export type NutritionSource = 'seed' | 'open_food_facts' | 'manual' | 'ai';
export type VerificationStatus = 'verified' | 'unverified_estimate';
export type BirthDatePrecision = 'full' | 'year';
export type MifflinVariant = 'male' | 'female' | 'unspecified';
export type ActivityLevel =
  | 'sedentary'
  | 'light'
  | 'moderate'
  | 'active'
  | 'very_active'
  | 'custom';
export type GoalType = 'lose' | 'maintain' | 'gain';
export type WorkoutSessionStatus = 'in_progress' | 'completed' | 'discarded';
export type TimerKind = 'rest' | 'side_switch';
export type PlanSlotType = 'workout' | 'rest';
export type PlanOverrideType =
  | 'auto_shift'
  | 'manual_shift'
  | 'missed'
  | 'skipped'
  | 'swap'
  | 'pull_forward';
export type UnitBase = '100g' | '100ml';
export type AmountUnit = 'g' | 'ml' | 'serving';
export type OutboxOperation = 'upsert' | 'delete';
export type OutboxStatus = 'pending' | 'in_flight' | 'failed_permanent';
export type SyncCursorStatus = 'idle' | 'syncing' | 'ok' | 'error';

// ============================================================================
// SQLite-Only Bundled Catalog Tables (2 tables; never synced, no user_id)
// ============================================================================

export const exerciseCatalog = sqliteTable(
  'exercise_catalog',
  {
    id: text('id').primaryKey(),
    provider: text('provider').notNull().default('exercisedb_v1'),
    externalId: text('external_id').notNull(),
    nameEn: text('name_en').notNull(),
    bodyPartEn: text('body_part_en').notNull(),
    equipment: text('equipment').notNull(),
    gifUrl: text('gif_url'),
    primaryMusclesJson: text('primary_muscles_json').notNull(),
    secondaryMusclesJson: text('secondary_muscles_json').notNull().default('[]'),
    rawTargetMusclesJson: text('raw_target_muscles_json').notNull().default('[]'),
    rawSecondaryMusclesJson: text('raw_secondary_muscles_json')
      .notNull()
      .default('[]'),
    instructionsEnJson: text('instructions_en_json').notNull().default('[]'),
    suggestedLoadMode: text('suggested_load_mode')
      .$type<LoadMode>()
      .notNull()
      .default('external_weight'),
    suggestedSideMode: text('suggested_side_mode')
      .$type<SideMode>()
      .notNull()
      .default('bilateral'),
    catalogVersion: integer('catalog_version').notNull().default(1),
  },
  () => [
    // Allows '[]' intentionally for cardiovascular system entries.
    check(
      'chk_exercise_catalog_primary_muscles',
      sql`json_valid(primary_muscles_json) AND json_type(primary_muscles_json) = 'array'`,
    ),
    check(
      'chk_exercise_catalog_secondary_muscles',
      sql`json_valid(secondary_muscles_json) AND json_type(secondary_muscles_json) = 'array'`,
    ),
    check(
      'chk_exercise_catalog_raw_target_muscles',
      sql`json_valid(raw_target_muscles_json) AND json_type(raw_target_muscles_json) = 'array'`,
    ),
    check(
      'chk_exercise_catalog_raw_secondary_muscles',
      sql`json_valid(raw_secondary_muscles_json) AND json_type(raw_secondary_muscles_json) = 'array'`,
    ),
    check(
      'chk_exercise_catalog_instructions_en',
      sql`json_valid(instructions_en_json) AND json_type(instructions_en_json) = 'array'`,
    ),
    check(
      'chk_exercise_catalog_suggested_load_mode',
      sql.raw(`suggested_load_mode IN (${LOAD_MODES_SQL})`),
    ),
    check(
      'chk_exercise_catalog_suggested_side_mode',
      sql.raw(`suggested_side_mode IN (${SIDE_MODES_SQL})`),
    ),
  ],
);

export const exerciseTranslationsDe = sqliteTable(
  'exercise_translations_de',
  {
    exerciseId: text('exercise_id')
      .primaryKey()
      .references(() => exerciseCatalog.id, { onDelete: 'cascade' }),
    nameDe: text('name_de').notNull(),
    aliasesDe: text('aliases_de').notNull().default(''),
    instructionsDeJson: text('instructions_de_json').notNull().default('[]'),
  },
  () => [
    check(
      'chk_exercise_translations_de_instructions',
      sql`json_valid(instructions_de_json)`,
    ),
  ],
);

// ============================================================================
// Rank 0 — profiles (1 table)
// ============================================================================

export const profiles = sqliteTable(
  'profiles',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().unique(),
    displayName: text('display_name'),
    heightCm: real('height_cm'),
    weightKg: real('weight_kg'),
    birthDate: text('birth_date'),
    birthDatePrecision: text('birth_date_precision')
      .$type<BirthDatePrecision>()
      .notNull()
      .default('full'),
    mifflinVariant: text('mifflin_variant')
      .$type<MifflinVariant>()
      .notNull()
      .default('unspecified'),
    activityLevel: text('activity_level')
      .$type<ActivityLevel>()
      .notNull()
      .default('moderate'),
    activityFactor: real('activity_factor').notNull().default(1.55),
    goalType: text('goal_type')
      .$type<GoalType>()
      .notNull()
      .default('maintain'),
    goalOffsetKcal: integer('goal_offset_kcal').notNull().default(0),
    calorieTargetKcal: integer('calorie_target_kcal'),
    isCalorieManualOverride: integer('is_calorie_manual_override', {
      mode: 'boolean',
    })
      .notNull()
      .default(false),
    proteinG: integer('protein_g'),
    carbsG: integer('carbs_g'),
    fatG: integer('fat_g'),
    isProteinFixed: integer('is_protein_fixed', { mode: 'boolean' })
      .notNull()
      .default(false),
    isCarbsFixed: integer('is_carbs_fixed', { mode: 'boolean' })
      .notNull()
      .default(false),
    isFatFixed: integer('is_fat_fixed', { mode: 'boolean' })
      .notNull()
      .default(false),
    defaultWarmupRestSec: integer('default_warmup_rest_sec')
      .notNull()
      .default(120),
    defaultWorkingRestSec: integer('default_working_rest_sec')
      .notNull()
      .default(120),
    defaultDropsetRestSec: integer('default_dropset_rest_sec')
      .notNull()
      .default(60),
    defaultFailureRestSec: integer('default_failure_rest_sec')
      .notNull()
      .default(150),
    onboardingCompletedAt: integer('onboarding_completed_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  () => [
    check(
      'chk_profiles_height_cm',
      sql`height_cm IS NULL OR (height_cm > 0 AND height_cm <= 300)`,
    ),
    check(
      'chk_profiles_weight_kg',
      sql`weight_kg IS NULL OR (weight_kg > 0 AND weight_kg <= 500)`,
    ),
    check(
      'chk_profiles_birth_date_precision',
      sql`birth_date_precision IN ('full', 'year')`,
    ),
    check(
      'chk_profiles_mifflin_variant',
      sql`mifflin_variant IN ('male', 'female', 'unspecified')`,
    ),
    check(
      'chk_profiles_activity_level',
      sql`activity_level IN ('sedentary', 'light', 'moderate', 'active', 'very_active', 'custom')`,
    ),
    check(
      'chk_profiles_activity_factor',
      sql`activity_factor >= 1.0 AND activity_factor <= 3.0`,
    ),
    check(
      'chk_profiles_goal_type',
      sql`goal_type IN ('lose', 'maintain', 'gain')`,
    ),
    check(
      'chk_profiles_calorie_target_kcal',
      sql`calorie_target_kcal IS NULL OR calorie_target_kcal >= 0`,
    ),
    check(
      'chk_profiles_is_calorie_manual_override',
      sql`is_calorie_manual_override IN (0, 1)`,
    ),
    check(
      'chk_profiles_protein_g',
      sql`protein_g IS NULL OR protein_g >= 0`,
    ),
    check('chk_profiles_carbs_g', sql`carbs_g IS NULL OR carbs_g >= 0`),
    check('chk_profiles_fat_g', sql`fat_g IS NULL OR fat_g >= 0`),
    check('chk_profiles_is_protein_fixed', sql`is_protein_fixed IN (0, 1)`),
    check('chk_profiles_is_carbs_fixed', sql`is_carbs_fixed IN (0, 1)`),
    check('chk_profiles_is_fat_fixed', sql`is_fat_fixed IN (0, 1)`),
    check(
      'chk_profiles_default_warmup_rest_sec',
      sql`default_warmup_rest_sec >= 0`,
    ),
    check(
      'chk_profiles_default_working_rest_sec',
      sql`default_working_rest_sec >= 0`,
    ),
    check(
      'chk_profiles_default_dropset_rest_sec',
      sql`default_dropset_rest_sec >= 0`,
    ),
    check(
      'chk_profiles_default_failure_rest_sec',
      sql`default_failure_rest_sec >= 0`,
    ),
  ],
);

// ============================================================================
// Rank 1 — custom_exercises, workout_templates, training_plans, food_items
// ============================================================================

export const customExercises = sqliteTable(
  'custom_exercises',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    aliases: text('aliases').notNull().default(''),
    equipment: text('equipment'),
    primaryMusclesJson: text('primary_muscles_json').notNull(),
    secondaryMusclesJson: text('secondary_muscles_json').notNull().default('[]'),
    defaultLoadMode: text('default_load_mode')
      .$type<LoadMode>()
      .notNull()
      .default('external_weight'),
    defaultSideMode: text('default_side_mode')
      .$type<SideMode>()
      .notNull()
      .default('bilateral'),
    defaultCouplingMode: text('default_coupling_mode')
      .$type<CouplingMode>()
      .notNull()
      .default('both'),
    notes: text('notes'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (t) => [
    index('idx_custom_exercises_user')
      .on(t.userId)
      .where(sql`deleted_at IS NULL`),
    check('chk_custom_exercises_name', sql`length(trim(name)) > 0`),
    check(
      'chk_custom_exercises_primary_muscles',
      sql`json_valid(primary_muscles_json) AND json_type(primary_muscles_json) = 'array' AND json_array_length(primary_muscles_json) >= 1`,
    ),
    check(
      'chk_custom_exercises_secondary_muscles',
      sql`json_valid(secondary_muscles_json) AND json_type(secondary_muscles_json) = 'array'`,
    ),
    check(
      'chk_custom_exercises_default_load_mode',
      sql.raw(`default_load_mode IN (${LOAD_MODES_SQL})`),
    ),
    check(
      'chk_custom_exercises_default_side_mode',
      sql.raw(`default_side_mode IN (${SIDE_MODES_SQL})`),
    ),
    check(
      'chk_custom_exercises_default_coupling_mode',
      sql.raw(`default_coupling_mode IN (${COUPLING_MODES_SQL})`),
    ),
  ],
);

export const workoutTemplates = sqliteTable(
  'workout_templates',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    isArchived: integer('is_archived', { mode: 'boolean' })
      .notNull()
      .default(false),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (t) => [
    index('idx_workout_templates_user')
      .on(t.userId)
      .where(sql`deleted_at IS NULL`),
    check('chk_workout_templates_name', sql`length(trim(name)) > 0`),
    check('chk_workout_templates_is_archived', sql`is_archived IN (0, 1)`),
  ],
);

export const trainingPlans = sqliteTable(
  'training_plans',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (t) => [
    uniqueIndex('uq_training_plans_one_active')
      .on(t.userId)
      .where(sql`is_active = 1 AND deleted_at IS NULL`),
    check('chk_training_plans_name', sql`length(trim(name)) > 0`),
    check('chk_training_plans_is_active', sql`is_active IN (0, 1)`),
  ],
);

export const foodItems = sqliteTable(
  'food_items',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    seedKey: text('seed_key'),
    barcode: text('barcode'),
    name: text('name').notNull(),
    brand: text('brand'),
    kcalPer100: real('kcal_per_100').notNull(),
    proteinPer100: real('protein_per_100').notNull(),
    carbsPer100: real('carbs_per_100').notNull(),
    fatPer100: real('fat_per_100').notNull(),
    unitBase: text('unit_base').$type<UnitBase>().notNull().default('100g'),
    servingName: text('serving_name'),
    servingSizeBaseUnits: real('serving_size_base_units'),
    source: text('source').$type<NutritionSource>().notNull(),
    verificationStatus: text('verification_status')
      .$type<VerificationStatus>()
      .notNull(),
    lastUsedAt: integer('last_used_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (t) => [
    uniqueIndex('uq_food_items_user_barcode')
      .on(t.userId, t.barcode)
      .where(sql`barcode IS NOT NULL AND deleted_at IS NULL`),
    uniqueIndex('uq_food_items_user_seed')
      .on(t.userId, t.seedKey)
      .where(sql`seed_key IS NOT NULL AND deleted_at IS NULL`),
    index('idx_food_items_recent')
      .on(t.userId, sql`${t.lastUsedAt} DESC`)
      .where(sql`deleted_at IS NULL`),
    check('chk_food_items_name', sql`length(trim(name)) > 0`),
    check('chk_food_items_kcal_per_100', sql`kcal_per_100 >= 0`),
    check('chk_food_items_protein_per_100', sql`protein_per_100 >= 0`),
    check('chk_food_items_carbs_per_100', sql`carbs_per_100 >= 0`),
    check('chk_food_items_fat_per_100', sql`fat_per_100 >= 0`),
    check('chk_food_items_unit_base', sql`unit_base IN ('100g', '100ml')`),
    check(
      'chk_food_items_serving_size',
      sql`serving_size_base_units IS NULL OR serving_size_base_units > 0`,
    ),
    check(
      'chk_food_items_source',
      sql.raw(`source IN (${NUTRITION_SOURCES_SQL})`),
    ),
    check(
      'chk_food_items_verification_status',
      sql.raw(`verification_status IN (${VERIFICATION_STATUS_SQL})`),
    ),
  ],
);

// ============================================================================
// Rank 2 — template_exercises, plan_revisions, nutrition_entries
// ============================================================================

export const templateExercises = sqliteTable(
  'template_exercises',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    templateId: text('template_id')
      .notNull()
      .references(() => workoutTemplates.id, { onDelete: 'cascade' }),
    exerciseSource: text('exercise_source').$type<ExerciseSource>().notNull(),
    catalogExerciseId: text('catalog_exercise_id').references(
      () => exerciseCatalog.id,
    ),
    customExerciseId: text('custom_exercise_id').references(
      () => customExercises.id,
    ),
    sortOrder: integer('sort_order').notNull(),
    defaultLoadMode: text('default_load_mode')
      .$type<LoadMode>()
      .notNull()
      .default('external_weight'),
    defaultSideMode: text('default_side_mode')
      .$type<SideMode>()
      .notNull()
      .default('bilateral'),
    defaultCouplingMode: text('default_coupling_mode')
      .$type<CouplingMode>()
      .notNull()
      .default('both'),
    restSeconds: integer('rest_seconds'),
    sideSwitchRestSeconds: integer('side_switch_rest_seconds')
      .notNull()
      .default(0),
    notes: text('notes'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (t) => [
    index('idx_template_exercises_order')
      .on(t.templateId, t.sortOrder)
      .where(sql`deleted_at IS NULL`),
    check(
      'chk_template_exercises_source',
      sql.raw(`exercise_source IN (${EXERCISE_SOURCES_SQL})`),
    ),
    check(
      'chk_template_exercises_ref_xor',
      sql`(exercise_source = 'catalog' AND catalog_exercise_id IS NOT NULL AND custom_exercise_id IS NULL) OR (exercise_source = 'custom' AND custom_exercise_id IS NOT NULL AND catalog_exercise_id IS NULL)`,
    ),
    check('chk_template_exercises_sort_order', sql`sort_order >= 0`),
    check(
      'chk_template_exercises_default_load_mode',
      sql.raw(`default_load_mode IN (${LOAD_MODES_SQL})`),
    ),
    check(
      'chk_template_exercises_default_side_mode',
      sql.raw(`default_side_mode IN (${SIDE_MODES_SQL})`),
    ),
    check(
      'chk_template_exercises_default_coupling_mode',
      sql.raw(`default_coupling_mode IN (${COUPLING_MODES_SQL})`),
    ),
    check(
      'chk_template_exercises_rest_seconds',
      sql`rest_seconds IS NULL OR rest_seconds >= 0`,
    ),
    check(
      'chk_template_exercises_side_switch_rest',
      sql`side_switch_rest_seconds >= 0`,
    ),
  ],
);

export const planRevisions = sqliteTable(
  'plan_revisions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    trainingPlanId: text('training_plan_id')
      .notNull()
      .references(() => trainingPlans.id, { onDelete: 'cascade' }),
    revisionNumber: integer('revision_number').notNull(),
    effectiveFromDate: text('effective_from_date').notNull(),
    cycleStartDate: text('cycle_start_date').notNull(),
    plannedTimeLocal: text('planned_time_local'),
    cycleLengthDays: integer('cycle_length_days').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (t) => [
    uniqueIndex('uq_plan_revisions_number')
      .on(t.trainingPlanId, t.revisionNumber)
      .where(sql`deleted_at IS NULL`),
    index('idx_plan_revisions_lookup')
      .on(
        t.trainingPlanId,
        sql`${t.effectiveFromDate} DESC`,
        sql`${t.revisionNumber} DESC`,
      )
      .where(sql`deleted_at IS NULL`),
    check('chk_plan_revisions_revision_number', sql`revision_number >= 1`),
    check('chk_plan_revisions_cycle_length_days', sql`cycle_length_days >= 1`),
    check(
      'chk_plan_revisions_planned_time_local',
      sql`planned_time_local IS NULL OR (length(planned_time_local) = 5 AND (planned_time_local GLOB '[01][0-9]:[0-5][0-9]' OR planned_time_local GLOB '2[0-3]:[0-5][0-9]'))`,
    ),
  ],
);

export const nutritionEntries = sqliteTable(
  'nutrition_entries',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    foodItemId: text('food_item_id').references(() => foodItems.id, {
      onDelete: 'set null',
    }),
    itemName: text('item_name').notNull(),
    brandSnapshot: text('brand_snapshot'),
    amountValue: real('amount_value').notNull(),
    amountUnit: text('amount_unit').$type<AmountUnit>().notNull(),
    gramsEquivalent: real('grams_equivalent'),
    kcal: real('kcal').notNull(),
    proteinG: real('protein_g').notNull(),
    carbsG: real('carbs_g').notNull(),
    fatG: real('fat_g').notNull(),
    source: text('source').$type<NutritionSource>().notNull(),
    verificationStatus: text('verification_status')
      .$type<VerificationStatus>()
      .notNull(),
    loggedAt: integer('logged_at').notNull(),
    logicalDate: text('logical_date').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (t) => [
    index('idx_nutrition_entries_day')
      .on(t.userId, t.logicalDate, sql`${t.loggedAt} ASC`)
      .where(sql`deleted_at IS NULL`),
    check('chk_nutrition_entries_item_name', sql`length(trim(item_name)) > 0`),
    check('chk_nutrition_entries_amount_value', sql`amount_value > 0`),
    check(
      'chk_nutrition_entries_amount_unit',
      sql`amount_unit IN ('g', 'ml', 'serving')`,
    ),
    check(
      'chk_nutrition_entries_grams_equivalent',
      sql`grams_equivalent IS NULL OR grams_equivalent >= 0`,
    ),
    check('chk_nutrition_entries_kcal', sql`kcal >= 0`),
    check('chk_nutrition_entries_protein_g', sql`protein_g >= 0`),
    check('chk_nutrition_entries_carbs_g', sql`carbs_g >= 0`),
    check('chk_nutrition_entries_fat_g', sql`fat_g >= 0`),
    check(
      'chk_nutrition_entries_source',
      sql.raw(`source IN (${NUTRITION_SOURCES_SQL})`),
    ),
    check(
      'chk_nutrition_entries_verification_status',
      sql.raw(`verification_status IN (${VERIFICATION_STATUS_SQL})`),
    ),
  ],
);

// ============================================================================
// Rank 3 — template_sets, plan_revision_slots, plan_overrides, workout_sessions
// ============================================================================

export const templateSets = sqliteTable(
  'template_sets',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    templateExerciseId: text('template_exercise_id')
      .notNull()
      .references(() => templateExercises.id, { onDelete: 'cascade' }),
    setNumber: integer('set_number').notNull(),
    side: text('side').$type<SetSide>().notNull().default('both'),
    setType: text('set_type').$type<SetType>().notNull().default('working'),
    targetWeightKg: real('target_weight_kg'),
    targetReps: integer('target_reps'),
    restSecondsOverride: integer('rest_seconds_override'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (t) => [
    uniqueIndex('uq_template_sets_active_slot')
      .on(t.templateExerciseId, t.setNumber, t.side)
      .where(sql`deleted_at IS NULL`),
    check('chk_template_sets_set_number', sql`set_number >= 1`),
    check('chk_template_sets_side', sql.raw(`side IN (${SIDES_SQL})`)),
    check(
      'chk_template_sets_set_type',
      sql.raw(`set_type IN (${SET_TYPES_SQL})`),
    ),
    check(
      'chk_template_sets_target_weight_kg',
      sql`target_weight_kg IS NULL OR target_weight_kg >= 0`,
    ),
    check(
      'chk_template_sets_target_reps',
      sql`target_reps IS NULL OR target_reps >= 0`,
    ),
    check(
      'chk_template_sets_rest_override',
      sql`rest_seconds_override IS NULL OR rest_seconds_override >= 0`,
    ),
  ],
);

export const planRevisionSlots = sqliteTable(
  'plan_revision_slots',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    planRevisionId: text('plan_revision_id')
      .notNull()
      .references(() => planRevisions.id, { onDelete: 'cascade' }),
    slotIndex: integer('slot_index').notNull(),
    slotType: text('slot_type').$type<PlanSlotType>().notNull(),
    templateId: text('template_id').references(() => workoutTemplates.id),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (t) => [
    uniqueIndex('uq_plan_revision_slots_idx')
      .on(t.planRevisionId, t.slotIndex)
      .where(sql`deleted_at IS NULL`),
    check('chk_plan_revision_slots_slot_index', sql`slot_index >= 0`),
    check(
      'chk_plan_revision_slots_slot_type',
      sql`slot_type IN ('workout', 'rest')`,
    ),
    check(
      'chk_plan_revision_slots_template_xor',
      sql`(slot_type = 'workout' AND template_id IS NOT NULL) OR (slot_type = 'rest' AND template_id IS NULL)`,
    ),
  ],
);

export const planOverrides = sqliteTable(
  'plan_overrides',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    trainingPlanId: text('training_plan_id')
      .notNull()
      .references(() => trainingPlans.id, { onDelete: 'cascade' }),
    revisionId: text('revision_id')
      .notNull()
      .references(() => planRevisions.id, { onDelete: 'cascade' }),
    logicalDate: text('logical_date').notNull(),
    overrideType: text('override_type').$type<PlanOverrideType>().notNull(),
    originDate: text('origin_date'),
    shiftDays: integer('shift_days'),
    swappedWithDate: text('swapped_with_date'),
    targetSlotIndex: integer('target_slot_index'),
    targetTemplateId: text('target_template_id').references(
      () => workoutTemplates.id,
    ),
    shiftBatchId: text('shift_batch_id'),
    revertedAt: integer('reverted_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (t) => [
    index('idx_plan_overrides_active')
      .on(t.trainingPlanId, t.logicalDate)
      .where(sql`deleted_at IS NULL AND reverted_at IS NULL`),
    check(
      'chk_plan_overrides_override_type',
      sql`override_type IN ('auto_shift', 'manual_shift', 'missed', 'skipped', 'swap', 'pull_forward')`,
    ),
    check(
      'chk_plan_overrides_target_slot_index',
      sql`target_slot_index IS NULL OR target_slot_index >= 0`,
    ),
  ],
);

// Strictly private Phase-1 session table (never Phase-3 active_workout_sessions).
export const workoutSessions = sqliteTable(
  'workout_sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    templateId: text('template_id').references(() => workoutTemplates.id, {
      onDelete: 'set null',
    }),
    planRevisionId: text('plan_revision_id').references(() => planRevisions.id, {
      onDelete: 'set null',
    }),
    planSlotIndex: integer('plan_slot_index'),
    title: text('title').notNull(),
    status: text('status')
      .$type<WorkoutSessionStatus>()
      .notNull()
      .default('in_progress'),
    startedAt: integer('started_at').notNull(),
    logicalDate: text('logical_date').notNull(),
    completedAt: integer('completed_at'),
    timerEndsAtMs: integer('timer_ends_at_ms'),
    timerTotalSeconds: integer('timer_total_seconds'),
    // Soft-UUID intentionally WITHOUT FK to Rank-5 workout_sets to keep FK-DAG acyclic.
    timerActiveSetId: text('timer_active_set_id'),
    timerKind: text('timer_kind').$type<TimerKind>(),
    notes: text('notes'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (t) => [
    uniqueIndex('uq_workout_sessions_one_active')
      .on(t.userId)
      .where(sql`status = 'in_progress' AND deleted_at IS NULL`),
    index('idx_workout_sessions_user_date')
      .on(t.userId, t.logicalDate)
      .where(sql`deleted_at IS NULL`),
    index('idx_workout_sessions_user_status_completed')
      .on(t.userId, t.status, sql`${t.completedAt} DESC`)
      .where(sql`deleted_at IS NULL`),
    check(
      'chk_workout_sessions_plan_slot_index',
      sql`plan_slot_index IS NULL OR plan_slot_index >= 0`,
    ),
    check(
      'chk_workout_sessions_status',
      sql`status IN ('in_progress', 'completed', 'discarded')`,
    ),
    check(
      'chk_workout_sessions_timer_total_seconds',
      sql`timer_total_seconds IS NULL OR timer_total_seconds >= 0`,
    ),
    check(
      'chk_workout_sessions_timer_kind',
      sql`timer_kind IS NULL OR timer_kind IN ('rest', 'side_switch')`,
    ),
  ],
);

// ============================================================================
// Rank 4 — session_exercises (1 table)
// ============================================================================

export const sessionExercises = sqliteTable(
  'session_exercises',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    sessionId: text('session_id')
      .notNull()
      .references(() => workoutSessions.id, { onDelete: 'cascade' }),
    exerciseSource: text('exercise_source').$type<ExerciseSource>().notNull(),
    catalogExerciseId: text('catalog_exercise_id').references(
      () => exerciseCatalog.id,
    ),
    customExerciseId: text('custom_exercise_id').references(
      () => customExercises.id,
    ),
    exerciseNameSnapshot: text('exercise_name_snapshot').notNull(),
    sortOrder: integer('sort_order').notNull(),
    loadMode: text('load_mode')
      .$type<LoadMode>()
      .notNull()
      .default('external_weight'),
    sideMode: text('side_mode').$type<SideMode>().notNull().default('bilateral'),
    couplingMode: text('coupling_mode')
      .$type<CouplingMode>()
      .notNull()
      .default('both'),
    restSeconds: integer('rest_seconds'),
    sideSwitchRestSeconds: integer('side_switch_rest_seconds')
      .notNull()
      .default(0),
    notes: text('notes'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (t) => [
    index('idx_session_exercises_order')
      .on(t.sessionId, t.sortOrder)
      .where(sql`deleted_at IS NULL`),
    index('idx_session_exercises_user_catalog')
      .on(t.userId, t.catalogExerciseId)
      .where(sql`deleted_at IS NULL`),
    index('idx_session_exercises_user_custom')
      .on(t.userId, t.customExerciseId)
      .where(sql`deleted_at IS NULL`),
    check(
      'chk_session_exercises_source',
      sql.raw(`exercise_source IN (${EXERCISE_SOURCES_SQL})`),
    ),
    check(
      'chk_session_exercises_ref_xor',
      sql`(exercise_source = 'catalog' AND catalog_exercise_id IS NOT NULL AND custom_exercise_id IS NULL) OR (exercise_source = 'custom' AND custom_exercise_id IS NOT NULL AND catalog_exercise_id IS NULL)`,
    ),
    check('chk_session_exercises_sort_order', sql`sort_order >= 0`),
    check(
      'chk_session_exercises_load_mode',
      sql.raw(`load_mode IN (${LOAD_MODES_SQL})`),
    ),
    check(
      'chk_session_exercises_side_mode',
      sql.raw(`side_mode IN (${SIDE_MODES_SQL})`),
    ),
    check(
      'chk_session_exercises_coupling_mode',
      sql.raw(`coupling_mode IN (${COUPLING_MODES_SQL})`),
    ),
    check(
      'chk_session_exercises_rest_seconds',
      sql`rest_seconds IS NULL OR rest_seconds >= 0`,
    ),
    check(
      'chk_session_exercises_side_switch_rest',
      sql`side_switch_rest_seconds >= 0`,
    ),
  ],
);

// ============================================================================
// Rank 5 — workout_sets (1 table)
// ============================================================================

export const workoutSets = sqliteTable(
  'workout_sets',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    sessionExerciseId: text('session_exercise_id')
      .notNull()
      .references(() => sessionExercises.id, { onDelete: 'cascade' }),
    setNumber: integer('set_number').notNull(),
    side: text('side').$type<SetSide>().notNull().default('both'),
    setType: text('set_type').$type<SetType>().notNull().default('working'),
    weightKg: real('weight_kg'),
    reps: integer('reps'),
    restSecondsOverride: integer('rest_seconds_override'),
    isCompleted: integer('is_completed', { mode: 'boolean' })
      .notNull()
      .default(false),
    completedAt: integer('completed_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (t) => [
    uniqueIndex('uq_workout_sets_active_slot')
      .on(t.sessionExerciseId, t.setNumber, t.side)
      .where(sql`deleted_at IS NULL`),
    check('chk_workout_sets_set_number', sql`set_number >= 1`),
    check('chk_workout_sets_side', sql.raw(`side IN (${SIDES_SQL})`)),
    check(
      'chk_workout_sets_set_type',
      sql.raw(`set_type IN (${SET_TYPES_SQL})`),
    ),
    check(
      'chk_workout_sets_weight_kg',
      sql`weight_kg IS NULL OR weight_kg >= 0`,
    ),
    check('chk_workout_sets_reps', sql`reps IS NULL OR reps >= 0`),
    check(
      'chk_workout_sets_rest_override',
      sql`rest_seconds_override IS NULL OR rest_seconds_override >= 0`,
    ),
    check('chk_workout_sets_is_completed', sql`is_completed IN (0, 1)`),
  ],
);

// ============================================================================
// SQLite-Only Local Sync Tables (2 tables; never in Supabase)
// ============================================================================

export const syncOutbox = sqliteTable(
  'sync_outbox',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    tableName: text('table_name').notNull(),
    recordId: text('record_id').notNull(),
    operation: text('operation').$type<OutboxOperation>().notNull(),
    payloadJson: text('payload_json').notNull(),
    priorityRank: integer('priority_rank').notNull(),
    availableAtMs: integer('available_at_ms').notNull(),
    attemptCount: integer('attempt_count').notNull().default(0),
    nextRetryAtMs: integer('next_retry_at_ms').notNull().default(0),
    lastError: text('last_error'),
    status: text('status').$type<OutboxStatus>().notNull().default('pending'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('uq_sync_outbox_pending')
      .on(t.userId, t.tableName, t.recordId)
      .where(sql`status = 'pending'`),
    index('idx_sync_outbox_drain').on(
      t.userId,
      t.status,
      t.priorityRank,
      t.availableAtMs,
      t.createdAt,
    ),
    check(
      'chk_sync_outbox_table_name',
      sql.raw(`table_name IN (${SYNC_TABLE_NAMES_SQL})`),
    ),
    check(
      'chk_sync_outbox_operation',
      sql`operation IN ('upsert', 'delete')`,
    ),
    check('chk_sync_outbox_payload_json', sql`json_valid(payload_json)`),
    check(
      'chk_sync_outbox_priority_rank',
      sql`priority_rank BETWEEN 0 AND 5`,
    ),
    check(
      'chk_sync_outbox_status',
      sql`status IN ('pending', 'in_flight', 'failed_permanent')`,
    ),
  ],
);

export const syncCursors = sqliteTable(
  'sync_cursors',
  {
    userId: text('user_id').notNull(),
    tableName: text('table_name').notNull(),
    lastPulledServerAt: text('last_pulled_server_at'),
    lastSyncStatus: text('last_sync_status')
      .$type<SyncCursorStatus>()
      .notNull()
      .default('idle'),
    lastError: text('last_error'),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.tableName] }),
    check(
      'chk_sync_cursors_table_name',
      sql.raw(`table_name IN (${SYNC_TABLE_NAMES_SQL})`),
    ),
    check(
      'chk_sync_cursors_last_sync_status',
      sql`last_sync_status IN ('idle', 'syncing', 'ok', 'error')`,
    ),
  ],
);
