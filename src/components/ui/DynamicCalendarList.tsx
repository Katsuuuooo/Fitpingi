import * as Haptics from 'expo-haptics';
import { GripVertical, Moon } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import {
  computeItemShifts,
  computePlaceholderTop,
  computeSlotBounds,
  resolveInsertionIndex,
} from '@/domain/dnd/dragReorder';
import type {
  ResolvedScheduleDay,
  ScheduledDayStatus,
} from '@/domain/planner/scheduler';
import { DRAG_SPRING } from '@/theme/motion';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

const SPRING_CONFIG = DRAG_SPRING;

const ROW_GAP = spacing.xs;
const FALLBACK_ROW_HEIGHT = 60;

const WEEKDAYS_LONG_DE = [
  'Sonntag',
  'Montag',
  'Dienstag',
  'Mittwoch',
  'Donnerstag',
  'Freitag',
  'Samstag',
] as const;

const MONTHS_SHORT_DE = [
  'Jan',
  'Feb',
  'Mär',
  'Apr',
  'Mai',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Okt',
  'Nov',
  'Dez',
] as const;

export function formatWeekdayLongDe(iso: string): string {
  if (iso.length !== 10) return iso;
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7)) - 1;
  const day = Number(iso.slice(8, 10));
  const d = new Date(Date.UTC(year, month, day));
  return WEEKDAYS_LONG_DE[d.getUTCDay()] ?? iso;
}

export function formatDayMonthLinesDe(iso: string): {
  weekday: string;
  dayLine: string;
  monthLine: string;
} {
  if (iso.length !== 10) {
    return { weekday: iso, dayLine: iso, monthLine: '' };
  }
  const monthIdx = Math.max(0, Math.min(11, Number(iso.slice(5, 7)) - 1));
  const dayNum = Number(iso.slice(8, 10));
  return {
    weekday: formatWeekdayLongDe(iso),
    dayLine: `${String(dayNum).padStart(2, '0')}.`,
    monthLine: `${MONTHS_SHORT_DE[monthIdx] ?? ''}.`,
  };
}

function isSpontaneousRestStatus(status: ScheduledDayStatus): boolean {
  return status === 'manual_rest' || status === 'skipped';
}

function getDayTitle(day: ResolvedScheduleDay): string {
  if (day.slotType === 'workout') {
    return day.templateName ?? 'Training';
  }
  const labels: Partial<Record<ScheduledDayStatus, string>> = {
    rest_planned: 'Rest Day',
    rest_fulfilled: 'Erholt',
    manual_rest: 'Spontaner Rest Day',
    auto_shifted: 'Verschoben',
    missed: 'Verpasst',
    skipped: 'Spontaner Rest Day',
  };
  return labels[day.status] ?? 'Nicht geplant';
}

interface CalendarItemProps {
  day: ResolvedScheduleDay;
  index: number;
  isToday: boolean;
  isDragged: boolean;
  shiftY: number;
  dragYSV: SharedValue<number>;
  draggedIndexSV: SharedValue<number>;
  instantResetSV: SharedValue<number>;
  onMeasure: (index: number, height: number) => void;
  onDragBegin: () => void;
  onDragStart: (index: number) => void;
  onDragMove: (index: number, translationY: number) => void;
  onDragEnd: (index: number, translationY: number) => void;
  onDragFinalize: () => void;
  onTouchStartHandle: () => void;
  onTouchEndHandle: () => void;
}

