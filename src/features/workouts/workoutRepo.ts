import { and, asc, desc, eq, inArray, isNull, ne } from 'drizzle-orm';

import { db, runInTransaction } from '@/db/client';
import {
  customExercises,
  exerciseCatalog,
  sessionExercises,
  templateExercises,
  templateSets,
  workoutSessions,
  workoutSets,
  type CouplingMode,
  type ExerciseSource,
  type LoadMode,
  type MuscleGroup15,
  type SetSide,
  type SetType,
  type SideMode,
  type TimerKind,
  type WorkoutSessionStatus,
} from '@/db/schema';
import { computeLogicalDate } from '@/domain/date/logicalDate';
import { isMuscleGroup15 } from '@/domain/muscles';
import {
  applySplitFieldEdit,
  applySplitPriorCopy,
  normalizeReps,
  normalizeWeightKg,
  type SplitEditableField,
  type SplitSetPair,
  type SplitSide,
} from '@/domain/workouts/couplingState';
import {
  buildExerciseNoteKey,
  consumeNextOnlyNotesForCompletedSession,
  deleteExerciseNote,
  resolveExerciseNoteForSession,
  upsertExerciseNote,
  type ExerciseNoteScope,
  type ResolvedExerciseNote,
} from '@/domain/workouts/exerciseNotes';
import {
  computeWorkoutMuscleHeatmap,
} from '@/domain/workouts/muscleHeatmap';
import {
  calculateExerciseVolumeKg,
  evaluateSessionExercisePrs,
  type DetectedPr,
} from '@/domain/workouts/prAndVolume';
import {
  matchPriorSets,
  type PriorMatchableSet,
  type PriorSetMatch,
} from '@/domain/workouts/priorMatching';
import {
  getExerciseNotesMap,
  isSessionAutoFinished,
  isSessionPendingStart,
  markSessionAutoFinished,
  MMKV_KEYS,
  setExerciseNotesMap,
  setPendingStartSessionId,
  userStateStorage,
} from '@/storage/mmkv';
import { emitActiveWorkoutChanged } from './activeWorkoutEvents';
import { enqueueOutboxItem, nextMonotonicUpdatedAt } from '@/sync/outbox';
import { triggerBackgroundSync } from '@/sync/syncEngine';

export interface ActiveSetRecord {
  id: string;
  sessionExerciseId: string;
  setNumber: number;
  side: SetSide;
  setType: SetType;
  weightKg: number | null;
  reps: number | null;
  restSecondsOverride: number | null;
  isCompleted: boolean;
  completedAt: number | null;
  prior: PriorSetMatch | null;
  prs: DetectedPr[];
}

export interface ActiveExerciseDetail {
  id: string;
  sessionId: string;
  exerciseSource: ExerciseSource;
  catalogExerciseId: string | null;
  customExerciseId: string | null;
  exerciseNameSnapshot: string;
  primaryMuscles: MuscleGroup15[];
  secondaryMuscles: MuscleGroup15[];
  gifUrl: string | null;
  sortOrder: number;
  loadMode: LoadMode;
  sideMode: SideMode;
  couplingMode: CouplingMode;
  restSeconds: number | null;
  sideSwitchRestSeconds: number;
  notes: string | null;
  exerciseNote: ResolvedExerciseNote | null;
  sets: ActiveSetRecord[];
  volumeKg: number | null;
}

export interface ActiveSessionDetail {
  id: string;
  templateId: string | null;
  title: string;
  status: WorkoutSessionStatus;
  startedAt: number;
  logicalDate: string;
  completedAt: number | null;
  timerEndsAtMs: number | null;
  timerTotalSeconds: number | null;
  timerActiveSetId: string | null;
  timerKind: TimerKind | null;
  exercises: ActiveExerciseDetail[];
}

export interface RecentSessionSummary {
  id: string;
  title: string;
  logicalDate: string;
  startedAt: number;
  completedAt: number | null;
  durationSec: number;
  exerciseCount: number;
  totalVolumeKg: number;
  autoFinished?: boolean;
}

