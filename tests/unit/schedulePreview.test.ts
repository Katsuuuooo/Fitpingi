import { describe, expect, it } from 'vitest';
import {
  previewShiftCycleSchedule,
  previewSwapSchedule,
} from '@/domain/planner/schedulePreview';
import type { PlannerContext } from '@/domain/planner/scheduler';

const baseContext: PlannerContext = {
  trainingPlanId: 'plan-1',
  revisions: [
    {
      id: 'rev-1',
      trainingPlanId: 'plan-1',
      revisionNumber: 1,
      effectiveFromDate: '2026-12-21',
      cycleStartDate: '2026-12-21',
      plannedTimeLocal: null,
      cycleLengthDays: 4,
      slots: [
        { id: 's0', planRevisionId: 'rev-1', slotIndex: 0, slotType: 'rest', templateId: null },
        { id: 's1', planRevisionId: 'rev-1', slotIndex: 1, slotType: 'workout', templateId: 'push' },
        { id: 's2', planRevisionId: 'rev-1', slotIndex: 2, slotType: 'workout', templateId: 'pull' },
        { id: 's3', planRevisionId: 'rev-1', slotIndex: 3, slotType: 'rest', templateId: null },
      ],
    },
  ],
  overrides: [],
  sessions: [],
  templateNames: { push: 'Push', pull: 'Pull' },
};

describe('schedulePreview', () => {
  it('previewSwapSchedule tauscht heute mit konkretem Zieltag', () => {
    // 2026-12-21 = rest, 2026-12-23 = pull
    const days = previewSwapSchedule(baseContext, '2026-12-21', '2026-12-23', 4);
    expect(days[0]!.after.templateId).toBe('pull');
    expect(days[0]!.changed).toBe(true);
    expect(days[2]!.after.slotType).toBe('rest');
    expect(days[2]!.changed).toBe(true);
    // Unbeteiligter Tag bleibt unverändert
    expect(days[1]!.after.templateId).toBe('push');
    expect(days[1]!.changed).toBe(false);
  });

  it('previewShiftCycleSchedule schiebt Zyklus um -1 und +1 Tag', () => {
    const forward = previewShiftCycleSchedule(baseContext, '2026-12-21', -1, 4);
    expect(forward[0]!.after.templateId).toBe('push');
    expect(forward[1]!.after.templateId).toBe('pull');
    expect(forward[0]!.changed).toBe(true);

    const back = previewShiftCycleSchedule(baseContext, '2026-12-21', 1, 4);
    expect(back[0]!.after.slotType).toBe('rest');
    expect(back[2]!.after.templateId).toBe('push');
  });
});
