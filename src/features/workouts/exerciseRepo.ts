import { and, asc, eq, isNull } from 'drizzle-orm';

import { db, runInTransaction } from '@/db/client';
import { searchExercisesFts } from '@/db/fts';
import {
  customExercises,
  exerciseCatalog,
  exerciseTranslationsDe,
  type CouplingMode,
  type ExerciseSource,
  type LoadMode,
  type MuscleGroup15,
  type SideMode,
} from '@/db/schema';
import { isMuscleGroup15 } from '@/domain/muscles';
import {
  getExercisePopularityScore,
  rankExercises,
} from '@/domain/workouts/exercisePopularity';
import { enqueueOutboxItem, nextMonotonicUpdatedAt } from '@/sync/outbox';
import { triggerBackgroundSync } from '@/sync/syncEngine';
import {
  fromCommunityCatalogId,
  publishCommunityExercise,
  softDeleteCommunityExercise,
} from './communityExerciseService';

export interface ExerciseListItem {
  key: string;
  source: ExerciseSource;
  id: string;
  nameDe: string;
  nameEn: string;
  aliases: string;
  equipment: string;
  primaryMuscles: MuscleGroup15[];
  secondaryMuscles: MuscleGroup15[];
  defaultLoadMode: LoadMode;
  defaultSideMode: SideMode;
  defaultCouplingMode: CouplingMode;
  gifUrl: string | null;
  popularityScore?: number;
  isCommunity?: boolean;
}

export interface ExerciseDetails extends ExerciseListItem {
  instructionsDe: string[];
  instructionsEn: string[];
  notes: string | null;
}

export interface CreateCustomExerciseInput {
  name: string;
  aliases?: string;
  equipment?: string | null;
  primaryMuscles: MuscleGroup15[];
  secondaryMuscles?: MuscleGroup15[];
  defaultLoadMode: LoadMode;
  defaultSideMode: SideMode;
  defaultCouplingMode?: CouplingMode;
  notes?: string | null;
  shareWithCommunity?: boolean;
}

function generateId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') {
    return c.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function parseMusclesJson(json: string): MuscleGroup15[] {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(isMuscleGroup15);
  } catch {
    return [];
  }
}

function parseStringArrayJson(json: string): string[] {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.map((v) => String(v));
  } catch {
    return [];
  }
}

function matchesMuscleFilter(
  item: ExerciseListItem,
  muscleFilter: MuscleGroup15 | null | undefined,
): boolean {
  if (!muscleFilter) {
    return true;
  }
  return (
    item.primaryMuscles.includes(muscleFilter) ||
    item.secondaryMuscles.includes(muscleFilter)
  );
}

/**
 * Offline 0-ms exercise search combining bundled ExerciseDB v1 entries and
 * the user's `custom_exercises`. Uses dual-folded FTS5 (`exercises_fts`) when
 * `rawQuery` is non-empty.
 */