export interface SessionSummaryDetail extends RecentSessionSummary {
  exercises: {
    id: string;
    name: string;
    loadMode: LoadMode;
    sideMode: SideMode;
    completedBlocks: number;
    totalBlocks: number;
    volumeKg: number | null;
    prs: DetectedPr[];
  }[];
  primaryMuscles: MuscleGroup15[];
  secondaryMuscles: MuscleGroup15[];
  muscleIntensities: Partial<Record<MuscleGroup15, number>>;
  totalPrCount: number;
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

let liveWorkoutDebounceTimer: ReturnType<typeof setTimeout> | null = null;

function initLiveShareDefaultIfOptedIn(sessionId: string): void {
  void import('@/storage/mmkv')
    .then((mmkv) => {
      const privacy = mmkv.getSocialPrivacyJson();
      if (privacy.shareLiveWorkoutDefault && privacy.handle) {
        mmkv.setActiveLiveShareSessionId(sessionId);
      } else {
        mmkv.setActiveLiveShareSessionId(null);
      }
    })
    .catch(() => undefined);
}

function refreshLiveWorkoutInBackground(userId: string): void {
  if (liveWorkoutDebounceTimer !== null) {
    clearTimeout(liveWorkoutDebounceTimer);
    liveWorkoutDebounceTimer = null;
  }
  emitActiveWorkoutChanged();
  const activeId = userStateStorage.getString(MMKV_KEYS.userState.activeSessionId);
  if (isSessionPendingStart(activeId)) {
    return;
  }
  void import('@/features/widgets/liveWorkoutBridge')
    .then((mod) => mod.syncActiveWorkoutLiveSurfaceForUser(userId))
    .catch(() => undefined);
  void import('@/features/social/socialService')
    .then((mod) => mod.syncLiveWorkoutProjectionForUser(userId))
    .catch(() => undefined);
}

function refreshLiveWorkoutDebounced(userId: string): void {
  if (liveWorkoutDebounceTimer !== null) {
    clearTimeout(liveWorkoutDebounceTimer);
  }
  liveWorkoutDebounceTimer = setTimeout(() => {
    liveWorkoutDebounceTimer = null;
    refreshLiveWorkoutInBackground(userId);
  }, 300);
}

function endLiveWorkoutInBackground(userId: string): void {
  if (liveWorkoutDebounceTimer !== null) {
    clearTimeout(liveWorkoutDebounceTimer);
    liveWorkoutDebounceTimer = null;
  }
  void import('@/features/widgets/liveWorkoutBridge')
    .then((mod) => mod.endActiveWorkoutLiveSurface())
    .catch(() => undefined);
  void import('@/features/social/socialService')
    .then((mod) => mod.stopLiveWorkoutProjection(userId))
    .catch(() => undefined);
}

function publishCompletedWorkoutSocialInBackground(
  userId: string,
  sessionId: string,
): void {
  void Promise.all([
    getSessionSummary(userId, sessionId),
    import('@/features/social/socialService'),
  ])
    .then(async ([summary, social]) => {
      if (!summary) return;
      await social.publishDailySummaryProjection(userId, summary.logicalDate);
      const vol = String(Math.round(summary.totalVolumeKg * 10) / 10).replace(
        '.',
        ',',
      );
      await social.publishActivityEventProjection(userId, {
        logicalDate: summary.logicalDate,
        eventType: 'workout_completed',
        title: `${summary.title} abgeschlossen`,
        subtitle: `${summary.exerciseCount} Übungen · ${vol} kg Volumen`,
      });
      if (summary.totalPrCount > 0) {
        await social.publishActivityEventProjection(userId, {
          logicalDate: summary.logicalDate,
          eventType: 'pr_achieved',
          title: `${summary.totalPrCount} neue persönliche Bestleistung(en)`,
          subtitle: summary.title,
        });
      }
    })
    .catch(() => undefined);
}

function refreshTrainingWidgetInBackground(userId: string): void {
  void import('@/features/widgets/widgetBridge')
    .then((mod) => mod.syncTrainingWidget(userId))
    .catch(() => undefined);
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

function sessionToRow(
  row: typeof workoutSessions.$inferSelect,
  overrides?: Partial<Record<string, unknown>>,
): Record<string, unknown> {
  return {
    id: row.id,
    user_id: row.userId,
    template_id: row.templateId,
    plan_revision_id: row.planRevisionId,
    plan_slot_index: row.planSlotIndex,
    title: row.title,
    status: row.status,
    started_at: row.startedAt,
    logical_date: row.logicalDate,
    completed_at: row.completedAt,
    timer_ends_at_ms: row.timerEndsAtMs,
    timer_total_seconds: row.timerTotalSeconds,
    timer_active_set_id: row.timerActiveSetId,
    timer_kind: row.timerKind,
    notes: row.notes,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    ...overrides,
  };
}

function sessionExerciseToRow(
  row: typeof sessionExercises.$inferSelect,
  overrides?: Partial<Record<string, unknown>>,
): Record<string, unknown> {
  return {
    id: row.id,
    user_id: row.userId,
    session_id: row.sessionId,
    exercise_source: row.exerciseSource,
    catalog_exercise_id: row.catalogExerciseId,
    custom_exercise_id: row.customExerciseId,
    exercise_name_snapshot: row.exerciseNameSnapshot,
    sort_order: row.sortOrder,
    load_mode: row.loadMode,
    side_mode: row.sideMode,
    coupling_mode: row.couplingMode,
    rest_seconds: row.restSeconds,
    side_switch_rest_seconds: row.sideSwitchRestSeconds,
    notes: row.notes,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    ...overrides,
  };
}

function workoutSetToRow(
  row: typeof workoutSets.$inferSelect,
  overrides?: Partial<Record<string, unknown>>,
): Record<string, unknown> {
  return {
    id: row.id,
    user_id: row.userId,
    session_exercise_id: row.sessionExerciseId,
    set_number: row.setNumber,
    side: row.side,
    set_type: row.setType,
    weight_kg: row.weightKg,
    reps: row.reps,
    rest_seconds_override: row.restSecondsOverride,
    is_completed: row.isCompleted ? 1 : 0,
    completed_at: row.completedAt,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    ...overrides,
  };
}

async function loadExerciseHistorySets(
  userId: string,
  currentSessionId: string,
  exerciseSource: ExerciseSource,
  catalogExerciseId: string | null,
  customExerciseId: string | null,
): Promise<{
  lastCompletedSets: PriorMatchableSet[];
  allHistoricalCompletedSets: {
    id: string;
    side: SetSide;
    setType: SetType;
    weightKg: number | null;
    reps: number | null;
    isCompleted: boolean;
  }[];
}> {
  const refCondition =
    exerciseSource === 'catalog' && catalogExerciseId
      ? and(
          eq(sessionExercises.exerciseSource, 'catalog'),
          eq(sessionExercises.catalogExerciseId, catalogExerciseId),
        )
      : customExerciseId
        ? and(
            eq(sessionExercises.exerciseSource, 'custom'),
            eq(sessionExercises.customExerciseId, customExerciseId),
          )
        : null;

  if (!refCondition) {
    return { lastCompletedSets: [], allHistoricalCompletedSets: [] };
  }

  const prevExercises = await db
    .select({
      sessionExerciseId: sessionExercises.id,
      sessionId: workoutSessions.id,
      completedAt: workoutSessions.completedAt,
    })
    .from(sessionExercises)
    .innerJoin(
      workoutSessions,
      eq(workoutSessions.id, sessionExercises.sessionId),
    )
    .where(
      and(
        eq(sessionExercises.userId, userId),
        ne(workoutSessions.id, currentSessionId),
        eq(workoutSessions.status, 'completed'),
        isNull(workoutSessions.deletedAt),
        isNull(sessionExercises.deletedAt),
        refCondition,
      ),
    )
    .orderBy(desc(workoutSessions.completedAt), desc(workoutSessions.startedAt));

  if (prevExercises.length === 0) {
    return { lastCompletedSets: [], allHistoricalCompletedSets: [] };
  }

  const allSeIds = prevExercises.map((p) => p.sessionExerciseId);

  const historicalSets = await db
    .select()
    .from(workoutSets)
    .where(
      and(
        eq(workoutSets.userId, userId),
        inArray(workoutSets.sessionExerciseId, allSeIds),
        eq(workoutSets.isCompleted, true),
        isNull(workoutSets.deletedAt),
      ),
    )
    .orderBy(asc(workoutSets.setNumber), asc(workoutSets.side));

  const seIdsWithCompletedSets = new Set(
    historicalSets.map((s) => s.sessionExerciseId),
  );
  // Pick the most recent completed session where this exercise actually had
  // at least one completed set so skipped exercises never wipe prior history.
  const lastSeId =
    prevExercises.find((p) => seIdsWithCompletedSets.has(p.sessionExerciseId))
      ?.sessionExerciseId ?? prevExercises[0].sessionExerciseId;

  const lastCompletedSets: PriorMatchableSet[] = [];
  const allHistoricalCompletedSets: {
    id: string;
    side: SetSide;
    setType: SetType;
    weightKg: number | null;
    reps: number | null;
    isCompleted: boolean;
  }[] = [];

  for (const s of historicalSets) {
    allHistoricalCompletedSets.push({
      id: s.id,
      side: s.side,
      setType: s.setType,
      weightKg: s.weightKg ?? null,
      reps: s.reps ?? null,
      isCompleted: true,
    });
    if (s.sessionExerciseId === lastSeId) {
      lastCompletedSets.push({
        id: s.id,
        setNumber: s.setNumber,
        side: s.side,
        setType: s.setType,
        weightKg: s.weightKg ?? null,
        reps: s.reps ?? null,
      });
    }
  }

  return { lastCompletedSets, allHistoricalCompletedSets };
}

async function hydrateSessionDetail(
  userId: string,
  session: typeof workoutSessions.$inferSelect,
): Promise<ActiveSessionDetail> {
  const exRows = await db
    .select()
    .from(sessionExercises)
    .where(
      and(
        eq(sessionExercises.sessionId, session.id),
        eq(sessionExercises.userId, userId),
        isNull(sessionExercises.deletedAt),
      ),
    )
    .orderBy(asc(sessionExercises.sortOrder));

  const seIds = exRows.map((e) => e.id);
  const setRows =
    seIds.length > 0
      ? await db
          .select()
          .from(workoutSets)
          .where(
            and(
              eq(workoutSets.userId, userId),
              inArray(workoutSets.sessionExerciseId, seIds),
              isNull(workoutSets.deletedAt),
            ),
          )
          .orderBy(asc(workoutSets.setNumber), asc(workoutSets.side))
      : [];

  const catalogIds = exRows
    .filter((r) => r.catalogExerciseId !== null)
    .map((r) => r.catalogExerciseId as string);
  const customIds = exRows
    .filter((r) => r.customExerciseId !== null)
    .map((r) => r.customExerciseId as string);

  const catMetaByCat = new Map<
    string,
    {
      muscles: MuscleGroup15[];
      secondaryMuscles: MuscleGroup15[];
      gifUrl: string | null;
    }
  >();
  if (catalogIds.length > 0) {
    const rows = await db
      .select({
        id: exerciseCatalog.id,
        primaryMusclesJson: exerciseCatalog.primaryMusclesJson,
        secondaryMusclesJson: exerciseCatalog.secondaryMusclesJson,
        gifUrl: exerciseCatalog.gifUrl,
      })
      .from(exerciseCatalog)
      .where(inArray(exerciseCatalog.id, Array.from(new Set(catalogIds))));
    for (const r of rows) {
      catMetaByCat.set(r.id, {
        muscles: parseMuscles(r.primaryMusclesJson),
        secondaryMuscles: parseMuscles(r.secondaryMusclesJson),
        gifUrl: r.gifUrl ?? null,
      });
    }
  }

  const musclesByCustom = new Map<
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
      musclesByCustom.set(r.id, {
        primary: parseMuscles(r.primaryMusclesJson),
        secondary: parseMuscles(r.secondaryMusclesJson),
      });
    }
  }

  const setsBySe = new Map<string, (typeof workoutSets.$inferSelect)[]>();
  for (const s of setRows) {
    const list = setsBySe.get(s.sessionExerciseId) ?? [];
    list.push(s);
    setsBySe.set(s.sessionExerciseId, list);
  }

  const exercises: ActiveExerciseDetail[] = [];
  const exerciseNotesMap = getExerciseNotesMap(userId);

  for (const e of exRows) {
    const rawSets = setsBySe.get(e.id) ?? [];
    const { lastCompletedSets, allHistoricalCompletedSets } =
      await loadExerciseHistorySets(
        userId,
        session.id,
        e.exerciseSource,
        e.catalogExerciseId ?? null,
        e.customExerciseId ?? null,
      );

    const priorMap = matchPriorSets(
      rawSets.map((s) => ({
        id: s.id,
        setNumber: s.setNumber,
        side: s.side,
        setType: s.setType,
        weightKg: s.weightKg ?? null,
        reps: s.reps ?? null,
      })),
      lastCompletedSets,
    );

    const prMap = evaluateSessionExercisePrs(
      rawSets.map((s) => ({
        id: s.id,
        side: s.side,
        setType: s.setType,
        weightKg: s.weightKg ?? null,
        reps: s.reps ?? null,
        isCompleted: Boolean(s.isCompleted),
      })),
      allHistoricalCompletedSets,
      e.loadMode,
    );

    const volumeKg = calculateExerciseVolumeKg(
      rawSets.map((s) => ({
        id: s.id,
        side: s.side,
        setType: s.setType,
        weightKg: s.weightKg ?? null,
        reps: s.reps ?? null,
        isCompleted: Boolean(s.isCompleted),
      })),
      e.loadMode,
    );

    const catMeta =
      e.exerciseSource === 'catalog' && e.catalogExerciseId
        ? catMetaByCat.get(e.catalogExerciseId)
        : undefined;
    const customMeta =
      e.exerciseSource !== 'catalog' && e.customExerciseId
        ? musclesByCustom.get(e.customExerciseId)
        : undefined;
    const primaryMuscles =
      e.exerciseSource === 'catalog' && e.catalogExerciseId
        ? catMeta?.muscles ?? []
        : customMeta?.primary ?? [];
    const secondaryMuscles =
      e.exerciseSource === 'catalog' && e.catalogExerciseId
        ? catMeta?.secondaryMuscles ?? []
        : customMeta?.secondary ?? [];

    const noteKey = buildExerciseNoteKey(
      e.exerciseSource,
      e.catalogExerciseId ?? null,
      e.customExerciseId ?? null,
    );
    const exerciseNote = resolveExerciseNoteForSession(
      exerciseNotesMap,
      noteKey,
      session.id,
    );

    exercises.push({
      id: e.id,
      sessionId: e.sessionId,
      exerciseSource: e.exerciseSource,
      catalogExerciseId: e.catalogExerciseId ?? null,
      customExerciseId: e.customExerciseId ?? null,
      exerciseNameSnapshot: e.exerciseNameSnapshot,
      primaryMuscles,
      secondaryMuscles,
      gifUrl: catMeta?.gifUrl ?? null,
      sortOrder: e.sortOrder,
      loadMode: e.loadMode,
      sideMode: e.sideMode,
      couplingMode: e.couplingMode,
      restSeconds: e.restSeconds ?? null,
      sideSwitchRestSeconds: e.sideSwitchRestSeconds,
      notes: e.notes ?? null,
      exerciseNote,
      volumeKg,
      sets: rawSets.map((s) => ({
        id: s.id,
        sessionExerciseId: s.sessionExerciseId,
        setNumber: s.setNumber,
        side: s.side,
        setType: s.setType,
        weightKg: s.weightKg ?? null,
        reps: s.reps ?? null,
        restSecondsOverride: s.restSecondsOverride ?? null,
        isCompleted: Boolean(s.isCompleted),
        completedAt: s.completedAt ?? null,
        prior: priorMap.get(s.id) ?? null,
        prs: prMap.get(s.id) ?? [],
      })),
    });
  }

