import { and, asc, eq, inArray, isNull } from 'drizzle-orm';

import { db, runInTransaction } from '@/db/client';
import {
  planOverrides,
  planRevisions,
  planRevisionSlots,
  trainingPlans,
  workoutSessions,
  workoutTemplates,
} from '@/db/schema';
import {
  getCurrentLogicalDate,
  isValidIsoDate,
} from '@/domain/date/logicalDate';
import { buildSwapChain } from '@/domain/dnd/dragReorder';
import {
  computePendingAutoShift,
  computeUndoAutoShift,
  diffIsoDays,
  getRevisionForDate,
  isValidPlannedTimeLocal,
  resolveScheduledDay,
  type PendingAutoShift,
  type PlannerContext,
  type PlanOverrideInput,
  type PlanRevisionInput,
  type PlanSlotInput,
  type PlanSlotType,
} from '@/domain/planner/scheduler';
import { enqueueOutboxItem, nextMonotonicUpdatedAt } from '@/sync/outbox';
import { triggerBackgroundSync } from '@/sync/syncEngine';

function reschedulePreworkoutInBackground(userId: string): void {
  void import('@/features/reminders/reminderService')
    .then((mod) => mod.syncPreworkoutReminders(userId))
    .catch(() => undefined);
  void import('@/features/widgets/widgetBridge')
    .then((mod) => mod.syncTrainingWidget(userId))
    .catch(() => undefined);
}

export interface ActivePlanSummary {
  id: string;
  name: string;
  isActive: boolean;
  updatedAt: number;
}

export interface ActivePlanData {
  plan: ActivePlanSummary;
  context: PlannerContext;
  currentRevision: PlanRevisionInput | null;
}

export interface PlanSlotDraft {
  slotType: PlanSlotType;
  templateId: string | null;
}

