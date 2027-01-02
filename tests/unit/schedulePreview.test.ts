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
    expect(back[0]!.after.status).toBe('rest_planned');
    expect(back[2]!.after.templateId).toBe('push');
  });

  it('Option A: rotiert +1 ohne Lücke und ergänzt am Anfang/Ende sinnvoll aus dem Zyklus', () => {
    const pplContext: PlannerContext = {
      ...baseContext,
      revisions: [
        {
          ...baseContext.revisions[0]!,
          slots: [
            { id: 'p0', planRevisionId: 'rev-1', slotIndex: 0, slotType: 'workout', templateId: 'push' },
            { id: 'p1', planRevisionId: 'rev-1', slotIndex: 1, slotType: 'workout', templateId: 'pull' },
            { id: 'p2', planRevisionId: 'rev-1', slotIndex: 2, slotType: 'workout', templateId: 'legs' },
            { id: 'p3', planRevisionId: 'rev-1', slotIndex: 3, slotType: 'rest', templateId: null },
          ],
        },
      ],
      templateNames: { push: 'Push', pull: 'Pull', legs: 'Legs' },
    };

    // +1: Mo (Push) -> Di (Push), frei werdender Mo wird mit vorherigem Slot (Rest) gefüllt
    const shiftedBack = previewShiftCycleSchedule(pplContext, '2026-12-21', 1, 5);
    expect(shiftedBack.map((d) => d.after.templateId ?? d.after.status)).toEqual([
      'rest_planned',
      'push',
      'pull',
      'legs',
      'rest_planned',
    ]);

    // -1: alle Tage 1 vor, letzter Slot wird nach Zyklus-Reihenfolge ergänzt
    const shiftedFwd = previewShiftCycleSchedule(pplContext, '2026-12-21', -1, 5);
    expect(shiftedFwd.map((d) => d.after.templateId ?? d.after.status)).toEqual([
      'pull',
      'legs',
      'rest_planned',
      'push',
      'pull',
    ]);
  });
});