  return {
    id: session.id,
    templateId: session.templateId ?? null,
    title: session.title,
    status: session.status,
    startedAt: session.startedAt,
    logicalDate: session.logicalDate,
    completedAt: session.completedAt ?? null,
    timerEndsAtMs: session.timerEndsAtMs ?? null,
    timerTotalSeconds: session.timerTotalSeconds ?? null,
    timerActiveSetId: session.timerActiveSetId ?? null,
    timerKind: session.timerKind ?? null,
    exercises,
  };
}

/**
 * Loads the user's single active `in_progress` workout session and keeps
 * `MMKV_KEYS.userState.activeSessionId` synchronized.
 */
export async function getActiveSession(
  userId: string,
): Promise<ActiveSessionDetail | null> {
  const rows = await db
    .select()
    .from(workoutSessions)
    .where(
      and(
        eq(workoutSessions.userId, userId),
        eq(workoutSessions.status, 'in_progress'),
        isNull(workoutSessions.deletedAt),
      ),
    )
    .limit(1);

  if (rows.length === 0) {
    userStateStorage.remove(MMKV_KEYS.userState.activeSessionId);
    return null;
  }

  userStateStorage.set(MMKV_KEYS.userState.activeSessionId, rows[0].id);
  return hydrateSessionDetail(userId, rows[0]);
}

export async function getSessionSummary(
  userId: string,
  sessionId: string,
): Promise<SessionSummaryDetail | null> {
  const rows = await db
    .select()
    .from(workoutSessions)
    .where(
      and(
        eq(workoutSessions.id, sessionId),
        eq(workoutSessions.userId, userId),
        isNull(workoutSessions.deletedAt),
      ),
    )
    .limit(1);
  if (rows.length === 0) {
    return null;
  }
  const detail = await hydrateSessionDetail(userId, rows[0]);
  const endMs = detail.completedAt ?? Date.now();
  let totalVolumeKg = 0;
  let totalPrCount = 0;

  const exercises = detail.exercises.map((ex) => {
    const byBlock = new Map<
      number,
      { left?: boolean; right?: boolean; both?: boolean }
    >();
    const allPrs: DetectedPr[] = [];
    for (const s of ex.sets) {
      const b = byBlock.get(s.setNumber) ?? {};
      if (s.side === 'left') b.left = s.isCompleted;
      else if (s.side === 'right') b.right = s.isCompleted;
      else b.both = s.isCompleted;
      byBlock.set(s.setNumber, b);
      for (const pr of s.prs) {
        allPrs.push(pr);
      }
    }
    let completedBlocks = 0;
    for (const b of byBlock.values()) {
      const done =
        b.left !== undefined || b.right !== undefined
          ? Boolean(b.left && b.right)
          : Boolean(b.both);
      if (done) completedBlocks += 1;
    }
    if (ex.volumeKg !== null) {
      totalVolumeKg += ex.volumeKg;
    }
    totalPrCount += allPrs.length;
    return {
      id: ex.id,
      name: ex.exerciseNameSnapshot,
      loadMode: ex.loadMode,
      sideMode: ex.sideMode,
      completedBlocks,
      totalBlocks: byBlock.size,
      volumeKg: ex.volumeKg,
      prs: allPrs,
    };
  });

  const heatmap = computeWorkoutMuscleHeatmap(detail.exercises);

  return {
    id: detail.id,
    title: detail.title,
    logicalDate: detail.logicalDate,
    startedAt: detail.startedAt,
    completedAt: detail.completedAt,
    durationSec: Math.max(0, Math.floor((endMs - detail.startedAt) / 1000)),
    exerciseCount: exercises.length,
    totalVolumeKg: Math.round(totalVolumeKg * 100) / 100,
    exercises,
    primaryMuscles: heatmap.primaryMuscles,
    secondaryMuscles: heatmap.secondaryMuscles,
    muscleIntensities: heatmap.muscleIntensities,
    totalPrCount,
    autoFinished: isSessionAutoFinished(detail.id),
  };
}

export async function listRecentCompletedSessions(
  userId: string,
  limit = 10,
): Promise<RecentSessionSummary[]> {
  const rows = await db
    .select()
    .from(workoutSessions)
    .where(
      and(
        eq(workoutSessions.userId, userId),
        eq(workoutSessions.status, 'completed'),
        isNull(workoutSessions.deletedAt),
      ),
    )
    .orderBy(desc(workoutSessions.completedAt))
    .limit(limit);

  if (rows.length === 0) {
    return [];
  }

  const sessionIds = rows.map((r) => r.id);
  const seRows = await db
    .select()
    .from(sessionExercises)
    .where(
      and(
        inArray(sessionExercises.sessionId, sessionIds),
        isNull(sessionExercises.deletedAt),
      ),
    );
  const seIds = seRows.map((e) => e.id);
  const setRows =
    seIds.length > 0
      ? await db
          .select()
          .from(workoutSets)
          .where(
            and(
              inArray(workoutSets.sessionExerciseId, seIds),
              isNull(workoutSets.deletedAt),
            ),
          )
      : [];

  const seBySession = new Map<string, (typeof sessionExercises.$inferSelect)[]>();
  for (const se of seRows) {
    const list = seBySession.get(se.sessionId) ?? [];
    list.push(se);
    seBySession.set(se.sessionId, list);
  }
  const setsBySe = new Map<string, (typeof workoutSets.$inferSelect)[]>();
  for (const s of setRows) {
    const list = setsBySe.get(s.sessionExerciseId) ?? [];
    list.push(s);
    setsBySe.set(s.sessionExerciseId, list);
  }

  return rows.map((r) => {
    const exs = seBySession.get(r.id) ?? [];
    let vol = 0;
    for (const se of exs) {
      const exVol = calculateExerciseVolumeKg(
        (setsBySe.get(se.id) ?? []).map((s) => ({
          id: s.id,
          side: s.side,
          setType: s.setType,
          weightKg: s.weightKg ?? null,
          reps: s.reps ?? null,
          isCompleted: Boolean(s.isCompleted),
        })),
        se.loadMode,
      );
      if (exVol !== null) {
        vol += exVol;
      }
    }
    const endMs = r.completedAt ?? r.startedAt;
    return {
      id: r.id,
      title: r.title,
      logicalDate: r.logicalDate,
      startedAt: r.startedAt,
      completedAt: r.completedAt ?? null,
      durationSec: Math.max(0, Math.floor((endMs - r.startedAt) / 1000)),
      exerciseCount: exs.length,
      totalVolumeKg: Math.round(vol * 100) / 100,
      autoFinished: isSessionAutoFinished(r.id),
    };
  });
}

export async function startFreeSession(
  userId: string,
  title = 'Freies Training',
  nowMs: number = Date.now(),
): Promise<string> {
  const existing = await db
    .select({ id: workoutSessions.id })
    .from(workoutSessions)
    .where(
      and(
        eq(workoutSessions.userId, userId),
        eq(workoutSessions.status, 'in_progress'),
        isNull(workoutSessions.deletedAt),
      ),
    )
    .limit(1);
  if (existing.length > 0) {
    userStateStorage.set(MMKV_KEYS.userState.activeSessionId, existing[0].id);
    return existing[0].id;
  }

  const id = generateId();
  const logicalDate = computeLogicalDate(nowMs);
  const cleanTitle = title.trim() || 'Freies Training';

  await runInTransaction(async () => {
    await db.insert(workoutSessions).values({
      id,
      userId,
      templateId: null,
      planRevisionId: null,
      planSlotIndex: null,
      title: cleanTitle,
      status: 'in_progress',
      startedAt: nowMs,
      logicalDate,
      completedAt: null,
      timerEndsAtMs: null,
      timerTotalSeconds: null,
      timerActiveSetId: null,
      timerKind: null,
      notes: null,
      createdAt: nowMs,
      updatedAt: nowMs,
      deletedAt: null,
    });
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'workout_sessions',
      recordId: id,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: {
        id,
        user_id: userId,
        template_id: null,
        plan_revision_id: null,
        plan_slot_index: null,
        title: cleanTitle,
        status: 'in_progress',
        started_at: nowMs,
        logical_date: logicalDate,
        completed_at: null,
        timer_ends_at_ms: null,
        timer_total_seconds: null,
        timer_active_set_id: null,
        timer_kind: null,
        notes: null,
        created_at: nowMs,
        updated_at: nowMs,
        deleted_at: null,
      },
    });
  });

  userStateStorage.set(MMKV_KEYS.userState.activeSessionId, id);
  setPendingStartSessionId(id);
  triggerBackgroundSync(userId);
  emitActiveWorkoutChanged();
  refreshTrainingWidgetInBackground(userId);
  return id;
}

export interface SessionPlanLink {
  planRevisionId: string;
  planSlotIndex: number;
}

