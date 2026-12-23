import { describe, expect, it } from 'vitest';

import { computeLogicalDate } from '../../src/domain/date/logicalDate';
import {
  addIsoDays,
  computePendingAutoShift,
  computeUndoAutoShift,
  diffIsoDays,
  findLatestActiveAutoShiftForUndo,
  findNextScheduledWorkout,
  formatWeekdayShortDe,
  getRevisionForDate,
  isValidPlannedTimeLocal,
  resolveBaseSlotForDate,
  resolveScheduledDay,
  resolveScheduleRange,
  type PlannerContext,
  type PlanOverrideInput,
  type PlanRevisionInput,
  type PlanSessionInput,
} from '../../src/domain/planner/scheduler';

const PLAN_ID = 'plan-1';
const TPL_PUSH = 'tpl-push';
const TPL_PULL = 'tpl-pull';
const TPL_LEGS = 'tpl-legs';

const TEMPLATE_NAMES = {
  [TPL_PUSH]: 'Push',
  [TPL_PULL]: 'Pull',
  [TPL_LEGS]: 'Legs',
};

function makePplRestRevision(overrides?: Partial<PlanRevisionInput>): PlanRevisionInput {
  const id = overrides?.id ?? 'rev-1';
  return {
    id,
    trainingPlanId: PLAN_ID,
    revisionNumber: 1,
    effectiveFromDate: '2026-12-01',
    cycleStartDate: '2026-12-01',
    plannedTimeLocal: '18:00',
    cycleLengthDays: 4,
    slots: [
      { id: `${id}-s0`, planRevisionId: id, slotIndex: 0, slotType: 'workout', templateId: TPL_PUSH },
      { id: `${id}-s1`, planRevisionId: id, slotIndex: 1, slotType: 'workout', templateId: TPL_PULL },
      { id: `${id}-s2`, planRevisionId: id, slotIndex: 2, slotType: 'rest', templateId: null },
      { id: `${id}-s3`, planRevisionId: id, slotIndex: 3, slotType: 'workout', templateId: TPL_LEGS },
    ],
    ...overrides,
  };
}

function makeContext(
  revisions: PlanRevisionInput[] = [makePplRestRevision()],
  overrides: PlanOverrideInput[] = [],
  sessions: PlanSessionInput[] = [],
): PlannerContext {
  return {
    trainingPlanId: PLAN_ID,
    revisions,
    overrides,
    sessions,
    templateNames: TEMPLATE_NAMES,
  };
}

describe('planner calendar & time helpers', () => {
  it('validates strict HH:MM local times', () => {
    expect(isValidPlannedTimeLocal('00:00')).toBe(true);
    expect(isValidPlannedTimeLocal('06:30')).toBe(true);
    expect(isValidPlannedTimeLocal('18:05')).toBe(true);
    expect(isValidPlannedTimeLocal('23:59')).toBe(true);

    expect(isValidPlannedTimeLocal('24:00')).toBe(false);
    expect(isValidPlannedTimeLocal('9:30')).toBe(false);
    expect(isValidPlannedTimeLocal('12:60')).toBe(false);
    expect(isValidPlannedTimeLocal('18:5')).toBe(false);
    expect(isValidPlannedTimeLocal('')).toBe(false);
    expect(isValidPlannedTimeLocal('ab:cd')).toBe(false);
  });

  it('performs DST-immune date diffs, additions, and German weekdays', () => {
    // Europe/Berlin spring forward (2026-03-29) and fall back (2026-10-25).
    expect(addIsoDays('2026-03-28', 2)).toBe('2026-03-30');
    expect(diffIsoDays('2026-03-28', '2026-03-30')).toBe(2);
    expect(addIsoDays('2026-10-24', 2)).toBe('2026-10-26');
    expect(diffIsoDays('2026-10-24', '2026-10-26')).toBe(2);
    expect(addIsoDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addIsoDays('2024-03-01', -1)).toBe('2024-02-29');

    // Years < 100 handled without 1900-offset corruption.
    expect(addIsoDays('0050-01-01', 1)).toBe('0050-01-02');
    expect(diffIsoDays('0050-01-01', '0050-01-05')).toBe(4);

    // Known weekday: 2026-12-20 is Sunday.
    expect(formatWeekdayShortDe('2026-12-20')).toBe('So');
    expect(formatWeekdayShortDe('2026-12-21')).toBe('Mo');
    expect(formatWeekdayShortDe('2026-12-26')).toBe('Sa');
  });
});