export interface SavePlanRevisionInput {
  name: string;
  cycleStartDate: string;
  plannedTimeLocal: string | null;
  slots: PlanSlotDraft[];
  /**
   * Optional override for `effectiveFromDate` when creating/updating a plan.
   * Defaults to `cycleStartDate` for a brand-new plan, and `logicalToday`
   * when adding a new revision to an existing plan so past weeks stay intact.
   */
  effectiveFromDate?: string;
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

function trainingPlanToRow(
  row: typeof trainingPlans.$inferSelect,
  overrides?: Partial<Record<string, unknown>>,
): Record<string, unknown> {
  return {
    id: row.id,
    user_id: row.userId,
    name: row.name,
    is_active: row.isActive ? 1 : 0,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    ...overrides,
  };
}

function planOverrideToRow(
  row: typeof planOverrides.$inferSelect,
  overrides?: Partial<Record<string, unknown>>,
): Record<string, unknown> {
  return {
    id: row.id,
    user_id: row.userId,
    training_plan_id: row.trainingPlanId,
    revision_id: row.revisionId,
    logical_date: row.logicalDate,
    override_type: row.overrideType,
    origin_date: row.originDate,
    shift_days: row.shiftDays,
    swapped_with_date: row.swappedWithDate,
    target_slot_index: row.targetSlotIndex,
    target_template_id: row.targetTemplateId,
    shift_batch_id: row.shiftBatchId,
    reverted_at: row.revertedAt,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
    ...overrides,
  };
}

/**
 * Loads the user's active training plan with all non-deleted revisions, slots,
 * overrides, sessions, and template display names for pure scheduler resolution.
 */
export async function getActivePlanContext(
  userId: string,
  logicalToday: string = getCurrentLogicalDate(),
): Promise<ActivePlanData | null> {
  const plans = await db
    .select()
    .from(trainingPlans)
    .where(
      and(
        eq(trainingPlans.userId, userId),
        eq(trainingPlans.isActive, true),
        isNull(trainingPlans.deletedAt),
      ),
    )
    .limit(1);

  if (plans.length === 0) {
    return null;
  }

  const plan = plans[0];
  const [revRows, overrideRows, sessionRows, templateRows] = await Promise.all([
    db
      .select()
      .from(planRevisions)
      .where(
        and(
          eq(planRevisions.userId, userId),
          eq(planRevisions.trainingPlanId, plan.id),
          isNull(planRevisions.deletedAt),
        ),
      )
      .orderBy(asc(planRevisions.revisionNumber)),
    db
      .select()
      .from(planOverrides)
      .where(
        and(
          eq(planOverrides.userId, userId),
          eq(planOverrides.trainingPlanId, plan.id),
          isNull(planOverrides.deletedAt),
        ),
      )
      .orderBy(asc(planOverrides.createdAt)),
    db
      .select({
        id: workoutSessions.id,
        templateId: workoutSessions.templateId,
        planRevisionId: workoutSessions.planRevisionId,
        planSlotIndex: workoutSessions.planSlotIndex,
        status: workoutSessions.status,
        startedAt: workoutSessions.startedAt,
        logicalDate: workoutSessions.logicalDate,
        deletedAt: workoutSessions.deletedAt,
      })
      .from(workoutSessions)
      .where(
        and(
          eq(workoutSessions.userId, userId),
          isNull(workoutSessions.deletedAt),
        ),
      ),
    db
      .select({
        id: workoutTemplates.id,
        name: workoutTemplates.name,
      })
      .from(workoutTemplates)
      .where(
        and(
          eq(workoutTemplates.userId, userId),
          isNull(workoutTemplates.deletedAt),
        ),
      ),
  ]);

  const revIds = revRows.map((r) => r.id);
  const slotRows =
    revIds.length > 0
      ? await db
          .select()
          .from(planRevisionSlots)
          .where(
            and(
              eq(planRevisionSlots.userId, userId),
              inArray(planRevisionSlots.planRevisionId, revIds),
              isNull(planRevisionSlots.deletedAt),
            ),
          )
          .orderBy(asc(planRevisionSlots.slotIndex))
      : [];

  const slotsByRev = new Map<string, PlanSlotInput[]>();
  for (const s of slotRows) {
    const list = slotsByRev.get(s.planRevisionId) ?? [];
    list.push({
      id: s.id,
      planRevisionId: s.planRevisionId,
      slotIndex: s.slotIndex,
      slotType: s.slotType,
      templateId: s.templateId,
    });
    slotsByRev.set(s.planRevisionId, list);
  }

  const revisions: PlanRevisionInput[] = revRows.map((r) => ({
    id: r.id,
    trainingPlanId: r.trainingPlanId,
    revisionNumber: r.revisionNumber,
    effectiveFromDate: r.effectiveFromDate,
    cycleStartDate: r.cycleStartDate,
    plannedTimeLocal: r.plannedTimeLocal,
    cycleLengthDays: r.cycleLengthDays,
    slots: slotsByRev.get(r.id) ?? [],
    deletedAt: r.deletedAt,
  }));

  const overrides: PlanOverrideInput[] = overrideRows.map((o) => ({
    id: o.id,
    trainingPlanId: o.trainingPlanId,
    revisionId: o.revisionId,
    logicalDate: o.logicalDate,
    overrideType: o.overrideType,
    originDate: o.originDate,
    shiftDays: o.shiftDays,
    swappedWithDate: o.swappedWithDate,
    targetSlotIndex: o.targetSlotIndex,
    targetTemplateId: o.targetTemplateId,
    shiftBatchId: o.shiftBatchId,
    revertedAt: o.revertedAt,
    createdAt: o.createdAt,
    deletedAt: o.deletedAt,
  }));

  const templateNames: Record<string, string> = {};
  for (const tpl of templateRows) {
    templateNames[tpl.id] = tpl.name;
  }

  const context: PlannerContext = {
    trainingPlanId: plan.id,
    revisions,
    overrides,
    sessions: sessionRows,
    templateNames,
  };

  return {
    plan: {
      id: plan.id,
      name: plan.name,
      isActive: Boolean(plan.isActive),
      updatedAt: plan.updatedAt,
    },
    context,
    currentRevision: getRevisionForDate(revisions, logicalToday),
  };
}

/**
 * Creates the active training plan (revision 1) or appends a new immutable
 * revision effective from `logicalToday` so past weeks keep their history.
 */
export async function savePlanRevision(
  userId: string,
  input: SavePlanRevisionInput,
  logicalToday: string = getCurrentLogicalDate(),
  nowMs: number = Date.now(),
): Promise<{
  trainingPlanId: string;
  revisionId: string;
  revisionNumber: number;
}> {
  const cleanName = input.name.trim();
  if (!cleanName) {
    throw new Error('Bitte gib einen Namen für den Trainingsplan ein.');
  }
  if (!isValidIsoDate(input.cycleStartDate)) {
    throw new Error('Ungültiges Startdatum (Format: JJJJ-MM-TT).');
  }
  if (!isValidIsoDate(logicalToday)) {
    throw new Error('Ungültiges heutiges Datum.');
  }

  const rawTime = input.plannedTimeLocal?.trim() ?? '';
  const plannedTimeLocal = rawTime.length > 0 ? rawTime : null;
  if (plannedTimeLocal !== null && !isValidPlannedTimeLocal(plannedTimeLocal)) {
    throw new Error('Ungültige Uhrzeit (Format: HH:MM, z. B. 18:00).');
  }

  if (input.slots.length === 0) {
    throw new Error('Der Zyklus muss mindestens einen Tag enthalten.');
  }

  const normalizedSlots: PlanSlotDraft[] = input.slots.map((slot, index) => {
    if (slot.slotType === 'workout') {
      const tplId = slot.templateId?.trim() ?? '';
      if (!tplId) {
        throw new Error(
          `Tag ${index + 1} ist ein Trainingstag, hat aber keine Vorlage.`,
        );
      }
      return { slotType: 'workout', templateId: tplId };
    }
    return { slotType: 'rest', templateId: null };
  });

  const existingPlans = await db
    .select()
    .from(trainingPlans)
    .where(
      and(
        eq(trainingPlans.userId, userId),
        eq(trainingPlans.isActive, true),
        isNull(trainingPlans.deletedAt),
      ),
    )
    .limit(1);

  const existingPlan = existingPlans[0] ?? null;
  const trainingPlanId = existingPlan ? existingPlan.id : generateId();
  const revisionId = generateId();

  let revisionNumber = 1;
  let effectiveFromDate = input.effectiveFromDate ?? input.cycleStartDate;

  if (existingPlan) {
    const existingRevs = await db
      .select({ revisionNumber: planRevisions.revisionNumber })
      .from(planRevisions)
      .where(
        and(
          eq(planRevisions.userId, userId),
          eq(planRevisions.trainingPlanId, existingPlan.id),
          isNull(planRevisions.deletedAt),
        ),
      );
    const maxRev = existingRevs.reduce(
      (max, r) => (r.revisionNumber > max ? r.revisionNumber : max),
      0,
    );
    revisionNumber = maxRev + 1;
    effectiveFromDate = input.effectiveFromDate ?? logicalToday;
  }

  if (!isValidIsoDate(effectiveFromDate)) {
    throw new Error('Ungültiges Gültigkeitsdatum.');
  }

  await runInTransaction(async () => {
    if (!existingPlan) {
      await db.insert(trainingPlans).values({
        id: trainingPlanId,
        userId,
        name: cleanName,
        isActive: true,
        createdAt: nowMs,
        updatedAt: nowMs,
        deletedAt: null,
      });
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'training_plans',
        recordId: trainingPlanId,
        operation: 'upsert',
        structural: true,
        nowMs,
        row: {
          id: trainingPlanId,
          user_id: userId,
          name: cleanName,
          is_active: 1,
          created_at: nowMs,
          updated_at: nowMs,
          deleted_at: null,
        },
      });
    } else if (existingPlan.name !== cleanName) {
      const updatedAt = nextMonotonicUpdatedAt(existingPlan.updatedAt, nowMs);
      await db
        .update(trainingPlans)
        .set({ name: cleanName, updatedAt })
        .where(
          and(
            eq(trainingPlans.id, existingPlan.id),
            eq(trainingPlans.userId, userId),
          ),
        );
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'training_plans',
        recordId: existingPlan.id,
        operation: 'upsert',
        structural: true,
        nowMs: updatedAt,
        row: trainingPlanToRow(existingPlan, {
          name: cleanName,
          updated_at: updatedAt,
        }),
      });
    }

    await db.insert(planRevisions).values({
      id: revisionId,
      userId,
      trainingPlanId,
      revisionNumber,
      effectiveFromDate,
      cycleStartDate: input.cycleStartDate,
      plannedTimeLocal,
      cycleLengthDays: normalizedSlots.length,
      createdAt: nowMs,
      updatedAt: nowMs,
      deletedAt: null,
    });
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'plan_revisions',
      recordId: revisionId,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: {
        id: revisionId,
        user_id: userId,
        training_plan_id: trainingPlanId,
        revision_number: revisionNumber,
        effective_from_date: effectiveFromDate,
        cycle_start_date: input.cycleStartDate,
        planned_time_local: plannedTimeLocal,
        cycle_length_days: normalizedSlots.length,
        created_at: nowMs,
        updated_at: nowMs,
        deleted_at: null,
      },
    });

    for (let i = 0; i < normalizedSlots.length; i += 1) {
      const slot = normalizedSlots[i];
      const slotId = generateId();
      await db.insert(planRevisionSlots).values({
        id: slotId,
        userId,
        planRevisionId: revisionId,
        slotIndex: i,
        slotType: slot.slotType,
        templateId: slot.templateId,
        createdAt: nowMs,
        updatedAt: nowMs,
        deletedAt: null,
      });
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'plan_revision_slots',
        recordId: slotId,
        operation: 'upsert',
        structural: true,
        nowMs,
        row: {
          id: slotId,
          user_id: userId,
          plan_revision_id: revisionId,
          slot_index: i,
          slot_type: slot.slotType,
          template_id: slot.templateId,
          created_at: nowMs,
          updated_at: nowMs,
          deleted_at: null,
        },
      });
    }
  });

  triggerBackgroundSync(userId);
  reschedulePreworkoutInBackground(userId);
  return { trainingPlanId, revisionId, revisionNumber };
}