export async function startSessionFromTemplate(
  userId: string,
  templateId: string,
  nowMs: number = Date.now(),
  planLink: SessionPlanLink | null = null,
): Promise<string> {
  const existing = await db
    .select({ id: workoutSessions.id })
    .from(workoutSessions)
    .where(
      and(
        eq(workoutSessions.userId, userId),
        eq(workoutSessions.status, 'in_progress'),
        isNull(workoutSessions.deletedAt),
      ),
    )
    .limit(1);
  if (existing.length > 0) {
    userStateStorage.set(MMKV_KEYS.userState.activeSessionId, existing[0].id);
    return existing[0].id;
  }

  // Read full template details before writing.
  const { getTemplateWithDetails } = await import('./templateRepo');
  const tpl = await getTemplateWithDetails(userId, templateId);
  if (!tpl) {
    throw new Error('Vorlage wurde nicht gefunden.');
  }

  const sessionId = generateId();
  const logicalDate = computeLogicalDate(nowMs);
  const planRevisionId = planLink?.planRevisionId ?? null;
  const planSlotIndex =
    planLink && Number.isInteger(planLink.planSlotIndex) && planLink.planSlotIndex >= 0
      ? planLink.planSlotIndex
      : null;

  await runInTransaction(async () => {
    await db.insert(workoutSessions).values({
      id: sessionId,
      userId,
      templateId: tpl.id,
      planRevisionId,
      planSlotIndex,
      title: tpl.name,
      status: 'in_progress',
      startedAt: nowMs,
      logicalDate,
      completedAt: null,
      timerEndsAtMs: null,
      timerTotalSeconds: null,
      timerActiveSetId: null,
      timerKind: null,
      notes: null,
      createdAt: nowMs,
      updatedAt: nowMs,
      deletedAt: null,
    });
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'workout_sessions',
      recordId: sessionId,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: {
        id: sessionId,
        user_id: userId,
        template_id: tpl.id,
        plan_revision_id: planRevisionId,
        plan_slot_index: planSlotIndex,
        title: tpl.name,
        status: 'in_progress',
        started_at: nowMs,
        logical_date: logicalDate,
        completed_at: null,
        timer_ends_at_ms: null,
        timer_total_seconds: null,
        timer_active_set_id: null,
        timer_kind: null,
        notes: null,
        created_at: nowMs,
        updated_at: nowMs,
        deleted_at: null,
      },
    });

    for (const ex of tpl.exercises) {
      const seId = generateId();
      await db.insert(sessionExercises).values({
        id: seId,
        userId,
        sessionId,
        exerciseSource: ex.exerciseSource,
        catalogExerciseId: ex.catalogExerciseId,
        customExerciseId: ex.customExerciseId,
        exerciseNameSnapshot: ex.exerciseName,
        sortOrder: ex.sortOrder,
        loadMode: ex.defaultLoadMode,
        sideMode: ex.defaultSideMode,
        couplingMode: ex.defaultCouplingMode,
        restSeconds: ex.restSeconds,
        sideSwitchRestSeconds: ex.sideSwitchRestSeconds,
        notes: ex.notes,
        createdAt: nowMs,
        updatedAt: nowMs,
        deletedAt: null,
      });
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'session_exercises',
        recordId: seId,
        operation: 'upsert',
        structural: true,
        nowMs,
        row: {
          id: seId,
          user_id: userId,
          session_id: sessionId,
          exercise_source: ex.exerciseSource,
          catalog_exercise_id: ex.catalogExerciseId,
          custom_exercise_id: ex.customExerciseId,
          exercise_name_snapshot: ex.exerciseName,
          sort_order: ex.sortOrder,
          load_mode: ex.defaultLoadMode,
          side_mode: ex.defaultSideMode,
          coupling_mode: ex.defaultCouplingMode,
          rest_seconds: ex.restSeconds,
          side_switch_rest_seconds: ex.sideSwitchRestSeconds,
          notes: ex.notes,
          created_at: nowMs,
          updated_at: nowMs,
          deleted_at: null,
        },
      });

      for (const ts of ex.sets) {
        const wsId = generateId();
        await db.insert(workoutSets).values({
          id: wsId,
          userId,
          sessionExerciseId: seId,
          setNumber: ts.setNumber,
          side: ts.side,
          setType: ts.setType,
          weightKg: ts.targetWeightKg,
          reps: ts.targetReps,
          restSecondsOverride: ts.restSecondsOverride,
          isCompleted: false,
          completedAt: null,
          createdAt: nowMs,
          updatedAt: nowMs,
          deletedAt: null,
        });
        await enqueueOutboxItem(db, {
          userId,
          tableName: 'workout_sets',
          recordId: wsId,
          operation: 'upsert',
          structural: true,
          nowMs,
          row: {
            id: wsId,
            user_id: userId,
            session_exercise_id: seId,
            set_number: ts.setNumber,
            side: ts.side,
            set_type: ts.setType,
            weight_kg: ts.targetWeightKg,
            reps: ts.targetReps,
            rest_seconds_override: ts.restSecondsOverride,
            is_completed: 0,
            completed_at: null,
            created_at: nowMs,
            updated_at: nowMs,
            deleted_at: null,
          },
        });
      }
    }
  });

  userStateStorage.set(MMKV_KEYS.userState.activeSessionId, sessionId);
  setPendingStartSessionId(sessionId);
  triggerBackgroundSync(userId);
  void import('@/features/reminders/reminderService')
    .then((mod) => mod.syncPreworkoutReminders(userId))
    .catch(() => undefined);
  emitActiveWorkoutChanged();
  refreshTrainingWidgetInBackground(userId);
  return sessionId;
}

/**
 * Transitions a newly prepared workout session out of preview mode when the
 * user explicitly taps "Start": resets `startedAt` to `nowMs`, clears the
 * pending-start flag, and starts Live Activity / live sharing / global bar.
 */
export async function beginActiveSession(
  userId: string,
  sessionId: string,
  nowMs: number = Date.now(),
): Promise<void> {
  const logicalDate = computeLogicalDate(nowMs);
  let updated = false;

  await runInTransaction(async () => {
    const rows = await db
      .select()
      .from(workoutSessions)
      .where(
        and(
          eq(workoutSessions.id, sessionId),
          eq(workoutSessions.userId, userId),
          eq(workoutSessions.status, 'in_progress'),
          isNull(workoutSessions.deletedAt),
        ),
      )
      .limit(1);
    if (rows.length === 0) {
      return;
    }
    const row = rows[0];
    const ts = nextMonotonicUpdatedAt(row.updatedAt, nowMs);
    await db
      .update(workoutSessions)
      .set({
        startedAt: nowMs,
        logicalDate,
        updatedAt: ts,
      })
      .where(eq(workoutSessions.id, sessionId));
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'workout_sessions',
      recordId: row.id,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: sessionToRow(row, {
        started_at: nowMs,
        logical_date: logicalDate,
        updated_at: ts,
      }),
    });
    updated = true;
  });

  if (!updated) {
    return;
  }

  userStateStorage.set(MMKV_KEYS.userState.activeSessionId, sessionId);
  setPendingStartSessionId(null);
  triggerBackgroundSync(userId);
  initLiveShareDefaultIfOptedIn(sessionId);
  refreshLiveWorkoutInBackground(userId);
  refreshTrainingWidgetInBackground(userId);
}

export async function addExerciseToSession(
  userId: string,
  sessionId: string,
  exercise: {
    source: ExerciseSource;
    id: string;
    nameDe: string;
    defaultLoadMode: LoadMode;
    defaultSideMode: SideMode;
    defaultCouplingMode?: CouplingMode;
  },
  initialSetCount = 3,
  nowMs: number = Date.now(),
): Promise<string> {
  const seId = generateId();
  const coupling: CouplingMode = exercise.defaultCouplingMode ?? 'both';

  await runInTransaction(async () => {
    const existing = await db
      .select({ sortOrder: sessionExercises.sortOrder })
      .from(sessionExercises)
      .where(
        and(
          eq(sessionExercises.sessionId, sessionId),
          isNull(sessionExercises.deletedAt),
        ),
      )
      .orderBy(desc(sessionExercises.sortOrder))
      .limit(1);

    const sortOrder = existing.length > 0 ? existing[0].sortOrder + 1 : 0;
    const catId = exercise.source === 'catalog' ? exercise.id : null;
    const custId = exercise.source === 'custom' ? exercise.id : null;

    await db.insert(sessionExercises).values({
      id: seId,
      userId,
      sessionId,
      exerciseSource: exercise.source,
      catalogExerciseId: catId,
      customExerciseId: custId,
      exerciseNameSnapshot: exercise.nameDe,
      sortOrder,
      loadMode: exercise.defaultLoadMode,
      sideMode: exercise.defaultSideMode,
      couplingMode: coupling,
      restSeconds: null,
      sideSwitchRestSeconds: 0,
      notes: null,
      createdAt: nowMs,
      updatedAt: nowMs,
      deletedAt: null,
    });
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'session_exercises',
      recordId: seId,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: {
        id: seId,
        user_id: userId,
        session_id: sessionId,
        exercise_source: exercise.source,
        catalog_exercise_id: catId,
        custom_exercise_id: custId,
        exercise_name_snapshot: exercise.nameDe,
        sort_order: sortOrder,
        load_mode: exercise.defaultLoadMode,
        side_mode: exercise.defaultSideMode,
        coupling_mode: coupling,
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
        const wsId = generateId();
        await db.insert(workoutSets).values({
          id: wsId,
          userId,
          sessionExerciseId: seId,
          setNumber,
          side,
          setType: 'working',
          weightKg: null,
          reps: null,
          restSecondsOverride: null,
          isCompleted: false,
          completedAt: null,
          createdAt: nowMs,
          updatedAt: nowMs,
          deletedAt: null,
        });
        await enqueueOutboxItem(db, {
          userId,
          tableName: 'workout_sets',
          recordId: wsId,
          operation: 'upsert',
          structural: true,
          nowMs,
          row: {
            id: wsId,
            user_id: userId,
            session_exercise_id: seId,
            set_number: setNumber,
            side,
            set_type: 'working',
            weight_kg: null,
            reps: null,
            rest_seconds_override: null,
            is_completed: 0,
            completed_at: null,
            created_at: nowMs,
            updated_at: nowMs,
            deleted_at: null,
          },
        });
      }
    }
  });

  triggerBackgroundSync(userId);
  refreshLiveWorkoutInBackground(userId);
  return seId;
}

