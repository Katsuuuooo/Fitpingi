import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';

import { db, runInTransaction } from '@/db/client';
import {
  customExercises,
  exerciseCatalog,
  exerciseTranslationsDe,
  templateExercises,
  templateSets,
  workoutTemplates,
  type CouplingMode,
  type ExerciseSource,
  type LoadMode,
  type MuscleGroup15,
  type SetSide,
  type SetType,
  type SideMode,
} from '@/db/schema';
import { isMuscleGroup15 } from '@/domain/muscles';
import { enqueueOutboxItem, nextMonotonicUpdatedAt } from '@/sync/outbox';
import { triggerBackgroundSync } from '@/sync/syncEngine';

export interface TemplateSummaryItem {
  id: string;
  name: string;
  description: string | null;
  exerciseCount: number;
  muscleTags: MuscleGroup15[];
  primaryMuscles: MuscleGroup15[];
  secondaryMuscles: MuscleGroup15[];
  updatedAt: number;
}

export interface TemplateSetRecord {
  id: string;
  templateExerciseId: string;
  setNumber: number;
  side: SetSide;
  setType: SetType;
  targetWeightKg: number | null;
  targetReps: number | null;
  restSecondsOverride: number | null;
  updatedAt: number;
}

export interface TemplateExerciseDetail {
  id: string;
  templateId: string;
  exerciseSource: ExerciseSource;
  catalogExerciseId: string | null;
  customExerciseId: string | null;
  exerciseName: string;
  primaryMuscles: MuscleGroup15[];
  secondaryMuscles: MuscleGroup15[];
  gifUrl: string | null;
  sortOrder: number;
  defaultLoadMode: LoadMode;
  defaultSideMode: SideMode;
  defaultCouplingMode: CouplingMode;
  restSeconds: number | null;
  sideSwitchRestSeconds: number;
  notes: string | null;
  sets: TemplateSetRecord[];
}

export interface TemplateWithDetails {
  id: string;
  name: string;
  description: string | null;
  isArchived: boolean;
  updatedAt: number;
  primaryMuscles: MuscleGroup15[];
  secondaryMuscles: MuscleGroup15[];
  exercises: TemplateExerciseDetail[];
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

function parseMuscles(json: string | null | undefined): MuscleGroup15[] {
  if (!json) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter(isMuscleGroup15) : [];
  } catch {
    return [];
  }
}

function templateToRow(
  row: typeof workoutTemplates.$inferSelect,
  overrides?: Partial<Record<string, unknown>>,
): Record<string, unknown> {
  return {
    id: row.id,
    user_id: row.userId,
    name: row.name,
    description: row.description,
    is_archived: row.isArchived ? 1 : 0,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    ...overrides,
  };
}

function templateExerciseToRow(
  row: typeof templateExercises.$inferSelect,
  overrides?: Partial<Record<string, unknown>>,
): Record<string, unknown> {
  return {
    id: row.id,
    user_id: row.userId,
    template_id: row.templateId,
    exercise_source: row.exerciseSource,
    catalog_exercise_id: row.catalogExerciseId,
    custom_exercise_id: row.customExerciseId,
    sort_order: row.sortOrder,
    default_load_mode: row.defaultLoadMode,
    default_side_mode: row.defaultSideMode,
    default_coupling_mode: row.defaultCouplingMode,
    rest_seconds: row.restSeconds,
    side_switch_rest_seconds: row.sideSwitchRestSeconds,
    notes: row.notes,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    ...overrides,
  };
}

function templateSetToRow(
  row: typeof templateSets.$inferSelect,
  overrides?: Partial<Record<string, unknown>>,
): Record<string, unknown> {
  return {
    id: row.id,
    user_id: row.userId,
    template_exercise_id: row.templateExerciseId,
    set_number: row.setNumber,
    side: row.side,
    set_type: row.setType,
    target_weight_kg: row.targetWeightKg,
    target_reps: row.targetReps,
    rest_seconds_override: row.restSecondsOverride,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    ...overrides,
  };
}