const DynamicCalendarRow = React.memo(function DynamicCalendarRow({
  day,
  index,
  isToday,
  isDragged,
  shiftY,
  dragYSV,
  draggedIndexSV,
  instantResetSV,
  onMeasure,
  onDragBegin,
  onDragStart,
  onDragMove,
  onDragEnd,
  onDragFinalize,
  onTouchStartHandle,
  onTouchEndHandle,
}: CalendarItemProps) {
  const { tokens } = useTheme();
  const shiftSV = useSharedValue(0);

  useEffect(() => {
    if (instantResetSV.get() === 1) {
      shiftSV.set(shiftY);
      return;
    }
    shiftSV.set(withSpring(shiftY, SPRING_CONFIG));
  }, [instantResetSV, shiftSV, shiftY]);

  const animatedStyle = useAnimatedStyle(() => {
    if (draggedIndexSV.get() === index) {
      return {
        transform: [
          { translateY: dragYSV.get() },
          { scale: 1.02 },
        ],
        zIndex: 40,
      };
    }
    return {
      transform: [{ translateY: shiftSV.get() }, { scale: 1 }],
      zIndex: 1,
    };
  }, [index]);

  const handleGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-3, 3])
        .failOffsetX([-48, 48])
        .shouldCancelWhenOutside(false)
        .onBegin(() => {
          'worklet';
          runOnJS(onDragBegin)();
        })
        .onStart(() => {
          'worklet';
          draggedIndexSV.set(index);
          dragYSV.set(0);
          runOnJS(onDragStart)(index);
        })
        .onUpdate((event) => {
          'worklet';
          dragYSV.set(event.translationY);
          runOnJS(onDragMove)(index, event.translationY);
        })
        .onEnd((event) => {
          'worklet';
          const finalY = event.translationY;
          runOnJS(onDragEnd)(index, finalY);
        })
        .onFinalize(() => {
          'worklet';
          runOnJS(onDragFinalize)();
        }),
    [
      dragYSV,
      draggedIndexSV,
      index,
      onDragBegin,
      onDragEnd,
      onDragFinalize,
      onDragMove,
      onDragStart,
    ],
  );

  const handleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      onMeasure(index, e.nativeEvent.layout.height);
    },
    [index, onMeasure],
  );

  const { weekday, dayLine, monthLine } = formatDayMonthLinesDe(day.date);
  const label = getDayTitle(day);
  const isSpontaneous = isSpontaneousRestStatus(day.status);

  return (
    <Animated.View onLayout={handleLayout} style={animatedStyle}>
      <View
        style={[
          styles.row,
          {
            backgroundColor: isDragged
              ? tokens.card
              : isSpontaneous
                ? tokens.semantic.warning.subtleBg
                : isToday
                  ? tokens.accent.accentSubtleBg
                  : tokens.inset,
            borderColor: isDragged
              ? tokens.accent.accentBorder
              : isSpontaneous
                ? tokens.semantic.warning.border
                : isToday
                  ? tokens.accent.accentBorder
                  : tokens.hairline,
            borderWidth: isDragged ? 1.5 : isSpontaneous ? 1 : StyleSheet.hairlineWidth,
            opacity: isDragged ? 0.96 : 1,
          },
        ]}
      >
        <View style={styles.dateBox}>
          <Text
            style={[
              styles.dateDayLine,
              {
                color: isSpontaneous
                  ? tokens.semantic.warning.fg
                  : isToday
                    ? tokens.accent.accentText
                    : tokens.inkBlack,
              },
            ]}
          >
            {dayLine}
          </Text>
          <Text
            style={[
              styles.dateMonthLine,
              {
                color: isSpontaneous
                  ? tokens.semantic.warning.fg
                  : isToday
                    ? tokens.accent.accentText
                    : tokens.inkSecondary,
              },
            ]}
          >
            {monthLine}
          </Text>
        </View>

        <View
          style={[
            styles.dateDivider,
            {
              backgroundColor: isSpontaneous
                ? tokens.semantic.warning.border
                : tokens.hairlineStrong,
            },
          ]}
        />

        <View style={styles.infoCol}>
          <View style={styles.weekdayRow}>
            <Text
              style={[
                styles.weekdayText,
                {
                  color: isSpontaneous
                    ? tokens.semantic.warning.fg
                    : isToday
                      ? tokens.accent.accentText
                      : tokens.inkSecondary,
                },
              ]}
              numberOfLines={1}
            >
              {weekday}
            </Text>
            {isSpontaneous ? (
              <View
                style={[
                  styles.spontaneousBadge,
                  {
                    backgroundColor: tokens.card,
                    borderColor: tokens.semantic.warning.border,
                  },
                ]}
              >
                <Moon
                  size={10}
                  strokeWidth={2}
                  color={tokens.semantic.warning.fg}
                />
                <Text
                  style={[
                    styles.spontaneousBadgeText,
                    { color: tokens.semantic.warning.fg },
                  ]}
                >
                  {day.status === 'skipped' ? 'Übersprungen' : '+1 Tag'}
                </Text>
              </View>
            ) : null}
          </View>
          <Text
            style={[
              styles.workoutTitle,
              {
                color: isSpontaneous
                  ? tokens.semantic.warning.fg
                  : tokens.inkBlack,
              },
            ]}
            numberOfLines={1}
          >
            {label}
          </Text>
        </View>

        <GestureDetector gesture={handleGesture}>
          <View
            accessible
            accessibilityRole="button"
            accessibilityLabel={`${weekday} ${dayLine} ${monthLine} ziehen zum Verschieben`}
            hitSlop={10}
            onTouchStart={onTouchStartHandle}
            onTouchEnd={onTouchEndHandle}
            style={styles.handle}
          >
            <GripVertical
              size={18}
              strokeWidth={1.75}
              color={isDragged ? tokens.accent.accentText : tokens.inkMuted}
            />
          </View>
        </GestureDetector>
      </View>
    </Animated.View>
  );
});

