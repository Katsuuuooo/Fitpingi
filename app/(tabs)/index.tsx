import { useFocusEffect, useRouter } from 'expo-router';
import {
  AlertTriangle,
  ArrowLeftRight,
  Bell,
  Calendar,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Dumbbell,
  FastForward,
  Moon,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  SkipForward,
  Utensils,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  ActionButton,
  BottomSheetShell,
  DynamicCalendarList,
  HairlineCard,
  ScheduleChangeGraphic,
  SegmentedSwitch,
  StatusBanner,
  type BottomSheetModalHandle as BottomSheetModal,
} from '@/components/ui';
import { formatWeekdayLongDe } from '@/components/ui/DynamicCalendarList';
import { getCurrentLogicalDate } from '@/domain/date/logicalDate';
import { applyOptimisticCalendarMove } from '@/domain/dnd/dragReorder';
import {
  formatDecimalDe,
  summarizeNutritionDay,
  type NutritionDaySummary,
} from '@/domain/nutrition/nutritionMath';
import {
  previewShiftCycleSchedule,
  previewSwapSchedule,
} from '@/domain/planner/schedulePreview';
import {
  addIsoDays,
  diffIsoDays,
  findLatestActiveAutoShiftForUndo,
  findNextScheduledWorkout,
  formatWeekdayShortDe,
  resolveScheduledDay,
  resolveScheduleRange,
  type ActiveAutoShiftBanner,
  type ResolvedScheduleDay,
  type ScheduledDayStatus,
} from '@/domain/planner/scheduler';
import type { SupplementReminder } from '@/domain/reminders/reminders';
import { useAuth } from '@/features/auth/AuthProvider';
import { listEntriesForLogicalDate } from '@/features/nutrition/nutritionRepo';
import {
  applySpontaneousRestDay,
  createOneOffSwapOverride,
  getActivePlanContext,
  moveCalendarDayInRange,
  revertSpontaneousRestDayForDate,
  shiftCycleByDays,
  syncAutoShiftIfNeeded,
  undoAutoShift,
  type ActivePlanData,
} from '@/features/planner/planRepo';
import { getProfile, type ProfileRecord } from '@/features/profile/profileRepo';
import {
  getSupplementTakenToday,
  listSupplementReminders,
  toggleSupplementTakenToday,
} from '@/features/reminders/reminderService';
import { subscribeActiveWorkoutChanged } from '@/features/workouts/activeWorkoutEvents';
import { promptFinishActiveWorkout } from '@/features/workouts/finishWorkoutFlow';
import {
  listTemplates,
  type TemplateSummaryItem,
} from '@/features/workouts/templateRepo';
import {
  getActiveSession,
  startFreeSession,
  startSessionFromTemplate,
  type ActiveSessionDetail,
} from '@/features/workouts/workoutRepo';
import { isSessionPendingStart } from '@/storage/mmkv';
import { subscribeSyncEvents } from '@/sync/syncEngine';
import {
  MIN_TOUCH_TARGET,
  radii,
  SCREEN_MARGIN,
  spacing,
} from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

type PlanViewMode = 'calendar' | 'cycle';

const VIEW_MODE_OPTIONS = [
  { value: 'calendar', label: 'Kalender', accessibilityLabel: 'Kalenderansicht' },
  { value: 'cycle', label: 'Zyklus', accessibilityLabel: 'Zyklusansicht' },
] as const;

function formatShortDateDe(iso: string): string {
  if (iso.length !== 10) {
    return iso;
  }
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
}

function getStatusLabel(status: ScheduledDayStatus): string {
  switch (status) {
    case 'workout_planned':
      return 'Geplant';
    case 'workout_in_progress':
      return 'Aktiv';
    case 'workout_completed':
      return 'Erledigt';
    case 'rest_planned':
      return 'Rest Day';
    case 'rest_fulfilled':
      return 'Erholt';
    case 'manual_rest':
      return 'Spontaner Rest Day';
    case 'auto_shifted':
      return 'Verschoben';
    case 'missed':
      return 'Verpasst';
    case 'skipped':
      return 'Spontaner Rest Day';
    case 'unscheduled':
    default:
      return 'Nicht geplant';
  }
}

function isRestLikeStatus(status: ScheduledDayStatus): boolean {
  return (
    status === 'rest_planned' ||
    status === 'rest_fulfilled' ||
    status === 'manual_rest' ||
    status === 'skipped' ||
    status === 'auto_shifted' ||
    status === 'missed'
  );
}

const EMPTY_NUTRITION_SUMMARY: NutritionDaySummary = {
  kcal: 0,
  proteinG: 0,
  carbsG: 0,
  fatG: 0,
  remainingKcal: null,
  kcalProgress: 0,
  proteinProgress: 0,
  carbsProgress: 0,
  fatProgress: 0,
};