export async function listTemplates(
  userId: string,
): Promise<TemplateSummaryItem[]> {
  const templates = await db
    .select()
    .from(workoutTemplates)
    .where(
      and(
        eq(workoutTemplates.userId, userId),
        eq(workoutTemplates.isArchived, false),
        isNull(workoutTemplates.deletedAt),
      ),
    )
    .orderBy(desc(workoutTemplates.updatedAt));

  if (templates.length === 0) {
    return [];
  }

  const templateIds = templates.map((t) => t.id);
  const teRows = await db
    .select()
    .from(templateExercises)
    .where(
      and(
        eq(templateExercises.userId, userId),
        inArray(templateExercises.templateId, templateIds),
        isNull(templateExercises.deletedAt),
      ),
    )
    .orderBy(asc(templateExercises.sortOrder));

  const catalogIds = teRows
    .filter((r) => r.catalogExerciseId !== null)
    .map((r) => r.catalogExerciseId as string);
  const customIds = teRows
    .filter((r) => r.customExerciseId !== null)
    .map((r) => r.customExerciseId as string);

  const catMuscles = new Map<
    string,
    { primary: MuscleGroup15[]; secondary: MuscleGroup15[] }
  >();
  if (catalogIds.length > 0) {
    const rows = await db
      .select({
        id: exerciseCatalog.id,
        primaryMusclesJson: exerciseCatalog.primaryMusclesJson,
        secondaryMusclesJson: exerciseCatalog.secondaryMusclesJson,
      })
      .from(exerciseCatalog)
      .where(inArray(exerciseCatalog.id, Array.from(new Set(catalogIds))));
    for (const r of rows) {
      catMuscles.set(r.id, {
        primary: parseMuscles(r.primaryMusclesJson),
        secondary: parseMuscles(r.secondaryMusclesJson),
      });
    }
  }

  const custMuscles = new Map<
    string,
    { primary: MuscleGroup15[]; secondary: MuscleGroup15[] }
  >();
  if (customIds.length > 0) {
    const rows = await db
      .select({
        id: customExercises.id,
        primaryMusclesJson: customExercises.primaryMusclesJson,
        secondaryMusclesJson: customExercises.secondaryMusclesJson,
      })
      .from(customExercises)
      .where(inArray(customExercises.id, Array.from(new Set(customIds))));
    for (const r of rows) {
      custMuscles.set(r.id, {
        primary: parseMuscles(r.primaryMusclesJson),
        secondary: parseMuscles(r.secondaryMusclesJson),
      });
    }
  }

  const byTemplate = new Map<
    string,
    {
      count: number;
      primary: Set<MuscleGroup15>;
      secondary: Set<MuscleGroup15>;
    }
  >();
  for (const r of teRows) {
    const entry = byTemplate.get(r.templateId) ?? {
      count: 0,
      primary: new Set<MuscleGroup15>(),
      secondary: new Set<MuscleGroup15>(),
    };
    entry.count += 1;
    const ms =
      r.exerciseSource === 'catalog' && r.catalogExerciseId
        ? catMuscles.get(r.catalogExerciseId)
        : r.customExerciseId
          ? custMuscles.get(r.customExerciseId)
          : undefined;
    if (ms) {
      for (const m of ms.primary) {
        entry.primary.add(m);
      }
      for (const m of ms.secondary) {
        entry.secondary.add(m);
      }
    }
    byTemplate.set(r.templateId, entry);
  }

  return templates.map((t) => {
    const info = byTemplate.get(t.id);
    const primaryMuscles = info ? Array.from(info.primary) : [];
    const secondaryMuscles = info
      ? Array.from(info.secondary).filter((m) => !info.primary.has(m))
      : [];
    return {
      id: t.id,
      name: t.name,
      description: t.description ?? null,
      exerciseCount: info?.count ?? 0,
      muscleTags: primaryMuscles.slice(0, 4),
      primaryMuscles,
      secondaryMuscles,
      updatedAt: t.updatedAt,
    };
  });
}