export async function searchExercises(
  userId: string,
  rawQuery: string,
  muscleFilter?: MuscleGroup15 | null,
  limit = 60,
): Promise<ExerciseListItem[]> {
  const trimmed = rawQuery.trim();
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));

  const customRows = await db
    .select()
    .from(customExercises)
    .where(
      and(eq(customExercises.userId, userId), isNull(customExercises.deletedAt)),
    )
    .orderBy(asc(customExercises.name));

  const customById = new Map<string, ExerciseListItem>();
  for (const row of customRows) {
    customById.set(row.id, {
      key: `custom:${row.id}`,
      source: 'custom',
      id: row.id,
      nameDe: row.name,
      nameEn: '',
      aliases: row.aliases,
      equipment: row.equipment ?? 'Eigenes Gerät',
      primaryMuscles: parseMusclesJson(row.primaryMusclesJson),
      secondaryMuscles: parseMusclesJson(row.secondaryMusclesJson),
      defaultLoadMode: row.defaultLoadMode,
      defaultSideMode: row.defaultSideMode,
      defaultCouplingMode: row.defaultCouplingMode,
      gifUrl: null,
    });
  }

  const catalogRows = await db
    .select({
      id: exerciseCatalog.id,
      nameEn: exerciseCatalog.nameEn,
      equipment: exerciseCatalog.equipment,
      gifUrl: exerciseCatalog.gifUrl,
      primaryMusclesJson: exerciseCatalog.primaryMusclesJson,
      secondaryMusclesJson: exerciseCatalog.secondaryMusclesJson,
      suggestedLoadMode: exerciseCatalog.suggestedLoadMode,
      suggestedSideMode: exerciseCatalog.suggestedSideMode,
      nameDe: exerciseTranslationsDe.nameDe,
      aliasesDe: exerciseTranslationsDe.aliasesDe,
    })
    .from(exerciseCatalog)
    .innerJoin(
      exerciseTranslationsDe,
      eq(exerciseTranslationsDe.exerciseId, exerciseCatalog.id),
    )
    .orderBy(asc(exerciseTranslationsDe.nameDe));

  const catalogById = new Map<string, ExerciseListItem>();
  for (const row of catalogRows) {
    const communityRawId = fromCommunityCatalogId(row.id);
    if (communityRawId !== null && customById.has(communityRawId)) {
      continue;
    }
    catalogById.set(row.id, {
      key: `catalog:${row.id}`,
      source: 'catalog',
      id: row.id,
      nameDe: row.nameDe,
      nameEn: row.nameEn,
      aliases: row.aliasesDe,
      equipment: row.equipment,
      primaryMuscles: parseMusclesJson(row.primaryMusclesJson),
      secondaryMuscles: parseMusclesJson(row.secondaryMusclesJson),
      defaultLoadMode: row.suggestedLoadMode,
      defaultSideMode: row.suggestedSideMode,
      defaultCouplingMode: 'both',
      gifUrl: row.gifUrl ?? null,
      isCommunity: communityRawId !== null,
      popularityScore: getExercisePopularityScore({
        nameEn: row.nameEn,
        nameDe: row.nameDe,
        equipment: row.equipment,
        primaryMuscles: parseMusclesJson(row.primaryMusclesJson),
        source: 'catalog',
      }),
    });
  }

  if (trimmed.length === 0) {
    const combined: ExerciseListItem[] = [];
    for (const item of customById.values()) {
      if (matchesMuscleFilter(item, muscleFilter)) {
        combined.push(item);
      }
    }
    for (const item of catalogById.values()) {
      if (matchesMuscleFilter(item, muscleFilter)) {
        combined.push(item);
      }
    }
    return rankExercises(combined, '').slice(0, safeLimit);
  }

  // Pull a wide FTS window so popular staples are never cut off before ranking.
  const ftsLimit = Math.min(500, Math.max(200, safeLimit * 5));
  const hits = searchExercisesFts(db, userId, trimmed, ftsLimit);
  const candidates: ExerciseListItem[] = [];
  for (const hit of hits) {
    const item =
      hit.source === 'custom'
        ? customById.get(hit.exerciseKey)
        : catalogById.get(hit.exerciseKey);
    if (item && matchesMuscleFilter(item, muscleFilter)) {
      candidates.push(item);
    }
  }
  return rankExercises(candidates, trimmed).slice(0, safeLimit);
}

export async function getExerciseDetails(
  userId: string,
  source: ExerciseSource,
  id: string,
): Promise<ExerciseDetails | null> {
  if (source === 'custom') {
    const rows = await db
      .select()
      .from(customExercises)
      .where(
        and(
          eq(customExercises.id, id),
          eq(customExercises.userId, userId),
          isNull(customExercises.deletedAt),
        ),
      )
      .limit(1);
    if (rows.length === 0) {
      return null;
    }
    const row = rows[0];
    return {
      key: `custom:${row.id}`,
      source: 'custom',
      id: row.id,
      nameDe: row.name,
      nameEn: '',
      aliases: row.aliases,
      equipment: row.equipment ?? 'Eigenes Gerät',
      primaryMuscles: parseMusclesJson(row.primaryMusclesJson),
      secondaryMuscles: parseMusclesJson(row.secondaryMusclesJson),
      defaultLoadMode: row.defaultLoadMode,
      defaultSideMode: row.defaultSideMode,
      defaultCouplingMode: row.defaultCouplingMode,
      gifUrl: null,
      instructionsDe: [],
      instructionsEn: [],
      notes: row.notes ?? null,
    };
  }

  const rows = await db
    .select({
      id: exerciseCatalog.id,
      nameEn: exerciseCatalog.nameEn,
      equipment: exerciseCatalog.equipment,
      gifUrl: exerciseCatalog.gifUrl,
      primaryMusclesJson: exerciseCatalog.primaryMusclesJson,
      secondaryMusclesJson: exerciseCatalog.secondaryMusclesJson,
      instructionsEnJson: exerciseCatalog.instructionsEnJson,
      suggestedLoadMode: exerciseCatalog.suggestedLoadMode,
      suggestedSideMode: exerciseCatalog.suggestedSideMode,
      nameDe: exerciseTranslationsDe.nameDe,
      aliasesDe: exerciseTranslationsDe.aliasesDe,
      instructionsDeJson: exerciseTranslationsDe.instructionsDeJson,
    })
    .from(exerciseCatalog)
    .innerJoin(
      exerciseTranslationsDe,
      eq(exerciseTranslationsDe.exerciseId, exerciseCatalog.id),
    )
    .where(eq(exerciseCatalog.id, id))
    .limit(1);

  if (rows.length === 0) {
    return null;
  }
  const row = rows[0];
  return {
    key: `catalog:${row.id}`,
    source: 'catalog',
    id: row.id,
    nameDe: row.nameDe,
    nameEn: row.nameEn,
    aliases: row.aliasesDe,
    equipment: row.equipment,
    primaryMuscles: parseMusclesJson(row.primaryMusclesJson),
    secondaryMuscles: parseMusclesJson(row.secondaryMusclesJson),
    defaultLoadMode: row.suggestedLoadMode,
    defaultSideMode: row.suggestedSideMode,
    defaultCouplingMode: 'both',
    gifUrl: row.gifUrl ?? null,
    instructionsDe: parseStringArrayJson(row.instructionsDeJson),
    instructionsEn: parseStringArrayJson(row.instructionsEnJson),
    notes: null,
  };
}