describe('planner revisions', () => {
  it('selects revision by effectiveFromDate and tie-breaks same-day revisions by revisionNumber', () => {
    const rev1 = makePplRestRevision({
      id: 'rev-1',
      revisionNumber: 1,
      effectiveFromDate: '2026-12-01',
      cycleStartDate: '2026-12-01',
    });
    const rev2 = makePplRestRevision({
      id: 'rev-2',
      revisionNumber: 2,
      effectiveFromDate: '2026-12-10',
      cycleStartDate: '2026-12-10',
      cycleLengthDays: 2,
      slots: [
        { id: 'r2-s0', planRevisionId: 'rev-2', slotIndex: 0, slotType: 'workout', templateId: TPL_LEGS },
        { id: 'r2-s1', planRevisionId: 'rev-2', slotIndex: 1, slotType: 'rest', templateId: null },
      ],
    });
    const rev3 = makePplRestRevision({
      id: 'rev-3',
      revisionNumber: 3,
      effectiveFromDate: '2026-12-10',
      cycleStartDate: '2026-12-10',
      cycleLengthDays: 2,
      slots: [
        { id: 'r3-s0', planRevisionId: 'rev-3', slotIndex: 0, slotType: 'workout', templateId: TPL_PULL },
        { id: 'r3-s1', planRevisionId: 'rev-3', slotIndex: 1, slotType: 'rest', templateId: null },
      ],
    });
    const revDeleted = makePplRestRevision({
      id: 'rev-4',
      revisionNumber: 4,
      effectiveFromDate: '2026-12-10',
      deletedAt: 999,
    });

    const ctx = makeContext([rev1, rev2, rev3, revDeleted]);
    expect(getRevisionForDate(ctx.revisions, '2026-11-30')).toBeNull();
    expect(getRevisionForDate(ctx.revisions, '2026-12-09')?.id).toBe('rev-1');
    expect(getRevisionForDate(ctx.revisions, '2026-12-10')?.id).toBe('rev-3');

    // Past date preserves rev-1 schedule; new date uses rev-3.
    const past = resolveScheduledDay('2026-12-02', ctx, '2026-12-10');
    expect(past.revisionId).toBe('rev-1');
    expect(past.templateId).toBe(TPL_PULL);

    const today = resolveScheduledDay('2026-12-10', ctx, '2026-12-10');
    expect(today.revisionId).toBe('rev-3');
    expect(today.templateId).toBe(TPL_PULL);
  });

  it('returns null base slot before cycleStartDate', () => {
    const rev = makePplRestRevision({
      effectiveFromDate: '2026-12-01',
      cycleStartDate: '2026-12-05',
    });
    expect(resolveBaseSlotForDate('2026-12-04', rev, [])).toBeNull();
    expect(resolveBaseSlotForDate('2026-12-05', rev, [])?.kind).toBe('slot');
  });
});

describe('04:00 logical cutoff & night-workout protection', () => {
  it('protects a workout started at 03:50 (still in_progress or completed) from auto_shift after 04:00', () => {
    const start0350 = new Date(2026, 11, 2, 3, 50, 0).getTime(); // Dec 02 03:50 local -> logical Dec 01
    const logicalAtStart = computeLogicalDate(start0350);
    expect(logicalAtStart).toBe('2026-12-01');

    const after0400 = new Date(2026, 11, 2, 4, 5, 0).getTime();
    const logicalToday = computeLogicalDate(after0400);
    expect(logicalToday).toBe('2026-12-02');

    // Active in_progress session linked to Dec 01 Push blocks auto_shift.
    const inProgressCtx = makeContext([makePplRestRevision()], [], [
      {
        id: 'sess-night-live',
        templateId: TPL_PUSH,
        planRevisionId: 'rev-1',
        planSlotIndex: 0,
        status: 'in_progress',
        startedAt: start0350,
        logicalDate: logicalAtStart,
      },
    ]);
    expect(
      resolveScheduledDay('2026-12-01', inProgressCtx, logicalToday).status,
    ).toBe('workout_in_progress');
    expect(computePendingAutoShift(inProgressCtx, logicalToday)).toBeNull();

    // Completed session started at 03:50 also blocks auto_shift.
    const completedCtx = makeContext([makePplRestRevision()], [], [
      {
        id: 'sess-night-done',
        templateId: TPL_PUSH,
        planRevisionId: 'rev-1',
        planSlotIndex: 0,
        status: 'completed',
        startedAt: start0350,
        logicalDate: logicalAtStart,
      },
    ]);
    expect(
      resolveScheduledDay('2026-12-01', completedCtx, logicalToday).status,
    ).toBe('workout_completed');
    expect(computePendingAutoShift(completedCtx, logicalToday)).toBeNull();
  });
});