/**
 * Persists a single bundled `auto_shift` override if the active plan has any
 * uncompleted workout days strictly before `logicalToday`.
 */
export async function syncAutoShiftIfNeeded(
  userId: string,
  logicalToday: string = getCurrentLogicalDate(),
  nowMs: number = Date.now(),
): Promise<(PendingAutoShift & { shiftBatchId: string }) | null> {
  const active = await getActivePlanContext(userId, logicalToday);
  if (!active) {
    return null;
  }

  const pending = computePendingAutoShift(active.context, logicalToday);
  if (!pending) {
    return null;
  }

  const overrideId = generateId();
  const shiftBatchId = generateId();

  await runInTransaction(async () => {
    await db.insert(planOverrides).values({
      id: overrideId,
      userId,
      trainingPlanId: pending.trainingPlanId,
      revisionId: pending.revisionId,
      logicalDate: pending.logicalDate,
      overrideType: 'auto_shift',
      originDate: pending.originDate,
      shiftDays: pending.shiftDays,
      swappedWithDate: null,
      targetSlotIndex: null,
      targetTemplateId: null,
      shiftBatchId,
      revertedAt: null,
      createdAt: nowMs,
      updatedAt: nowMs,
      deletedAt: null,
    });
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'plan_overrides',
      recordId: overrideId,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: {
        id: overrideId,
        user_id: userId,
        training_plan_id: pending.trainingPlanId,
        revision_id: pending.revisionId,
        logical_date: pending.logicalDate,
        override_type: 'auto_shift',
        origin_date: pending.originDate,
        shift_days: pending.shiftDays,
        swapped_with_date: null,
        target_slot_index: null,
        target_template_id: null,
        shift_batch_id: shiftBatchId,
        reverted_at: null,
        created_at: nowMs,
        updated_at: nowMs,
        deleted_at: null,
      },
    });
  });

  triggerBackgroundSync(userId);
  reschedulePreworkoutInBackground(userId);
  return { ...pending, shiftBatchId };
}