export async function createCustomExercise(
  userId: string,
  input: CreateCustomExerciseInput,
  nowMs: number = Date.now(),
): Promise<ExerciseListItem> {
  const trimmedName = input.name.trim();
  if (trimmedName.length === 0) {
    throw new Error('Bitte gib einen Übungsnamen ein.');
  }
  const primary = Array.from(new Set(input.primaryMuscles)).filter(
    isMuscleGroup15,
  );
  if (primary.length === 0) {
    throw new Error('Bitte wähle mindestens eine primäre Muskelgruppe.');
  }
  const primarySet = new Set<MuscleGroup15>(primary);
  const secondary = Array.from(new Set(input.secondaryMuscles ?? [])).filter(
    (m) => isMuscleGroup15(m) && !primarySet.has(m),
  );

  const id = generateId();
  const aliases = (input.aliases ?? '').trim();
  const equipment = input.equipment?.trim() || null;
  const notes = input.notes?.trim() || null;
  const couplingMode: CouplingMode = input.defaultCouplingMode ?? 'both';
  const primaryJson = JSON.stringify(primary);
  const secondaryJson = JSON.stringify(secondary);

  await runInTransaction(async () => {
    await db.insert(customExercises).values({
      id,
      userId,
      name: trimmedName,
      aliases,
      equipment,
      primaryMusclesJson: primaryJson,
      secondaryMusclesJson: secondaryJson,
      defaultLoadMode: input.defaultLoadMode,
      defaultSideMode: input.defaultSideMode,
      defaultCouplingMode: couplingMode,
      notes,
      createdAt: nowMs,
      updatedAt: nowMs,
      deletedAt: null,
    });

    await enqueueOutboxItem(db, {
      userId,
      tableName: 'custom_exercises',
      recordId: id,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: {
        id,
        user_id: userId,
        name: trimmedName,
        aliases,
        equipment,
        primary_muscles_json: primaryJson,
        secondary_muscles_json: secondaryJson,
        default_load_mode: input.defaultLoadMode,
        default_side_mode: input.defaultSideMode,
        default_coupling_mode: couplingMode,
        notes,
        created_at: nowMs,
        updated_at: nowMs,
        deleted_at: null,
      },
    });
  });

  triggerBackgroundSync(userId);

  if (input.shareWithCommunity) {
    void publishCommunityExercise({
      id,
      creatorUserId: userId,
      name: trimmedName,
      aliases,
      equipment,
      primaryMuscles: primary,
      secondaryMuscles: secondary,
      defaultLoadMode: input.defaultLoadMode,
      defaultSideMode: input.defaultSideMode,
      defaultCouplingMode: couplingMode,
      notes,
      createdAt: nowMs,
      updatedAt: nowMs,
    });
  }

  return {
    key: `custom:${id}`,
    source: 'custom',
    id,
    nameDe: trimmedName,
    nameEn: '',
    aliases,
    equipment: equipment ?? 'Eigenes Gerät',
    primaryMuscles: primary,
    secondaryMuscles: secondary,
    defaultLoadMode: input.defaultLoadMode,
    defaultSideMode: input.defaultSideMode,
    defaultCouplingMode: couplingMode,
    gifUrl: null,
  };
}

export async function softDeleteCustomExercise(
  userId: string,
  exerciseId: string,
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const existing = await db
      .select()
      .from(customExercises)
      .where(
        and(
          eq(customExercises.id, exerciseId),
          eq(customExercises.userId, userId),
          isNull(customExercises.deletedAt),
        ),
      )
      .limit(1);
    if (existing.length === 0) {
      return;
    }
    const row = existing[0];
    const updatedAt = nextMonotonicUpdatedAt(row.updatedAt, nowMs);
    await db
      .update(customExercises)
      .set({ deletedAt: updatedAt, updatedAt })
      .where(eq(customExercises.id, exerciseId));

    await enqueueOutboxItem(db, {
      userId,
      tableName: 'custom_exercises',
      recordId: exerciseId,
      operation: 'delete',
      structural: true,
      nowMs,
      row: {
        id: row.id,
        user_id: row.userId,
        name: row.name,
        aliases: row.aliases,
        equipment: row.equipment,
        primary_muscles_json: row.primaryMusclesJson,
        secondary_muscles_json: row.secondaryMusclesJson,
        default_load_mode: row.defaultLoadMode,
        default_side_mode: row.defaultSideMode,
        default_coupling_mode: row.defaultCouplingMode,
        notes: row.notes,
        created_at: row.createdAt,
        updated_at: updatedAt,
        deleted_at: updatedAt,
      },
    });
  });

  triggerBackgroundSync(userId);
  void softDeleteCommunityExercise(userId, exerciseId, nowMs);
}