export async function removeExerciseFromSession(
  userId: string,
  sessionExerciseId: string,
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const existing = await db
      .select()
      .from(sessionExercises)
      .where(
        and(
          eq(sessionExercises.id, sessionExerciseId),
          eq(sessionExercises.userId, userId),
          isNull(sessionExercises.deletedAt),
        ),
      )
      .limit(1);
    if (existing.length === 0) {
      return;
    }
    const row = existing[0];
    const sets = await db
      .select()
      .from(workoutSets)
      .where(
        and(
          eq(workoutSets.sessionExerciseId, sessionExerciseId),
          isNull(workoutSets.deletedAt),
        ),
      );
    for (const s of sets) {
      const ts = nextMonotonicUpdatedAt(s.updatedAt, nowMs);
      await db
        .update(workoutSets)
        .set({ deletedAt: ts, updatedAt: ts })
        .where(eq(workoutSets.id, s.id));
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'workout_sets',
        recordId: s.id,
        operation: 'delete',
        structural: true,
        nowMs,
        row: workoutSetToRow(s, { updated_at: ts, deleted_at: ts }),
      });
    }
    const seTs = nextMonotonicUpdatedAt(row.updatedAt, nowMs);
    await db
      .update(sessionExercises)
      .set({ deletedAt: seTs, updatedAt: seTs })
      .where(eq(sessionExercises.id, sessionExerciseId));
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'session_exercises',
      recordId: row.id,
      operation: 'delete',
      structural: true,
      nowMs,
      row: sessionExerciseToRow(row, { updated_at: seTs, deleted_at: seTs }),
    });
  });

  triggerBackgroundSync(userId);
  refreshLiveWorkoutInBackground(userId);
}

export async function swapSessionExercise(
  userId: string,
  sessionExerciseId: string,
  replacement: {
    source: ExerciseSource;
    id: string;
    nameDe: string;
    defaultLoadMode: LoadMode;
    defaultSideMode: SideMode;
    defaultCouplingMode?: CouplingMode;
  },
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const existing = await db
      .select()
      .from(sessionExercises)
      .where(
        and(
          eq(sessionExercises.id, sessionExerciseId),
          eq(sessionExercises.userId, userId),
          isNull(sessionExercises.deletedAt),
        ),
      )
      .limit(1);
    if (existing.length === 0) {
      return;
    }
    const row = existing[0];
    const catId = replacement.source === 'catalog' ? replacement.id : null;
    const custId = replacement.source === 'custom' ? replacement.id : null;
    const coupling = replacement.defaultCouplingMode ?? row.couplingMode;
    const ts = nextMonotonicUpdatedAt(row.updatedAt, nowMs);

    await db
      .update(sessionExercises)
      .set({
        exerciseSource: replacement.source,
        catalogExerciseId: catId,
        customExerciseId: custId,
        exerciseNameSnapshot: replacement.nameDe,
        loadMode: replacement.defaultLoadMode,
        couplingMode: coupling,
        updatedAt: ts,
      })
      .where(eq(sessionExercises.id, row.id));
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'session_exercises',
      recordId: row.id,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: sessionExerciseToRow(row, {
        exercise_source: replacement.source,
        catalog_exercise_id: catId,
        custom_exercise_id: custId,
        exercise_name_snapshot: replacement.nameDe,
        load_mode: replacement.defaultLoadMode,
        coupling_mode: coupling,
        updated_at: ts,
      }),
    });
  });

  triggerBackgroundSync(userId);
  refreshLiveWorkoutInBackground(userId);
}

export async function reorderSessionExercises(
  userId: string,
  sessionId: string,
  orderedIds: readonly string[],
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const rows = await db
      .select()
      .from(sessionExercises)
      .where(
        and(
          eq(sessionExercises.sessionId, sessionId),
          eq(sessionExercises.userId, userId),
          isNull(sessionExercises.deletedAt),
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
        .update(sessionExercises)
        .set({ sortOrder: idx, updatedAt: ts })
        .where(eq(sessionExercises.id, row.id));
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'session_exercises',
        recordId: row.id,
        operation: 'upsert',
        structural: true,
        nowMs,
        row: sessionExerciseToRow(row, { sort_order: idx, updated_at: ts }),
      });
    }
  });

  triggerBackgroundSync(userId);
  refreshLiveWorkoutInBackground(userId);
}

export async function updateSessionExerciseConfig(
  userId: string,
  sessionExerciseId: string,
  patch: {
    loadMode?: LoadMode;
    sideMode?: SideMode;
    couplingMode?: CouplingMode;
    restSeconds?: number | null;
    sideSwitchRestSeconds?: number;
  },
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const existing = await db
      .select()
      .from(sessionExercises)
      .where(
        and(
          eq(sessionExercises.id, sessionExerciseId),
          eq(sessionExercises.userId, userId),
          isNull(sessionExercises.deletedAt),
        ),
      )
      .limit(1);
    if (existing.length === 0) {
      return;
    }
    const row = existing[0];
    const nextLoadMode = patch.loadMode ?? row.loadMode;
    const nextSideMode = patch.sideMode ?? row.sideMode;
    const nextCoupling = patch.couplingMode ?? row.couplingMode;
    const nextRest =
      patch.restSeconds !== undefined ? patch.restSeconds : row.restSeconds;
    const nextSideSwitchRest =
      patch.sideSwitchRestSeconds !== undefined
        ? Math.max(0, Math.round(patch.sideSwitchRestSeconds))
        : row.sideSwitchRestSeconds;
    const updatedAt = nextMonotonicUpdatedAt(row.updatedAt, nowMs);

    await db
      .update(sessionExercises)
      .set({
        loadMode: nextLoadMode,
        sideMode: nextSideMode,
        couplingMode: nextCoupling,
        restSeconds: nextRest,
        sideSwitchRestSeconds: nextSideSwitchRest,
        updatedAt,
      })
      .where(eq(sessionExercises.id, row.id));
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'session_exercises',
      recordId: row.id,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: sessionExerciseToRow(row, {
        load_mode: nextLoadMode,
        side_mode: nextSideMode,
        coupling_mode: nextCoupling,
        rest_seconds: nextRest,
        side_switch_rest_seconds: nextSideSwitchRest,
        updated_at: updatedAt,
      }),
    });

    if (nextSideMode !== row.sideMode) {
      const currentSets = await db
        .select()
        .from(workoutSets)
        .where(
          and(
            eq(workoutSets.sessionExerciseId, sessionExerciseId),
            isNull(workoutSets.deletedAt),
          ),
        )
        .orderBy(asc(workoutSets.setNumber), asc(workoutSets.side));

      const grouped = new Map<
        number,
        {
          setType: SetType;
          weight: number | null;
          reps: number | null;
          rest: number | null;
          done: boolean;
          completedAt: number | null;
        }
      >();
      for (const s of currentSets) {
        const existingGroup = grouped.get(s.setNumber);
        if (!existingGroup) {
          grouped.set(s.setNumber, {
            setType: s.setType,
            weight: s.weightKg ?? null,
            reps: s.reps ?? null,
            rest: s.restSecondsOverride ?? null,
            done: Boolean(s.isCompleted),
            completedAt: s.completedAt ?? null,
          });
        } else if (!s.isCompleted) {
          existingGroup.done = false;
          existingGroup.completedAt = null;
        }
      }

      // Tombstone old rows BEFORE inserting new slots.
      for (const s of currentSets) {
        const ts = nextMonotonicUpdatedAt(s.updatedAt, nowMs);
        await db
          .update(workoutSets)
          .set({ deletedAt: ts, updatedAt: ts })
          .where(eq(workoutSets.id, s.id));
        await enqueueOutboxItem(db, {
          userId,
          tableName: 'workout_sets',
          recordId: s.id,
          operation: 'delete',
          structural: true,
          nowMs,
          row: workoutSetToRow(s, { updated_at: ts, deleted_at: ts }),
        });
      }

      const targetSides: SetSide[] =
        nextSideMode === 'unilateral_split' ? ['left', 'right'] : ['both'];
      for (const [setNumber, seed] of grouped.entries()) {
        for (const side of targetSides) {
          const newId = generateId();
          await db.insert(workoutSets).values({
            id: newId,
            userId,
            sessionExerciseId,
            setNumber,
            side,
            setType: seed.setType,
            weightKg: seed.weight,
            reps: seed.reps,
            restSecondsOverride: seed.rest,
            isCompleted: seed.done,
            completedAt: seed.done ? seed.completedAt : null,
            createdAt: nowMs,
            updatedAt: nowMs,
            deletedAt: null,
          });
          await enqueueOutboxItem(db, {
            userId,
            tableName: 'workout_sets',
            recordId: newId,
            operation: 'upsert',
            structural: true,
            nowMs,
            row: {
              id: newId,
              user_id: userId,
              session_exercise_id: sessionExerciseId,
              set_number: setNumber,
              side,
              set_type: seed.setType,
              weight_kg: seed.weight,
              reps: seed.reps,
              rest_seconds_override: seed.rest,
              is_completed: seed.done ? 1 : 0,
              completed_at: seed.done ? seed.completedAt : null,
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
  refreshLiveWorkoutInBackground(userId);
}

export async function addSetToSessionExercise(
  userId: string,
  sessionExerciseId: string,
  sideMode: SideMode,
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const existing = await db
      .select()
      .from(workoutSets)
      .where(
        and(
          eq(workoutSets.sessionExerciseId, sessionExerciseId),
          isNull(workoutSets.deletedAt),
        ),
      )
      .orderBy(desc(workoutSets.setNumber));

    const nextNumber = existing.length > 0 ? existing[0].setNumber + 1 : 1;
    const prev = existing[0];
    const sides: SetSide[] =
      sideMode === 'unilateral_split' ? ['left', 'right'] : ['both'];

    for (const side of sides) {
      const id = generateId();
      await db.insert(workoutSets).values({
        id,
        userId,
        sessionExerciseId,
        setNumber: nextNumber,
        side,
        setType: 'working',
        weightKg: prev?.weightKg ?? null,
        reps: prev?.reps ?? null,
        restSecondsOverride: null,
        isCompleted: false,
        completedAt: null,
        createdAt: nowMs,
        updatedAt: nowMs,
        deletedAt: null,
      });
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'workout_sets',
        recordId: id,
        operation: 'upsert',
        structural: true,
        nowMs,
        row: {
          id,
          user_id: userId,
          session_exercise_id: sessionExerciseId,
          set_number: nextNumber,
          side,
          set_type: 'working',
          weight_kg: prev?.weightKg ?? null,
          reps: prev?.reps ?? null,
          rest_seconds_override: null,
          is_completed: 0,
          completed_at: null,
          created_at: nowMs,
          updated_at: nowMs,
          deleted_at: null,
        },
      });
    }
  });

  triggerBackgroundSync(userId);
  refreshLiveWorkoutInBackground(userId);
}

export async function removeSetBlockFromSessionExercise(
  userId: string,
  sessionExerciseId: string,
  setNumber: number,
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const allSets = await db
      .select()
      .from(workoutSets)
      .where(
        and(
          eq(workoutSets.sessionExerciseId, sessionExerciseId),
          eq(workoutSets.userId, userId),
          isNull(workoutSets.deletedAt),
        ),
      )
      .orderBy(asc(workoutSets.setNumber), asc(workoutSets.side));

    for (const s of allSets) {
      if (s.setNumber === setNumber) {
        const ts = nextMonotonicUpdatedAt(s.updatedAt, nowMs);
        await db
          .update(workoutSets)
          .set({ deletedAt: ts, updatedAt: ts })
          .where(eq(workoutSets.id, s.id));
        await enqueueOutboxItem(db, {
          userId,
          tableName: 'workout_sets',
          recordId: s.id,
          operation: 'delete',
          structural: true,
          nowMs,
          row: workoutSetToRow(s, { updated_at: ts, deleted_at: ts }),
        });
      }
    }

    const remaining = allSets.filter((s) => s.setNumber !== setNumber);
    const oldNums = Array.from(new Set(remaining.map((s) => s.setNumber))).sort(
      (a, b) => a - b,
    );
    const numMap = new Map<number, number>();
    oldNums.forEach((n, idx) => {
      numMap.set(n, idx + 1);
    });

    for (const s of remaining) {
      const targetNum = numMap.get(s.setNumber) ?? s.setNumber;
      if (targetNum === s.setNumber) continue;
      const ts = nextMonotonicUpdatedAt(s.updatedAt, nowMs);
      await db
        .update(workoutSets)
        .set({ setNumber: targetNum, updatedAt: ts })
        .where(eq(workoutSets.id, s.id));
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'workout_sets',
        recordId: s.id,
        operation: 'upsert',
        structural: true,
        nowMs,
        row: workoutSetToRow(s, { set_number: targetNum, updated_at: ts }),
      });
    }
  });

  triggerBackgroundSync(userId);
  refreshLiveWorkoutInBackground(userId);
}