/**
 * Persists a dynamic calendar day move (`fromIndex` -> `toIndex`) across the
 * visible chronological `dates` slice as a minimal monotonic swap chain so
 * intermediate days shift dynamically without losing or duplicating any day.
 */
export async function moveCalendarDayInRange(
  userId: string,
  dates: readonly string[],
  fromIndex: number,
  toIndex: number,
  baseNowMs: number = Date.now(),
): Promise<string[]> {
  const chain = buildSwapChain(dates, fromIndex, toIndex);
  if (chain.length === 0) {
    return [];
  }
  const createdIds: string[] = [];
  for (let i = 0; i < chain.length; i += 1) {
    const [dateA, dateB] = chain[i]!;
    const id = await createOneOffSwapOverride(
      userId,
      dateA,
      dateB,
      baseNowMs + i,
    );
    createdIds.push(id);
  }
  return createdIds;
}

/**
 * Reverts an `auto_shift` batch in 1 tap: marks the shift rows as reverted and
 * inserts `missed` overrides ONLY for days that would have been planned workouts
 * (never rest days), preventing immediate re-shifting.
 */
export async function undoAutoShift(
  userId: string,
  shiftBatchId: string,
  logicalToday: string = getCurrentLogicalDate(),
  nowMs: number = Date.now(),
): Promise<{ revertedCount: number; missedDates: string[] } | null> {
  const active = await getActivePlanContext(userId, logicalToday);
  if (!active) {
    return null;
  }

  const undoPlan = computeUndoAutoShift(active.context, shiftBatchId, logicalToday);
  if (!undoPlan) {
    return null;
  }

  const rowsToRevert = await db
    .select()
    .from(planOverrides)
    .where(
      and(
        eq(planOverrides.userId, userId),
        inArray(planOverrides.id, undoPlan.overrideIdsToRevert),
      ),
    );

  await runInTransaction(async () => {
    for (const row of rowsToRevert) {
      const updatedAt = nextMonotonicUpdatedAt(row.updatedAt, nowMs);
      await db
        .update(planOverrides)
        .set({ revertedAt: nowMs, updatedAt })
        .where(
          and(
            eq(planOverrides.id, row.id),
            eq(planOverrides.userId, userId),
          ),
        );
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'plan_overrides',
        recordId: row.id,
        operation: 'upsert',
        structural: true,
        nowMs: updatedAt,
        row: planOverrideToRow(row, {
          reverted_at: nowMs,
          updated_at: updatedAt,
        }),
      });
    }

    for (const missedDate of undoPlan.missedDatesToMark) {
      const missedId = generateId();
      await db.insert(planOverrides).values({
        id: missedId,
        userId,
        trainingPlanId: undoPlan.trainingPlanId,
        revisionId: undoPlan.revisionId,
        logicalDate: missedDate,
        overrideType: 'missed',
        originDate: missedDate,
        shiftDays: null,
        swappedWithDate: null,
        targetSlotIndex: null,
        targetTemplateId: null,
        shiftBatchId: undoPlan.shiftBatchId,
        revertedAt: null,
        createdAt: nowMs,
        updatedAt: nowMs,
        deletedAt: null,
      });
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'plan_overrides',
        recordId: missedId,
        operation: 'upsert',
        structural: true,
        nowMs,
        row: {
          id: missedId,
          user_id: userId,
          training_plan_id: undoPlan.trainingPlanId,
          revision_id: undoPlan.revisionId,
          logical_date: missedDate,
          override_type: 'missed',
          origin_date: missedDate,
          shift_days: null,
          swapped_with_date: null,
          target_slot_index: null,
          target_template_id: null,
          shift_batch_id: undoPlan.shiftBatchId,
          reverted_at: null,
          created_at: nowMs,
          updated_at: nowMs,
          deleted_at: null,
        },
      });
    }
  });

  triggerBackgroundSync(userId);
  reschedulePreworkoutInBackground(userId);
  return {
    revertedCount: rowsToRevert.length,
    missedDates: undoPlan.missedDatesToMark,
  };
}

