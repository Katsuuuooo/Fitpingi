import { describe, expect, it } from 'vitest';

import type {
  PlanOverrideInput,
  PlanSessionInput,
  PlannerContext,
} from '../../src/domain/planner/scheduler';
import {
  computePreworkoutReminderSchedule,
  isSupplementTakenForDate,
  normalizeLeadMinutes,
  parseLocalTimeHHMM,
  pruneOldTakenDates,
  toggleSupplementTakenForDate,
} from '../../src/domain/reminders/reminders';

function makeContext(opts?: {
  plannedTimeLocal?: string | null;
  overrides?: PlanOverrideInput[];
  sessions?: PlanSessionInput[];
}): PlannerContext {
  return {
    trainingPlanId: 'plan-1',
    revisions: [
      {
        id: 'rev-1',
        trainingPlanId: 'plan-1',
        revisionNumber: 1,
        effectiveFromDate: '2026-12-01',
        cycleStartDate: '2026-12-01',
        plannedTimeLocal:
          opts && 'plannedTimeLocal' in opts
            ? (opts.plannedTimeLocal ?? null)
            : '18:00',
        cycleLengthDays: 3,
        slots: [
          {
            id: 'slot-0',
            planRevisionId: 'rev-1',
            slotIndex: 0,
            slotType: 'workout',
            templateId: 'tpl-push',
          },
          {
            id: 'slot-1',
            planRevisionId: 'rev-1',
            slotIndex: 1,
            slotType: 'rest',
            templateId: null,
          },
          {
            id: 'slot-2',
            planRevisionId: 'rev-1',
            slotIndex: 2,
            slotType: 'workout',
            templateId: 'tpl-pull',
          },
        ],
      },
    ],
    overrides: opts?.overrides ?? [],
    sessions: opts?.sessions ?? [],
    templateNames: {
      'tpl-push': 'Push',
      'tpl-pull': 'Pull',
    },
  };
}

describe('parseLocalTimeHHMM & normalizeLeadMinutes', () => {
  it('parses valid HH:MM and rejects invalid inputs', () => {
    expect(parseLocalTimeHHMM('08:30')).toEqual({ hour: 8, minute: 30 });
    expect(parseLocalTimeHHMM('23:59')).toEqual({ hour: 23, minute: 59 });
    expect(parseLocalTimeHHMM('24:00')).toBeNull();
    expect(parseLocalTimeHHMM('8:30')).toBeNull();
    expect(parseLocalTimeHHMM('12:60')).toBeNull();
  });

  it('clamps lead minutes between 5 and 180 and defaults non-finite to 30', () => {
    expect(normalizeLeadMinutes(1)).toBe(5);
    expect(normalizeLeadMinutes(30.4)).toBe(30);
    expect(normalizeLeadMinutes(250)).toBe(180);
    expect(normalizeLeadMinutes(Number.NaN)).toBe(30);
  });
});