/**
 * Updates `weightKg` or `reps` on a set row, applying `couplingMode`
 * propagation for unilateral `L | R` blocks. Enqueues with
 * `structural: false` so rapid keystrokes coalesce with 2500 ms debounce.
 */
export async function updateSetFieldValue(
  userId: string,
  setId: string,
  field: SplitEditableField,
  rawValue: number | null,
  couplingMode: CouplingMode,
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const targetRows = await db
      .select()
      .from(workoutSets)
      .where(
        and(
          eq(workoutSets.id, setId),
          eq(workoutSets.userId, userId),
          isNull(workoutSets.deletedAt),
        ),
      )
      .limit(1);
    if (targetRows.length === 0) {
      return;
    }
    const target = targetRows[0];

    if (target.side === 'both') {
      const normalized =
        field === 'weightKg'
          ? normalizeWeightKg(rawValue)
          : normalizeReps(rawValue);
      const ts = nextMonotonicUpdatedAt(target.updatedAt, nowMs);
      await db
        .update(workoutSets)
        .set({
          ...(field === 'weightKg'
            ? { weightKg: normalized }
            : { reps: normalized }),
          updatedAt: ts,
        })
        .where(eq(workoutSets.id, target.id));
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'workout_sets',
        recordId: target.id,
        operation: 'upsert',
        structural: false,
        nowMs,
        row: workoutSetToRow(target, {
          ...(field === 'weightKg'
            ? { weight_kg: normalized }
            : { reps: normalized }),
          updated_at: ts,
        }),
      });
      return;
    }

    const pairRows = await db
      .select()
      .from(workoutSets)
      .where(
        and(
          eq(workoutSets.sessionExerciseId, target.sessionExerciseId),
          eq(workoutSets.setNumber, target.setNumber),
          eq(workoutSets.userId, userId),
          isNull(workoutSets.deletedAt),
        ),
      );
    const leftRow = pairRows.find((r) => r.side === 'left');
    const rightRow = pairRows.find((r) => r.side === 'right');
    if (!leftRow || !rightRow) {
      return;
    }

    const pair: SplitSetPair = {
      left: {
        weightKg: leftRow.weightKg ?? null,
        reps: leftRow.reps ?? null,
        isCompleted: Boolean(leftRow.isCompleted),
      },
      right: {
        weightKg: rightRow.weightKg ?? null,
        reps: rightRow.reps ?? null,
        isCompleted: Boolean(rightRow.isCompleted),
      },
    };
    const nextPair = applySplitFieldEdit(
      pair,
      target.side as SplitSide,
      field,
      rawValue,
      couplingMode,
    );

    const updates: {
      row: typeof workoutSets.$inferSelect;
      w: number | null;
      r: number | null;
    }[] = [];
    if (
      nextPair.left.weightKg !== leftRow.weightKg ||
      nextPair.left.reps !== leftRow.reps
    ) {
      updates.push({
        row: leftRow,
        w: nextPair.left.weightKg,
        r: nextPair.left.reps,
      });
    }
    if (
      nextPair.right.weightKg !== rightRow.weightKg ||
      nextPair.right.reps !== rightRow.reps
    ) {
      updates.push({
        row: rightRow,
        w: nextPair.right.weightKg,
        r: nextPair.right.reps,
      });
    }

    for (const u of updates) {
      const ts = nextMonotonicUpdatedAt(u.row.updatedAt, nowMs);
      await db
        .update(workoutSets)
        .set({ weightKg: u.w, reps: u.r, updatedAt: ts })
        .where(eq(workoutSets.id, u.row.id));
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'workout_sets',
        recordId: u.row.id,
        operation: 'upsert',
        structural: false,
        nowMs,
        row: workoutSetToRow(u.row, {
          weight_kg: u.w,
          reps: u.r,
          updated_at: ts,
        }),
      });
    }
  });

  triggerBackgroundSync(userId);
  refreshLiveWorkoutDebounced(userId);
}

export async function copyPriorToSet(
  userId: string,
  setId: string,
  prior: { weightKg: number | null; reps: number | null },
  couplingMode: CouplingMode,
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const targetRows = await db
      .select()
      .from(workoutSets)
      .where(
        and(
          eq(workoutSets.id, setId),
          eq(workoutSets.userId, userId),
          isNull(workoutSets.deletedAt),
        ),
      )
      .limit(1);
    if (targetRows.length === 0) {
      return;
    }
    const target = targetRows[0];

    if (target.side === 'both') {
      const nextW = prior.weightKg ?? target.weightKg ?? null;
      const nextR = prior.reps ?? target.reps ?? null;
      const ts = nextMonotonicUpdatedAt(target.updatedAt, nowMs);
      await db
        .update(workoutSets)
        .set({ weightKg: nextW, reps: nextR, updatedAt: ts })
        .where(eq(workoutSets.id, target.id));
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'workout_sets',
        recordId: target.id,
        operation: 'upsert',
        structural: true,
        nowMs,
        row: workoutSetToRow(target, {
          weight_kg: nextW,
          reps: nextR,
          updated_at: ts,
        }),
      });
      return;
    }

    const pairRows = await db
      .select()
      .from(workoutSets)
      .where(
        and(
          eq(workoutSets.sessionExerciseId, target.sessionExerciseId),
          eq(workoutSets.setNumber, target.setNumber),
          eq(workoutSets.userId, userId),
          isNull(workoutSets.deletedAt),
        ),
      );
    const leftRow = pairRows.find((r) => r.side === 'left');
    const rightRow = pairRows.find((r) => r.side === 'right');
    if (!leftRow || !rightRow) {
      return;
    }

    const nextPair = applySplitPriorCopy(
      {
        left: {
          weightKg: leftRow.weightKg ?? null,
          reps: leftRow.reps ?? null,
          isCompleted: Boolean(leftRow.isCompleted),
        },
        right: {
          weightKg: rightRow.weightKg ?? null,
          reps: rightRow.reps ?? null,
          isCompleted: Boolean(rightRow.isCompleted),
        },
      },
      target.side as SplitSide,
      prior,
      couplingMode,
    );

    const targets = [
      { row: leftRow, val: nextPair.left },
      { row: rightRow, val: nextPair.right },
    ];
    for (const t of targets) {
      if (t.val.weightKg === t.row.weightKg && t.val.reps === t.row.reps) {
        continue;
      }
      const ts = nextMonotonicUpdatedAt(t.row.updatedAt, nowMs);
      await db
        .update(workoutSets)
        .set({ weightKg: t.val.weightKg, reps: t.val.reps, updatedAt: ts })
        .where(eq(workoutSets.id, t.row.id));
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'workout_sets',
        recordId: t.row.id,
        operation: 'upsert',
        structural: true,
        nowMs,
        row: workoutSetToRow(t.row, {
          weight_kg: t.val.weightKg,
          reps: t.val.reps,
          updated_at: ts,
        }),
      });
    }
  });

  triggerBackgroundSync(userId);
  refreshLiveWorkoutInBackground(userId);
}

