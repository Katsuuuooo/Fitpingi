import { eq } from 'drizzle-orm';

import { db, runInTransaction, sqliteDb } from '@/db/client';
import {
  profiles,
  type ActivityLevel,
  type BirthDatePrecision,
  type GoalType,
  type MifflinVariant,
} from '@/db/schema';
import { getCurrentLogicalDate } from '@/domain/date/logicalDate';
import {
  DEFAULT_ACTIVITY_FACTOR,
  DEFAULT_GOAL_OFFSET_KCAL,
  validateProfileGoalState,
  type ProfileGoalInput,
} from '@/domain/nutrition/calorieMacros';
import { enqueueOutboxItem, nextMonotonicUpdatedAt } from '@/sync/outbox';

export const DEFAULT_WARMUP_REST_SEC = 120;
export const DEFAULT_WORKING_REST_SEC = 120;
export const DEFAULT_DROPSET_REST_SEC = 60;
export const DEFAULT_FAILURE_REST_SEC = 150;

export interface ProfileRecord {
  id: string;
  userId: string;
  displayName: string | null;
  heightCm: number | null;
  weightKg: number | null;
  birthDate: string | null;
  birthDatePrecision: BirthDatePrecision;
  mifflinVariant: MifflinVariant;
  activityLevel: ActivityLevel;
  activityFactor: number;
  goalType: GoalType;
  goalOffsetKcal: number;
  calorieTargetKcal: number | null;
  isCalorieManualOverride: boolean;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  isProteinFixed: boolean;
  isCarbsFixed: boolean;
  isFatFixed: boolean;
  defaultWarmupRestSec: number;
  defaultWorkingRestSec: number;
  defaultDropsetRestSec: number;
  defaultFailureRestSec: number;
  onboardingCompletedAt: number | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface SaveProfileGoalsOptions {
  displayName?: string | null;
  nowMs?: number;
}

function mapDrizzleRow(row: typeof profiles.$inferSelect): ProfileRecord {
  return {
    id: row.id,
    userId: row.userId,
    displayName: row.displayName ?? null,
    heightCm: row.heightCm ?? null,
    weightKg: row.weightKg ?? null,
    birthDate: row.birthDate ?? null,
    birthDatePrecision: row.birthDatePrecision,
    mifflinVariant: row.mifflinVariant,
    activityLevel: row.activityLevel,
    activityFactor: row.activityFactor,
    goalType: row.goalType,
    goalOffsetKcal: row.goalOffsetKcal,
    calorieTargetKcal: row.calorieTargetKcal ?? null,
    isCalorieManualOverride: Boolean(row.isCalorieManualOverride),
    proteinG: row.proteinG ?? null,
    carbsG: row.carbsG ?? null,
    fatG: row.fatG ?? null,
    isProteinFixed: Boolean(row.isProteinFixed),
    isCarbsFixed: Boolean(row.isCarbsFixed),
    isFatFixed: Boolean(row.isFatFixed),
    defaultWarmupRestSec: row.defaultWarmupRestSec,
    defaultWorkingRestSec: row.defaultWorkingRestSec,
    defaultDropsetRestSec: row.defaultDropsetRestSec,
    defaultFailureRestSec: row.defaultFailureRestSec,
    onboardingCompletedAt: row.onboardingCompletedAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt ?? null,
  };
}

function profileToOutboxRow(record: ProfileRecord): Record<string, unknown> {
  return {
    id: record.id,
    user_id: record.userId,
    display_name: record.displayName,
    height_cm: record.heightCm,
    weight_kg: record.weightKg,
    birth_date: record.birthDate,
    birth_date_precision: record.birthDatePrecision,
    mifflin_variant: record.mifflinVariant,
    activity_level: record.activityLevel,
    activity_factor: record.activityFactor,
    goal_type: record.goalType,
    goal_offset_kcal: record.goalOffsetKcal,
    calorie_target_kcal: record.calorieTargetKcal,
    is_calorie_manual_override: record.isCalorieManualOverride ? 1 : 0,
    protein_g: record.proteinG,
    carbs_g: record.carbsG,
    fat_g: record.fatG,
    is_protein_fixed: record.isProteinFixed ? 1 : 0,
    is_carbs_fixed: record.isCarbsFixed ? 1 : 0,
    is_fat_fixed: record.isFatFixed ? 1 : 0,
    default_warmup_rest_sec: record.defaultWarmupRestSec,
    default_working_rest_sec: record.defaultWorkingRestSec,
    default_dropset_rest_sec: record.defaultDropsetRestSec,
    default_failure_rest_sec: record.defaultFailureRestSec,
    onboarding_completed_at: record.onboardingCompletedAt,
    created_at: record.createdAt,
    updated_at: record.updatedAt,
    deleted_at: record.deletedAt,
  };
}

export function profileRecordToGoalInput(record: ProfileRecord): ProfileGoalInput {
  return {
    height_cm: record.heightCm,
    weight_kg: record.weightKg,
    birth_date: record.birthDate,
    birth_date_precision: record.birthDatePrecision,
    mifflin_variant: record.mifflinVariant,
    activity_level: record.activityLevel,
    activity_factor: record.activityFactor,
    goal_type: record.goalType,
    goal_offset_kcal: record.goalOffsetKcal,
    calorie_target_kcal: record.calorieTargetKcal,
    is_calorie_manual_override: record.isCalorieManualOverride,
    protein_g: record.proteinG,
    carbs_g: record.carbsG,
    fat_g: record.fatG,
    is_protein_fixed: record.isProteinFixed,
    is_carbs_fixed: record.isCarbsFixed,
    is_fat_fixed: record.isFatFixed,
  };
}

function normalizeDisplayName(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Reads the local profile row for `userId` (`null` if missing or soft-deleted).
 */
export async function getProfile(userId: string): Promise<ProfileRecord | null> {
  const rows = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, userId))
    .limit(1);