export async function getTemplateWithDetails(
  userId: string,
  templateId: string,
): Promise<TemplateWithDetails | null> {
  const rows = await db
    .select()
    .from(workoutTemplates)
    .where(
      and(
        eq(workoutTemplates.id, templateId),
        eq(workoutTemplates.userId, userId),
        isNull(workoutTemplates.deletedAt),
      ),
    )
    .limit(1);
  if (rows.length === 0) {
    return null;
  }
  const tpl = rows[0];

  const exRows = await db
    .select()
    .from(templateExercises)
    .where(
      and(
        eq(templateExercises.templateId, templateId),
        eq(templateExercises.userId, userId),
        isNull(templateExercises.deletedAt),
      ),
    )
    .orderBy(asc(templateExercises.sortOrder));

  const teIds = exRows.map((r) => r.id);
  const setRows =
    teIds.length > 0
      ? await db
          .select()
          .from(templateSets)
          .where(
            and(
              eq(templateSets.userId, userId),
              inArray(templateSets.templateExerciseId, teIds),
              isNull(templateSets.deletedAt),
            ),
          )
          .orderBy(asc(templateSets.setNumber), asc(templateSets.side))
      : [];

  const catalogIds = exRows
    .filter((r) => r.catalogExerciseId !== null)
    .map((r) => r.catalogExerciseId as string);
  const customIds = exRows
    .filter((r) => r.customExerciseId !== null)
    .map((r) => r.customExerciseId as string);

  const catInfo = new Map<
    string,
    {
      nameDe: string;
      primaryMuscles: MuscleGroup15[];
      secondaryMuscles: MuscleGroup15[];
      gifUrl: string | null;
    }
  >();
  if (catalogIds.length > 0) {
    const joined = await db
      .select({
        id: exerciseCatalog.id,
        nameDe: exerciseTranslationsDe.nameDe,
        primaryMusclesJson: exerciseCatalog.primaryMusclesJson,
        secondaryMusclesJson: exerciseCatalog.secondaryMusclesJson,
        gifUrl: exerciseCatalog.gifUrl,
      })
      .from(exerciseCatalog)
      .innerJoin(
        exerciseTranslationsDe,
        eq(exerciseTranslationsDe.exerciseId, exerciseCatalog.id),
      )
      .where(inArray(exerciseCatalog.id, Array.from(new Set(catalogIds))));
    for (const r of joined) {
      catInfo.set(r.id, {
        nameDe: r.nameDe,
        primaryMuscles: parseMuscles(r.primaryMusclesJson),
        secondaryMuscles: parseMuscles(r.secondaryMusclesJson),
        gifUrl: r.gifUrl ?? null,
      });
    }
  }

  const custInfo = new Map<
    string,
    {
      nameDe: string;
      primaryMuscles: MuscleGroup15[];
      secondaryMuscles: MuscleGroup15[];
    }
  >();
  if (customIds.length > 0) {
    const found = await db
      .select({
        id: customExercises.id,
        name: customExercises.name,
        primaryMusclesJson: customExercises.primaryMusclesJson,
        secondaryMusclesJson: customExercises.secondaryMusclesJson,
      })
      .from(customExercises)
      .where(inArray(customExercises.id, Array.from(new Set(customIds))));
    for (const r of found) {
      custInfo.set(r.id, {
        nameDe: r.name,
        primaryMuscles: parseMuscles(r.primaryMusclesJson),
        secondaryMuscles: parseMuscles(r.secondaryMusclesJson),
      });
    }
  }

  const setsByEx = new Map<string, TemplateSetRecord[]>();
  for (const s of setRows) {
    const list = setsByEx.get(s.templateExerciseId) ?? [];
    list.push({
      id: s.id,
      templateExerciseId: s.templateExerciseId,
      setNumber: s.setNumber,
      side: s.side,
      setType: s.setType,
      targetWeightKg: s.targetWeightKg ?? null,
      targetReps: s.targetReps ?? null,
      restSecondsOverride: s.restSecondsOverride ?? null,
      updatedAt: s.updatedAt,
    });
    setsByEx.set(s.templateExerciseId, list);
  }

  const aggregatedPrimary = new Set<MuscleGroup15>();
  const aggregatedSecondary = new Set<MuscleGroup15>();
  const exercises: TemplateExerciseDetail[] = exRows.map((e) => {
    const cat =
      e.exerciseSource === 'catalog' && e.catalogExerciseId
        ? catInfo.get(e.catalogExerciseId)
        : undefined;
    const cust =
      e.exerciseSource !== 'catalog' && e.customExerciseId
        ? custInfo.get(e.customExerciseId)
        : undefined;
    const info = cat ?? cust;
    const primaryMuscles = info?.primaryMuscles ?? [];
    const secondaryMuscles = info?.secondaryMuscles ?? [];
    for (const m of primaryMuscles) aggregatedPrimary.add(m);
    for (const m of secondaryMuscles) aggregatedSecondary.add(m);
    return {
      id: e.id,
      templateId: e.templateId,
      exerciseSource: e.exerciseSource,
      catalogExerciseId: e.catalogExerciseId ?? null,
      customExerciseId: e.customExerciseId ?? null,
      exerciseName: info?.nameDe ?? 'Übung',
      primaryMuscles,
      secondaryMuscles,
      gifUrl: cat?.gifUrl ?? null,
      sortOrder: e.sortOrder,
      defaultLoadMode: e.defaultLoadMode,
      defaultSideMode: e.defaultSideMode,
      defaultCouplingMode: e.defaultCouplingMode,
      restSeconds: e.restSeconds ?? null,
      sideSwitchRestSeconds: e.sideSwitchRestSeconds,
      notes: e.notes ?? null,
      sets: setsByEx.get(e.id) ?? [],
    };
  });

  return {
    id: tpl.id,
    name: tpl.name,
    description: tpl.description ?? null,
    isArchived: tpl.isArchived,
    updatedAt: tpl.updatedAt,
    primaryMuscles: Array.from(aggregatedPrimary),
    secondaryMuscles: Array.from(aggregatedSecondary).filter(
      (m) => !aggregatedPrimary.has(m),
    ),
    exercises,
  };
}