describe('rest-day auto-fulfillment & free workout isolation', () => {
  it('automatically fulfills past planned rest days without any session', () => {
    const ctx = makeContext([makePplRestRevision()], [], [
      {
        id: 's1',
        templateId: TPL_PUSH,
        planRevisionId: 'rev-1',
        planSlotIndex: 0,
        status: 'completed',
        startedAt: 100,
        logicalDate: '2026-12-01',
      },
      {
        id: 's2',
        templateId: TPL_PULL,
        planRevisionId: 'rev-1',
        planSlotIndex: 1,
        status: 'completed',
        startedAt: 200,
        logicalDate: '2026-12-02',
      },
    ]);
    // Dec 03 is rest day, logicalToday is Dec 04.
    expect(resolveScheduledDay('2026-12-03', ctx, '2026-12-04').status).toBe(
      'rest_fulfilled',
    );
    expect(resolveScheduledDay('2026-12-03', ctx, '2026-12-03').status).toBe(
      'rest_planned',
    );
    expect(computePendingAutoShift(ctx, '2026-12-04')).toBeNull();
  });

  it('ignores free workouts (no templateId and no planRevisionId) for fulfillment and auto_shift', () => {
    const ctx = makeContext([makePplRestRevision()], [], [
      {
        id: 'free-1',
        templateId: null,
        planRevisionId: null,
        planSlotIndex: null,
        status: 'completed',
        startedAt: 100,
        logicalDate: '2026-12-01',
      },
    ]);

    const dec01 = resolveScheduledDay('2026-12-01', ctx, '2026-12-02');
    expect(dec01.status).toBe('workout_planned');
    expect(dec01.matchedSessionId).toBeNull();

    const pending = computePendingAutoShift(ctx, '2026-12-02');
    expect(pending).not.toBeNull();
    expect(pending?.originDate).toBe('2026-12-01');
    expect(pending?.shiftDays).toBe(1);
  });

  it('ignores detached "Training nach Plan" sessions (templateId set, no plan link) for cycle state', () => {
    const ctx = makeContext([makePplRestRevision()], [], [
      {
        id: 'detached-1',
        templateId: TPL_PUSH,
        planRevisionId: null,
        planSlotIndex: null,
        status: 'completed',
        startedAt: 100,
        logicalDate: '2026-12-01',
      },
    ]);

    const dec01 = resolveScheduledDay('2026-12-01', ctx, '2026-12-01');
    expect(dec01.status).toBe('workout_planned');
    expect(dec01.matchedSessionId).toBeNull();
  });
});