export default function TodayScreen() {
  const { tokens } = useTheme();
  const { userId, isSyncing, pendingOutboxCount, refreshPendingOutboxCount } =
    useAuth();
  const router = useRouter();

  const restSheetRef = useRef<BottomSheetModal>(null);
  const pullSheetRef = useRef<BottomSheetModal>(null);
  const planWorkoutSheetRef = useRef<BottomSheetModal>(null);

  const [logicalDate, setLogicalDate] = useState(() => getCurrentLogicalDate());
  const [profile, setProfile] = useState<ProfileRecord | null>(null);
  const [nutritionSummary, setNutritionSummary] = useState<NutritionDaySummary>(
    EMPTY_NUTRITION_SUMMARY,
  );
  const [activeSession, setActiveSession] =
    useState<ActiveSessionDetail | null>(null);
  const [templates, setTemplates] = useState<TemplateSummaryItem[]>([]);
  const [planData, setPlanData] = useState<ActivePlanData | null>(null);
  const [todayDay, setTodayDay] = useState<ResolvedScheduleDay | null>(null);
  const [weekDays, setWeekDays] = useState<ResolvedScheduleDay[]>([]);
  const [nextWorkout, setNextWorkout] = useState<ResolvedScheduleDay | null>(
    null,
  );
  const [undoBanner, setUndoBanner] = useState<ActiveAutoShiftBanner | null>(
    null,
  );
  const [enabledSupplements, setEnabledSupplements] = useState<
    SupplementReminder[]
  >([]);
  const [suppTakenMap, setSuppTakenMap] = useState<Record<string, boolean>>({});
  const [viewMode, setViewMode] = useState<PlanViewMode>('calendar');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [pullSelection, setPullSelection] = useState<
    | null
    | { kind: 'swap'; targetDate: string }
    | { kind: 'shift'; shiftDays: number }
  >(null);
  const [calDragging, setCalDragging] = useState(false);

  const applyResolvedPlan = useCallback(
    (data: ActivePlanData | null, currentLogicalDate: string) => {
      setPlanData(data);
      if (!data) {
        setTodayDay(null);
        setWeekDays([]);
        setNextWorkout(null);
        setUndoBanner(null);
        return;
      }
      const today = resolveScheduledDay(
        currentLogicalDate,
        data.context,
        currentLogicalDate,
      );
      const week = resolveScheduleRange(
        currentLogicalDate,
        addIsoDays(currentLogicalDate, 6),
        data.context,
        currentLogicalDate,
      );
      const upcoming = findNextScheduledWorkout(
        data.context,
        currentLogicalDate,
        currentLogicalDate,
      );
      const banner = data.currentRevision
        ? findLatestActiveAutoShiftForUndo(
            data.context.overrides,
            data.currentRevision.id,
            currentLogicalDate,
          )
        : null;

      setTodayDay(today);
      setWeekDays(week);
      setNextWorkout(upcoming);
      setUndoBanner(banner);
    },
    [],
  );

  const loadTodayState = useCallback(
    async (options?: { checkAutoShift?: boolean }) => {
      const todayIso = getCurrentLogicalDate();
      setLogicalDate(todayIso);
      setEnabledSupplements(listSupplementReminders().filter((r) => r.enabled));
      setSuppTakenMap(getSupplementTakenToday(todayIso));
      void refreshPendingOutboxCount(userId);
      if (!userId) {
        setProfile(null);
        setNutritionSummary(EMPTY_NUTRITION_SUMMARY);
        setActiveSession(null);
        applyResolvedPlan(null, todayIso);
        return;
      }

      if (options?.checkAutoShift) {
        try {
          await syncAutoShiftIfNeeded(userId, todayIso);
        } catch {
          // Non-fatal: continue loading current plan state.
        }
      }

      const [record, session, loadedPlan, entries, tplList] = await Promise.all([
        getProfile(userId),
        getActiveSession(userId),
        getActivePlanContext(userId, todayIso),
        listEntriesForLogicalDate(userId, todayIso).catch(() => []),
        listTemplates(userId).catch(() => []),
      ]);
      setProfile(record);
      setTemplates(tplList);
      setNutritionSummary(
        summarizeNutritionDay(entries, {
          calorieTargetKcal: record?.calorieTargetKcal ?? null,
          proteinG: record?.proteinG ?? null,
          carbsG: record?.carbsG ?? null,
          fatG: record?.fatG ?? null,
        }),
      );
      setActiveSession(session);
      applyResolvedPlan(loadedPlan, todayIso);
    },
    [applyResolvedPlan, refreshPendingOutboxCount, userId],
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const run = async () => {
        try {
          const todayIso = getCurrentLogicalDate();
          if (active) {
            setLogicalDate(todayIso);
            setActionError(null);
            setEnabledSupplements(
              listSupplementReminders().filter((r) => r.enabled),
            );
            setSuppTakenMap(getSupplementTakenToday(todayIso));
          }
          void refreshPendingOutboxCount(userId);
          if (!userId) {
            return;
          }
          try {
            await syncAutoShiftIfNeeded(userId, todayIso);
          } catch {
            // Keep loading even if auto-shift check fails transiently.
          }
          const [record, session, loadedPlan, entries, tplList] = await Promise.all([
            getProfile(userId),
            getActiveSession(userId),
            getActivePlanContext(userId, todayIso),
            listEntriesForLogicalDate(userId, todayIso).catch(() => []),
            listTemplates(userId).catch(() => []),
          ]);
          if (active) {
            setProfile(record);
            setTemplates(tplList);
            setNutritionSummary(
              summarizeNutritionDay(entries, {
                calorieTargetKcal: record?.calorieTargetKcal ?? null,
                proteinG: record?.proteinG ?? null,
                carbsG: record?.carbsG ?? null,
                fatG: record?.fatG ?? null,
              }),
            );
            setActiveSession(session);
            applyResolvedPlan(loadedPlan, todayIso);
            void import('@/features/widgets/widgetBridge')
              .then((mod) => mod.syncAllWidgets(userId, todayIso))
              .catch(() => undefined);
            if (session) {
              void import('@/features/widgets/liveWorkoutBridge')
                .then((mod) => mod.syncActiveWorkoutLiveSurface(session))
                .catch(() => undefined);
            }
          }
        } catch {
          // Keep prior view state if local read fails transiently.
        }
      };
      void run();
      return () => {
        active = false;
      };
    }, [applyResolvedPlan, refreshPendingOutboxCount, userId]),
  );

  // Auto-refresh Heute tab & calendar whenever background sync pulls changes
  // or when a workout completes/discards (e.g. spontaneous rest day auto-undo).
  useEffect(() => {
    if (!userId) {
      return;
    }
    const unsubSync = subscribeSyncEvents((event) => {
      if (event.userId !== userId || event.type !== 'complete') {
        return;
      }
      if (event.result.cancelled) {
        return;
      }
      if (event.result.pull.pulled > 0 || event.result.push.pushed > 0) {
        void loadTodayState({ checkAutoShift: false });
      }
    });
    const unsubWorkout = subscribeActiveWorkoutChanged(() => {
      void loadTodayState({ checkAutoShift: false });
    });
    return () => {
      unsubSync();
      unsubWorkout();
    };
  }, [loadTodayState, userId]);

  const handleToggleSupplementToday = useCallback(
    (supplementId: string) => {
      const next = toggleSupplementTakenToday(supplementId, logicalDate);
      setSuppTakenMap((prev) => ({ ...prev, [supplementId]: next }));
    },
    [logicalDate],
  );

  const handleStartPlannedWorkout = useCallback(async () => {
    if (!userId || !todayDay?.templateId) {
      return;
    }
    if (activeSession) {
      router.push('/workout/active');
      return;
    }
    setBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const planRevisionId = todayDay.sourceRevisionId ?? todayDay.revisionId;
      const planLink =
        planRevisionId !== null && todayDay.slotIndex !== null
          ? { planRevisionId, planSlotIndex: todayDay.slotIndex }
          : null;
      await startSessionFromTemplate(
        userId,
        todayDay.templateId,
        Date.now(),
        planLink,
      );
      router.push('/workout/active');
    } catch (error: unknown) {
      setActionError(
        error instanceof Error
          ? error.message
          : 'Training konnte nicht gestartet werden.',
      );
    } finally {
      setBusy(false);
    }
  }, [activeSession, router, todayDay, userId]);

  const handleStartFreeWorkout = useCallback(async () => {
    if (!userId) {
      return;
    }
    if (activeSession) {
      router.push('/workout/active');
      return;
    }
    setBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      await startFreeSession(userId, 'Freies Training', Date.now());
      router.push('/workout/active');
    } catch (error: unknown) {
      setActionError(
        error instanceof Error
          ? error.message
          : 'Freies Training konnte nicht gestartet werden.',
      );
    } finally {
      setBusy(false);
    }
  }, [activeSession, router, userId]);

  const handleStartDetachedPlanWorkout = useCallback(
    async (templateId: string) => {
      planWorkoutSheetRef.current?.dismiss();
      if (!userId) {
        return;
      }
      if (activeSession) {
        router.push('/workout/active');
        return;
      }
      setBusy(true);
      setActionError(null);
      setActionNotice(null);
      try {
        // Detached (`planLink = null`) so it has zero effect on the cycle.
        await startSessionFromTemplate(userId, templateId, Date.now(), null);
        router.push('/workout/active');
      } catch (error: unknown) {
        setActionError(
          error instanceof Error
            ? error.message
            : 'Training konnte nicht gestartet werden.',
        );
      } finally {
        setBusy(false);
      }
    },
    [activeSession, router, userId],
  );

  const handleUndoAutoShift = useCallback(async () => {
    if (!userId || !undoBanner) {
      return;
    }
    setBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const result = await undoAutoShift(
        userId,
        undoBanner.shiftBatchId,
        logicalDate,
      );
      await loadTodayState({ checkAutoShift: false });
      if (result) {
        const missedCount = result.missedDates.length;
        setActionNotice(
          missedCount > 0
            ? `Verschiebung rückgängig gemacht (${missedCount} ${missedCount === 1 ? 'Tag' : 'Tage'} als verpasst markiert).`
            : 'Verschiebung rückgängig gemacht.',
        );
      }
    } catch (error: unknown) {
      setActionError(
        error instanceof Error
          ? error.message
          : 'Rückgängig machen fehlgeschlagen.',
      );
    } finally {
      setBusy(false);
    }
  }, [loadTodayState, logicalDate, undoBanner, userId]);

  const handleSpontaneousRest = useCallback(
    async (mode: 'shift_plus_one' | 'skip') => {
      restSheetRef.current?.dismiss();
      if (!userId) {
        return;
      }
      setBusy(true);
      setActionError(null);
      setActionNotice(null);
      try {
        await applySpontaneousRestDay(userId, logicalDate, mode);
        await loadTodayState({ checkAutoShift: false });
        setActionNotice(
          mode === 'shift_plus_one'
            ? 'Spontaner Rest Day eingetragen (+1 Tag verschoben).'
            : 'Spontaner Rest Day eingetragen (Training übersprungen).',
        );
      } catch (error: unknown) {
        setActionError(
          error instanceof Error
            ? error.message
            : 'Rest Day konnte nicht gespeichert werden.',
        );
      } finally {
        setBusy(false);
      }
    },
    [loadTodayState, logicalDate, userId],
  );

  const handleUndoSpontaneousRest = useCallback(async () => {
    if (!userId) {
      return;
    }
    setBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const result = await revertSpontaneousRestDayForDate(userId, logicalDate);
      await loadTodayState({ checkAutoShift: false });
      if (result.revertedCount > 0) {
        setActionNotice('Spontaner Rest Day rückgängig gemacht.');
      }
    } catch (error: unknown) {
      setActionError(
        error instanceof Error
          ? error.message
          : 'Rest Day konnte nicht rückgängig gemacht werden.',
      );
    } finally {
      setBusy(false);
    }
  }, [loadTodayState, logicalDate, userId]);

  const handleMoveCalendarDay = useCallback(
    async (fromIdx: number, toIdx: number) => {
      const source = weekDays[fromIdx];
      const target = weekDays[toIdx];
      if (!userId || !source || !target || fromIdx === toIdx) {
        return;
      }
      const dates = weekDays.map((d) => d.date);
      setWeekDays((prev) => applyOptimisticCalendarMove(prev, fromIdx, toIdx));
      setBusy(true);
      setActionError(null);
      setActionNotice(null);
      try {
        await moveCalendarDayInRange(userId, dates, fromIdx, toIdx);
        await loadTodayState({ checkAutoShift: false });
      } catch (err: unknown) {
        await loadTodayState({ checkAutoShift: false });
        setActionError(
          err instanceof Error
            ? err.message
            : 'Tage konnten nicht verschoben werden.',
        );
      } finally {
        setBusy(false);
      }
    },
    [loadTodayState, userId, weekDays],
  );

  const handleConfirmPullSelection = useCallback(async () => {
    if (!userId || !pullSelection) return;
    pullSheetRef.current?.dismiss();
    const choice = pullSelection;
    setPullSelection(null);
    setBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      if (choice.kind === 'swap') {
        await createOneOffSwapOverride(userId, logicalDate, choice.targetDate);
      } else {
        await shiftCycleByDays(userId, logicalDate, choice.shiftDays);
      }
      await loadTodayState({ checkAutoShift: false });
      const refreshed = await getActivePlanContext(userId, logicalDate);
      const resolvedToday = refreshed
        ? resolveScheduledDay(logicalDate, refreshed.context, logicalDate)
        : null;
      if (choice.kind === 'swap') {
        setActionNotice(
          `Heute mit ${formatWeekdayShortDe(choice.targetDate)} ${formatShortDateDe(choice.targetDate)} getauscht.`,
        );
      } else {
        const dir = choice.shiftDays < 0 ? 'vorgezogen' : 'weiter geschoben';
        const abs = Math.abs(choice.shiftDays);
        setActionNotice(
          `Zyklus um ${abs} ${abs === 1 ? 'Tag' : 'Tage'} ${dir}.`,
        );
      }
      if (
        choice.kind === 'swap' &&
        !activeSession &&
        resolvedToday?.slotType === 'workout' &&
        resolvedToday.templateId
      ) {
        setActionNotice(
          `${resolvedToday.templateName ?? 'Training'} steht jetzt für heute an.`,
        );
      }
    } catch (err: unknown) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Plan konnte nicht angepasst werden.',
      );
    } finally {
      setBusy(false);
    }
  }, [activeSession, loadTodayState, logicalDate, pullSelection, userId]);

  const getStatusBadgeColors = (status: ScheduledDayStatus) => {
    switch (status) {
      case 'workout_completed':
      case 'rest_fulfilled':
        return {
          bg: tokens.semantic.success.subtleBg,
          border: tokens.semantic.success.border,
          fg: tokens.semantic.success.fg,
        };
      case 'workout_planned':
      case 'workout_in_progress':
        return {
          bg: tokens.accent.accentSubtleBg,
          border: tokens.accent.accentBorder,
          fg: tokens.accent.accentText,
        };
      case 'auto_shifted':
      case 'missed':
        return {
          bg: tokens.semantic.warning.subtleBg,
          border: tokens.semantic.warning.border,
          fg: tokens.semantic.warning.fg,
        };
      default:
        return {
          bg: tokens.inset,
          border: tokens.hairlineStrong,
          fg: tokens.ink,
        };
    }
  };

  const calorieTarget = profile?.calorieTargetKcal ?? null;
  const hasCalorieTarget = calorieTarget !== null && calorieTarget > 0;
  const remainingKcal = nutritionSummary.remainingKcal;
  const isOverCalories = remainingKcal !== null && remainingKcal < 0;

  const pullForwardDelta = nextWorkout
    ? diffIsoDays(logicalDate, nextWorkout.date)
    : 1;
  const pullForwardDeltaLabel =
    pullForwardDelta === 1 ? '1 Tag' : `${pullForwardDelta} Tage`;

  const cycleSlots = React.useMemo(
    () => planData?.currentRevision?.slots ?? [],
    [planData?.currentRevision?.slots],
  );
  const templateNames = React.useMemo(
    () => planData?.context.templateNames ?? {},
    [planData?.context.templateNames],
  );
  const planTemplates = React.useMemo(() => {
    const seen = new Set<string>();
    const list: { templateId: string; name: string }[] = [];
    for (const slot of cycleSlots) {
      if (slot.slotType === 'workout' && slot.templateId && !seen.has(slot.templateId)) {
        seen.add(slot.templateId);
        list.push({
          templateId: slot.templateId,
          name: templateNames[slot.templateId] ?? 'Vorlage',
        });
      }
    }
    return list;
  }, [cycleSlots, templateNames]);

  return (
    <>
      <ScrollView
        scrollEnabled={!calDragging}
        style={{ backgroundColor: tokens.canvas }}
        contentContainerStyle={styles.content}
      >
        <View style={styles.headerBar}>
          <View style={styles.headerDateCol}>
            <Text style={[styles.headerWeekday, { color: tokens.inkSecondary }]}>
              {formatWeekdayLongDe(logicalDate)}
            </Text>
            <View style={styles.dateRow}>
              <Calendar
                size={15}
                strokeWidth={1.75}
                color={tokens.accent.accentText}
              />
              <Text style={[styles.headerDateValue, { color: tokens.inkBlack }]}>
                {formatShortDateDe(logicalDate)}{logicalDate.slice(0, 4)}
              </Text>
            </View>
          </View>
          {todayDay ? (
            <View
              style={[
                styles.headerStatusPill,
                {
                  backgroundColor: getStatusBadgeColors(todayDay.status).bg,
                  borderColor: getStatusBadgeColors(todayDay.status).border,
                },
              ]}
            >
              <Text
                style={[
                  styles.statusBadgeText,
                  { color: getStatusBadgeColors(todayDay.status).fg },
                ]}
              >
                {todayDay.slotType === 'workout'
                  ? (todayDay.templateName ?? 'Training')
                  : getStatusLabel(todayDay.status)}
              </Text>
            </View>
          ) : null}
        </View>

        {pendingOutboxCount > 0 ? (
          isSyncing ? (
            <StatusBanner
              variant="info"
              icon={RefreshCw}
              label="Synchronisiere"
              description="Änderungen werden automatisch abgeglichen…"
            />
          ) : (
            <StatusBanner
              variant="warning"
              icon={AlertTriangle}
              label="Ungesynct"
              description={
                pendingOutboxCount === 1
                  ? '1 lokale Änderung wartet auf automatische Synchronisierung.'
                  : `${pendingOutboxCount} lokale Änderungen warten auf automatische Synchronisierung.`
              }
            />
          )
        ) : null}

        {actionError ? (
          <StatusBanner
            variant="error"
            icon={AlertTriangle}
            label="Fehler"
            description={actionError}
          />
        ) : null}

        {actionNotice ? (
          <StatusBanner
            variant="info"
            icon={CheckCircle2}
            label="Aktualisiert"
            description={actionNotice}
          />
        ) : null}

        {undoBanner ? (
          <View
            style={[
              styles.undoBanner,
              {
                backgroundColor: tokens.semantic.warning.subtleBg,
                borderColor: tokens.semantic.warning.border,
              },
            ]}
          >
            <View style={styles.undoRow}>
              <CalendarClock
                size={18}
                strokeWidth={1.75}
                color={tokens.semantic.warning.fg}
              />
              <View style={styles.undoCopy}>
                <Text
                  style={[
                    styles.undoTitle,
                    { color: tokens.semantic.warning.fg },
                  ]}
                >
                  Zyklus um {undoBanner.shiftDays}{' '}
                  {undoBanner.shiftDays === 1 ? 'Tag' : 'Tage'} verschoben
                </Text>
                <Text style={[styles.bodySm, { color: tokens.ink }]}>
                  {formatShortDateDe(undoBanner.originDate)} bis{' '}
                  {formatShortDateDe(undoBanner.logicalDate)} automatisch
                  angepasst.
                </Text>
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Automatische Verschiebung rückgängig machen"
              disabled={busy}
              onPress={() => void handleUndoAutoShift()}
              style={({ pressed }) => [
                styles.undoButton,
                {
                  backgroundColor: tokens.card,
                  borderColor: tokens.semantic.warning.border,
                  opacity: pressed || busy ? 0.75 : 1,
                },
              ]}
            >
              <RotateCcw
                size={15}
                strokeWidth={1.75}
                color={tokens.semantic.warning.fg}
              />
              <Text
                style={[
                  styles.undoButtonText,
                  { color: tokens.semantic.warning.fg },
                ]}
              >
                Rückgängig
              </Text>
            </Pressable>
          </View>
        ) : null}

        {activeSession ? (
          <HairlineCard>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Training ${activeSession.title} fortsetzen. Gedrückt halten zum Beenden.`}
              delayLongPress={650}
              onPress={() => router.push('/workout/active')}
              onLongPress={() => {
                if (!userId || isSessionPendingStart(activeSession.id)) return;
                void promptFinishActiveWorkout({
                  userId,
                  session: activeSession,
                  requireSimpleConfirm: true,
                  onFinished: (sessionId, showSummary) => {
                    if (showSummary) {
                      router.replace(`/workout/summary/${sessionId}`);
                    }
                  },
                });
              }}
              style={({ pressed }) => [
                styles.resumePressable,
                { opacity: pressed ? 0.8 : 1 },
              ]}
            >
              <View style={styles.resumeLeft}>
                <Dumbbell
                  size={18}
                  strokeWidth={1.75}
                  color={tokens.accent.accentText}
                />
                <View style={styles.flexOne}>
                  <Text
                    style={[
                      styles.cardTitle,
                      { color: tokens.accent.accentText },
                    ]}
                  >
                    {isSessionPendingStart(activeSession.id)
                      ? 'Training starten'
                      : 'Training fortsetzen'}
                  </Text>
                  <Text
                    style={[styles.bodySm, { color: tokens.ink }]}
                    numberOfLines={1}
                  >
                    {activeSession.title}
                    {isSessionPendingStart(activeSession.id)
                      ? ' · Bereit'
                      : ' · Halten zum Beenden'}
                  </Text>
                </View>
              </View>
              <ChevronRight
                size={18}
                strokeWidth={1.75}
                color={tokens.accent.accentText}
              />
            </Pressable>
          </HairlineCard>
        ) : null}

        <HairlineCard>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Ernährungsübersicht öffnen"
            onPress={() => router.push('/(tabs)/nutrition')}
            style={({ pressed }) => [
              styles.nutritionCardBody,
              { opacity: pressed ? 0.82 : 1 },
            ]}
          >
            <View style={styles.planHeaderRow}>
              <View style={styles.cardTitleRow}>
                <Utensils
                  size={18}
                  strokeWidth={1.75}
                  color={tokens.accent.accentText}
                />
                <Text style={[styles.cardTitle, { color: tokens.ink }]}>
                  Ernährung
                </Text>
              </View>
              <ChevronRight
                size={18}
                strokeWidth={1.75}
                color={tokens.inkSecondary}
              />
            </View>

            <View style={styles.calorieRow}>
              <View style={styles.calorieHeadline}>
                <Text
                  style={[styles.metricValue, { color: tokens.inkBlack }]}
                >
                  {nutritionSummary.kcal}
                </Text>
                <Text
                  style={[styles.metricLabel, { color: tokens.inkSecondary }]}
                >
                  {hasCalorieTarget ? `/ ${calorieTarget} kcal` : 'kcal'}
                </Text>
              </View>
              {remainingKcal !== null ? (
                <Text
                  style={[
                    styles.monoRowSub,
                    {
                      color: isOverCalories
                        ? tokens.semantic.warning.fg
                        : tokens.inkSecondary,
                    },
                  ]}
                >
                  {isOverCalories
                    ? `${Math.abs(remainingKcal)} kcal drüber`
                    : `${remainingKcal} kcal offen`}
                </Text>
              ) : null}
            </View>

            {hasCalorieTarget ? (
              <View
                style={[
                  styles.progressTrack,
                  { backgroundColor: tokens.inset },
                ]}
              >
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${Math.round(nutritionSummary.kcalProgress * 100)}%`,
                      backgroundColor: isOverCalories
                        ? tokens.semantic.warning.fg
                        : tokens.accent.accentFill,
                    },
                  ]}
                />
              </View>
            ) : null}

            <View style={styles.macrosRow}>
              <View style={styles.macroCell}>
                <Text
                  style={[styles.macroLabel, { color: tokens.inkSecondary }]}
                >
                  Protein
                </Text>
                <Text style={[styles.macroValue, { color: tokens.inkBlack }]}>
                  {formatDecimalDe(nutritionSummary.proteinG, 0)} g
                </Text>
              </View>
              <View style={styles.macroCell}>
                <Text
                  style={[styles.macroLabel, { color: tokens.inkSecondary }]}
                >
                  Kohlenhydrate
                </Text>
                <Text style={[styles.macroValue, { color: tokens.inkBlack }]}>
                  {formatDecimalDe(nutritionSummary.carbsG, 0)} g
                </Text>
              </View>
              <View style={styles.macroCell}>
                <Text
                  style={[styles.macroLabel, { color: tokens.inkSecondary }]}
                >
                  Fett
                </Text>
                <Text style={[styles.macroValue, { color: tokens.inkBlack }]}>
                  {formatDecimalDe(nutritionSummary.fatG, 0)} g
                </Text>
              </View>
            </View>
          </Pressable>
        </HairlineCard>

        <HairlineCard>
          <View style={styles.planCardBody}>
            <View style={styles.planHeaderRow}>
              <View style={styles.cardTitleRow}>
                <CalendarDays
                  size={18}
                  strokeWidth={1.75}
                  color={tokens.accent.accentText}
                />
                <Text style={[styles.cardTitle, { color: tokens.ink }]}>
                  {planData ? planData.plan.name : 'Trainingsplan'}
                </Text>
              </View>
              {planData ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Trainingsplan bearbeiten"
                  onPress={() => router.push('/plan/editor')}
                  style={({ pressed }) => [
                    styles.editChip,
                    {
                      borderColor: tokens.hairlineStrong,
                      backgroundColor: tokens.inset,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Pencil size={14} strokeWidth={1.75} color={tokens.ink} />
                  <Text style={[styles.editChipText, { color: tokens.ink }]}>
                    Bearbeiten
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {!planData || !todayDay ? (
              <View style={styles.emptyPlanWrap}>
                {templates.length === 0 ? (
                  <>
                    <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                      Lege zuerst mindestens eine Trainingsvorlage an, bevor du
                      einen Trainingsplan erstellst.
                    </Text>
                    <ActionButton
                      variant="primary"
                      icon={Dumbbell}
                      label="Erste Vorlage erstellen"
                      onPress={() => router.push('/(tabs)/workout')}
                    />
                    <ActionButton
                      variant="secondary"
                      icon={CalendarDays}
                      label="Trainingsplan erstellen"
                      disabled
                      onPress={() => undefined}
                    />
                  </>
                ) : (
                  <>
                    <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                      Lege einen Zyklus aus deinen Vorlagen und Rest Days fest.
                    </Text>
                    <ActionButton
                      variant="primary"
                      icon={CalendarDays}
                      label="Trainingsplan erstellen"
                      onPress={() => router.push('/plan/editor?mode=create')}
                    />
                  </>
                )}
              </View>
            ) : todayDay.status === 'unscheduled' ? (
              <View style={styles.emptyPlanWrap}>
                <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                  Für heute ist noch kein Zyklustag aktiv
                  {planData.currentRevision
                    ? ` (Start: ${formatShortDateDe(planData.currentRevision.cycleStartDate)}).`
                    : '.'}
                </Text>
                <ActionButton
                  variant="secondary"
                  icon={Pencil}
                  label="Plan anpassen"
                  onPress={() => router.push('/plan/editor')}
                />
              </View>
            ) : (
              <>
                {todayDay.status === 'workout_planned' ? (
                  <View style={styles.todayPlannedRow}>
                    <View style={styles.todayPlannedLeft}>
                      <View style={styles.todayBadgesRow}>
                        {(() => {
                          const badge = getStatusBadgeColors(todayDay.status);
                          return (
                            <View
                              style={[
                                styles.statusBadge,
                                {
                                  backgroundColor: badge.bg,
                                  borderColor: badge.border,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.statusBadgeText,
                                  { color: badge.fg },
                                ]}
                              >
                                {getStatusLabel(todayDay.status)}
                              </Text>
                            </View>
                          );
                        })()}
                        {todayDay.plannedTimeLocal ? (
                          <View
                            style={[
                              styles.timeChip,
                              {
                                backgroundColor: tokens.inset,
                                borderColor: tokens.hairlineStrong,
                              },
                            ]}
                          >
                            <Clock
                              size={12}
                              strokeWidth={1.75}
                              color={tokens.ink}
                            />
                            <Text
                              style={[
                                styles.statusBadgeText,
                                { color: tokens.ink },
                              ]}
                            >
                              {todayDay.plannedTimeLocal} Uhr
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <Text
                        style={[
                          styles.todayMainTitle,
                          { color: tokens.inkBlack },
                        ]}
                        numberOfLines={2}
                      >
                        {todayDay.templateName ?? 'Training'}
                      </Text>
                    </View>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Training starten"
                      disabled={busy}
                      onPress={() => void handleStartPlannedWorkout()}
                      style={({ pressed }) => [
                        styles.todayStartBtn,
                        {
                          backgroundColor: tokens.accent.accentFill,
                          borderColor: tokens.accent.accentBorder,
                          opacity: pressed || busy ? 0.8 : 1,
                        },
                      ]}
                    >
                      <Play
                        size={18}
                        strokeWidth={2.25}
                        color={tokens.accent.onAccentText}
                      />
                      <Text
                        style={[
                          styles.todayStartBtnText,
                          { color: tokens.accent.onAccentText },
                        ]}
                      >
                        Training starten
                      </Text>
                    </Pressable>
                  </View>
                ) : (
                  <View style={styles.todaySummaryBox}>
                    <View style={styles.todayBadgesRow}>
                      {(() => {
                        const badge = getStatusBadgeColors(todayDay.status);
                        return (
                          <View
                            style={[
                              styles.statusBadge,
                              {
                                backgroundColor: badge.bg,
                                borderColor: badge.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.statusBadgeText,
                                { color: badge.fg },
                              ]}
                            >
                              {getStatusLabel(todayDay.status)}
                            </Text>
                          </View>
                        );
                      })()}
                      {todayDay.plannedTimeLocal ? (
                        <View
                          style={[
                            styles.timeChip,
                            {
                              backgroundColor: tokens.inset,
                              borderColor: tokens.hairlineStrong,
                            },
                          ]}
                        >
                          <Clock
                            size={12}
                            strokeWidth={1.75}
                            color={tokens.ink}
                          />
                          <Text
                            style={[
                              styles.statusBadgeText,
                              { color: tokens.ink },
                            ]}
                          >
                            {todayDay.plannedTimeLocal} Uhr
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    {isRestLikeStatus(todayDay.status) ? (
                      <View style={styles.restHeadingRow}>
                        <Moon
                          size={20}
                          strokeWidth={1.75}
                          color={tokens.ink}
                        />
                        <Text
                          style={[
                            styles.todayMainTitle,
                            { color: tokens.inkBlack },
                          ]}
                        >
                          Heute ist Rest Day
                        </Text>
                      </View>
                    ) : (
                      <Text
                        style={[
                          styles.todayMainTitle,
                          { color: tokens.inkBlack },
                        ]}
                        numberOfLines={2}
                      >
                        {todayDay.templateName ?? 'Training'}
                      </Text>
                    )}

                    {isRestLikeStatus(todayDay.status) && nextWorkout ? (
                      <Text
                        style={[styles.bodySm, { color: tokens.inkSecondary }]}
                      >
                        Nächstes Training: {formatWeekdayShortDe(nextWorkout.date)}{' '}
                        {formatShortDateDe(nextWorkout.date)} ·{' '}
                        {nextWorkout.templateName ?? 'Training'}
                      </Text>
                    ) : null}
                  </View>
                )}

                {todayDay.status === 'workout_planned' ? (
                  <View style={styles.actionsStack}>
                    <ActionButton
                      variant="secondary"
                      icon={SkipForward}
                      label="Spontaner Rest Day"
                      disabled={busy}
                      onPress={() => restSheetRef.current?.present()}
                    />
                    <ActionButton
                      variant="secondary"
                      icon={ArrowLeftRight}
                      label="Tag tauschen / Zyklus schieben"
                      disabled={busy}
                      onPress={() => {
                        setPullSelection(null);
                        pullSheetRef.current?.present();
                      }}
                    />
                    <ActionButton
                      variant="secondary"
                      icon={Dumbbell}
                      label="Freies Training starten"
                      disabled={busy}
                      onPress={() => void handleStartFreeWorkout()}
                    />
                    {planTemplates.length > 0 ? (
                      <ActionButton
                        variant="secondary"
                        icon={CalendarDays}
                        label="Training nach Plan"
                        disabled={busy}
                        onPress={() => planWorkoutSheetRef.current?.present()}
                      />
                    ) : null}
                  </View>
                ) : todayDay.status === 'workout_in_progress' ? (
                  <ActionButton
                    variant="primary"
                    icon={Dumbbell}
                    label="Training fortsetzen"
                    onPress={() => router.push('/workout/active')}
                  />
                ) : todayDay.status === 'workout_completed' ? (
                  <View style={styles.actionsStack}>
                    <ActionButton
                      variant="secondary"
                      icon={CheckCircle2}
                      label={
                        todayDay.matchedSessionId
                          ? 'Zusammenfassung ansehen'
                          : 'Abgeschlossen'
                      }
                      disabled={!todayDay.matchedSessionId}
                      onPress={() => {
                        if (todayDay.matchedSessionId) {
                          router.push(
                            `/workout/summary/${todayDay.matchedSessionId}`,
                          );
                        }
                      }}
                    />
                    <ActionButton
                      variant="secondary"
                      icon={ArrowLeftRight}
                      label="Tag tauschen / Zyklus schieben"
                      disabled={busy}
                      onPress={() => {
                        setPullSelection(null);
                        pullSheetRef.current?.present();
                      }}
                    />
                    <ActionButton
                      variant="secondary"
                      icon={Dumbbell}
                      label="Freies Training starten"
                      disabled={busy}
                      onPress={() => void handleStartFreeWorkout()}
                    />
                    {planTemplates.length > 0 ? (
                      <ActionButton
                        variant="secondary"
                        icon={CalendarDays}
                        label="Training nach Plan"
                        disabled={busy}
                        onPress={() => planWorkoutSheetRef.current?.present()}
                      />
                    ) : null}
                  </View>
                ) : (
                  <View style={styles.actionsStack}>
                    {todayDay.status === 'manual_rest' ||
                    todayDay.status === 'skipped' ? (
                      <ActionButton
                        variant="secondary"
                        icon={RotateCcw}
                        label="Spontanen Rest Day rückgängig"
                        disabled={busy}
                        onPress={() => void handleUndoSpontaneousRest()}
                      />
                    ) : null}
                    <ActionButton
                      variant="primary"
                      icon={FastForward}
                      label={
                        nextWorkout && nextWorkout.templateId
                          ? 'Nächstes Training vorziehen'
                          : 'Tag tauschen / Zyklus schieben'
                      }
                      disabled={busy}
                      onPress={() => {
                        setPullSelection(null);
                        pullSheetRef.current?.present();
                      }}
                    />
                    <ActionButton
                      variant="secondary"
                      icon={Dumbbell}
                      label="Freies Training starten"
                      disabled={busy}
                      onPress={() => void handleStartFreeWorkout()}
                    />
                    {planTemplates.length > 0 ? (
                      <ActionButton
                        variant="secondary"
                        icon={CalendarDays}
                        label="Training nach Plan"
                        disabled={busy}
                        onPress={() => planWorkoutSheetRef.current?.present()}
                      />
                    ) : null}
                  </View>
                )}
              </>
            )}
          </View>
        </HairlineCard>

        {enabledSupplements.length > 0 ? (
          <HairlineCard>
            <View style={styles.suppCardBody}>
              <View style={styles.planHeaderRow}>
                <View style={styles.cardTitleRow}>
                  <Bell
                    size={18}
                    strokeWidth={1.75}
                    color={tokens.accent.accentText}
                  />
                  <Text style={[styles.cardTitle, { color: tokens.ink }]}>
                    Supplements heute
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Erinnerungen verwalten"
                  onPress={() => router.push('/reminders')}
                  style={({ pressed }) => [
                    styles.editChip,
                    {
                      borderColor: tokens.hairlineStrong,
                      backgroundColor: tokens.inset,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.editChipText, { color: tokens.ink }]}>
                    Verwalten
                  </Text>
                </Pressable>
              </View>

              <View style={styles.rowsList}>
                {enabledSupplements.map((supp) => {
                  const taken = Boolean(suppTakenMap[supp.id]);
                  return (
                    <View
                      key={supp.id}
                      style={[
                        styles.scheduleRow,
                        {
                          backgroundColor: tokens.inset,
                          borderColor: tokens.hairline,
                        },
                      ]}
                    >
                      <View style={styles.flexOne}>
                        <Text
                          style={[
                            styles.scheduleName,
                            { color: tokens.inkBlack },
                          ]}
                          numberOfLines={1}
                        >
                          {supp.name}
                        </Text>
                        <Text
                          style={[
                            styles.monoRowSub,
                            { color: tokens.inkSecondary },
                          ]}
                        >
                          {supp.timeLocal} Uhr
                          {supp.dosage ? ` · ${supp.dosage}` : ''}
                        </Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={
                          taken
                            ? `${supp.name} als nicht genommen markieren`
                            : `${supp.name} als genommen markieren`
                        }
                        accessibilityState={{ selected: taken }}
                        onPress={() => handleToggleSupplementToday(supp.id)}
                        style={({ pressed }) => [
                          styles.suppCheckChip,
                          {
                            backgroundColor: taken
                              ? tokens.semantic.success.subtleBg
                              : tokens.card,
                            borderColor: taken
                              ? tokens.semantic.success.border
                              : tokens.hairlineStrong,
                            opacity: pressed ? 0.8 : 1,
                          },
                        ]}
                      >
                        <Check
                          size={14}
                          strokeWidth={2}
                          color={
                            taken ? tokens.semantic.success.fg : tokens.ink
                          }
                        />
                        <Text
                          style={[
                            styles.editChipText,
                            {
                              color: taken
                                ? tokens.semantic.success.fg
                                : tokens.ink,
                            },
                          ]}
                        >
                          {taken ? 'Erledigt' : 'Genommen'}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            </View>
          </HairlineCard>
        ) : null}

        {planData ? (
          <HairlineCard>
            <View style={styles.scheduleSection}>
              <SegmentedSwitch
                options={VIEW_MODE_OPTIONS}
                value={viewMode}
                onChange={setViewMode}
                shape="rounded"
                accessibilityLabel="Planansicht umschalten"
              />

              <View style={styles.quickShiftRow}>
                <ActionButton
                  variant="secondary"
                  label="−1 Tag vor"
                  disabled={busy}
                  onPress={() => {
                    setPullSelection({ kind: 'shift', shiftDays: -1 });
                    pullSheetRef.current?.present();
                  }}
                  style={styles.flexOne}
                />
                <ActionButton
                  variant="secondary"
                  label="+1 Tag weiter"
                  disabled={busy}
                  onPress={() => {
                    setPullSelection({ kind: 'shift', shiftDays: 1 });
                    pullSheetRef.current?.present();
                  }}
                  style={styles.flexOne}
                />
              </View>

              {viewMode === 'calendar' ? (
                <View style={styles.rowsList}>
                  <Text style={[typography.caption, { color: tokens.inkMuted }]}>
                    Am Griff ziehen, um Tage dynamisch zu verschieben.
                  </Text>
                  <DynamicCalendarList
                    days={weekDays}
                    logicalDate={logicalDate}
                    onMoveDay={handleMoveCalendarDay}
                    onDraggingChange={setCalDragging}
                  />
                </View>
              ) : (
                <View style={styles.rowsList}>
                  {cycleSlots.length === 0 ? (
                    <Text
                      style={[styles.bodySm, { color: tokens.inkSecondary }]}
                    >
                      Keine Slots in der aktuellen Revision.
                    </Text>
                  ) : (
                    cycleSlots.map((slot) => {
                      const isWorkout = slot.slotType === 'workout';
                      const slotName = isWorkout
                        ? slot.templateId
                          ? (templateNames[slot.templateId] ?? 'Vorlage')
                          : 'Vorlage'
                        : 'Rest Day';
                      return (
                        <View
                          key={slot.id}
                          style={[
                            styles.scheduleRow,
                            {
                              backgroundColor: tokens.inset,
                              borderColor: tokens.hairline,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.monoRowLabel,
                              { color: tokens.ink, minWidth: 52 },
                            ]}
                          >
                            Tag {slot.slotIndex + 1}
                          </Text>
                          <Text
                            style={[
                              styles.scheduleName,
                              { color: tokens.inkBlack },
                            ]}
                            numberOfLines={1}
                          >
                            {slotName}
                          </Text>
                          <Text
                            style={[
                              styles.monoRowSub,
                              { color: tokens.inkSecondary },
                            ]}
                          >
                            {isWorkout ? 'Training' : 'Pause'}
                          </Text>
                        </View>
                      );
                    })
                  )}
                  <ActionButton
                    variant="secondary"
                    icon={Pencil}
                    label="Plan bearbeiten"
                    onPress={() => router.push('/plan/editor')}
                  />
                </View>
              )}
            </View>
          </HairlineCard>
        ) : null}
      </ScrollView>

      <BottomSheetShell ref={restSheetRef} title="Spontaner Rest Day">
        <View style={styles.sheetOptions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zyklus um einen Tag nach hinten schieben"
            onPress={() => void handleSpontaneousRest('shift_plus_one')}
            style={({ pressed }) => [
              styles.sheetOptionRow,
              {
                backgroundColor: tokens.inset,
                borderColor: tokens.hairlineStrong,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <CalendarClock
              size={20}
              strokeWidth={1.75}
              color={tokens.accent.accentText}
            />
            <View style={styles.flexOne}>
              <Text
                style={[styles.sheetOptionTitle, { color: tokens.inkBlack }]}
              >
                +1 Tag schieben
              </Text>
              <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                Heutiges Training und der restliche Zyklus rücken um 1 Tag nach
                hinten.
              </Text>
            </View>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Heutiges Training überspringen"
            onPress={() => void handleSpontaneousRest('skip')}
            style={({ pressed }) => [
              styles.sheetOptionRow,
              {
                backgroundColor: tokens.inset,
                borderColor: tokens.hairlineStrong,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <SkipForward size={20} strokeWidth={1.75} color={tokens.ink} />
            <View style={styles.flexOne}>
              <Text
                style={[styles.sheetOptionTitle, { color: tokens.inkBlack }]}
              >
                Heute überspringen
              </Text>
              <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                Das heutige Training fällt aus; die folgenden Tage bleiben
                unverändert.
              </Text>
            </View>
          </Pressable>
        </View>
      </BottomSheetShell>

      <BottomSheetShell
        ref={pullSheetRef}
        title={
          pullSelection ? 'Vorschau bestätigen' : 'Tauschen oder Zyklus schieben'
        }
      >
        {pullSelection && planData ? (
          <View style={styles.sheetOptions}>
            <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
              {pullSelection.kind === 'swap'
                ? `Tausch: Heute ↔ ${formatWeekdayShortDe(pullSelection.targetDate)} ${formatShortDateDe(pullSelection.targetDate)}`
                : pullSelection.shiftDays < 0
                  ? `Zyklus um ${Math.abs(pullSelection.shiftDays)} ${Math.abs(pullSelection.shiftDays) === 1 ? 'Tag' : 'Tage'} vorziehen`
                  : `Zyklus um ${pullSelection.shiftDays} ${pullSelection.shiftDays === 1 ? 'Tag' : 'Tage'} weiter schieben`}
            </Text>

            <ScheduleChangeGraphic
              mode={pullSelection.kind}
              previewDays={
                pullSelection.kind === 'swap'
                  ? previewSwapSchedule(
                      planData.context,
                      logicalDate,
                      pullSelection.targetDate,
                      7,
                    )
                  : previewShiftCycleSchedule(
                      planData.context,
                      logicalDate,
                      pullSelection.shiftDays,
                      7,
                    )
              }
              todayDate={logicalDate}
              targetDate={
                pullSelection.kind === 'swap'
                  ? pullSelection.targetDate
                  : undefined
              }
              shiftDays={
                pullSelection.kind === 'shift' ? pullSelection.shiftDays : 0
              }
            />

            <View style={{ flexDirection: 'row', gap: spacing.xs }}>
              <ActionButton
                variant="secondary"
                label="Abbrechen"
                onPress={() => setPullSelection(null)}
                style={styles.flexOne}
              />
              <ActionButton
                variant="primary"
                label="Bestätigen"
                loading={busy}
                onPress={() => void handleConfirmPullSelection()}
                style={styles.flexOne}
              />
            </View>
          </View>
        ) : (
          <View style={styles.sheetOptions}>
            <Text style={[typography.caption, { color: tokens.inkMuted }]}>
              MIT TAG TAUSCHEN (INKL. REST DAYS)
            </Text>
            <ScrollView
              style={styles.swapTargetsScroll}
              contentContainerStyle={styles.rowsList}
              nestedScrollEnabled
            >
              {planData
                ? resolveScheduleRange(
                    addIsoDays(logicalDate, 1),
                    addIsoDays(logicalDate, 10),
                    planData.context,
                    logicalDate,
                  )
                    .filter((d) => d.status !== 'unscheduled')
                    .slice(0, 7)
                    .map((day) => {
                      const isWorkout = day.slotType === 'workout' && Boolean(day.templateId);
                      const isSpontaneous =
                        day.status === 'manual_rest' || day.status === 'skipped';
                      const dayLabel = isWorkout
                        ? (day.templateName ?? 'Training')
                        : isSpontaneous
                          ? 'Spontaner Rest Day'
                          : 'Rest Day';
                      return (
                        <Pressable
                          key={day.date}
                          accessibilityRole="button"
                          accessibilityLabel={`Mit ${formatWeekdayShortDe(day.date)} ${formatShortDateDe(day.date)} (${dayLabel}) tauschen`}
                          onPress={() =>
                            setPullSelection({ kind: 'swap', targetDate: day.date })
                          }
                          style={({ pressed }) => [
                            styles.sheetOptionRow,
                            {
                              backgroundColor: isSpontaneous
                                ? tokens.semantic.warning.subtleBg
                                : tokens.inset,
                              borderColor: isSpontaneous
                                ? tokens.semantic.warning.border
                                : tokens.hairlineStrong,
                              opacity: pressed ? 0.8 : 1,
                            },
                          ]}
                        >
                          {isWorkout ? (
                            <Dumbbell
                              size={18}
                              strokeWidth={1.75}
                              color={tokens.accent.accentText}
                            />
                          ) : (
                            <Moon
                              size={18}
                              strokeWidth={1.75}
                              color={
                                isSpontaneous
                                  ? tokens.semantic.warning.fg
                                  : tokens.inkSecondary
                              }
                            />
                          )}
                          <View style={styles.flexOne}>
                            <Text
                              style={[
                                styles.sheetOptionTitle,
                                {
                                  color: isSpontaneous
                                    ? tokens.semantic.warning.fg
                                    : tokens.inkBlack,
                                },
                              ]}
                            >
                              {formatWeekdayShortDe(day.date)}{' '}
                              {formatShortDateDe(day.date)} · {dayLabel}
                            </Text>
                          </View>
                          <ArrowLeftRight
                            size={15}
                            strokeWidth={1.75}
                            color={tokens.inkMuted}
                          />
                        </Pressable>
                      );
                    })
                : null}
            </ScrollView>

            <Text
              style={[
                typography.caption,
                { color: tokens.inkMuted, marginTop: spacing.xs },
              ]}
            >
              ZYKLUS VERSCHIEBEN
            </Text>
            <View style={{ flexDirection: 'row', gap: spacing.xs }}>
              <ActionButton
                variant="secondary"
                label="−1 Tag vor"
                onPress={() =>
                  setPullSelection({ kind: 'shift', shiftDays: -1 })
                }
                style={styles.flexOne}
              />
              <ActionButton
                variant="secondary"
                label="+1 Tag weiter"
                onPress={() =>
                  setPullSelection({ kind: 'shift', shiftDays: 1 })
                }
                style={styles.flexOne}
              />
            </View>

            {pullForwardDelta > 1 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Gesamten Zyklus um ${pullForwardDeltaLabel} vorziehen`}
                onPress={() =>
                  setPullSelection({
                    kind: 'shift',
                    shiftDays: -pullForwardDelta,
                  })
                }
                style={({ pressed }) => [
                  styles.sheetOptionRow,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <FastForward size={20} strokeWidth={1.75} color={tokens.ink} />
                <View style={styles.flexOne}>
                  <Text
                    style={[
                      styles.sheetOptionTitle,
                      { color: tokens.inkBlack },
                    ]}
                  >
                    Gesamten Zyklus um {pullForwardDeltaLabel} vorziehen
                  </Text>
                  <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                    Grafische Vorschau der nächsten 7 Tage vor dem Bestätigen.
                  </Text>
                </View>
              </Pressable>
            ) : null}
          </View>
        )}
      </BottomSheetShell>

      <BottomSheetShell ref={planWorkoutSheetRef} title="Training nach Plan">
        <View style={styles.sheetOptions}>
          <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
            Wähle ein Training aus deinem Plan. Es hat keine Auswirkung auf den
            restlichen Zyklus.
          </Text>
          {planTemplates.map((tpl) => (
            <Pressable
              key={tpl.templateId}
              accessibilityRole="button"
              accessibilityLabel={`${tpl.name} ohne Zyklus-Änderung starten`}
              onPress={() => void handleStartDetachedPlanWorkout(tpl.templateId)}
              style={({ pressed }) => [
                styles.sheetOptionRow,
                {
                  backgroundColor: tokens.inset,
                  borderColor: tokens.hairlineStrong,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Dumbbell
                size={18}
                strokeWidth={1.75}
                color={tokens.accent.accentText}
              />
              <View style={styles.flexOne}>
                <Text
                  style={[styles.sheetOptionTitle, { color: tokens.inkBlack }]}
                >
                  {tpl.name}
                </Text>
              </View>
              <ChevronRight
                size={18}
                strokeWidth={1.75}
                color={tokens.inkSecondary}
              />
            </Pressable>
          ))}
        </View>
      </BottomSheetShell>
    </>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: SCREEN_MARGIN,
    gap: spacing.md,
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  headerDateCol: {
    gap: 2,
  },
  headerWeekday: {
    ...typography.caption,
  },
  headerDateValue: {
    ...typography.headingMd,
  },
  headerStatusPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radii.full,
    borderWidth: 1,
    maxWidth: '52%',
  },
  todayPlannedRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: spacing.sm,
  },
  todayPlannedLeft: {
    flexShrink: 1,
    justifyContent: 'center',
    gap: spacing.xs,
    maxWidth: '52%',
  },
  todayStartBtn: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET + 8,
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  todayStartBtnText: {
    ...typography.label,
    textAlign: 'center',
  },
  header: {
    gap: spacing.xs,
  },
  title: {
    ...typography.headingLg,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  dateText: {
    ...typography.monoData,
  },
  flexOne: {
    flex: 1,
  },
  resumePressable: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  resumeLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  undoBanner: {
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  undoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  undoCopy: {
    flex: 1,
    gap: 2,
  },
  undoTitle: {
    ...typography.titleSm,
  },
  undoButton: {
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  undoButtonText: {
    ...typography.label,
  },
  nutritionCardBody: {
    gap: spacing.sm,
  },
  calorieRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  calorieHeadline: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.xs,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  macrosRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  macroCell: {
    flex: 1,
    gap: 2,
  },
  macroLabel: {
    ...typography.caption,
  },
  macroValue: {
    ...typography.monoData,
  },
  planCardBody: {
    gap: spacing.md,
  },
  planHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  editChip: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  editChipText: {
    ...typography.caption,
  },
  emptyPlanWrap: {
    gap: spacing.sm,
  },
  todaySummaryBox: {
    gap: spacing.xs,
  },
  todayBadgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  statusBadge: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 3,
    borderRadius: radii.xs,
    borderWidth: StyleSheet.hairlineWidth,
  },
  statusBadgeText: {
    ...typography.monoCaption,
  },
  timeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs,
    paddingVertical: 3,
    borderRadius: radii.xs,
    borderWidth: StyleSheet.hairlineWidth,
  },
  restHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  todayMainTitle: {
    ...typography.headingMd,
  },
  actionsStack: {
    gap: spacing.xs,
  },
  scheduleSection: {
    gap: spacing.sm,
  },
  quickShiftRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  swapTargetsScroll: {
    maxHeight: 280,
  },
  rowsList: {
    gap: spacing.xs,
  },
  scheduleRow: {
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  scheduleDateCol: {
    minWidth: 46,
    gap: 1,
  },
  monoRowLabel: {
    ...typography.monoData,
  },
  monoRowSub: {
    ...typography.monoCaption,
  },
  scheduleName: {
    ...typography.bodySm,
    flex: 1,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  cardTitle: {
    ...typography.titleSm,
  },
  metricValue: {
    ...typography.monoHero,
  },
  metricLabel: {
    ...typography.monoCaption,
  },
  bodySm: {
    ...typography.bodySm,
  },
  sheetOptions: {
    gap: spacing.sm,
  },
  sheetOptionRow: {
    minHeight: 56,
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  sheetOptionTitle: {
    ...typography.titleSm,
  },
  suppCardBody: {
    gap: spacing.sm,
  },
  suppCheckChip: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
});