export async function createTemplate(
  userId: string,
  name: string,
  description?: string | null,
  nowMs: number = Date.now(),
): Promise<string> {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    throw new Error('Bitte gib einen Vorlagen-Namen ein.');
  }
  const id = generateId();
  const descClean = description?.trim() || null;

  await runInTransaction(async () => {
    await db.insert(workoutTemplates).values({
      id,
      userId,
      name: trimmed,
      description: descClean,
      isArchived: false,
      createdAt: nowMs,
      updatedAt: nowMs,
      deletedAt: null,
    });
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'workout_templates',
      recordId: id,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: {
        id,
        user_id: userId,
        name: trimmed,
        description: descClean,
        is_archived: 0,
        created_at: nowMs,
        updated_at: nowMs,
        deleted_at: null,
      },
    });
  });

  triggerBackgroundSync(userId);
  return id;
}

export async function updateTemplateMetadata(
  userId: string,
  templateId: string,
  patch: { name?: string; description?: string | null },
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const existing = await db
      .select()
      .from(workoutTemplates)
      .where(
        and(
          eq(workoutTemplates.id, templateId),
          eq(workoutTemplates.userId, userId),
          isNull(workoutTemplates.deletedAt),
        ),
      )
      .limit(1);
    if (existing.length === 0) {
      return;
    }
    const row = existing[0];
    const nextName =
      patch.name !== undefined ? patch.name.trim() || row.name : row.name;
    const nextDesc =
      patch.description !== undefined
        ? patch.description?.trim() || null
        : row.description;
    const updatedAt = nextMonotonicUpdatedAt(row.updatedAt, nowMs);

    await db
      .update(workoutTemplates)
      .set({ name: nextName, description: nextDesc, updatedAt })
      .where(eq(workoutTemplates.id, templateId));

    await enqueueOutboxItem(db, {
      userId,
      tableName: 'workout_templates',
      recordId: templateId,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: templateToRow(row, {
        name: nextName,
        description: nextDesc,
        updated_at: updatedAt,
      }),
    });
  });

  triggerBackgroundSync(userId);
}

export async function deleteTemplate(
  userId: string,
  templateId: string,
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const existing = await db
      .select()
      .from(workoutTemplates)
      .where(
        and(
          eq(workoutTemplates.id, templateId),
          eq(workoutTemplates.userId, userId),
          isNull(workoutTemplates.deletedAt),
        ),
      )
      .limit(1);
    if (existing.length === 0) {
      return;
    }
    const tpl = existing[0];
    const exRows = await db
      .select()
      .from(templateExercises)
      .where(
        and(
          eq(templateExercises.templateId, templateId),
          isNull(templateExercises.deletedAt),
        ),
      );
    const teIds = exRows.map((e) => e.id);
    const setRows =
      teIds.length > 0
        ? await db
            .select()
            .from(templateSets)
            .where(
              and(
                inArray(templateSets.templateExerciseId, teIds),
                isNull(templateSets.deletedAt),
              ),
            )
        : [];

    for (const s of setRows) {
      const ts = nextMonotonicUpdatedAt(s.updatedAt, nowMs);
      await db
        .update(templateSets)
        .set({ deletedAt: ts, updatedAt: ts })
        .where(eq(templateSets.id, s.id));
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'template_sets',
        recordId: s.id,
        operation: 'delete',
        structural: true,
        nowMs,
        row: templateSetToRow(s, { updated_at: ts, deleted_at: ts }),
      });
    }

    for (const e of exRows) {
      const ts = nextMonotonicUpdatedAt(e.updatedAt, nowMs);
      await db
        .update(templateExercises)
        .set({ deletedAt: ts, updatedAt: ts })
        .where(eq(templateExercises.id, e.id));
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'template_exercises',
        recordId: e.id,
        operation: 'delete',
        structural: true,
        nowMs,
        row: templateExerciseToRow(e, { updated_at: ts, deleted_at: ts }),
      });
    }

    const tplTs = nextMonotonicUpdatedAt(tpl.updatedAt, nowMs);
    await db
      .update(workoutTemplates)
      .set({ deletedAt: tplTs, updatedAt: tplTs })
      .where(eq(workoutTemplates.id, templateId));
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'workout_templates',
      recordId: tpl.id,
      operation: 'delete',
      structural: true,
      nowMs,
      row: templateToRow(tpl, { updated_at: tplTs, deleted_at: tplTs }),
    });
  });

  triggerBackgroundSync(userId);
}

