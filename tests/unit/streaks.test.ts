import { describe, expect, it } from 'vitest';

import { computeLogicalDate } from '../../src/domain/date/logicalDate';
import type {
  PlanOverrideInput,
  PlanRevisionInput,
  PlanSessionInput,
  PlannerContext,
} from '../../src/domain/planner/scheduler';
import {
  computeNutritionStreak,
  computeTrainingStreak,
  formatWorkoutShareText,
} from '../../src/domain/streaks/streaks';

function makePushRestPullContext(opts?: {
  cycleStartDate?: string;
  effectiveFromDate?: string;
  slots?: ({ slotType: 'workout'; templateId: string } | { slotType: 'rest' })[];
  overrides?: PlanOverrideInput[];
  sessions?: PlanSessionInput[];
  extraRevisions?: PlanRevisionInput[];
}): PlannerContext {
  const cycleStartDate = opts?.cycleStartDate ?? '2026-12-01';
  const effectiveFromDate = opts?.effectiveFromDate ?? cycleStartDate;
  const rawSlots = opts?.slots ?? [
    { slotType: 'workout', templateId: 'tpl-push' },
    { slotType: 'rest' },
    { slotType: 'workout', templateId: 'tpl-pull' },
  ];

  const baseRev: PlanRevisionInput = {
    id: 'rev-1',
    trainingPlanId: 'plan-1',
    revisionNumber: 1,
    effectiveFromDate,
    cycleStartDate,
    plannedTimeLocal: '18:00',
    cycleLengthDays: rawSlots.length,
    slots: rawSlots.map((s, idx) => ({
      id: `slot-1-${idx}`,
      planRevisionId: 'rev-1',
      slotIndex: idx,
      slotType: s.slotType,
      templateId: s.slotType === 'workout' ? s.templateId : null,
    })),
  };

  return {
    trainingPlanId: 'plan-1',
    revisions: [baseRev, ...(opts?.extraRevisions ?? [])],
    overrides: opts?.overrides ?? [],
    sessions: opts?.sessions ?? [],
    templateNames: {
      'tpl-push': 'Push',
      'tpl-pull': 'Pull',
      'tpl-legs': 'Beine',
    },
  };
}

function makeSession(
  id: string,
  logicalDate: string,
  templateId: string | null,
  slotIndex: number | null,
  revisionId: string | null = 'rev-1',
): PlanSessionInput {
  return {
    id,
    templateId,
    planRevisionId: revisionId,
    planSlotIndex: slotIndex,
    status: 'completed',
    startedAt: 1_700_000_000_000,
    logicalDate,
  };
}