export async function toggleSetCompletion(
  userId: string,
  setId: string,
  nextCompleted: boolean,
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const rows = await db
      .select()
      .from(workoutSets)
      .where(
        and(
          eq(workoutSets.id, setId),
          eq(workoutSets.userId, userId),
          isNull(workoutSets.deletedAt),
        ),
      )
      .limit(1);
    if (rows.length === 0) {
      return;
    }
    const row = rows[0];
    const completedAt = nextCompleted ? nowMs : null;
    const ts = nextMonotonicUpdatedAt(row.updatedAt, nowMs);

    await db
      .update(workoutSets)
      .set({ isCompleted: nextCompleted, completedAt, updatedAt: ts })
      .where(eq(workoutSets.id, row.id));
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'workout_sets',
      recordId: row.id,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: workoutSetToRow(row, {
        is_completed: nextCompleted ? 1 : 0,
        completed_at: completedAt,
        updated_at: ts,
      }),
    });
  });

  triggerBackgroundSync(userId);
  refreshLiveWorkoutInBackground(userId);
}

export async function updateSetBlockTypeOrRest(
  userId: string,
  sessionExerciseId: string,
  setNumber: number,
  patch: { setType?: SetType; restSecondsOverride?: number | null },
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const rows = await db
      .select()
      .from(workoutSets)
      .where(
        and(
          eq(workoutSets.sessionExerciseId, sessionExerciseId),
          eq(workoutSets.setNumber, setNumber),
          eq(workoutSets.userId, userId),
          isNull(workoutSets.deletedAt),
        ),
      );
    for (const row of rows) {
      const nextSetType = patch.setType ?? row.setType;
      const nextRest =
        patch.restSecondsOverride !== undefined
          ? patch.restSecondsOverride
          : row.restSecondsOverride;
      const ts = nextMonotonicUpdatedAt(row.updatedAt, nowMs);

      await db
        .update(workoutSets)
        .set({
          setType: nextSetType,
          restSecondsOverride: nextRest,
          updatedAt: ts,
        })
        .where(eq(workoutSets.id, row.id));
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'workout_sets',
        recordId: row.id,
        operation: 'upsert',
        structural: true,
        nowMs,
        row: workoutSetToRow(row, {
          set_type: nextSetType,
          rest_seconds_override: nextRest,
          updated_at: ts,
        }),
      });
    }
  });

  triggerBackgroundSync(userId);
  refreshLiveWorkoutInBackground(userId);
}

export async function updateSessionTimerState(
  userId: string,
  sessionId: string,
  patch: {
    timerEndsAtMs: number | null;
    timerTotalSeconds: number | null;
    timerActiveSetId: string | null;
    timerKind: TimerKind | null;
  },
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const rows = await db
      .select()
      .from(workoutSessions)
      .where(
        and(
          eq(workoutSessions.id, sessionId),
          eq(workoutSessions.userId, userId),
          isNull(workoutSessions.deletedAt),
        ),
      )
      .limit(1);
    if (rows.length === 0) {
      return;
    }
    const row = rows[0];
    const ts = nextMonotonicUpdatedAt(row.updatedAt, nowMs);
    await db
      .update(workoutSessions)
      .set({
        timerEndsAtMs: patch.timerEndsAtMs,
        timerTotalSeconds: patch.timerTotalSeconds,
        timerActiveSetId: patch.timerActiveSetId,
        timerKind: patch.timerKind,
        updatedAt: ts,
      })
      .where(eq(workoutSessions.id, sessionId));
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'workout_sessions',
      recordId: row.id,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: sessionToRow(row, {
        timer_ends_at_ms: patch.timerEndsAtMs,
        timer_total_seconds: patch.timerTotalSeconds,
        timer_active_set_id: patch.timerActiveSetId,
        timer_kind: patch.timerKind,
        updated_at: ts,
      }),
    });
  });

  triggerBackgroundSync(userId);
  refreshLiveWorkoutInBackground(userId);
}

/**
 * Checks whether a template-backed session diverged structurally from its
 * source template (exercises added/removed/swapped/reordered, mode changed, or
 * set count / set type changed) to trigger the optional save-back prompt.
 */
export async function hasTemplateDivergence(
  userId: string,
  sessionId: string,
): Promise<boolean> {
  const session = await getActiveSession(userId);
  if (!session || session.id !== sessionId || !session.templateId) {
    return false;
  }
  const { getTemplateWithDetails } = await import('./templateRepo');
  const tpl = await getTemplateWithDetails(userId, session.templateId);
  if (!tpl) {
    return false;
  }

  if (tpl.exercises.length !== session.exercises.length) {
    return true;
  }

  for (let i = 0; i < tpl.exercises.length; i += 1) {
    const te = tpl.exercises[i];
    const se = session.exercises[i];
    if (
      te.exerciseSource !== se.exerciseSource ||
      te.catalogExerciseId !== se.catalogExerciseId ||
      te.customExerciseId !== se.customExerciseId ||
      te.defaultLoadMode !== se.loadMode ||
      te.defaultSideMode !== se.sideMode ||
      te.defaultCouplingMode !== se.couplingMode ||
      te.restSeconds !== se.restSeconds ||
      te.sideSwitchRestSeconds !== se.sideSwitchRestSeconds
    ) {
      return true;
    }
    if (te.sets.length !== se.sets.length) {
      return true;
    }
    for (let j = 0; j < te.sets.length; j += 1) {
      if (
        te.sets[j].setNumber !== se.sets[j].setNumber ||
        te.sets[j].side !== se.sets[j].side ||
        te.sets[j].setType !== se.sets[j].setType
      ) {
        return true;
      }
    }
  }
  return false;
}