export async function addExerciseToTemplate(
  userId: string,
  templateId: string,
  exercise: {
    source: ExerciseSource;
    id: string;
    defaultLoadMode: LoadMode;
    defaultSideMode: SideMode;
    defaultCouplingMode?: CouplingMode;
  },
  initialSetCount = 3,
  nowMs: number = Date.now(),
): Promise<string> {
  const teId = generateId();
  const coupling: CouplingMode = exercise.defaultCouplingMode ?? 'both';

  await runInTransaction(async () => {
    const existing = await db
      .select({ sortOrder: templateExercises.sortOrder })
      .from(templateExercises)
      .where(
        and(
          eq(templateExercises.templateId, templateId),
          isNull(templateExercises.deletedAt),
        ),
      )
      .orderBy(desc(templateExercises.sortOrder))
      .limit(1);

    const sortOrder = existing.length > 0 ? existing[0].sortOrder + 1 : 0;
    const catId = exercise.source === 'catalog' ? exercise.id : null;
    const custId = exercise.source === 'custom' ? exercise.id : null;

    await db.insert(templateExercises).values({
      id: teId,
      userId,
      templateId,
      exerciseSource: exercise.source,
      catalogExerciseId: catId,
      customExerciseId: custId,
      sortOrder,
      defaultLoadMode: exercise.defaultLoadMode,
      defaultSideMode: exercise.defaultSideMode,
      defaultCouplingMode: coupling,
      restSeconds: null,
      sideSwitchRestSeconds: 0,
      notes: null,
      createdAt: nowMs,
      updatedAt: nowMs,
      deletedAt: null,
    });
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'template_exercises',
      recordId: teId,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: {
        id: teId,
        user_id: userId,
        template_id: templateId,
        exercise_source: exercise.source,
        catalog_exercise_id: catId,
        custom_exercise_id: custId,
        sort_order: sortOrder,
        default_load_mode: exercise.defaultLoadMode,
        default_side_mode: exercise.defaultSideMode,
        default_coupling_mode: coupling,
        rest_seconds: null,
        side_switch_rest_seconds: 0,
        notes: null,
        created_at: nowMs,
        updated_at: nowMs,
        deleted_at: null,
      },
    });

    const sides: SetSide[] =
      exercise.defaultSideMode === 'unilateral_split'
        ? ['left', 'right']
        : ['both'];

    for (let setNumber = 1; setNumber <= initialSetCount; setNumber += 1) {
      for (const side of sides) {
        const setId = generateId();
        await db.insert(templateSets).values({
          id: setId,
          userId,
          templateExerciseId: teId,
          setNumber,
          side,
          setType: 'working',
          targetWeightKg: null,
          targetReps: null,
          restSecondsOverride: null,
          createdAt: nowMs,
          updatedAt: nowMs,
          deletedAt: null,
        });
        await enqueueOutboxItem(db, {
          userId,
          tableName: 'template_sets',
          recordId: setId,
          operation: 'upsert',
          structural: true,
          nowMs,
          row: {
            id: setId,
            user_id: userId,
            template_exercise_id: teId,
            set_number: setNumber,
            side,
            set_type: 'working',
            target_weight_kg: null,
            target_reps: null,
            rest_seconds_override: null,
            created_at: nowMs,
            updated_at: nowMs,
            deleted_at: null,
          },
        });
      }
    }
  });

  triggerBackgroundSync(userId);
  return teId;
}