describe('computeTrainingStreak', () => {
  it('bridges regular planned Rest Days without breaking the streak', () => {
    // 2026-12-01: Push (done), 12-02: Rest (protected), 12-03: Pull (done), 12-04: Push (done)
    const context = makePushRestPullContext({
      sessions: [
        makeSession('s1', '2026-12-01', 'tpl-push', 0),
        makeSession('s2', '2026-12-03', 'tpl-pull', 2),
        makeSession('s3', '2026-12-04', 'tpl-push', 0),
      ],
    });

    const result = computeTrainingStreak({
      plannerContext: context,
      completedSessionDates: ['2026-12-01', '2026-12-03', '2026-12-04'],
      logicalToday: '2026-12-04',
    });

    expect(result.hasActivePlan).toBe(true);
    expect(result.currentStreakDays).toBe(4);
    expect(result.longestStreakDays).toBe(4);
    expect(result.completedWorkoutsInStreak).toBe(3);
    expect(result.protectedRestDaysInStreak).toBe(1);
    expect(result.todayStatus).toBe('completed');
  });

  it('protects today when today is a regular planned Rest Day after a workout', () => {
    // 12-01: Push (done), 12-02: Rest (today)
    const context = makePushRestPullContext({
      sessions: [makeSession('s1', '2026-12-01', 'tpl-push', 0)],
    });

    const result = computeTrainingStreak({
      plannerContext: context,
      completedSessionDates: ['2026-12-01'],
      logicalToday: '2026-12-02',
    });

    expect(result.currentStreakDays).toBe(2);
    expect(result.completedWorkoutsInStreak).toBe(1);
    expect(result.protectedRestDaysInStreak).toBe(1);
    expect(result.todayStatus).toBe('rest_protected');
  });

  it('returns 0 when the run only contains planned Rest Days (0 workouts)', () => {
    const context = makePushRestPullContext({
      slots: [{ slotType: 'rest' }, { slotType: 'rest' }],
      sessions: [],
    });

    const result = computeTrainingStreak({
      plannerContext: context,
      completedSessionDates: [],
      logicalToday: '2026-12-05',
    });

    expect(result.currentStreakDays).toBe(0);
    expect(result.longestStreakDays).toBe(0);
    expect(result.completedWorkoutsInStreak).toBe(0);
    expect(result.protectedRestDaysInStreak).toBe(0);
  });

  it('strictly breaks the streak on auto_shift overrides', () => {
    const context = makePushRestPullContext({
      sessions: [
        makeSession('s1', '2026-12-01', 'tpl-push', 0),
        makeSession('s2', '2026-12-04', 'tpl-pull', 2),
      ],
      overrides: [
        {
          id: 'ov-shift',
          trainingPlanId: 'plan-1',
          revisionId: 'rev-1',
          logicalDate: '2026-12-03',
          overrideType: 'auto_shift',
          originDate: '2026-12-03',
          shiftDays: 1,
          swappedWithDate: null,
          targetSlotIndex: null,
          targetTemplateId: null,
          shiftBatchId: 'batch-1',
          revertedAt: null,
          createdAt: 100,
        },
      ],
    });

    const result = computeTrainingStreak({
      plannerContext: context,
      completedSessionDates: ['2026-12-01', '2026-12-04'],
      logicalToday: '2026-12-04',
    });

    expect(result.currentStreakDays).toBe(1);
    expect(result.longestStreakDays).toBe(2); // 12-01 + 12-02 rest
    expect(result.todayStatus).toBe('completed');
  });

  it('strictly breaks the streak on missed, skipped, and manual_shift overrides', () => {
    const baseOverrides: PlanOverrideInput[] = [
      {
        id: 'ov-missed',
        trainingPlanId: 'plan-1',
        revisionId: 'rev-1',
        logicalDate: '2026-12-03',
        overrideType: 'missed',
        originDate: null,
        shiftDays: null,
        swappedWithDate: null,
        targetSlotIndex: null,
        targetTemplateId: null,
        shiftBatchId: null,
        revertedAt: null,
        createdAt: 100,
      },
    ];

    const missedResult = computeTrainingStreak({
      plannerContext: makePushRestPullContext({
        sessions: [
          makeSession('s1', '2026-12-01', 'tpl-push', 0),
          makeSession('s2', '2026-12-04', 'tpl-push', 0),
        ],
        overrides: baseOverrides,
      }),
      completedSessionDates: ['2026-12-01', '2026-12-04'],
      logicalToday: '2026-12-04',
    });
    expect(missedResult.currentStreakDays).toBe(1);

    const skippedResult = computeTrainingStreak({
      plannerContext: makePushRestPullContext({
        sessions: [
          makeSession('s1', '2026-12-01', 'tpl-push', 0),
          makeSession('s2', '2026-12-04', 'tpl-push', 0),
        ],
        overrides: [
          {
            ...baseOverrides[0],
            id: 'ov-skipped',
            overrideType: 'skipped',
          },
        ],
      }),
      completedSessionDates: ['2026-12-01', '2026-12-04'],
      logicalToday: '2026-12-04',
    });
    expect(skippedResult.currentStreakDays).toBe(1);

    const manualRestResult = computeTrainingStreak({
      plannerContext: makePushRestPullContext({
        sessions: [makeSession('s1', '2026-12-01', 'tpl-push', 0)],
        overrides: [
          {
            ...baseOverrides[0],
            id: 'ov-manual',
            logicalDate: '2026-12-03',
            overrideType: 'manual_shift',
            originDate: '2026-12-03',
            shiftDays: 1,
          },
        ],
      }),
      completedSessionDates: ['2026-12-01'],
      logicalToday: '2026-12-03',
    });
    expect(manualRestResult.currentStreakDays).toBe(0);
    expect(manualRestResult.todayStatus).toBe('broken');
  });

  it('keeps yesterday streak alive while today workout is still open', () => {
    // 12-01: Push (done), 12-02: Rest (protected), 12-03: Pull (today, open)
    const context = makePushRestPullContext({
      sessions: [makeSession('s1', '2026-12-01', 'tpl-push', 0)],
    });

    const result = computeTrainingStreak({
      plannerContext: context,
      completedSessionDates: ['2026-12-01'],
      logicalToday: '2026-12-03',
    });

    expect(result.currentStreakDays).toBe(2);
    expect(result.todayStatus).toBe('open');
  });

  it('credits a late-night 03:50 local workout to the previous logical day', () => {
    const nightMs = new Date(2026, 11, 2, 3, 50, 0).getTime(); // 2026-12-02 03:50 local
    const logicalDate = computeLogicalDate(nightMs);
    expect(logicalDate).toBe('2026-12-01');

    const context = makePushRestPullContext({
      sessions: [makeSession('s1', logicalDate, 'tpl-push', 0)],
    });

    const result = computeTrainingStreak({
      plannerContext: context,
      completedSessionDates: [logicalDate],
      logicalToday: '2026-12-02', // Rest Day today
    });

    expect(result.currentStreakDays).toBe(2);
    expect(result.completedWorkoutsInStreak).toBe(1);
    expect(result.todayStatus).toBe('rest_protected');
  });

  it('preserves streak across plan revisions without retroactively rewriting history', () => {
    const rev2: PlanRevisionInput = {
      id: 'rev-2',
      trainingPlanId: 'plan-1',
      revisionNumber: 2,
      effectiveFromDate: '2026-12-03',
      cycleStartDate: '2026-12-03',
      plannedTimeLocal: '19:00',
      cycleLengthDays: 2,
      slots: [
        {
          id: 'slot-2-0',
          planRevisionId: 'rev-2',
          slotIndex: 0,
          slotType: 'workout',
          templateId: 'tpl-legs',
        },
        {
          id: 'slot-2-1',
          planRevisionId: 'rev-2',
          slotIndex: 1,
          slotType: 'rest',
          templateId: null,
        },
      ],
    };

    const context = makePushRestPullContext({
      extraRevisions: [rev2],
      sessions: [
        makeSession('s1', '2026-12-01', 'tpl-push', 0, 'rev-1'),
        makeSession('s2', '2026-12-03', 'tpl-legs', 0, 'rev-2'),
      ],
    });

    const result = computeTrainingStreak({
      plannerContext: context,
      completedSessionDates: ['2026-12-01', '2026-12-03'],
      logicalToday: '2026-12-04', // Rest Day in rev-2
    });

    expect(result.currentStreakDays).toBe(4);
    expect(result.completedWorkoutsInStreak).toBe(2);
    expect(result.protectedRestDaysInStreak).toBe(2);
    expect(result.todayStatus).toBe('rest_protected');
  });

  it('falls back to consecutive completed workout days when no active plan exists', () => {
    const result = computeTrainingStreak({
      plannerContext: null,
      completedSessionDates: [
        '2026-12-01',
        '2026-12-02',
        '2026-12-04',
        '2026-12-05',
        '2026-12-06',
      ],
      logicalToday: '2026-12-06',
    });

    expect(result.hasActivePlan).toBe(false);
    expect(result.currentStreakDays).toBe(3);
    expect(result.longestStreakDays).toBe(3);
    expect(result.protectedRestDaysInStreak).toBe(0);
    expect(result.todayStatus).toBe('completed');
  });
});