/**
 * Turns today's planned workout into a spontaneous rest day:
 * - `'shift_plus_one'`: pushes the entire cycle forward by +1 day (`manual_shift`).
 * - `'skip'`: skips today's workout only (`skipped`).
 */
export async function applySpontaneousRestDay(
  userId: string,
  logicalToday: string = getCurrentLogicalDate(),
  mode: 'shift_plus_one' | 'skip',
  nowMs: number = Date.now(),
): Promise<string> {
  const active = await getActivePlanContext(userId, logicalToday);
  const rev = active?.currentRevision ?? null;
  if (!active || !rev) {
    throw new Error('Kein aktiver Trainingsplan für heute gefunden.');
  }

  const overrideId = generateId();
  const isShift = mode === 'shift_plus_one';
  const shiftBatchId = isShift ? generateId() : null;

  await runInTransaction(async () => {
    await db.insert(planOverrides).values({
      id: overrideId,
      userId,
      trainingPlanId: active.plan.id,
      revisionId: rev.id,
      logicalDate: logicalToday,
      overrideType: isShift ? 'manual_shift' : 'skipped',
      originDate: logicalToday,
      shiftDays: isShift ? 1 : null,
      swappedWithDate: null,
      targetSlotIndex: null,
      targetTemplateId: null,
      shiftBatchId,
      revertedAt: null,
      createdAt: nowMs,
      updatedAt: nowMs,
      deletedAt: null,
    });
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'plan_overrides',
      recordId: overrideId,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: {
        id: overrideId,
        user_id: userId,
        training_plan_id: active.plan.id,
        revision_id: rev.id,
        logical_date: logicalToday,
        override_type: isShift ? 'manual_shift' : 'skipped',
        origin_date: logicalToday,
        shift_days: isShift ? 1 : null,
        swapped_with_date: null,
        target_slot_index: null,
        target_template_id: null,
        shift_batch_id: shiftBatchId,
        reverted_at: null,
        created_at: nowMs,
        updated_at: nowMs,
        deleted_at: null,
      },
    });
  });

  triggerBackgroundSync(userId);
  reschedulePreworkoutInBackground(userId);
  return overrideId;
}