export async function removeTemplateExercise(
  userId: string,
  templateExerciseId: string,
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const existing = await db
      .select()
      .from(templateExercises)
      .where(
        and(
          eq(templateExercises.id, templateExerciseId),
          eq(templateExercises.userId, userId),
          isNull(templateExercises.deletedAt),
        ),
      )
      .limit(1);
    if (existing.length === 0) {
      return;
    }
    const row = existing[0];
    const sets = await db
      .select()
      .from(templateSets)
      .where(
        and(
          eq(templateSets.templateExerciseId, templateExerciseId),
          isNull(templateSets.deletedAt),
        ),
      );
    for (const s of sets) {
      const ts = nextMonotonicUpdatedAt(s.updatedAt, nowMs);
      await db
        .update(templateSets)
        .set({ deletedAt: ts, updatedAt: ts })
        .where(eq(templateSets.id, s.id));
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'template_sets',
        recordId: s.id,
        operation: 'delete',
        structural: true,
        nowMs,
        row: templateSetToRow(s, { updated_at: ts, deleted_at: ts }),
      });
    }
    const teTs = nextMonotonicUpdatedAt(row.updatedAt, nowMs);
    await db
      .update(templateExercises)
      .set({ deletedAt: teTs, updatedAt: teTs })
      .where(eq(templateExercises.id, templateExerciseId));
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'template_exercises',
      recordId: row.id,
      operation: 'delete',
      structural: true,
      nowMs,
      row: templateExerciseToRow(row, { updated_at: teTs, deleted_at: teTs }),
    });
  });

  triggerBackgroundSync(userId);
}

export async function reorderTemplateExercises(
  userId: string,
  templateId: string,
  orderedIds: readonly string[],
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const rows = await db
      .select()
      .from(templateExercises)
      .where(
        and(
          eq(templateExercises.templateId, templateId),
          eq(templateExercises.userId, userId),
          isNull(templateExercises.deletedAt),
        ),
      );
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (let idx = 0; idx < orderedIds.length; idx += 1) {
      const row = byId.get(orderedIds[idx]);
      if (!row || row.sortOrder === idx) {
        continue;
      }
      const ts = nextMonotonicUpdatedAt(row.updatedAt, nowMs);
      await db
        .update(templateExercises)
        .set({ sortOrder: idx, updatedAt: ts })
        .where(eq(templateExercises.id, row.id));
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'template_exercises',
        recordId: row.id,
        operation: 'upsert',
        structural: true,
        nowMs,
        row: templateExerciseToRow(row, { sort_order: idx, updated_at: ts }),
      });
    }
  });

  triggerBackgroundSync(userId);
}

/**
 * Updates template exercise settings, safely converting sets between
 * `bilateral` (`side='both'`) and `unilateral_split` (`left`/`right`) via
 * tombstone-first deletion so `uq_template_sets_active_slot` never collides.
 */