describe('computePreworkoutReminderSchedule', () => {
  const nowMorningMs = new Date(2026, 11, 1, 10, 0, 0).getTime(); // 2026-12-01 10:00 local

  it('schedules fires X minutes before plannedTimeLocal and skips Rest Days', () => {
    const fires = computePreworkoutReminderSchedule({
      plannerContext: makeContext(),
      config: { enabled: true, leadMinutes: 30 },
      nowMs: nowMorningMs,
      logicalToday: '2026-12-01',
      horizonDays: 4,
    });

    // 12-01 Push (workout), 12-02 Rest (skip), 12-03 Pull (workout), 12-04 Push (workout)
    expect(fires.map((f) => f.logicalDate)).toEqual([
      '2026-12-01',
      '2026-12-03',
      '2026-12-04',
    ]);
    const expectedFirst = new Date(2026, 11, 1, 17, 30, 0).getTime();
    expect(fires[0].fireAtMs).toBe(expectedFirst);
    expect(fires[0].workoutTitle).toBe('Push');
    expect(fires[0].leadMinutes).toBe(30);
  });

  it('returns [] when disabled or when plannedTimeLocal is null', () => {
    expect(
      computePreworkoutReminderSchedule({
        plannerContext: makeContext(),
        config: { enabled: false, leadMinutes: 30 },
        nowMs: nowMorningMs,
        logicalToday: '2026-12-01',
      }),
    ).toEqual([]);

    expect(
      computePreworkoutReminderSchedule({
        plannerContext: makeContext({ plannedTimeLocal: null }),
        config: { enabled: true, leadMinutes: 30 },
        nowMs: nowMorningMs,
        logicalToday: '2026-12-01',
      }),
    ).toEqual([]);
  });

  it('skips triggers already in the past', () => {
    const lateMs = new Date(2026, 11, 1, 17, 45, 0).getTime(); // 17:30 reminder already passed
    const fires = computePreworkoutReminderSchedule({
      plannerContext: makeContext(),
      config: { enabled: true, leadMinutes: 30 },
      nowMs: lateMs,
      logicalToday: '2026-12-01',
      horizonDays: 4,
    });
    expect(fires.map((f) => f.logicalDate)).toEqual(['2026-12-03', '2026-12-04']);
  });

  it('cancels reminder on auto_shift, manual_shift, skipped, and completed workouts', () => {
    const shifted = computePreworkoutReminderSchedule({
      plannerContext: makeContext({
        overrides: [
          {
            id: 'ov-1',
            trainingPlanId: 'plan-1',
            revisionId: 'rev-1',
            logicalDate: '2026-12-01',
            overrideType: 'auto_shift',
            originDate: '2026-12-01',
            shiftDays: 1,
            swappedWithDate: null,
            targetSlotIndex: null,
            targetTemplateId: null,
            shiftBatchId: 'b1',
            revertedAt: null,
            createdAt: 100,
          },
        ],
      }),
      config: { enabled: true, leadMinutes: 30 },
      nowMs: nowMorningMs,
      logicalToday: '2026-12-01',
      horizonDays: 3,
    });
    // 12-01 auto_shifted (skip), 12-02 Push (scheduled), 12-03 Rest (skip)
    expect(shifted.map((f) => f.logicalDate)).toEqual(['2026-12-02']);

    const manualAndSkipped = computePreworkoutReminderSchedule({
      plannerContext: makeContext({
        overrides: [
          {
            id: 'ov-man',
            trainingPlanId: 'plan-1',
            revisionId: 'rev-1',
            logicalDate: '2026-12-01',
            overrideType: 'manual_shift',
            originDate: '2026-12-01',
            shiftDays: 1,
            swappedWithDate: null,
            targetSlotIndex: null,
            targetTemplateId: null,
            shiftBatchId: null,
            revertedAt: null,
            createdAt: 100,
          },
          {
            id: 'ov-skip',
            trainingPlanId: 'plan-1',
            revisionId: 'rev-1',
            logicalDate: '2026-12-02',
            overrideType: 'skipped',
            originDate: null,
            shiftDays: null,
            swappedWithDate: null,
            targetSlotIndex: null,
            targetTemplateId: null,
            shiftBatchId: null,
            revertedAt: null,
            createdAt: 101,
          },
        ],
      }),
      config: { enabled: true, leadMinutes: 30 },
      nowMs: nowMorningMs,
      logicalToday: '2026-12-01',
      horizonDays: 4,
    });
    // 12-01 manual_rest, 12-02 skipped, 12-03 Rest, 12-04 Pull
    expect(manualAndSkipped.map((f) => f.logicalDate)).toEqual(['2026-12-04']);

    const completed = computePreworkoutReminderSchedule({
      plannerContext: makeContext({
        sessions: [
          {
            id: 's1',
            templateId: 'tpl-push',
            planRevisionId: 'rev-1',
            planSlotIndex: 0,
            status: 'completed',
            startedAt: nowMorningMs,
            logicalDate: '2026-12-01',
          },
        ],
      }),
      config: { enabled: true, leadMinutes: 30 },
      nowMs: nowMorningMs,
      logicalToday: '2026-12-01',
      horizonDays: 3,
    });
    expect(completed.map((f) => f.logicalDate)).toEqual(['2026-12-03']);
  });

  it('moves reminders accurately on swap and pull_forward overrides', () => {
    const swapped = computePreworkoutReminderSchedule({
      plannerContext: makeContext({
        overrides: [
          {
            id: 'ov-swap',
            trainingPlanId: 'plan-1',
            revisionId: 'rev-1',
            logicalDate: '2026-12-01',
            overrideType: 'swap',
            originDate: null,
            shiftDays: null,
            swappedWithDate: '2026-12-02',
            targetSlotIndex: null,
            targetTemplateId: null,
            shiftBatchId: null,
            revertedAt: null,
            createdAt: 100,
          },
        ],
      }),
      config: { enabled: true, leadMinutes: 30 },
      nowMs: nowMorningMs,
      logicalToday: '2026-12-01',
      horizonDays: 3,
    });
    // 12-01 became Rest, 12-02 received Push, 12-03 Pull
    expect(swapped.map((f) => f.logicalDate)).toEqual(['2026-12-02', '2026-12-03']);
    expect(swapped[0].workoutTitle).toBe('Push');

    const pulled = computePreworkoutReminderSchedule({
      plannerContext: makeContext({
        overrides: [
          {
            id: 'ov-pull',
            trainingPlanId: 'plan-1',
            revisionId: 'rev-1',
            logicalDate: '2026-12-02',
            overrideType: 'pull_forward',
            originDate: '2026-12-02',
            shiftDays: -1,
            swappedWithDate: null,
            targetSlotIndex: 2,
            targetTemplateId: 'tpl-pull',
            shiftBatchId: null,
            revertedAt: null,
            createdAt: 100,
          },
        ],
      }),
      config: { enabled: true, leadMinutes: 45 },
      nowMs: nowMorningMs,
      logicalToday: '2026-12-01',
      horizonDays: 3,
    });
    // 12-01 Push, 12-02 Pull (pulled forward), 12-03 Push
    expect(pulled.map((f) => [f.logicalDate, f.workoutTitle])).toEqual([
      ['2026-12-01', 'Push'],
      ['2026-12-02', 'Pull'],
      ['2026-12-03', 'Push'],
    ]);
  });
});

describe('Supplement taken-state helpers', () => {
  it('toggles, explicitly sets, and prunes old logical dates', () => {
    let map = {};
    expect(isSupplementTakenForDate(map, '2026-12-10', 'creatine')).toBe(false);

    map = toggleSupplementTakenForDate(map, '2026-12-10', 'creatine');
    expect(isSupplementTakenForDate(map, '2026-12-10', 'creatine')).toBe(true);

    map = toggleSupplementTakenForDate(map, '2026-12-10', 'creatine', true);
    expect(map).toEqual({ '2026-12-10': ['creatine'] });

    map = toggleSupplementTakenForDate(map, '2026-12-10', 'creatine');
    expect(isSupplementTakenForDate(map, '2026-12-10', 'creatine')).toBe(false);

    const pruned = pruneOldTakenDates(
      {
        '2026-10-01': ['creatine'],
        '2026-12-01': ['omega3'],
        '2026-12-10': [],
      },
      '2026-12-15',
      30,
    );
    expect(pruned).toEqual({ '2026-12-01': ['omega3'] });
  });
});