describe('bundled auto_shift & 1-tap undo', () => {
  it('bundles multi-day misses into one shift and undo marks only missed workouts (not rest days)', () => {
    const baseCtx = makeContext();
    // Cycle: Dec 01=Push, Dec 02=Pull, Dec 03=Rest, Dec 04=Legs.
    // User doesn't open app until Dec 04.
    const pending = computePendingAutoShift(baseCtx, '2026-12-04');
    expect(pending).toEqual({
      trainingPlanId: PLAN_ID,
      revisionId: 'rev-1',
      originDate: '2026-12-01',
      logicalDate: '2026-12-04',
      shiftDays: 3,
    });

    const autoShiftOv: PlanOverrideInput = {
      id: 'ov-auto-1',
      trainingPlanId: PLAN_ID,
      revisionId: 'rev-1',
      logicalDate: '2026-12-04',
      overrideType: 'auto_shift',
      originDate: '2026-12-01',
      shiftDays: 3,
      swappedWithDate: null,
      targetSlotIndex: null,
      targetTemplateId: null,
      shiftBatchId: 'batch-1',
      revertedAt: null,
      createdAt: 1000,
    };
    const shiftedCtx = makeContext([makePplRestRevision()], [autoShiftOv]);
    const shiftedRange = resolveScheduleRange(
      '2026-12-01',
      '2026-12-04',
      shiftedCtx,
      '2026-12-04',
    );
    expect(shiftedRange.map((d) => d.status)).toEqual([
      'auto_shifted',
      'auto_shifted',
      'auto_shifted',
      'workout_planned',
    ]);
    expect(shiftedRange[3].templateId).toBe(TPL_PUSH);

    expect(
      findLatestActiveAutoShiftForUndo(shiftedCtx.overrides, 'rev-1', '2026-12-04'),
    ).toEqual({
      shiftBatchId: 'batch-1',
      revisionId: 'rev-1',
      originDate: '2026-12-01',
      logicalDate: '2026-12-04',
      shiftDays: 3,
    });

    // Undo should mark Dec 01 & Dec 02 as missed, NOT Dec 03 (Rest Day).
    const undoPlan = computeUndoAutoShift(shiftedCtx, 'batch-1', '2026-12-04');
    expect(undoPlan?.missedDatesToMark).toEqual(['2026-12-01', '2026-12-02']);

    // Apply undo and confirm no re-shift is triggered.
    const revertedOverrides: PlanOverrideInput[] = [
      { ...autoShiftOv, revertedAt: 2000 },
      {
        id: 'ov-missed-1',
        trainingPlanId: PLAN_ID,
        revisionId: 'rev-1',
        logicalDate: '2026-12-01',
        overrideType: 'missed',
        originDate: '2026-12-01',
        shiftDays: null,
        swappedWithDate: null,
        targetSlotIndex: null,
        targetTemplateId: null,
        shiftBatchId: 'batch-1',
        revertedAt: null,
        createdAt: 2000,
      },
      {
        id: 'ov-missed-2',
        trainingPlanId: PLAN_ID,
        revisionId: 'rev-1',
        logicalDate: '2026-12-02',
        overrideType: 'missed',
        originDate: '2026-12-02',
        shiftDays: null,
        swappedWithDate: null,
        targetSlotIndex: null,
        targetTemplateId: null,
        shiftBatchId: 'batch-1',
        revertedAt: null,
        createdAt: 2000,
      },
    ];
    const undoneCtx = makeContext([makePplRestRevision()], revertedOverrides);
    expect(resolveScheduledDay('2026-12-01', undoneCtx, '2026-12-04').status).toBe('missed');
    expect(resolveScheduledDay('2026-12-02', undoneCtx, '2026-12-04').status).toBe('missed');
    expect(resolveScheduledDay('2026-12-03', undoneCtx, '2026-12-04').status).toBe('rest_fulfilled');
    expect(resolveScheduledDay('2026-12-04', undoneCtx, '2026-12-04').templateId).toBe(TPL_LEGS);
    expect(computePendingAutoShift(undoneCtx, '2026-12-04')).toBeNull();
    expect(
      findLatestActiveAutoShiftForUndo(undoneCtx.overrides, 'rev-1', '2026-12-04'),
    ).toBeNull();
  });
});