/**
 * Pulls the next scheduled workout onto today's rest day:
 * - `'swap'`: exchanges today with `nextWorkout.logicalDate` (subsequent days unchanged).
 * - `'pull_forward'`: shifts the cycle forward so `nextWorkout` lands on today.
 */
export async function pullForwardOnRestDay(
  userId: string,
  logicalToday: string,
  mode: 'swap' | 'pull_forward',
  nextWorkout: {
    logicalDate: string;
    slotIndex: number;
    templateId: string;
  },
  nowMs: number = Date.now(),
): Promise<string> {
  const active = await getActivePlanContext(userId, logicalToday);
  const rev = active?.currentRevision ?? null;
  if (!active || !rev) {
    throw new Error('Kein aktiver Trainingsplan für heute gefunden.');
  }

  const delta = diffIsoDays(logicalToday, nextWorkout.logicalDate);
  if (delta < 1) {
    throw new Error('Das nächste Training muss nach dem heutigen Tag liegen.');
  }

  const overrideId = generateId();
  const isSwap = mode === 'swap';
  const shiftBatchId = isSwap ? null : generateId();

  await runInTransaction(async () => {
    await db.insert(planOverrides).values({
      id: overrideId,
      userId,
      trainingPlanId: active.plan.id,
      revisionId: rev.id,
      logicalDate: logicalToday,
      overrideType: isSwap ? 'swap' : 'pull_forward',
      originDate: logicalToday,
      shiftDays: isSwap ? null : -delta,
      swappedWithDate: isSwap ? nextWorkout.logicalDate : null,
      targetSlotIndex: nextWorkout.slotIndex,
      targetTemplateId: nextWorkout.templateId,
      shiftBatchId,
      revertedAt: null,
      createdAt: nowMs,
      updatedAt: nowMs,
      deletedAt: null,
    });
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'plan_overrides',
      recordId: overrideId,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: {
        id: overrideId,
        user_id: userId,
        training_plan_id: active.plan.id,
        revision_id: rev.id,
        logical_date: logicalToday,
        override_type: isSwap ? 'swap' : 'pull_forward',
        origin_date: logicalToday,
        shift_days: isSwap ? null : -delta,
        swapped_with_date: isSwap ? nextWorkout.logicalDate : null,
        target_slot_index: nextWorkout.slotIndex,
        target_template_id: nextWorkout.templateId,
        shift_batch_id: shiftBatchId,
        reverted_at: null,
        created_at: nowMs,
        updated_at: nowMs,
        deleted_at: null,
      },
    });
  });

  triggerBackgroundSync(userId);
  reschedulePreworkoutInBackground(userId);
  return overrideId;
}

