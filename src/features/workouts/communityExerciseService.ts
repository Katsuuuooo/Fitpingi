import { eq } from 'drizzle-orm';

import { db, runInTransaction } from '@/db/client';
import {
  exerciseCatalog,
  exerciseTranslationsDe,
} from '@/db/schema';
import {
  COMMUNITY_PROVIDER,
  normalizeCommunityExerciseRow,
  toCommunityCatalogId,
  type NormalizedCommunityExercise,
} from '@/domain/workouts/communityExercises';
import {
  getPendingCommunityExercisesJson,
  setPendingCommunityExercisesJson,
  type PendingCommunityExerciseRecord,
} from '@/storage/mmkv';
import { getSupabaseClientOrNull } from '@/sync/supabaseClient';

export {
  COMMUNITY_ID_PREFIX,
  COMMUNITY_PROVIDER,
  fromCommunityCatalogId,
  normalizeCommunityExerciseRow,
  toCommunityCatalogId,
  type NormalizedCommunityExercise,
} from '@/domain/workouts/communityExercises';

function enqueuePendingCommunityExercise(
  item: PendingCommunityExerciseRecord,
): void {
  const existing = getPendingCommunityExercisesJson().filter(
    (entry) => entry.id !== item.id,
  );
  setPendingCommunityExercisesJson([...existing, item]);
}

async function upsertRemoteCommunityExercise(
  item: PendingCommunityExerciseRecord,
): Promise<boolean> {
  const supabase = getSupabaseClientOrNull();
  if (!supabase) {
    return false;
  }
  const { error } = await supabase.from('community_exercises').upsert(
    {
      id: item.id,
      creator_user_id: item.creatorUserId,
      name: item.name,
      aliases: item.aliases,
      equipment: item.equipment,
      primary_muscles: item.primaryMuscles,
      secondary_muscles: item.secondaryMuscles,
      default_load_mode: item.defaultLoadMode,
      default_side_mode: item.defaultSideMode,
      default_coupling_mode: item.defaultCouplingMode,
      notes: item.notes,
      created_at: new Date(item.createdAt).toISOString(),
      updated_at: new Date(item.updatedAt).toISOString(),
      deleted_at: null,
    },
    { onConflict: 'id' },
  );
  return !error;
}

/**
 * Publishes a custom exercise to Supabase `public.community_exercises`.
 * Falls back to a local MMKV retry queue when offline or if the request fails.
 */
export async function publishCommunityExercise(
  item: PendingCommunityExerciseRecord,
): Promise<boolean> {
  try {
    const ok = await upsertRemoteCommunityExercise(item);
    if (!ok) {
      enqueuePendingCommunityExercise(item);
    }
    return ok;
  } catch {
    enqueuePendingCommunityExercise(item);
    return false;
  }
}

export async function softDeleteCommunityExercise(
  userId: string,
  exerciseId: string,
  nowMs: number = Date.now(),
): Promise<void> {
  const pending = getPendingCommunityExercisesJson();
  if (pending.some((p) => p.id === exerciseId)) {
    setPendingCommunityExercisesJson(pending.filter((p) => p.id !== exerciseId));
  }
  const supabase = getSupabaseClientOrNull();
  if (!supabase) {
    return;
  }
  try {
    const iso = new Date(nowMs).toISOString();
    await supabase
      .from('community_exercises')
      .update({ deleted_at: iso, updated_at: iso })
      .eq('id', exerciseId)
      .eq('creator_user_id', userId);
  } catch {
    // Non-fatal offline.
  }
}

async function flushPendingCommunityExercises(): Promise<void> {
  const pending = getPendingCommunityExercisesJson();
  if (pending.length === 0) {
    return;
  }
  const remaining: PendingCommunityExerciseRecord[] = [];
  for (const item of pending) {
    try {
      const ok = await upsertRemoteCommunityExercise(item);
      if (!ok) {
        remaining.push(item);
      }
    } catch {
      remaining.push(item);
    }
  }
  setPendingCommunityExercisesJson(remaining);
}