export async function updateTemplateExerciseConfig(
  userId: string,
  templateExerciseId: string,
  patch: {
    defaultLoadMode?: LoadMode;
    defaultSideMode?: SideMode;
    defaultCouplingMode?: CouplingMode;
    restSeconds?: number | null;
    sideSwitchRestSeconds?: number;
  },
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const existing = await db
      .select()
      .from(templateExercises)
      .where(
        and(
          eq(templateExercises.id, templateExerciseId),
          eq(templateExercises.userId, userId),
          isNull(templateExercises.deletedAt),
        ),
      )
      .limit(1);
    if (existing.length === 0) {
      return;
    }
    const row = existing[0];
    const nextLoadMode = patch.defaultLoadMode ?? row.defaultLoadMode;
    const nextSideMode = patch.defaultSideMode ?? row.defaultSideMode;
    const nextCoupling = patch.defaultCouplingMode ?? row.defaultCouplingMode;
    const nextRest =
      patch.restSeconds !== undefined ? patch.restSeconds : row.restSeconds;
    const nextSideSwitchRest =
      patch.sideSwitchRestSeconds !== undefined
        ? Math.max(0, Math.round(patch.sideSwitchRestSeconds))
        : row.sideSwitchRestSeconds;
    const updatedAt = nextMonotonicUpdatedAt(row.updatedAt, nowMs);

    await db
      .update(templateExercises)
      .set({
        defaultLoadMode: nextLoadMode,
        defaultSideMode: nextSideMode,
        defaultCouplingMode: nextCoupling,
        restSeconds: nextRest,
        sideSwitchRestSeconds: nextSideSwitchRest,
        updatedAt,
      })
      .where(eq(templateExercises.id, templateExerciseId));

    await enqueueOutboxItem(db, {
      userId,
      tableName: 'template_exercises',
      recordId: row.id,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: templateExerciseToRow(row, {
        default_load_mode: nextLoadMode,
        default_side_mode: nextSideMode,
        default_coupling_mode: nextCoupling,
        rest_seconds: nextRest,
        side_switch_rest_seconds: nextSideSwitchRest,
        updated_at: updatedAt,
      }),
    });

    if (nextSideMode !== row.defaultSideMode) {
      const currentSets = await db
        .select()
        .from(templateSets)
        .where(
          and(
            eq(templateSets.templateExerciseId, templateExerciseId),
            isNull(templateSets.deletedAt),
          ),
        )
        .orderBy(asc(templateSets.setNumber), asc(templateSets.side));

      const grouped = new Map<
        number,
        {
          setType: SetType;
          weight: number | null;
          reps: number | null;
          rest: number | null;
        }
      >();
      for (const s of currentSets) {
        if (!grouped.has(s.setNumber)) {
          grouped.set(s.setNumber, {
            setType: s.setType,
            weight: s.targetWeightKg ?? null,
            reps: s.targetReps ?? null,
            rest: s.restSecondsOverride ?? null,
          });
        }
      }

      // Tombstone old rows BEFORE inserting converted rows.
      for (const s of currentSets) {
        const ts = nextMonotonicUpdatedAt(s.updatedAt, nowMs);
        await db
          .update(templateSets)
          .set({ deletedAt: ts, updatedAt: ts })
          .where(eq(templateSets.id, s.id));
        await enqueueOutboxItem(db, {
          userId,
          tableName: 'template_sets',
          recordId: s.id,
          operation: 'delete',
          structural: true,
          nowMs,
          row: templateSetToRow(s, { updated_at: ts, deleted_at: ts }),
        });
      }

      const targetSides: SetSide[] =
        nextSideMode === 'unilateral_split' ? ['left', 'right'] : ['both'];
      for (const [setNumber, seed] of grouped.entries()) {
        for (const side of targetSides) {
          const newId = generateId();
          await db.insert(templateSets).values({
            id: newId,
            userId,
            templateExerciseId,
            setNumber,
            side,
            setType: seed.setType,
            targetWeightKg: seed.weight,
            targetReps: seed.reps,
            restSecondsOverride: seed.rest,
            createdAt: nowMs,
            updatedAt: nowMs,
            deletedAt: null,
          });
          await enqueueOutboxItem(db, {
            userId,
            tableName: 'template_sets',
            recordId: newId,
            operation: 'upsert',
            structural: true,
            nowMs,
            row: {
              id: newId,
              user_id: userId,
              template_exercise_id: templateExerciseId,
              set_number: setNumber,
              side,
              set_type: seed.setType,
              target_weight_kg: seed.weight,
              target_reps: seed.reps,
              rest_seconds_override: seed.rest,
              created_at: nowMs,
              updated_at: nowMs,
              deleted_at: null,
            },
          });
        }
      }
    }
  });

  triggerBackgroundSync(userId);
}

export async function addTemplateSet(
  userId: string,
  templateExerciseId: string,
  sideMode: SideMode,
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const existing = await db
      .select()
      .from(templateSets)
      .where(
        and(
          eq(templateSets.templateExerciseId, templateExerciseId),
          isNull(templateSets.deletedAt),
        ),
      )
      .orderBy(desc(templateSets.setNumber));

    const maxSet = existing.length > 0 ? existing[0].setNumber : 0;
    const nextNumber = maxSet + 1;
    const lastTemplate = existing[0];
    const sides: SetSide[] =
      sideMode === 'unilateral_split' ? ['left', 'right'] : ['both'];

    for (const side of sides) {
      const id = generateId();
      await db.insert(templateSets).values({
        id,
        userId,
        templateExerciseId,
        setNumber: nextNumber,
        side,
        setType: 'working',
        targetWeightKg: lastTemplate?.targetWeightKg ?? null,
        targetReps: lastTemplate?.targetReps ?? null,
        restSecondsOverride: null,
        createdAt: nowMs,
        updatedAt: nowMs,
        deletedAt: null,
      });
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'template_sets',
        recordId: id,
        operation: 'upsert',
        structural: true,
        nowMs,
        row: {
          id,
          user_id: userId,
          template_exercise_id: templateExerciseId,
          set_number: nextNumber,
          side,
          set_type: 'working',
          target_weight_kg: lastTemplate?.targetWeightKg ?? null,
          target_reps: lastTemplate?.targetReps ?? null,
          rest_seconds_override: null,
          created_at: nowMs,
          updated_at: nowMs,
          deleted_at: null,
        },
      });
    }
  });

  triggerBackgroundSync(userId);
}