  if (rows.length === 0 || rows[0].deletedAt !== null) {
    return null;
  }
  return mapDrizzleRow(rows[0]);
}

/**
 * Guarantees a local `profiles` row (`id = user_id`) exists, creating a safe
 * neutral default (`unspecified`, `moderate`, `1.55`, `maintain`, `offset = 0`,
 * `is_calorie_manual_override = true`, rest `120/120/60/150`) and enqueueing a
 * rank-0 `sync_outbox` item atomically inside `runInTransaction()`.
 */
export async function ensureProfileExists(
  userId: string,
  nowMs: number = Date.now(),
): Promise<ProfileRecord> {
  return runInTransaction(async () => {
    const existingRows = await db
      .select()
      .from(profiles)
      .where(eq(profiles.userId, userId))
      .limit(1);

    if (existingRows.length > 0 && existingRows[0].deletedAt === null) {
      return mapDrizzleRow(existingRows[0]);
    }

    const existing = existingRows[0];
    const updatedAt = nextMonotonicUpdatedAt(existing?.updatedAt, nowMs);
    const record: ProfileRecord = {
      id: existing?.id ?? userId,
      userId,
      displayName: existing?.displayName ?? null,
      heightCm: null,
      weightKg: null,
      birthDate: null,
      birthDatePrecision: 'full',
      mifflinVariant: 'unspecified',
      activityLevel: 'moderate',
      activityFactor: DEFAULT_ACTIVITY_FACTOR,
      goalType: 'maintain',
      goalOffsetKcal: DEFAULT_GOAL_OFFSET_KCAL,
      calorieTargetKcal: null,
      isCalorieManualOverride: true,
      proteinG: null,
      carbsG: null,
      fatG: null,
      isProteinFixed: false,
      isCarbsFixed: false,
      isFatFixed: false,
      defaultWarmupRestSec: existing?.defaultWarmupRestSec ?? DEFAULT_WARMUP_REST_SEC,
      defaultWorkingRestSec: existing?.defaultWorkingRestSec ?? DEFAULT_WORKING_REST_SEC,
      defaultDropsetRestSec: existing?.defaultDropsetRestSec ?? DEFAULT_DROPSET_REST_SEC,
      defaultFailureRestSec: existing?.defaultFailureRestSec ?? DEFAULT_FAILURE_REST_SEC,
      onboardingCompletedAt: existing?.onboardingCompletedAt ?? null,
      createdAt: existing?.createdAt ?? nowMs,
      updatedAt,
      deletedAt: null,
    };

    await db
      .insert(profiles)
      .values({
        id: record.id,
        userId: record.userId,
        displayName: record.displayName,
        heightCm: record.heightCm,
        weightKg: record.weightKg,
        birthDate: record.birthDate,
        birthDatePrecision: record.birthDatePrecision,
        mifflinVariant: record.mifflinVariant,
        activityLevel: record.activityLevel,
        activityFactor: record.activityFactor,
        goalType: record.goalType,
        goalOffsetKcal: record.goalOffsetKcal,
        calorieTargetKcal: record.calorieTargetKcal,
        isCalorieManualOverride: record.isCalorieManualOverride,
        proteinG: record.proteinG,
        carbsG: record.carbsG,
        fatG: record.fatG,
        isProteinFixed: record.isProteinFixed,
        isCarbsFixed: record.isCarbsFixed,
        isFatFixed: record.isFatFixed,
        defaultWarmupRestSec: record.defaultWarmupRestSec,
        defaultWorkingRestSec: record.defaultWorkingRestSec,
        defaultDropsetRestSec: record.defaultDropsetRestSec,
        defaultFailureRestSec: record.defaultFailureRestSec,
        onboardingCompletedAt: record.onboardingCompletedAt,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        deletedAt: null,
      })
      .onConflictDoUpdate({
        target: profiles.userId,
        set: {
          displayName: record.displayName,
          heightCm: record.heightCm,
          weightKg: record.weightKg,
          birthDate: record.birthDate,
          birthDatePrecision: record.birthDatePrecision,
          mifflinVariant: record.mifflinVariant,
          activityLevel: record.activityLevel,
          activityFactor: record.activityFactor,
          goalType: record.goalType,
          goalOffsetKcal: record.goalOffsetKcal,
          calorieTargetKcal: record.calorieTargetKcal,
          isCalorieManualOverride: record.isCalorieManualOverride,
          proteinG: record.proteinG,
          carbsG: record.carbsG,
          fatG: record.fatG,
          isProteinFixed: record.isProteinFixed,
          isCarbsFixed: record.isCarbsFixed,
          isFatFixed: record.isFatFixed,
          defaultWarmupRestSec: record.defaultWarmupRestSec,
          defaultWorkingRestSec: record.defaultWorkingRestSec,
          defaultDropsetRestSec: record.defaultDropsetRestSec,
          defaultFailureRestSec: record.defaultFailureRestSec,
          onboardingCompletedAt: record.onboardingCompletedAt,
          updatedAt: record.updatedAt,
          deletedAt: null,
        },
      });

    await enqueueOutboxItem(sqliteDb, {
      userId,
      tableName: 'profiles',
      recordId: record.id,
      operation: 'upsert',
      row: profileToOutboxRow(record),
      nowMs,
      structural: true,
    });

    return record;
  });
}

