import { describe, expect, it } from 'vitest';

import {
  applyOptimisticCalendarMove,
  beginDragCollapse,
  buildSwapChain,
  computeItemShifts,
  computePlaceholderTop,
  computeSlotBounds,
  endDragRestore,
  reorderArray,
  resolveInsertionIndex,
} from '../../src/domain/dnd/dragReorder';
import {
  resolveScheduleRange,
  type PlannerContext,
  type PlanOverrideInput,
} from '../../src/domain/planner/scheduler';

describe('dragReorder – Focus 1 (Dynamic Calendar DnD) & Focus 2 (Workout Exercise DnD)', () => {
  describe('computeSlotBounds', () => {
    it('computes cumulative bounds with gaps and fallback heights', () => {
      const bounds = computeSlotBounds([50, 70, 60], 8);
      expect(bounds).toEqual([
        { top: 0, bottom: 50, center: 25, height: 50 },
        { top: 58, bottom: 128, center: 93, height: 70 },
        { top: 136, bottom: 196, center: 166, height: 60 },
      ]);
    });

    it('falls back safely on invalid/zero heights', () => {
      const bounds = computeSlotBounds([0, Number.NaN, -10], 4, 48);
      expect(bounds.map((b) => b.height)).toEqual([48, 48, 48]);
    });
  });

  describe('resolveInsertionIndex', () => {
    const heights = [60, 60, 60, 60]; // centers at 30, 98, 166, 234 with gap=8
    const gap = 8;

    it('stays at origin for small drags within own slot', () => {
      expect(resolveInsertionIndex(1, 0, heights, gap)).toBe(1);
      expect(resolveInsertionIndex(1, 20, heights, gap)).toBe(1);
      expect(resolveInsertionIndex(1, -20, heights, gap)).toBe(1);
    });

    it('advances target as dragged center crosses neighbor midpoints downward', () => {
      expect(resolveInsertionIndex(0, 70, heights, gap)).toBe(1);
      expect(resolveInsertionIndex(0, 140, heights, gap)).toBe(2);
      expect(resolveInsertionIndex(0, 210, heights, gap)).toBe(3);
      expect(resolveInsertionIndex(0, 9999, heights, gap)).toBe(3);
    });

    it('moves target backward as dragged center crosses neighbor midpoints upward', () => {
      expect(resolveInsertionIndex(3, -70, heights, gap)).toBe(2);
      expect(resolveInsertionIndex(3, -140, heights, gap)).toBe(1);
      expect(resolveInsertionIndex(3, -210, heights, gap)).toBe(0);
      expect(resolveInsertionIndex(3, -9999, heights, gap)).toBe(0);
    });

    it('handles variable-height items accurately', () => {
      const varHeights = [50, 120, 50]; // centers: 25, 118, 211 (gap=8)
      // Dragging item 0 (center 25) down by 95px -> center 120 >= 118 => index 1
      expect(resolveInsertionIndex(0, 95, varHeights, 8)).toBe(1);
      // Dragging item 0 down by 190px -> center 215 >= 211 => index 2
      expect(resolveInsertionIndex(0, 190, varHeights, 8)).toBe(2);
    });

    it('handles single-item and empty lists cleanly', () => {
      expect(resolveInsertionIndex(0, 100, [60], 8)).toBe(0);
      expect(resolveInsertionIndex(0, 100, [], 8)).toBe(0);
    });
  });

  describe('computeItemShifts (dynamic drifting gap)', () => {
    const heights = [50, 50, 50, 50];
    const gap = 8; // step = 58

    it('returns all zeros when hovering at original slot', () => {
      expect(computeItemShifts(1, 1, heights, gap)).toEqual([0, 0, 0, 0]);
    });

    it('shifts intermediate items UP when dragging downward to open a gap', () => {
      expect(computeItemShifts(0, 2, heights, gap)).toEqual([0, -58, -58, 0]);
      expect(computeItemShifts(0, 3, heights, gap)).toEqual([0, -58, -58, -58]);
    });

    it('shifts intermediate items DOWN when dragging upward to open a gap', () => {
      expect(computeItemShifts(3, 1, heights, gap)).toEqual([0, 58, 58, 0]);
      expect(computeItemShifts(2, 0, heights, gap)).toEqual([58, 58, 0, 0]);
    });

    it('keeps non-involved items stationary', () => {
      expect(computeItemShifts(1, 2, heights, gap)).toEqual([0, 0, -58, 0]);
      expect(computeItemShifts(2, 1, heights, gap)).toEqual([0, 58, 0, 0]);
    });
  });

  describe('computePlaceholderTop', () => {
    it('places placeholder at the exact slot the dragged item will occupy', () => {
      const heights = [50, 50, 50, 50];
      const gap = 8;
      // Same slot
      expect(computePlaceholderTop(1, 1, heights, gap)).toBe(58);
      // Dragging 0 -> 2: items 1 and 2 occupy slots 0..1 (116px)
      expect(computePlaceholderTop(0, 2, heights, gap)).toBe(116);
      // Dragging 3 -> 1: item 1 sits at top 58
      expect(computePlaceholderTop(3, 1, heights, gap)).toBe(58);
    });

    it('accounts for variable heights when dragging downward', () => {
      const heights = [50, 80, 60];
      const gap = 10;
      // Dragging 0 (50) -> 2: items 1 (80+10) and 2 (60+10) precede it => 160
      expect(computePlaceholderTop(0, 2, heights, gap)).toBe(160);
    });
  });

  describe('reorderArray', () => {
    it('reorders immutably for downward, upward, and no-op moves', () => {
      const original = ['A', 'B', 'C', 'D'];
      expect(reorderArray(original, 0, 2)).toEqual(['B', 'C', 'A', 'D']);
      expect(reorderArray(original, 3, 1)).toEqual(['A', 'D', 'B', 'C']);
      expect(reorderArray(original, 2, 2)).toEqual(['A', 'B', 'C', 'D']);
      expect(reorderArray(original, 0, 99)).toEqual(['B', 'C', 'D', 'A']);
      expect(reorderArray(original, 3, -5)).toEqual(['D', 'A', 'B', 'C']);
      // Original must remain untouched
      expect(original).toEqual(['A', 'B', 'C', 'D']);
    });
  });

  describe('buildSwapChain integrated with calendar scheduler', () => {
    it('generates minimal adjacent swaps for downward and upward moves', () => {
      const dates = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'];
      expect(buildSwapChain(dates, 0, 2)).toEqual([
        ['2026-12-21', '2026-12-22'],
        ['2026-12-22', '2026-12-23'],
      ]);
      expect(buildSwapChain(dates, 3, 1)).toEqual([
        ['2026-12-24', '2026-12-23'],
        ['2026-12-23', '2026-12-22'],
      ]);
      expect(buildSwapChain(dates, 1, 1)).toEqual([]);
    });

    it('replays through scheduler.resolveScheduleRange as a pure dynamic shift', () => {
      const context: PlannerContext = {
        trainingPlanId: 'plan-1',
        revisions: [
          {
            id: 'rev-1',
            trainingPlanId: 'plan-1',
            revisionNumber: 1,
            effectiveFromDate: '2026-12-21',
            cycleStartDate: '2026-12-21',
            plannedTimeLocal: '18:00',
            cycleLengthDays: 4,
            slots: [
              { id: 's0', planRevisionId: 'rev-1', slotIndex: 0, slotType: 'workout', templateId: 'push' },
              { id: 's1', planRevisionId: 'rev-1', slotIndex: 1, slotType: 'workout', templateId: 'pull' },
              { id: 's2', planRevisionId: 'rev-1', slotIndex: 2, slotType: 'workout', templateId: 'legs' },
              { id: 's3', planRevisionId: 'rev-1', slotIndex: 3, slotType: 'rest', templateId: null },
            ],
            deletedAt: null,
          },
        ],
        overrides: [],
        sessions: [],
        templateNames: { push: 'Push', pull: 'Pull', legs: 'Beine' },
      };

      const dates = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'];
      // Move Push (0) down to position 2 (between Legs and Rest)
      const chainDown = buildSwapChain(dates, 0, 2);
      const downOverrides: PlanOverrideInput[] = chainDown.map(([a, b], i) => ({
        id: `ov-down-${i}`,
        trainingPlanId: 'plan-1',
        revisionId: 'rev-1',
        logicalDate: a < b ? a : b,
        overrideType: 'swap',
        originDate: a < b ? a : b,
        shiftDays: null,
        swappedWithDate: a < b ? b : a,
        targetSlotIndex: null,
        targetTemplateId: null,
        shiftBatchId: null,
        revertedAt: null,
        createdAt: 1000 + i,
        deletedAt: null,
      }));

      const afterDown = resolveScheduleRange(
        '2026-12-21',
        '2026-12-24',
        { ...context, overrides: downOverrides },
        '2026-12-21',
      );
      expect(afterDown.map((d) => d.templateId)).toEqual([
        'pull',
        'legs',
        'push',
        null,
      ]);

      // Move Rest (3) up to position 0
      const chainUp = buildSwapChain(dates, 3, 0);
      const upOverrides: PlanOverrideInput[] = chainUp.map(([a, b], i) => ({
        id: `ov-up-${i}`,
        trainingPlanId: 'plan-1',
        revisionId: 'rev-1',
        logicalDate: a < b ? a : b,
        overrideType: 'swap',
        originDate: a < b ? a : b,
        shiftDays: null,
        swappedWithDate: a < b ? b : a,
        targetSlotIndex: null,
        targetTemplateId: null,
        shiftBatchId: null,
        revertedAt: null,
        createdAt: 2000 + i,
        deletedAt: null,
      }));

      const afterUp = resolveScheduleRange(
        '2026-12-21',
        '2026-12-24',
        { ...context, overrides: upOverrides },
        '2026-12-21',
      );
      expect(afterUp.map((d) => d.templateId)).toEqual([
        null,
        'push',
        'pull',
        'legs',
      ]);
    });
  });

  describe('drag accordion collapse/restore state machine (item 13)', () => {
    it('collapses the expanded exercise on drag start and restores it on drop', () => {
      const state = beginDragCollapse('ex-2', 'ex-2');
      expect(state.draggingId).toBe('ex-2');
      expect(state.restoreExpandedId).toBe('ex-2');

      const { nextExpandedId, nextState } = endDragRestore(state);
      expect(nextExpandedId).toBe('ex-2');
      expect(nextState.draggingId).toBeNull();
      expect(nextState.restoreExpandedId).toBeNull();
    });

    it('preserves another expanded exercise when dragging a collapsed card', () => {
      const state = beginDragCollapse('ex-1', 'ex-3');
      expect(state.restoreExpandedId).toBe('ex-3');
      const { nextExpandedId } = endDragRestore(state);
      expect(nextExpandedId).toBe('ex-3');
    });

    it('stays collapsed if nothing was expanded before drag', () => {
      const state = beginDragCollapse('ex-1', null);
      expect(endDragRestore(state).nextExpandedId).toBeNull();
    });
  });

  describe('applyOptimisticCalendarMove', () => {
    it('keeps chronological calendar dates fixed while moving day payloads downward and upward', () => {
      const days = [
        { date: '2026-12-21', label: 'Push' },
        { date: '2026-12-22', label: 'Pull' },
        { date: '2026-12-23', label: 'Legs' },
        { date: '2026-12-24', label: 'Rest' },
      ];

      const movedDown = applyOptimisticCalendarMove(days, 0, 2);
      expect(movedDown).toEqual([
        { date: '2026-12-21', label: 'Pull' },
        { date: '2026-12-22', label: 'Legs' },
        { date: '2026-12-23', label: 'Push' },
        { date: '2026-12-24', label: 'Rest' },
      ]);

      const movedUp = applyOptimisticCalendarMove(days, 3, 0);
      expect(movedUp).toEqual([
        { date: '2026-12-21', label: 'Rest' },
        { date: '2026-12-22', label: 'Push' },
        { date: '2026-12-23', label: 'Pull' },
        { date: '2026-12-24', label: 'Legs' },
      ]);
    });
  });
});