export async function completeSession(
  userId: string,
  sessionId: string,
  options: {
    saveChangesToTemplate: boolean;
    nowMs?: number;
    completedAtOverrideMs?: number;
    autoFinished?: boolean;
  },
): Promise<void> {
  const nowMs = options.nowMs ?? Date.now();
  const completedAtMs = options.completedAtOverrideMs ?? nowMs;
  let completedExerciseKeys: string[] = [];
  let completedTitle = 'Training';
  let completedLogicalDate: string | null = null;
  let completedTemplateId: string | null = null;
  let isPlanUnlinked = false;

  await runInTransaction(async () => {
    const rows = await db
      .select()
      .from(workoutSessions)
      .where(
        and(
          eq(workoutSessions.id, sessionId),
          eq(workoutSessions.userId, userId),
          isNull(workoutSessions.deletedAt),
        ),
      )
      .limit(1);
    if (rows.length === 0) {
      return;
    }
    const session = rows[0];
    completedTitle = session.title;
    completedLogicalDate = session.logicalDate;
    completedTemplateId = session.templateId;
    isPlanUnlinked =
      session.planRevisionId === null && session.planSlotIndex === null;

    const sessionExRefs = await db
      .select({
        exerciseSource: sessionExercises.exerciseSource,
        catalogExerciseId: sessionExercises.catalogExerciseId,
        customExerciseId: sessionExercises.customExerciseId,
      })
      .from(sessionExercises)
      .where(
        and(
          eq(sessionExercises.sessionId, sessionId),
          eq(sessionExercises.userId, userId),
          isNull(sessionExercises.deletedAt),
        ),
      );
    completedExerciseKeys = sessionExRefs
      .map((ref) =>
        buildExerciseNoteKey(
          ref.exerciseSource,
          ref.catalogExerciseId ?? null,
          ref.customExerciseId ?? null,
        ),
      )
      .filter((k): k is string => k !== null);

    if (options.saveChangesToTemplate && session.templateId) {
      const templateId = session.templateId;
      const oldTeRows = await db
        .select()
        .from(templateExercises)
        .where(
          and(
            eq(templateExercises.templateId, templateId),
            isNull(templateExercises.deletedAt),
          ),
        );
      const oldTeIds = oldTeRows.map((r) => r.id);
      const oldSetRows =
        oldTeIds.length > 0
          ? await db
              .select()
              .from(templateSets)
              .where(
                and(
                  inArray(templateSets.templateExerciseId, oldTeIds),
                  isNull(templateSets.deletedAt),
                ),
              )
          : [];

      // Tombstone old template children first.
      for (const os of oldSetRows) {
        const ts = nextMonotonicUpdatedAt(os.updatedAt, nowMs);
        await db
          .update(templateSets)
          .set({ deletedAt: ts, updatedAt: ts })
          .where(eq(templateSets.id, os.id));
        await enqueueOutboxItem(db, {
          userId,
          tableName: 'template_sets',
          recordId: os.id,
          operation: 'delete',
          structural: true,
          nowMs,
          row: {
            id: os.id,
            user_id: os.userId,
            template_exercise_id: os.templateExerciseId,
            set_number: os.setNumber,
            side: os.side,
            set_type: os.setType,
            target_weight_kg: os.targetWeightKg,
            target_reps: os.targetReps,
            rest_seconds_override: os.restSecondsOverride,
            created_at: os.createdAt,
            updated_at: ts,
            deleted_at: ts,
          },
        });
      }
      for (const oe of oldTeRows) {
        const ts = nextMonotonicUpdatedAt(oe.updatedAt, nowMs);
        await db
          .update(templateExercises)
          .set({ deletedAt: ts, updatedAt: ts })
          .where(eq(templateExercises.id, oe.id));
        await enqueueOutboxItem(db, {
          userId,
          tableName: 'template_exercises',
          recordId: oe.id,
          operation: 'delete',
          structural: true,
          nowMs,
          row: {
            id: oe.id,
            user_id: oe.userId,
            template_id: oe.templateId,
            exercise_source: oe.exerciseSource,
            catalog_exercise_id: oe.catalogExerciseId,
            custom_exercise_id: oe.customExerciseId,
            sort_order: oe.sortOrder,
            default_load_mode: oe.defaultLoadMode,
            default_side_mode: oe.defaultSideMode,
            default_coupling_mode: oe.defaultCouplingMode,
            rest_seconds: oe.restSeconds,
            side_switch_rest_seconds: oe.sideSwitchRestSeconds,
            notes: oe.notes,
            created_at: oe.createdAt,
            updated_at: ts,
            deleted_at: ts,
          },
        });
      }

      const seRows = await db
        .select()
        .from(sessionExercises)
        .where(
          and(
            eq(sessionExercises.sessionId, sessionId),
            isNull(sessionExercises.deletedAt),
          ),
        )
        .orderBy(asc(sessionExercises.sortOrder));

      for (let i = 0; i < seRows.length; i += 1) {
        const se = seRows[i];
        const newTeId = generateId();
        await db.insert(templateExercises).values({
          id: newTeId,
          userId,
          templateId,
          exerciseSource: se.exerciseSource,
          catalogExerciseId: se.catalogExerciseId,
          customExerciseId: se.customExerciseId,
          sortOrder: i,
          defaultLoadMode: se.loadMode,
          defaultSideMode: se.sideMode,
          defaultCouplingMode: se.couplingMode,
          restSeconds: se.restSeconds,
          sideSwitchRestSeconds: se.sideSwitchRestSeconds,
          notes: se.notes,
          createdAt: nowMs,
          updatedAt: nowMs,
          deletedAt: null,
        });
        await enqueueOutboxItem(db, {
          userId,
          tableName: 'template_exercises',
          recordId: newTeId,
          operation: 'upsert',
          structural: true,
          nowMs,
          row: {
            id: newTeId,
            user_id: userId,
            template_id: templateId,
            exercise_source: se.exerciseSource,
            catalog_exercise_id: se.catalogExerciseId,
            custom_exercise_id: se.customExerciseId,
            sort_order: i,
            default_load_mode: se.loadMode,
            default_side_mode: se.sideMode,
            default_coupling_mode: se.couplingMode,
            rest_seconds: se.restSeconds,
            side_switch_rest_seconds: se.sideSwitchRestSeconds,
            notes: se.notes,
            created_at: nowMs,
            updated_at: nowMs,
            deleted_at: null,
          },
        });

        const wsRows = await db
          .select()
          .from(workoutSets)
          .where(
            and(
              eq(workoutSets.sessionExerciseId, se.id),
              isNull(workoutSets.deletedAt),
            ),
          )
          .orderBy(asc(workoutSets.setNumber), asc(workoutSets.side));

        for (const ws of wsRows) {
          const newTsId = generateId();
          await db.insert(templateSets).values({
            id: newTsId,
            userId,
            templateExerciseId: newTeId,
            setNumber: ws.setNumber,
            side: ws.side,
            setType: ws.setType,
            targetWeightKg: ws.weightKg,
            targetReps: ws.reps,
            restSecondsOverride: ws.restSecondsOverride,
            createdAt: nowMs,
            updatedAt: nowMs,
            deletedAt: null,
          });
          await enqueueOutboxItem(db, {
            userId,
            tableName: 'template_sets',
            recordId: newTsId,
            operation: 'upsert',
            structural: true,
            nowMs,
            row: {
              id: newTsId,
              user_id: userId,
              template_exercise_id: newTeId,
              set_number: ws.setNumber,
              side: ws.side,
              set_type: ws.setType,
              target_weight_kg: ws.weightKg,
              target_reps: ws.reps,
              rest_seconds_override: ws.restSecondsOverride,
              created_at: nowMs,
              updated_at: nowMs,
              deleted_at: null,
            },
          });
        }
      }
    }

    const ts = nextMonotonicUpdatedAt(session.updatedAt, nowMs);
    await db
      .update(workoutSessions)
      .set({
        status: 'completed',
        completedAt: completedAtMs,
        timerEndsAtMs: null,
        timerTotalSeconds: null,
        timerActiveSetId: null,
        timerKind: null,
        updatedAt: ts,
      })
      .where(eq(workoutSessions.id, sessionId));
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'workout_sessions',
      recordId: session.id,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: sessionToRow(session, {
        status: 'completed',
        completed_at: completedAtMs,
        timer_ends_at_ms: null,
        timer_total_seconds: null,
        timer_active_set_id: null,
        timer_kind: null,
        updated_at: ts,
      }),
    });
  });

  if (completedExerciseKeys.length > 0) {
    const existingNotes = getExerciseNotesMap(userId);
    const { nextMap, consumedKeys } = consumeNextOnlyNotesForCompletedSession(
      existingNotes,
      sessionId,
      completedExerciseKeys,
    );
    if (consumedKeys.length > 0) {
      setExerciseNotesMap(userId, nextMap);
    }
  }

  if (options.autoFinished) {
    markSessionAutoFinished(sessionId);
    void import('./restTimerService')
      .then((mod) => mod.sendAutoFinishedWorkoutNotification(completedTitle))
      .catch(() => undefined);
  }

  if (completedLogicalDate) {
    try {
      const { revertSpontaneousRestDayForDate } = await import(
        '@/features/planner/planRepo'
      );
      const revertResult = await revertSpontaneousRestDayForDate(
        userId,
        completedLogicalDate,
        nowMs,
        { skipSync: true },
      );
      if (
        revertResult.revertedCount > 0 &&
        isPlanUnlinked &&
        completedTemplateId &&
        revertResult.restoredSlot &&
        revertResult.restoredSlot.templateId === completedTemplateId &&
        revertResult.restoredSlot.revisionId !== null &&
        revertResult.restoredSlot.slotIndex !== null
      ) {
        const revId = revertResult.restoredSlot.revisionId;
        const slotIdx = revertResult.restoredSlot.slotIndex;
        await runInTransaction(async () => {
          const freshRows = await db
            .select()
            .from(workoutSessions)
            .where(
              and(
                eq(workoutSessions.id, sessionId),
                eq(workoutSessions.userId, userId),
                isNull(workoutSessions.deletedAt),
              ),
            )
            .limit(1);
          const fresh = freshRows[0];
          if (!fresh) return;
          const linkTs = nextMonotonicUpdatedAt(fresh.updatedAt, nowMs);
          await db
            .update(workoutSessions)
            .set({
              planRevisionId: revId,
              planSlotIndex: slotIdx,
              updatedAt: linkTs,
            })
            .where(eq(workoutSessions.id, sessionId));
          await enqueueOutboxItem(db, {
            userId,
            tableName: 'workout_sessions',
            recordId: fresh.id,
            operation: 'upsert',
            structural: true,
            nowMs: linkTs,
            row: sessionToRow(fresh, {
              plan_revision_id: revId,
              plan_slot_index: slotIdx,
              updated_at: linkTs,
            }),
          });
        });
      }
    } catch {
      // Non-fatal: workout completion must never fail if planner undo fails.
    }
  }

  userStateStorage.remove(MMKV_KEYS.userState.activeSessionId);
  setPendingStartSessionId(null);
  emitActiveWorkoutChanged();
  triggerBackgroundSync(userId);
  void import('@/features/reminders/reminderService')
    .then((mod) => mod.syncPreworkoutReminders(userId))
    .catch(() => undefined);
  endLiveWorkoutInBackground(userId);
  refreshTrainingWidgetInBackground(userId);
  publishCompletedWorkoutSocialInBackground(userId, sessionId);
}

export async function discardSession(
  userId: string,
  sessionId: string,
  nowMs: number = Date.now(),
): Promise<void> {
  await runInTransaction(async () => {
    const rows = await db
      .select()
      .from(workoutSessions)
      .where(
        and(
          eq(workoutSessions.id, sessionId),
          eq(workoutSessions.userId, userId),
          isNull(workoutSessions.deletedAt),
        ),
      )
      .limit(1);
    if (rows.length === 0) {
      return;
    }
    const row = rows[0];
    const ts = nextMonotonicUpdatedAt(row.updatedAt, nowMs);
    await db
      .update(workoutSessions)
      .set({
        status: 'discarded',
        timerEndsAtMs: null,
        timerTotalSeconds: null,
        timerActiveSetId: null,
        timerKind: null,
        updatedAt: ts,
      })
      .where(eq(workoutSessions.id, sessionId));
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'workout_sessions',
      recordId: row.id,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: sessionToRow(row, {
        status: 'discarded',
        timer_ends_at_ms: null,
        timer_total_seconds: null,
        timer_active_set_id: null,
        timer_kind: null,
        updated_at: ts,
      }),
    });
  });

  userStateStorage.remove(MMKV_KEYS.userState.activeSessionId);
  setPendingStartSessionId(null);
  emitActiveWorkoutChanged();
  triggerBackgroundSync(userId);
  void import('@/features/reminders/reminderService')
    .then((mod) => mod.syncPreworkoutReminders(userId))
    .catch(() => undefined);
  endLiveWorkoutInBackground(userId);
  refreshTrainingWidgetInBackground(userId);
}

/**
 * Saves or updates a persistent or next-workout-only note for an exercise.
 */
export function saveExerciseNote(
  userId: string,
  sessionId: string | null,
  exercise: {
    exerciseSource: ExerciseSource;
    catalogExerciseId: string | null;
    customExerciseId: string | null;
  },
  text: string,
  scope: ExerciseNoteScope,
  nowMs: number = Date.now(),
): void {
  const key = buildExerciseNoteKey(
    exercise.exerciseSource,
    exercise.catalogExerciseId,
    exercise.customExerciseId,
  );
  if (!key) {
    return;
  }
  const current = getExerciseNotesMap(userId);
  const next = upsertExerciseNote(current, key, text, scope, sessionId, nowMs);
  setExerciseNotesMap(userId, next);
}

/**
 * Deletes any stored persistent or next-workout-only note for an exercise.
 */
export function clearExerciseNote(
  userId: string,
  exercise: {
    exerciseSource: ExerciseSource;
    catalogExerciseId: string | null;
    customExerciseId: string | null;
  },
): void {
  const key = buildExerciseNoteKey(
    exercise.exerciseSource,
    exercise.catalogExerciseId,
    exercise.customExerciseId,
  );
  if (!key) {
    return;
  }
  const current = getExerciseNotesMap(userId);
  const next = deleteExerciseNote(current, key);
  setExerciseNotesMap(userId, next);
}