/**
 * Atomically upserts profile & calorie/macro goals and enqueues a rank-0
 * `sync_outbox` entry (`available_at_ms = nowMs`) inside `runInTransaction()`.
 * Sets `onboarding_completed_at` on first save.
 */
export async function saveProfileGoals(
  userId: string,
  goalState: ProfileGoalInput,
  options?: SaveProfileGoalsOptions,
): Promise<ProfileRecord> {
  const nowMs = options?.nowMs ?? Date.now();
  const validation = validateProfileGoalState(
    goalState,
    getCurrentLogicalDate(nowMs),
  );
  if (!validation.canSave) {
    throw new Error(
      validation.errors[0]?.message ?? 'Profil- und Zielwerte sind ungültig.',
    );
  }

  return runInTransaction(async () => {
    const existingRows = await db
      .select()
      .from(profiles)
      .where(eq(profiles.userId, userId))
      .limit(1);
    const existing = existingRows[0];

    const updatedAt = nextMonotonicUpdatedAt(existing?.updatedAt, nowMs);
    const displayName =
      options && 'displayName' in options
        ? normalizeDisplayName(options.displayName)
        : (existing?.displayName ?? null);

    const record: ProfileRecord = {
      id: existing?.id ?? userId,
      userId,
      displayName,
      heightCm: goalState.height_cm,
      weightKg: goalState.weight_kg,
      birthDate: goalState.birth_date,
      birthDatePrecision: goalState.birth_date_precision,
      mifflinVariant: goalState.mifflin_variant,
      activityLevel: goalState.activity_level,
      activityFactor: goalState.activity_factor,
      goalType: goalState.goal_type,
      goalOffsetKcal: goalState.goal_offset_kcal,
      calorieTargetKcal: goalState.calorie_target_kcal,
      isCalorieManualOverride: goalState.is_calorie_manual_override,
      proteinG: goalState.protein_g,
      carbsG: goalState.carbs_g,
      fatG: goalState.fat_g,
      isProteinFixed: goalState.is_protein_fixed,
      isCarbsFixed: goalState.is_carbs_fixed,
      isFatFixed: goalState.is_fat_fixed,
      defaultWarmupRestSec:
        existing?.defaultWarmupRestSec ?? DEFAULT_WARMUP_REST_SEC,
      defaultWorkingRestSec:
        existing?.defaultWorkingRestSec ?? DEFAULT_WORKING_REST_SEC,
      defaultDropsetRestSec:
        existing?.defaultDropsetRestSec ?? DEFAULT_DROPSET_REST_SEC,
      defaultFailureRestSec:
        existing?.defaultFailureRestSec ?? DEFAULT_FAILURE_REST_SEC,
      onboardingCompletedAt: existing?.onboardingCompletedAt ?? nowMs,
      createdAt: existing?.createdAt ?? nowMs,
      updatedAt,
      deletedAt: null,
    };

    await db
      .insert(profiles)
      .values({
        id: record.id,
        userId: record.userId,
        displayName: record.displayName,
        heightCm: record.heightCm,
        weightKg: record.weightKg,
        birthDate: record.birthDate,
        birthDatePrecision: record.birthDatePrecision,
        mifflinVariant: record.mifflinVariant,
        activityLevel: record.activityLevel,
        activityFactor: record.activityFactor,
        goalType: record.goalType,
        goalOffsetKcal: record.goalOffsetKcal,
        calorieTargetKcal: record.calorieTargetKcal,
        isCalorieManualOverride: record.isCalorieManualOverride,
        proteinG: record.proteinG,
        carbsG: record.carbsG,
        fatG: record.fatG,
        isProteinFixed: record.isProteinFixed,
        isCarbsFixed: record.isCarbsFixed,
        isFatFixed: record.isFatFixed,
        defaultWarmupRestSec: record.defaultWarmupRestSec,
        defaultWorkingRestSec: record.defaultWorkingRestSec,
        defaultDropsetRestSec: record.defaultDropsetRestSec,
        defaultFailureRestSec: record.defaultFailureRestSec,
        onboardingCompletedAt: record.onboardingCompletedAt,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        deletedAt: null,
      })
      .onConflictDoUpdate({
        target: profiles.userId,
        set: {
          displayName: record.displayName,
          heightCm: record.heightCm,
          weightKg: record.weightKg,
          birthDate: record.birthDate,
          birthDatePrecision: record.birthDatePrecision,
          mifflinVariant: record.mifflinVariant,
          activityLevel: record.activityLevel,
          activityFactor: record.activityFactor,
          goalType: record.goalType,
          goalOffsetKcal: record.goalOffsetKcal,
          calorieTargetKcal: record.calorieTargetKcal,
          isCalorieManualOverride: record.isCalorieManualOverride,
          proteinG: record.proteinG,
          carbsG: record.carbsG,
          fatG: record.fatG,
          isProteinFixed: record.isProteinFixed,
          isCarbsFixed: record.isCarbsFixed,
          isFatFixed: record.isFatFixed,
          onboardingCompletedAt: record.onboardingCompletedAt,
          updatedAt: record.updatedAt,
          deletedAt: null,
        },
      });

    await enqueueOutboxItem(sqliteDb, {
      userId,
      tableName: 'profiles',
      recordId: record.id,
      operation: 'upsert',
      row: profileToOutboxRow(record),
      nowMs,
      structural: true,
    });

    void import('@/features/widgets/widgetBridge')
      .then((mod) => mod.syncNutritionWidget(userId))
      .catch(() => undefined);

    return record;
  });
}