describe('computeNutritionStreak', () => {
  it('computes consecutive current and longest streaks and keeps yesterday alive if today is open', () => {
    const openToday = computeNutritionStreak({
      loggedLogicalDates: [
        '2026-12-01',
        '2026-12-02',
        '2026-12-03',
        '2026-12-04',
        '2026-12-06',
        '2026-12-07',
      ],
      logicalToday: '2026-12-08',
    });
    expect(openToday.currentStreakDays).toBe(2);
    expect(openToday.longestStreakDays).toBe(4);
    expect(openToday.todayLogged).toBe(false);

    const loggedToday = computeNutritionStreak({
      loggedLogicalDates: ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-08'],
      logicalToday: '2026-12-08',
    });
    expect(loggedToday.currentStreakDays).toBe(3);
    expect(loggedToday.longestStreakDays).toBe(3);
    expect(loggedToday.todayLogged).toBe(true);
  });

  it('returns 0 when the last entry was before yesterday', () => {
    const broken = computeNutritionStreak({
      loggedLogicalDates: ['2026-12-01', '2026-12-02'],
      logicalToday: '2026-12-05',
    });
    expect(broken.currentStreakDays).toBe(0);
    expect(broken.longestStreakDays).toBe(2);
    expect(broken.todayLogged).toBe(false);
  });
});

describe('formatWorkoutShareText', () => {
  it('formats German share text with comma decimal volume and streak line', () => {
    const text = formatWorkoutShareText({
      title: 'Push A',
      logicalDate: '2026-12-10',
      durationSec: 3675,
      totalVolumeKg: 4250.5,
      exerciseCount: 6,
      totalPrCount: 2,
      trainingStreakDays: 5,
    });

    expect(text).toContain('Fitpingi · Push A (2026-12-10)');
    expect(text).toContain('61:15 Min.');
    expect(text).toContain('4250,5 kg');
    expect(text).toContain('PRs: 2');
    expect(text).toContain('Trainings-Streak: 5 Tage');
  });
});