export interface DynamicCalendarListProps {
  days: readonly ResolvedScheduleDay[];
  logicalDate: string;
  onMoveDay: (fromIndex: number, toIndex: number) => void;
  onDraggingChange?: (dragging: boolean) => void;
}

export function DynamicCalendarList({
  days,
  logicalDate,
  onMoveDay,
  onDraggingChange,
}: DynamicCalendarListProps) {
  const { tokens } = useTheme();
  const heightsRef = useRef<number[]>([]);
  const daysRef = useRef(days);
  const onMoveDayRef = useRef(onMoveDay);
  const onDraggingChangeRef = useRef(onDraggingChange);

  useEffect(() => {
    daysRef.current = days;
  }, [days]);

  useEffect(() => {
    onMoveDayRef.current = onMoveDay;
  }, [onMoveDay]);

  useEffect(() => {
    onDraggingChangeRef.current = onDraggingChange;
  }, [onDraggingChange]);

  const dragYSV = useSharedValue(0);
  const draggedIndexSV = useSharedValue(-1);
  const instantResetSV = useSharedValue(0);
  const placeholderTopSV = useSharedValue(0);

  const touchLockRef = useRef(false);
  const dragActiveRef = useRef(false);
  const didEndRef = useRef(false);
  const isSettlingRef = useRef(false);
  const lastReportedLockRef = useRef(false);

  const [dragState, setDragState] = useState<{
    fromIndex: number | null;
    targetIndex: number | null;
    shifts: number[];
    placeholderHeight: number;
  }>({
    fromIndex: null,
    targetIndex: null,
    shifts: [],
    placeholderHeight: FALLBACK_ROW_HEIGHT,
  });

  const lastTargetRef = useRef<number | null>(null);

  const syncScrollLock = useCallback(() => {
    const nextLocked =
      touchLockRef.current || dragActiveRef.current || isSettlingRef.current;
    if (nextLocked !== lastReportedLockRef.current) {
      lastReportedLockRef.current = nextLocked;
      onDraggingChangeRef.current?.(nextLocked);
    }
  }, []);

  const getHeights = useCallback(
    () => daysRef.current.map((_, i) => heightsRef.current[i] ?? FALLBACK_ROW_HEIGHT),
    [],
  );

  const handleMeasure = useCallback((index: number, height: number) => {
    if (height > 0) {
      heightsRef.current[index] = height;
    }
  }, []);

  const handleTouchStartHandle = useCallback(() => {
    touchLockRef.current = true;
    syncScrollLock();
  }, [syncScrollLock]);

  const handleTouchEndHandle = useCallback(() => {
    touchLockRef.current = false;
    syncScrollLock();
  }, [syncScrollLock]);

  const handleDragBegin = useCallback(() => {
    touchLockRef.current = true;
    syncScrollLock();
  }, [syncScrollLock]);

  const handleDragStart = useCallback(
    (index: number) => {
      if (isSettlingRef.current) return;
      didEndRef.current = false;
      dragActiveRef.current = true;
      touchLockRef.current = true;
      instantResetSV.set(0);
      syncScrollLock();
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
        () => undefined,
      );
      lastTargetRef.current = index;
      const heights = getHeights();
      const top = computePlaceholderTop(index, index, heights, ROW_GAP);
      placeholderTopSV.set(top);
      setDragState({
        fromIndex: index,
        targetIndex: index,
        shifts: new Array<number>(daysRef.current.length).fill(0),
        placeholderHeight: heights[index] ?? FALLBACK_ROW_HEIGHT,
      });
    },
    [getHeights, instantResetSV, placeholderTopSV, syncScrollLock],
  );

  const handleDragMove = useCallback(
    (fromIndex: number, translationY: number) => {
      if (!dragActiveRef.current) return;
      const heights = getHeights();
      const nextTarget = resolveInsertionIndex(
        fromIndex,
        translationY,
        heights,
        ROW_GAP,
      );
      if (nextTarget === lastTargetRef.current) {
        return;
      }
      lastTargetRef.current = nextTarget;
      void Haptics.selectionAsync().catch(() => undefined);
      const nextShifts = computeItemShifts(
        fromIndex,
        nextTarget,
        heights,
        ROW_GAP,
      );
      const nextPlaceholderTop = computePlaceholderTop(
        fromIndex,
        nextTarget,
        heights,
        ROW_GAP,
      );
      placeholderTopSV.set(withSpring(nextPlaceholderTop, SPRING_CONFIG));
      setDragState({
        fromIndex,
        targetIndex: nextTarget,
        shifts: nextShifts,
        placeholderHeight: heights[fromIndex] ?? FALLBACK_ROW_HEIGHT,
      });
    },
    [getHeights, placeholderTopSV],
  );

  const clearDrag = useCallback(() => {
    isSettlingRef.current = false;
    dragActiveRef.current = false;
    touchLockRef.current = false;
    lastTargetRef.current = null;
    instantResetSV.set(1);
    draggedIndexSV.set(-1);
    dragYSV.set(0);
    syncScrollLock();
    setDragState({
      fromIndex: null,
      targetIndex: null,
      shifts: [],
      placeholderHeight: FALLBACK_ROW_HEIGHT,
    });
    requestAnimationFrame(() => {
      instantResetSV.set(0);
    });
  }, [dragYSV, draggedIndexSV, instantResetSV, syncScrollLock]);

  const commitMoveAfterSettle = useCallback(
    (fromIndex: number, toIndex: number) => {
      clearDrag();
      if (toIndex !== fromIndex) {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
          () => undefined,
        );
        onMoveDayRef.current(fromIndex, toIndex);
      }
    },
    [clearDrag],
  );

  const handleDragFinalize = useCallback(() => {
    if (didEndRef.current || isSettlingRef.current) {
      return;
    }
    clearDrag();
  }, [clearDrag]);

  const handleDragEnd = useCallback(
    (fromIndex: number, translationY: number) => {
      didEndRef.current = true;
      const heights = getHeights();
      const toIndex = resolveInsertionIndex(
        fromIndex,
        translationY,
        heights,
        ROW_GAP,
      );
      if (toIndex === fromIndex) {
        isSettlingRef.current = true;
        dragYSV.set(
          withTiming(
            0,
            { duration: 140, easing: Easing.out(Easing.cubic) },
            (finished) => {
              'worklet';
              if (finished) {
                runOnJS(commitMoveAfterSettle)(fromIndex, toIndex);
              }
            },
          ),
        );
        return;
      }

      const bounds = computeSlotBounds(heights, ROW_GAP, FALLBACK_ROW_HEIGHT);
      const fromTop = bounds[fromIndex]?.top ?? 0;
      const targetTop = computePlaceholderTop(fromIndex, toIndex, heights, ROW_GAP);
      const settleY = targetTop - fromTop;
      isSettlingRef.current = true;
      dragYSV.set(
        withTiming(
          settleY,
          { duration: 150, easing: Easing.out(Easing.cubic) },
          (finished) => {
            'worklet';
            if (finished) {
              runOnJS(commitMoveAfterSettle)(fromIndex, toIndex);
            }
          },
        ),
      );
    },
    [commitMoveAfterSettle, dragYSV, getHeights],
  );

  const placeholderStyle = useAnimatedStyle(
    () => ({
      transform: [{ translateY: placeholderTopSV.get() }],
    }),
    [],
  );

  const isDraggingAny = dragState.fromIndex !== null;

  return (
    <View style={styles.list}>
      {isDraggingAny ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.placeholder,
            {
              height: dragState.placeholderHeight,
              borderColor: tokens.accent.accentBorder,
              backgroundColor: tokens.accent.accentSubtleBg,
            },
            placeholderStyle,
          ]}
        />
      ) : null}

      {days.map((day, idx) => (
        <DynamicCalendarRow
          key={day.date}
          day={day}
          index={idx}
          isToday={day.date === logicalDate}
          isDragged={dragState.fromIndex === idx}
          shiftY={dragState.shifts[idx] ?? 0}
          dragYSV={dragYSV}
          draggedIndexSV={draggedIndexSV}
          instantResetSV={instantResetSV}
          onMeasure={handleMeasure}
          onDragBegin={handleDragBegin}
          onDragStart={handleDragStart}
          onDragMove={handleDragMove}
          onDragEnd={handleDragEnd}
          onDragFinalize={handleDragFinalize}
          onTouchStartHandle={handleTouchStartHandle}
          onTouchEndHandle={handleTouchEndHandle}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    position: 'relative',
    gap: ROW_GAP,
  },
  placeholder: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    zIndex: 0,
  },
  row: {
    minHeight: FALLBACK_ROW_HEIGHT,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  dateBox: {
    width: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateDayLine: {
    ...typography.monoData,
    fontSize: 18,
    lineHeight: 20,
  },
  dateMonthLine: {
    ...typography.monoCaption,
    fontSize: 11,
    lineHeight: 14,
  },
  dateDivider: {
    width: StyleSheet.hairlineWidth,
    alignSelf: 'stretch',
    marginVertical: 2,
  },
  infoCol: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    gap: 2,
  },
  weekdayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  weekdayText: {
    ...typography.caption,
  },
  spontaneousBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radii.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  spontaneousBadgeText: {
    ...typography.monoCaption,
    fontSize: 10,
    lineHeight: 13,
  },
  workoutTitle: {
    ...typography.label,
  },
  handle: {
    minWidth: MIN_TOUCH_TARGET - 8,
    minHeight: MIN_TOUCH_TARGET - 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
