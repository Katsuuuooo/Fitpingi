import { describe, expect, it } from 'vitest';

import {
  resolveScheduleRange,
  type PlannerContext,
} from '../../src/domain/planner/scheduler';

function makeContext(overrides: PlannerContext['overrides']): PlannerContext {
  return {
    trainingPlanId: 'plan-1',
    revisions: [
      {
        id: 'rev-1',
        trainingPlanId: 'plan-1',
        revisionNumber: 1,
        effectiveFromDate: '2026-12-01',
        cycleStartDate: '2026-12-01',
        plannedTimeLocal: '18:00',
        cycleLengthDays: 3,
        slots: [
          { id: 's0', planRevisionId: 'rev-1', slotIndex: 0, slotType: 'workout', templateId: 't-push' },
          { id: 's1', planRevisionId: 'rev-1', slotIndex: 1, slotType: 'workout', templateId: 't-pull' },
          { id: 's2', planRevisionId: 'rev-1', slotIndex: 2, slotType: 'workout', templateId: 't-legs' },
        ],
      },
    ],
    overrides,
    sessions: [],
    templateNames: {
      't-push': 'Push',
      't-pull': 'Pull',
      't-legs': 'Legs',
    },
  };
}

describe('calendar pure swap permutation', () => {
  it('preserves all workouts across chained swaps (A<->B then B<->C)', () => {
    const ctx = makeContext([
      {
        id: 'sw-1',
        trainingPlanId: 'plan-1',
        revisionId: 'rev-1',
        logicalDate: '2026-12-01',
        overrideType: 'swap',
        originDate: '2026-12-01',
        shiftDays: null,
        swappedWithDate: '2026-12-02',
        targetSlotIndex: null,
        targetTemplateId: null,
        shiftBatchId: null,
        revertedAt: null,
        createdAt: 100,
        deletedAt: null,
      },
      {
        id: 'sw-2',
        trainingPlanId: 'plan-1',
        revisionId: 'rev-1',
        logicalDate: '2026-12-02',
        overrideType: 'swap',
        originDate: '2026-12-02',
        shiftDays: null,
        swappedWithDate: '2026-12-03',
        targetSlotIndex: null,
        targetTemplateId: null,
        shiftBatchId: null,
        revertedAt: null,
        createdAt: 200,
        deletedAt: null,
      },
    ]);

    const days = resolveScheduleRange('2026-12-01', '2026-12-03', ctx, '2026-12-01');
    expect(days.map((d) => d.templateName)).toEqual(['Pull', 'Legs', 'Push']);
  });

  it('restores original order when swapping the same pair twice', () => {
    const ctx = makeContext([
      {
        id: 'sw-1',
        trainingPlanId: 'plan-1',
        revisionId: 'rev-1',
        logicalDate: '2026-12-01',
        overrideType: 'swap',
        originDate: '2026-12-01',
        shiftDays: null,
        swappedWithDate: '2026-12-02',
        targetSlotIndex: null,
        targetTemplateId: null,
        shiftBatchId: null,
        revertedAt: null,
        createdAt: 100,
        deletedAt: null,
      },
      {
        id: 'sw-2',
        trainingPlanId: 'plan-1',
        revisionId: 'rev-1',
        logicalDate: '2026-12-01',
        overrideType: 'swap',
        originDate: '2026-12-01',
        shiftDays: null,
        swappedWithDate: '2026-12-02',
        targetSlotIndex: null,
        targetTemplateId: null,
        shiftBatchId: null,
        revertedAt: null,
        createdAt: 200,
        deletedAt: null,
      },
    ]);

    const days = resolveScheduleRange('2026-12-01', '2026-12-03', ctx, '2026-12-01');
    expect(days.map((d) => d.templateName)).toEqual(['Push', 'Pull', 'Legs']);
  });
});