/**
 * Creates a canonical one-off swap override exchanging two distinct calendar days.
 */
export async function createOneOffSwapOverride(
  userId: string,
  dateA: string,
  dateB: string,
  nowMs: number = Date.now(),
): Promise<string> {
  if (!isValidIsoDate(dateA) || !isValidIsoDate(dateB)) {
    throw new Error('Bitte wähle zwei gültige Kalendertage aus.');
  }
  if (dateA === dateB) {
    throw new Error('Bitte wähle zwei unterschiedliche Tage zum Tauschen.');
  }

  const logicalToday = getCurrentLogicalDate(nowMs);
  const active = await getActivePlanContext(userId, logicalToday);
  if (!active) {
    throw new Error('Kein aktiver Trainingsplan gefunden.');
  }

  const first = dateA < dateB ? dateA : dateB;
  const second = dateA < dateB ? dateB : dateA;
  const rev =
    getRevisionForDate(active.context.revisions, first) ??
    active.currentRevision;
  if (!rev) {
    throw new Error('Keine gültige Plan-Revision für dieses Datum gefunden.');
  }

  const secondDay = resolveScheduledDay(second, active.context, logicalToday);
  const overrideId = generateId();

  await runInTransaction(async () => {
    await db.insert(planOverrides).values({
      id: overrideId,
      userId,
      trainingPlanId: active.plan.id,
      revisionId: rev.id,
      logicalDate: first,
      overrideType: 'swap',
      originDate: first,
      shiftDays: null,
      swappedWithDate: second,
      targetSlotIndex: secondDay.slotIndex,
      targetTemplateId: secondDay.templateId,
      shiftBatchId: null,
      revertedAt: null,
      createdAt: nowMs,
      updatedAt: nowMs,
      deletedAt: null,
    });
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'plan_overrides',
      recordId: overrideId,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: {
        id: overrideId,
        user_id: userId,
        training_plan_id: active.plan.id,
        revision_id: rev.id,
        logical_date: first,
        override_type: 'swap',
        origin_date: first,
        shift_days: null,
        swapped_with_date: second,
        target_slot_index: secondDay.slotIndex,
        target_template_id: secondDay.templateId,
        shift_batch_id: null,
        reverted_at: null,
        created_at: nowMs,
        updated_at: nowMs,
        deleted_at: null,
      },
    });
  });

  triggerBackgroundSync(userId);
  reschedulePreworkoutInBackground(userId);
  return overrideId;
}

/**
 * Shifts the active cycle starting at `logicalToday` by `shiftDays`
 * (negative = pull forward, positive = push back).
 */
export async function shiftCycleByDays(
  userId: string,
  logicalToday: string,
  shiftDays: number,
  nowMs: number = Date.now(),
): Promise<string> {
  if (!Number.isInteger(shiftDays) || shiftDays === 0) {
    throw new Error('Bitte eine Verschiebung ungleich 0 Tagen angeben.');
  }
  const active = await getActivePlanContext(userId, logicalToday);
  const rev = active?.currentRevision ?? null;
  if (!active || !rev) {
    throw new Error('Kein aktiver Trainingsplan für heute gefunden.');
  }

  const overrideId = generateId();
  const shiftBatchId = generateId();
  // Always use `pull_forward` so both -1 and +1 perform a gapless cycle
  // rotation (Option A), keeping `manual_shift` strictly for spontaneous rest days.
  const overrideType = 'pull_forward';

  await runInTransaction(async () => {
    await db.insert(planOverrides).values({
      id: overrideId,
      userId,
      trainingPlanId: active.plan.id,
      revisionId: rev.id,
      logicalDate: logicalToday,
      overrideType,
      originDate: logicalToday,
      shiftDays,
      swappedWithDate: null,
      targetSlotIndex: null,
      targetTemplateId: null,
      shiftBatchId,
      revertedAt: null,
      createdAt: nowMs,
      updatedAt: nowMs,
      deletedAt: null,
    });
    await enqueueOutboxItem(db, {
      userId,
      tableName: 'plan_overrides',
      recordId: overrideId,
      operation: 'upsert',
      structural: true,
      nowMs,
      row: {
        id: overrideId,
        user_id: userId,
        training_plan_id: active.plan.id,
        revision_id: rev.id,
        logical_date: logicalToday,
        override_type: overrideType,
        origin_date: logicalToday,
        shift_days: shiftDays,
        swapped_with_date: null,
        target_slot_index: null,
        target_template_id: null,
        shift_batch_id: shiftBatchId,
        reverted_at: null,
        created_at: nowMs,
        updated_at: nowMs,
        deleted_at: null,
      },
    });
  });

  triggerBackgroundSync(userId);
  reschedulePreworkoutInBackground(userId);
  return overrideId;
}