/**
 * Flushes any queued community uploads and pulls all active community-shared
 * exercises into local SQLite (`exercise_catalog` + `exercise_translations_de`)
 * so FTS5 search stays instant and offline-capable.
 */
export async function syncCommunityExercises(): Promise<{
  syncedCount: number;
  changed: boolean;
}> {
  const supabase = getSupabaseClientOrNull();
  if (!supabase) {
    return { syncedCount: 0, changed: false };
  }

  try {
    await flushPendingCommunityExercises();

    const { data, error } = await supabase
      .from('community_exercises')
      .select(
        'id, creator_user_id, name, aliases, equipment, primary_muscles, secondary_muscles, default_load_mode, default_side_mode, default_coupling_mode, notes',
      )
      .is('deleted_at', null)
      .limit(1000);

    if (error || !Array.isArray(data)) {
      return { syncedCount: 0, changed: false };
    }

    const normalized: NormalizedCommunityExercise[] = [];
    for (const raw of data) {
      if (raw && typeof raw === 'object') {
        const parsed = normalizeCommunityExerciseRow(
          raw as Record<string, unknown>,
        );
        if (parsed) {
          normalized.push(parsed);
        }
      }
    }

    const activeCatalogIds = new Set(
      normalized.map((ex) => toCommunityCatalogId(ex.id)),
    );
    let changed = false;

    await runInTransaction(async () => {
      const existingRows = await db
        .select({ id: exerciseCatalog.id })
        .from(exerciseCatalog)
        .where(eq(exerciseCatalog.provider, COMMUNITY_PROVIDER));

      for (const ex of normalized) {
        const catId = toCommunityCatalogId(ex.id);
        const primaryJson = JSON.stringify(ex.primaryMuscles);
        const secondaryJson = JSON.stringify(ex.secondaryMuscles);
        const instrDeJson = ex.notes ? JSON.stringify([ex.notes]) : '[]';

        await db
          .insert(exerciseCatalog)
          .values({
            id: catId,
            provider: COMMUNITY_PROVIDER,
            externalId: ex.id,
            nameEn: '',
            bodyPartEn: 'community',
            equipment: ex.equipment,
            gifUrl: null,
            primaryMusclesJson: primaryJson,
            secondaryMusclesJson: secondaryJson,
            rawTargetMusclesJson: '[]',
            rawSecondaryMusclesJson: '[]',
            instructionsEnJson: '[]',
            suggestedLoadMode: ex.defaultLoadMode,
            suggestedSideMode: ex.defaultSideMode,
            catalogVersion: 1,
          })
          .onConflictDoUpdate({
            target: exerciseCatalog.id,
            set: {
              equipment: ex.equipment,
              primaryMusclesJson: primaryJson,
              secondaryMusclesJson: secondaryJson,
              suggestedLoadMode: ex.defaultLoadMode,
              suggestedSideMode: ex.defaultSideMode,
            },
          });

        await db
          .insert(exerciseTranslationsDe)
          .values({
            exerciseId: catId,
            nameDe: ex.name,
            aliasesDe: ex.aliases,
            instructionsDeJson: instrDeJson,
          })
          .onConflictDoUpdate({
            target: exerciseTranslationsDe.exerciseId,
            set: {
              nameDe: ex.name,
              aliasesDe: ex.aliases,
              instructionsDeJson: instrDeJson,
            },
          });
      }

      // Remove translations for deleted remote community exercises so they drop out of FTS5
      // while preserving `exercise_catalog` rows for historical FK integrity.
      for (const row of existingRows) {
        if (!activeCatalogIds.has(row.id)) {
          await db
            .delete(exerciseTranslationsDe)
            .where(eq(exerciseTranslationsDe.exerciseId, row.id));
          changed = true;
        }
      }

      if (normalized.length > 0 && existingRows.length !== normalized.length) {
        changed = true;
      }
    });

    return { syncedCount: normalized.length, changed };
  } catch {
    return { syncedCount: 0, changed: false };
  }
}