export async function removeTemplateSetBlock(
  userId: string,
  templateExerciseId: string,
  setNumber: number,
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const allSets = await db
      .select()
      .from(templateSets)
      .where(
        and(
          eq(templateSets.templateExerciseId, templateExerciseId),
          eq(templateSets.userId, userId),
          isNull(templateSets.deletedAt),
        ),
      )
      .orderBy(asc(templateSets.setNumber), asc(templateSets.side));

    for (const s of allSets) {
      if (s.setNumber === setNumber) {
        const ts = nextMonotonicUpdatedAt(s.updatedAt, nowMs);
        await db
          .update(templateSets)
          .set({ deletedAt: ts, updatedAt: ts })
          .where(eq(templateSets.id, s.id));
        await enqueueOutboxItem(db, {
          userId,
          tableName: 'template_sets',
          recordId: s.id,
          operation: 'delete',
          structural: true,
          nowMs,
          row: templateSetToRow(s, { updated_at: ts, deleted_at: ts }),
        });
      }
    }

    // Renumber remaining set blocks cleanly starting at 1.
    const remaining = allSets.filter((s) => s.setNumber !== setNumber);
    const oldNums = Array.from(new Set(remaining.map((s) => s.setNumber))).sort(
      (a, b) => a - b,
    );
    const numMap = new Map<number, number>();
    oldNums.forEach((oldNum, idx) => {
      numMap.set(oldNum, idx + 1);
    });

    for (const s of remaining) {
      const targetNum = numMap.get(s.setNumber) ?? s.setNumber;
      if (targetNum === s.setNumber) {
        continue;
      }
      const ts = nextMonotonicUpdatedAt(s.updatedAt, nowMs);
      await db
        .update(templateSets)
        .set({ setNumber: targetNum, updatedAt: ts })
        .where(eq(templateSets.id, s.id));
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'template_sets',
        recordId: s.id,
        operation: 'upsert',
        structural: true,
        nowMs,
        row: templateSetToRow(s, { set_number: targetNum, updated_at: ts }),
      });
    }
  });

  triggerBackgroundSync(userId);
}

export async function updateTemplateSetBlock(
  userId: string,
  templateExerciseId: string,
  setNumber: number,
  patch: {
    setType?: SetType;
    targetWeightKg?: number | null;
    targetReps?: number | null;
    restSecondsOverride?: number | null;
  },
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const sets = await db
      .select()
      .from(templateSets)
      .where(
        and(
          eq(templateSets.templateExerciseId, templateExerciseId),
          eq(templateSets.setNumber, setNumber),
          eq(templateSets.userId, userId),
          isNull(templateSets.deletedAt),
        ),
      );
    for (const s of sets) {
      const nextSetType = patch.setType ?? s.setType;
      const nextWeight =
        patch.targetWeightKg !== undefined
          ? patch.targetWeightKg
          : s.targetWeightKg;
      const nextReps =
        patch.targetReps !== undefined ? patch.targetReps : s.targetReps;
      const nextRest =
        patch.restSecondsOverride !== undefined
          ? patch.restSecondsOverride
          : s.restSecondsOverride;
      const ts = nextMonotonicUpdatedAt(s.updatedAt, nowMs);

      await db
        .update(templateSets)
        .set({
          setType: nextSetType,
          targetWeightKg: nextWeight,
          targetReps: nextReps,
          restSecondsOverride: nextRest,
          updatedAt: ts,
        })
        .where(eq(templateSets.id, s.id));

      await enqueueOutboxItem(db, {
        userId,
        tableName: 'template_sets',
        recordId: s.id,
        operation: 'upsert',
        structural: true,
        nowMs,
        row: templateSetToRow(s, {
          set_type: nextSetType,
          target_weight_kg: nextWeight,
          target_reps: nextReps,
          rest_seconds_override: nextRest,
          updated_at: ts,
        }),
      });
    }
  });

  triggerBackgroundSync(userId);
}