/**
 * Reverts active spontaneous rest day overrides (`skipped` or `manual_shift`
 * gap with `shiftDays === 1`) on `logicalDate`.
 *
 * Optionally returns the restored planned slot info so a completed session
 * can be linked back to that cycle slot if it matches the template.
 */
export async function revertSpontaneousRestDayForDate(
  userId: string,
  logicalDate: string,
  nowMs: number = Date.now(),
  options?: {
    skipSync?: boolean;
  },
): Promise<{
  revertedCount: number;
  restoredSlot: {
    revisionId: string | null;
    slotIndex: number | null;
    templateId: string | null;
  } | null;
}> {
  if (!isValidIsoDate(logicalDate)) {
    return { revertedCount: 0, restoredSlot: null };
  }

  const active = await getActivePlanContext(userId, logicalDate);
  if (!active) {
    return { revertedCount: 0, restoredSlot: null };
  }

  const toRevertIds = active.context.overrides
    .filter(
      (o) =>
        o.deletedAt == null &&
        o.revertedAt == null &&
        o.logicalDate === logicalDate &&
        (o.overrideType === 'skipped' ||
          (o.overrideType === 'manual_shift' &&
            (o.originDate ?? o.logicalDate) === logicalDate &&
            (o.shiftDays ?? 0) === 1)),
    )
    .map((o) => o.id);

  if (toRevertIds.length === 0) {
    return { revertedCount: 0, restoredSlot: null };
  }

  const rowsToRevert = await db
    .select()
    .from(planOverrides)
    .where(
      and(
        eq(planOverrides.userId, userId),
        inArray(planOverrides.id, toRevertIds),
      ),
    );

  if (rowsToRevert.length === 0) {
    return { revertedCount: 0, restoredSlot: null };
  }

  await runInTransaction(async () => {
    for (const row of rowsToRevert) {
      const updatedAt = nextMonotonicUpdatedAt(row.updatedAt, nowMs);
      await db
        .update(planOverrides)
        .set({ revertedAt: nowMs, updatedAt })
        .where(
          and(
            eq(planOverrides.id, row.id),
            eq(planOverrides.userId, userId),
          ),
        );
      await enqueueOutboxItem(db, {
        userId,
        tableName: 'plan_overrides',
        recordId: row.id,
        operation: 'upsert',
        structural: true,
        nowMs: updatedAt,
        row: planOverrideToRow(row, {
          reverted_at: nowMs,
          updated_at: updatedAt,
        }),
      });
    }
  });

  const revertedSet = new Set(rowsToRevert.map((r) => r.id));
  const nextContext: PlannerContext = {
    ...active.context,
    overrides: active.context.overrides.filter((o) => !revertedSet.has(o.id)),
  };
  const restoredDay = resolveScheduledDay(logicalDate, nextContext, logicalDate);

  if (!options?.skipSync) {
    triggerBackgroundSync(userId);
    reschedulePreworkoutInBackground(userId);
  }

  return {
    revertedCount: rowsToRevert.length,
    restoredSlot:
      restoredDay.slotType === 'workout'
        ? {
            revisionId: restoredDay.sourceRevisionId ?? restoredDay.revisionId,
            slotIndex: restoredDay.slotIndex,
            templateId: restoredDay.templateId,
          }
        : null,
  };
}