describe('spontaneous rest day, pull-forward, and one-off swaps', () => {
  it('supports manual_shift (+1) vs skipped for spontaneous rest day', () => {
    const manualShiftOv: PlanOverrideInput = {
      id: 'ov-man-1',
      trainingPlanId: PLAN_ID,
      revisionId: 'rev-1',
      logicalDate: '2026-12-01',
      overrideType: 'manual_shift',
      originDate: '2026-12-01',
      shiftDays: 1,
      swappedWithDate: null,
      targetSlotIndex: null,
      targetTemplateId: null,
      shiftBatchId: 'man-batch-1',
      revertedAt: null,
      createdAt: 100,
    };
    const shiftCtx = makeContext([makePplRestRevision()], [manualShiftOv]);
    expect(resolveScheduledDay('2026-12-01', shiftCtx, '2026-12-01').status).toBe('manual_rest');
    expect(resolveScheduledDay('2026-12-02', shiftCtx, '2026-12-01').templateId).toBe(TPL_PUSH);
    expect(resolveScheduledDay('2026-12-03', shiftCtx, '2026-12-01').templateId).toBe(TPL_PULL);
    expect(resolveScheduledDay('2026-12-04', shiftCtx, '2026-12-01').slotType).toBe('rest');

    const skipOv: PlanOverrideInput = {
      ...manualShiftOv,
      id: 'ov-skip-1',
      overrideType: 'skipped',
      shiftDays: null,
      shiftBatchId: null,
    };
    const skipCtx = makeContext([makePplRestRevision()], [skipOv]);
    expect(resolveScheduledDay('2026-12-01', skipCtx, '2026-12-01').status).toBe('skipped');
    expect(resolveScheduledDay('2026-12-02', skipCtx, '2026-12-01').templateId).toBe(TPL_PULL);
    expect(computePendingAutoShift(skipCtx, '2026-12-02')).toBeNull();
  });

  it('supports pull_forward on rest day via swap vs -1 cycle shift', () => {
    const baseCtx = makeContext();
    // On Dec 03 (Rest), next workout is Dec 04 (Legs).
    const next = findNextScheduledWorkout(baseCtx, '2026-12-03', '2026-12-03');
    expect(next?.date).toBe('2026-12-04');
    expect(next?.templateId).toBe(TPL_LEGS);

    const swapOv: PlanOverrideInput = {
      id: 'ov-swap-1',
      trainingPlanId: PLAN_ID,
      revisionId: 'rev-1',
      logicalDate: '2026-12-03',
      overrideType: 'swap',
      originDate: '2026-12-03',
      shiftDays: null,
      swappedWithDate: '2026-12-04',
      targetSlotIndex: 3,
      targetTemplateId: TPL_LEGS,
      shiftBatchId: null,
      revertedAt: null,
      createdAt: 500,
    };
    const swapCtx = makeContext([makePplRestRevision()], [swapOv]);
    expect(resolveScheduledDay('2026-12-03', swapCtx, '2026-12-03').templateId).toBe(TPL_LEGS);
    expect(resolveScheduledDay('2026-12-04', swapCtx, '2026-12-03').slotType).toBe('rest');
    // Day 5 (Dec 05) stays untouched as Push!
    expect(resolveScheduledDay('2026-12-05', swapCtx, '2026-12-03').templateId).toBe(TPL_PUSH);

    const pullOv: PlanOverrideInput = {
      id: 'ov-pull-1',
      trainingPlanId: PLAN_ID,
      revisionId: 'rev-1',
      logicalDate: '2026-12-03',
      overrideType: 'pull_forward',
      originDate: '2026-12-03',
      shiftDays: -1,
      swappedWithDate: null,
      targetSlotIndex: 3,
      targetTemplateId: TPL_LEGS,
      shiftBatchId: 'pull-batch-1',
      revertedAt: null,
      createdAt: 500,
    };
    const pullCtx = makeContext([makePplRestRevision()], [pullOv]);
    expect(resolveScheduledDay('2026-12-03', pullCtx, '2026-12-03').templateId).toBe(TPL_LEGS);
    expect(resolveScheduledDay('2026-12-04', pullCtx, '2026-12-03').templateId).toBe(TPL_PUSH);
    expect(resolveScheduledDay('2026-12-05', pullCtx, '2026-12-03').templateId).toBe(TPL_PULL);
  });

  it('handles bidirectional one-off swaps and override recency precedence', () => {
    const manualShiftOv: PlanOverrideInput = {
      id: 'ov-man-2',
      trainingPlanId: PLAN_ID,
      revisionId: 'rev-1',
      logicalDate: '2026-12-01',
      overrideType: 'manual_shift',
      originDate: '2026-12-01',
      shiftDays: 1,
      swappedWithDate: null,
      targetSlotIndex: null,
      targetTemplateId: null,
      shiftBatchId: 'man-batch-2',
      revertedAt: null,
      createdAt: 100,
    };
    // Newer swap overrides the manual_rest gap on Dec 01.
    const swapAfterRest: PlanOverrideInput = {
      id: 'ov-swap-2',
      trainingPlanId: PLAN_ID,
      revisionId: 'rev-1',
      logicalDate: '2026-12-01',
      overrideType: 'swap',
      originDate: '2026-12-01',
      shiftDays: null,
      swappedWithDate: '2026-12-02',
      targetSlotIndex: 0,
      targetTemplateId: TPL_PUSH,
      shiftBatchId: null,
      revertedAt: null,
      createdAt: 200,
    };
    const ctx = makeContext([makePplRestRevision()], [manualShiftOv, swapAfterRest]);
    expect(resolveScheduledDay('2026-12-01', ctx, '2026-12-01').templateId).toBe(TPL_PUSH);
    expect(resolveScheduledDay('2026-12-02', ctx, '2026-12-01').status).toBe('manual_rest');

    // Even newer point override (skipped) beats the swap on Dec 01.
    const skipAfterSwap: PlanOverrideInput = {
      id: 'ov-skip-2',
      trainingPlanId: PLAN_ID,
      revisionId: 'rev-1',
      logicalDate: '2026-12-01',
      overrideType: 'skipped',
      originDate: '2026-12-01',
      shiftDays: null,
      swappedWithDate: null,
      targetSlotIndex: null,
      targetTemplateId: null,
      shiftBatchId: null,
      revertedAt: null,
      createdAt: 300,
    };
    const ctxSkipped = makeContext(
      [makePplRestRevision()],
      [manualShiftOv, swapAfterRest, skipAfterSwap],
    );
    expect(resolveScheduledDay('2026-12-01', ctxSkipped, '2026-12-01').status).toBe('skipped');
  });
});
