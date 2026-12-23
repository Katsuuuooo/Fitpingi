import {
  addIsoDays,
  getRevisionForDate,
  resolveScheduleRange,
  type PlannerContext,
  type PlanOverrideInput,
  type ResolvedScheduleDay,
} from './scheduler';

export interface SchedulePreviewDay {
  date: string;
  before: ResolvedScheduleDay;
  after: ResolvedScheduleDay;
  changed: boolean;
}

function daySignature(day: ResolvedScheduleDay): string {
  return `${day.slotType ?? 'none'}:${day.templateId ?? ''}:${day.status}`;
}

function buildPreviewDays(
  before: ResolvedScheduleDay[],
  after: ResolvedScheduleDay[],
): SchedulePreviewDay[] {
  return after.map((afterDay, i) => {
    const beforeDay = before[i]!;
    return {
      date: afterDay.date,
      before: beforeDay,
      after: afterDay,
      changed: daySignature(beforeDay) !== daySignature(afterDay),
    };
  });
}

export function previewSwapSchedule(
  context: PlannerContext,
  todayIso: string,
  targetDate: string,
  horizonDays = 7,
): SchedulePreviewDay[] {
  const endDate = addIsoDays(todayIso, Math.max(0, horizonDays - 1));
  const rev = getRevisionForDate(context.revisions, todayIso);
  const before = resolveScheduleRange(todayIso, endDate, context, todayIso);
  if (!rev || targetDate === todayIso) {
    return buildPreviewDays(before, before);
  }
  const synthetic: PlanOverrideInput = {
    id: '__preview_swap__',
    trainingPlanId: context.trainingPlanId,
    revisionId: rev.id,
    logicalDate: todayIso,
    overrideType: 'swap',
    originDate: todayIso,
    shiftDays: null,
    swappedWithDate: targetDate,
    targetSlotIndex: null,
    targetTemplateId: null,
    shiftBatchId: null,
    revertedAt: null,
    createdAt: Date.now() + 1_000_000,
    deletedAt: null,
  };
  const nextContext: PlannerContext = {
    ...context,
    overrides: [...context.overrides, synthetic],
  };
  const after = resolveScheduleRange(todayIso, endDate, nextContext, todayIso);
  return buildPreviewDays(before, after);
}

export function previewShiftCycleSchedule(
  context: PlannerContext,
  todayIso: string,
  shiftDays: number,
  horizonDays = 7,
): SchedulePreviewDay[] {
  const endDate = addIsoDays(todayIso, Math.max(0, horizonDays - 1));
  const rev = getRevisionForDate(context.revisions, todayIso);
  const before = resolveScheduleRange(todayIso, endDate, context, todayIso);
  if (!rev || shiftDays === 0) {
    return buildPreviewDays(before, before);
  }
  const synthetic: PlanOverrideInput = {
    id: '__preview_shift__',
    trainingPlanId: context.trainingPlanId,
    revisionId: rev.id,
    logicalDate: todayIso,
    overrideType: shiftDays < 0 ? 'pull_forward' : 'manual_shift',
    originDate: todayIso,
    shiftDays,
    swappedWithDate: null,
    targetSlotIndex: null,
    targetTemplateId: null,
    shiftBatchId: '__preview_batch__',
    revertedAt: null,
    createdAt: Date.now() + 1_000_000,
    deletedAt: null,
  };
  const nextContext: PlannerContext = {
    ...context,
    overrides: [...context.overrides, synthetic],
  };
  const after = resolveScheduleRange(todayIso, endDate, nextContext, todayIso);
  return buildPreviewDays(before, after);
}
