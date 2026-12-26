import * as Haptics from 'expo-haptics';
import {
  useFocusEffect,
  useLocalSearchParams,
  useNavigation,
  useRouter,
} from 'expo-router';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  CopyCheck,
  Flame,
  GripVertical,
  Info,
  Minus,
  MoreHorizontal,
  Play,
  Plus,
  Radio,
  RefreshCw,
  StickyNote,
  Trash2,
  Trophy,
  Zap,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeInUp,
  FadeOut,
  FadeOutUp,
  LinearTransition,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ActionButton,
  BilateralSetRow,
  BottomSheetShell,
  BottomSheetTextInput,
  CouplerButton,
  ExerciseDetailSheet,
  ExerciseThumbnail,
  HairlineCard,
  LOAD_MODE_LABELS,
  MuscleChip,
  RulerPicker,
  SegmentedSwitch,
  SplitSetRow,
  StickyRestTimer,
  type BottomSheetModalHandle as BottomSheetModal,
  type ExerciseDetailSheetData,
} from '@/components/ui';
import { BilateralSetTableHeader } from '@/components/ui/BilateralSetRow';
import { LoadModeSelector } from '@/components/ui/LoadModeSelector';
import { SplitSetTableHeader } from '@/components/ui/SplitSetRow';
import type { ExerciseSource, SetType, SideMode, TimerKind } from '@/db/schema';
import { MUSCLE_LABELS_DE } from '@/domain/muscles';
import {
  applyStepperDelta,
  getSplitCompletionEvent,
  nextCouplingMode,
  type SplitEditableField,
  type SplitSide,
} from '@/domain/workouts/couplingState';
import type { ExerciseNoteScope } from '@/domain/workouts/exerciseNotes';
import { formatCollapsedExerciseSummary } from '@/domain/workouts/exerciseSummary';
import {
  beginDragCollapse,
  computeItemShifts,
  computePlaceholderTop,
  computeSlotBounds,
  endDragRestore,
  reorderArray,
  resolveInsertionIndex,
  type DragAccordionState,
} from '@/domain/dnd/dragReorder';
import {
  formatIdleCountdown,
  resolveIdleAutoFinishState,
} from '@/domain/workouts/idleAutoFinish';
import { findNextOpenSet } from '@/domain/workouts/nextSet';
import {
  resolveCurrentExerciseId,
  resolveOpenExerciseId,
  type AccordionOverride,
} from '@/domain/workouts/exerciseAccordion';
import {
  DEFAULT_GLOBAL_REST_SECONDS,
  formatRestDuration,
  resolveRestSeconds,
  type GlobalRestDefaults,
} from '@/domain/workouts/prAndVolume';
import type { PriorSetMatch } from '@/domain/workouts/priorMatching';
import type { IncomingCheerEvent } from '@/domain/social/socialDomain';
import { useAuth } from '@/features/auth/AuthProvider';
import { getProfile } from '@/features/profile/profileRepo';
import {
  isSessionLiveShared,
  setLiveWorkoutSharingEnabled,
  subscribeToIncomingCheers,
} from '@/features/social/socialService';
import { registerExercisePickerCallback } from '@/features/workouts/exercisePickerBridge';
import { getExerciseDetails } from '@/features/workouts/exerciseRepo';
import {
  cancelRestTimerNotification,
  playForegroundRestCompleteCue,
  scheduleRestTimerNotification,
} from '@/features/workouts/restTimerService';
import {
  addExerciseToSession,
  addSetToSessionExercise,
  beginActiveSession,
  clearExerciseNote,
  completeSession,
  copyPriorToSet,
  discardSession,
  getActiveSession,
  removeExerciseFromSession,
  removeSetBlockFromSessionExercise,
  reorderSessionExercises,
  saveExerciseNote,
  swapSessionExercise,
  toggleSetCompletion,
  updateSessionExerciseConfig,
  updateSessionTimerState,
  updateSetBlockTypeOrRest,
  updateSetFieldValue,
  type ActiveExerciseDetail,
  type ActiveSessionDetail,
  type ActiveSetRecord,
} from '@/features/workouts/workoutRepo';
import { promptFinishActiveWorkout } from '@/features/workouts/finishWorkoutFlow';
import { isSessionPendingStart } from '@/storage/mmkv';
import { DRAG_SPRING } from '@/theme/motion';
import { MIN_TOUCH_TARGET, radii, SCREEN_MARGIN, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

const SIDE_OPTIONS: { value: SideMode; label: string }[] = [
  { value: 'bilateral', label: 'Beidseitig' },
  { value: 'unilateral_split', label: 'Links & Rechts' },
];

const NOTE_SCOPE_OPTIONS: readonly {
  value: ExerciseNoteScope;
  label: string;
  description: string;
}[] = [
  {
    value: 'persistent',
    label: 'Alle zukünftigen Trainings',
    description: 'Bleibt in jedem zukünftigen Training sichtbar, bis sie gelöscht wird.',
  },
  {
    value: 'next_only',
    label: 'Nur nächstes Training',
    description: 'Wird im nächsten Training angezeigt und nach Abschluss automatisch entfernt.',
  },
];

const SET_TYPE_CYCLE: Record<SetType, SetType> = {
  working: 'warmup',
  warmup: 'dropset',
  dropset: 'failure',
  failure: 'working',
};

const WEIGHT_DELTAS = [-2.5, -1.25, 1.25, 2.5] as const;
const REPS_DELTAS = [-2, -1, 1, 2] as const;

interface FocusedFieldCtx {
  exerciseId: string;
  setId: string;
  side: 'both' | SplitSide;
  field: SplitEditableField;
  prior: PriorSetMatch | null;
}

const DRAG_SPRING_CONFIG = DRAG_SPRING;
const EXERCISE_COLLAPSED_FALLBACK_HEIGHT = 76;
const DRAG_AUTOSCROLL_EDGE_PX = 84;
const DRAG_AUTOSCROLL_MAX_SPEED = 12;

const COLLAPSE_LAYOUT_TRANSITION = LinearTransition.duration(210).easing(
  Easing.out(Easing.cubic),
);

function DraggableExerciseSlot({
  exerciseId,
  index,
  isDragged,
  isCollapsed,
  shiftY,
  dragYSV,
  instantResetSV,
  disableLayoutAnim,
  onMeasure,
  children,
}: {
  exerciseId: string;
  index: number;
  isDragged: boolean;
  isCollapsed: boolean;
  shiftY: number;
  dragYSV: SharedValue<number>;
  instantResetSV: SharedValue<number>;
  disableLayoutAnim: boolean;
  onMeasure: (
    exerciseId: string,
    index: number,
    height: number,
    y: number,
    isCollapsed: boolean,
  ) => void;
  children: React.ReactNode;
}) {
  const shiftSV = useSharedValue(0);

  useEffect(() => {
    if (instantResetSV.get() === 1) {
      shiftSV.set(shiftY);
      return;
    }
    shiftSV.set(withSpring(shiftY, DRAG_SPRING_CONFIG));
  }, [instantResetSV, shiftSV, shiftY]);

  const animStyle = useAnimatedStyle(() => {
    if (isDragged) {
      return {
        transform: [{ translateY: dragYSV.get() }, { scale: 1.02 }],
        zIndex: 60,
        opacity: 0.96,
      };
    }
    return {
      transform: [{ translateY: shiftSV.get() }, { scale: 1 }],
      zIndex: 1,
      opacity: 1,
    };
  }, [isDragged]);

  const handleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      onMeasure(
        exerciseId,
        index,
        e.nativeEvent.layout.height,
        e.nativeEvent.layout.y,
        isCollapsed,
      );
    },
    [exerciseId, index, isCollapsed, onMeasure],
  );

  return (
    <Animated.View
      layout={disableLayoutAnim ? undefined : COLLAPSE_LAYOUT_TRANSITION}
      onLayout={handleLayout}
      style={animStyle}
    >
      {children}
    </Animated.View>
  );
}

function FreshExerciseDragGrip({
  index,
  exerciseId,
  exerciseName,
  isDragged,
  activeColor,
  idleColor,
  dragYSV,
  scrollDeltaSV,
  onLockScroll,
  onDragStart,
  onDragMove,
  onDragEnd,
  onDragFinalize,
}: {
  index: number;
  exerciseId: string;
  exerciseName: string;
  isDragged: boolean;
  activeColor: string;
  idleColor: string;
  dragYSV: SharedValue<number>;
  scrollDeltaSV: SharedValue<number>;
  onLockScroll: (locked: boolean) => void;
  onDragStart: (exerciseId: string, index: number, absoluteY: number) => void;
  onDragMove: (index: number, translationY: number, absoluteY: number) => void;
  onDragEnd: (index: number, translationY: number) => void;
  onDragFinalize: () => void;
}) {
  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-3, 3])
        .failOffsetX([-32, 32])
        .shouldCancelWhenOutside(false)
        .onStart((event) => {
          'worklet';
          scrollDeltaSV.set(0);
          dragYSV.set(0);
          runOnJS(onDragStart)(exerciseId, index, event.absoluteY);
        })
        .onUpdate((event) => {
          'worklet';
          dragYSV.set(event.translationY + scrollDeltaSV.get());
          runOnJS(onDragMove)(index, event.translationY, event.absoluteY);
        })
        .onEnd((event) => {
          'worklet';
          const finalY = event.translationY + scrollDeltaSV.get();
          runOnJS(onDragEnd)(index, finalY);
        })
        .onFinalize(() => {
          'worklet';
          runOnJS(onDragFinalize)();
        }),
    [dragYSV, exerciseId, index, onDragEnd, onDragFinalize, onDragMove, onDragStart, scrollDeltaSV],
  );

  return (
    <GestureDetector gesture={panGesture}>
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={`${exerciseName} ziehen zum Verschieben`}
        hitSlop={8}
        onTouchStart={() => onLockScroll(true)}
        onTouchEnd={() => onLockScroll(false)}
        onTouchCancel={() => onLockScroll(false)}
        style={styles.dragGripBtn}
      >
        <GripVertical
          size={19}
          strokeWidth={1.75}
          color={isDragged ? activeColor : idleColor}
        />
      </View>
    </GestureDetector>
  );
}

export default function ActiveWorkoutScreen() {
  const { tokens } = useTheme();
  const { userId } = useAuth();
  const router = useRouter();
  const navigation = useNavigation();
  const { focusExerciseId, focusSeq } = useLocalSearchParams<{
    focusExerciseId?: string;
    focusSetId?: string;
    focusSeq?: string;
  }>();
  const insets = useSafeAreaInsets();

  const optionsSheetRef = useRef<BottomSheetModal>(null);
  const restSheetRef = useRef<BottomSheetModal>(null);
  const noteSheetRef = useRef<BottomSheetModal>(null);
  const detailSheetRef = useRef<BottomSheetModal>(null);
  const [detailExercise, setDetailExercise] =
    useState<ExerciseDetailSheetData | null>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const autoFinishingIdRef = useRef<string | null>(null);

  // Fresh drag-and-drop state (Focus 2 + Item 13)
  const slotYRef = useRef<Record<string, number>>({});
  const slotHeightRef = useRef<Record<string, number>>({});
  const collapsedHeightRef = useRef<Record<string, number>>({});
  const scrollOffsetYRef = useRef(0);
  const scrollViewportHRef = useRef(0);
  const scrollContentHRef = useRef(0);
  const scrollViewTopOnScreenRef = useRef(0);
  const dragStartScrollYRef = useRef(0);
  const lastRawTranslationYRef = useRef(0);
  const lastAbsoluteYRef = useRef<number | null>(null);
  const activeDragFromIndexRef = useRef<number | null>(null);
  const autoScrollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const dragYSV = useSharedValue(0);
  const scrollDeltaSV = useSharedValue(0);
  const instantResetSV = useSharedValue(0);
  const placeholderTopSV = useSharedValue(0);
  const didHandleDragEndRef = useRef(false);
  const isSettlingRef = useRef(false);
  const [disableLayoutAnim, setDisableLayoutAnim] = useState(false);
  const [scrollLocked, setScrollLocked] = useState(false);
  const dragAccordionRef = useRef<DragAccordionState>({
    draggingId: null,
    restoreExpandedId: null,
  });
  const lastDragTargetRef = useRef<number | null>(null);
  const [dragVisual, setDragVisual] = useState<{
    fromIndex: number | null;
    targetIndex: number | null;
    shifts: number[];
    placeholderHeight: number;
  }>({
    fromIndex: null,
    targetIndex: null,
    shifts: [],
    placeholderHeight: EXERCISE_COLLAPSED_FALLBACK_HEIGHT,
  });
  const sessionRef = useRef<ActiveSessionDetail | null>(null);
  const reloadRef = useRef<() => Promise<void>>(async () => undefined);
  const [accordionOverride, setAccordionOverride] =
    useState<AccordionOverride | null>(null);
  const [noteTarget, setNoteTarget] = useState<{
    exerciseName: string;
    exerciseSource: ExerciseSource;
    catalogExerciseId: string | null;
    customExerciseId: string | null;
    hasExistingNote: boolean;
  } | null>(null);
  const [noteDraftText, setNoteDraftText] = useState('');
  const [noteDraftScope, setNoteDraftScope] =
    useState<ExerciseNoteScope>('persistent');

  const [session, setSession] = useState<ActiveSessionDetail | null>(null);
  const [globalRest, setGlobalRest] = useState<GlobalRestDefaults>(
    DEFAULT_GLOBAL_REST_SECONDS,
  );
  const [clockMs, setClockMs] = useState(() => Date.now());
  const [elapsedSec, setElapsedSec] = useState(0);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [focusedField, setFocusedField] = useState<FocusedFieldCtx | null>(null);
  const [sheetExerciseId, setSheetExerciseId] = useState<string | null>(null);
  const [restTarget, setRestTarget] = useState<{
    sessionExerciseId: string;
    setNumber: number;
    currentSeconds: number;
    hasOverride: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [liveShared, setLiveShared] = useState(false);
  const [liveShareBusy, setLiveShareBusy] = useState(false);
  const [activeCheer, setActiveCheer] = useState<IncomingCheerEvent | null>(
    null,
  );
  const cheerTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exerciseRestTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const sideSwitchRestTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const setRestTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingOptionsActionRef = useRef<(() => void) | null>(null);
  const optionsActionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  useEffect(() => {
    return () => {
      if (exerciseRestTimeoutRef.current !== null) {
        clearTimeout(exerciseRestTimeoutRef.current);
      }
      if (sideSwitchRestTimeoutRef.current !== null) {
        clearTimeout(sideSwitchRestTimeoutRef.current);
      }
      if (setRestTimeoutRef.current !== null) {
        clearTimeout(setRestTimeoutRef.current);
      }
      if (optionsActionTimerRef.current !== null) {
        clearTimeout(optionsActionTimerRef.current);
      }
    };
  }, []);

  const reload = useCallback(async () => {
    if (!userId) return;
    try {
      const [active, profile] = await Promise.all([
        getActiveSession(userId),
        getProfile(userId),
      ]);
      setSession(active);
      setLiveShared(active ? isSessionLiveShared(active.id) : false);
      setClockMs(Date.now());
      if (profile) {
        setGlobalRest({
          warmup: profile.defaultWarmupRestSec,
          working: profile.defaultWorkingRestSec,
          dropset: profile.defaultDropsetRestSec,
          failure: profile.defaultFailureRestSec,
        });
      }
    } catch {
      // Keep prior UI state on transient failure.
    }
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  // Subscribe to realtime "Anfeuern" cheers from friends while live sharing is active.
  useEffect(() => {
    if (!userId || !session || !liveShared) {
      return;
    }
    const unsub = subscribeToIncomingCheers(userId, (cheer) => {
      setActiveCheer(cheer);
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      ).catch(() => undefined);
      if (cheerTimeoutRef.current !== null) {
        clearTimeout(cheerTimeoutRef.current);
      }
      cheerTimeoutRef.current = setTimeout(() => {
        cheerTimeoutRef.current = null;
        setActiveCheer(null);
      }, 4500);
    });
    return () => {
      unsub();
      if (cheerTimeoutRef.current !== null) {
        clearTimeout(cheerTimeoutRef.current);
        cheerTimeoutRef.current = null;
      }
    };
  }, [liveShared, session, userId]);

  const openExerciseDetail = useCallback(
    async (ex: ActiveExerciseDetail) => {
      if (!userId) return;
      const targetId =
        ex.exerciseSource === 'catalog'
          ? ex.catalogExerciseId
          : ex.customExerciseId;
      try {
        const details = targetId
          ? await getExerciseDetails(userId, ex.exerciseSource, targetId)
          : null;
        if (details) {
          setDetailExercise({
            id: details.id,
            catalogExerciseId:
              details.source === 'catalog' ? details.id : null,
            nameDe: details.nameDe,
            nameEn: details.nameEn,
            equipment: details.equipment,
            defaultLoadMode: details.defaultLoadMode,
            primaryMuscles: details.primaryMuscles,
            secondaryMuscles: details.secondaryMuscles,
            gifUrl: details.gifUrl,
            instructions:
              details.instructionsDe.length > 0
                ? details.instructionsDe
                : details.instructionsEn,
          });
        } else {
          setDetailExercise({
            id: ex.catalogExerciseId ?? ex.customExerciseId ?? ex.id,
            catalogExerciseId:
              ex.exerciseSource === 'catalog' ? ex.catalogExerciseId : null,
            nameDe: ex.exerciseNameSnapshot,
            equipment: 'Allgemein',
            defaultLoadMode: ex.loadMode,
            primaryMuscles: ex.primaryMuscles,
            secondaryMuscles: [],
            gifUrl: ex.gifUrl,
            instructions: [],
          });
        }
        detailSheetRef.current?.present();
      } catch {
        // Ignore transient read error.
      }
    },
    [userId],
  );

  const handleToggleLiveShare = useCallback(async () => {
    if (!userId || !session || liveShareBusy) return;
    setLiveShareBusy(true);
    try {
      const next = await setLiveWorkoutSharingEnabled(
        userId,
        session,
        !liveShared,
      );
      setLiveShared(next);
    } catch (err: unknown) {
      Alert.alert(
        'Live-Teilen',
        err instanceof Error
          ? err.message
          : 'Live-Teilen konnte nicht umgeschaltet werden.',
      );
    } finally {
      setLiveShareBusy(false);
    }
  }, [liveShareBusy, liveShared, session, userId]);

  const isPendingStart =
    session !== null && isSessionPendingStart(session.id);

  const hasRestTimer =
    session !== null &&
    session.timerEndsAtMs !== null &&
    session.timerEndsAtMs > clockMs;

  const idleState =
    session && !isPendingStart
      ? resolveIdleAutoFinishState(session.startedAt, session.exercises, clockMs)
      : null;

  const showIdleWarning = Boolean(
    idleState?.isWarningActive && !hasRestTimer && !isPendingStart,
  );

  // Live session elapsed clock + smooth 250ms tick during active idle countdown.
  useEffect(() => {
    if (!session || isPendingStart) return;
    const intervalMs = showIdleWarning ? 250 : 1000;
    const timer = setInterval(() => {
      const now = Date.now();
      setClockMs(now);
      setElapsedSec(Math.max(0, Math.floor((now - session.startedAt) / 1000)));
    }, intervalMs);
    return () => clearInterval(timer);
  }, [isPendingStart, session, showIdleWarning]);

  // Auto-finish directly from active workout screen when idle timer expires.
  useEffect(() => {
    if (!session || !userId || isPendingStart || !idleState) return;
    if (idleState.shouldAutoFinish && autoFinishingIdRef.current !== session.id) {
      autoFinishingIdRef.current = session.id;
      void cancelRestTimerNotification();
      void completeSession(userId, session.id, {
        saveChangesToTemplate: false,
        completedAtOverrideMs: idleState.finishCompletedAtMs,
        autoFinished: true,
      }).then(() => {
        router.replace(`/workout/summary/${session.id}`);
      });
    }
  }, [idleState, isPendingStart, router, session, userId]);

  // Display red Auto-Ende pill in the screen header without iOS 26 glass button wrapper.
  useEffect(() => {
    const timerPill =
      showIdleWarning && idleState ? (
        <View
          style={[
            styles.headerTimerPill,
            {
              backgroundColor: tokens.semantic.error.subtleBg,
              borderColor: tokens.semantic.error.border,
            },
          ]}
        >
          <Text
            style={[
              styles.headerTimerText,
              { color: tokens.semantic.error.fg },
            ]}
          >
            Auto-Ende {formatIdleCountdown(idleState.remainingMs)}
          </Text>
        </View>
      ) : null;

    if (Platform.OS === 'ios') {
      navigation.setOptions({
        headerRight: undefined,
        unstable_headerRightItems: timerPill
          ? () => [
              {
                type: 'custom' as const,
                element: timerPill,
                hidesSharedBackground: true,
              },
            ]
          : undefined,
      } as never);
      return;
    }

    navigation.setOptions({
      headerRight: timerPill ? () => timerPill : undefined,
    });
  }, [
    idleState,
    navigation,
    showIdleWarning,
    tokens.semantic.error.border,
    tokens.semantic.error.fg,
    tokens.semantic.error.subtleBg,
  ]);

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', () =>
      setKeyboardVisible(true),
    );
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardVisible(false);
      setFocusedField(null);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const handleBeginWorkout = useCallback(async () => {
    if (!userId || !session || busy) return;
    setBusy(true);
    try {
      await beginActiveSession(userId, session.id);
      setElapsedSec(0);
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      ).catch(() => undefined);
      await reload();
    } catch (error) {
      Alert.alert(
        'Fehler',
        error instanceof Error
          ? error.message
          : 'Training konnte nicht gestartet werden.',
      );
    } finally {
      setBusy(false);
    }
  }, [busy, reload, session, userId]);

  const startTimer = useCallback(
    async (
      seconds: number,
      kind: TimerKind,
      activeSetId: string,
      exerciseName: string,
    ) => {
      if (!userId || !session) return;
      if (seconds <= 0) {
        await cancelRestTimerNotification();
        await updateSessionTimerState(userId, session.id, {
          timerEndsAtMs: null,
          timerTotalSeconds: null,
          timerActiveSetId: null,
          timerKind: null,
        });
        await reload();
        return;
      }
      const endsAtMs = Date.now() + seconds * 1000;
      await updateSessionTimerState(userId, session.id, {
        timerEndsAtMs: endsAtMs,
        timerTotalSeconds: seconds,
        timerActiveSetId: activeSetId,
        timerKind: kind,
      });
      void scheduleRestTimerNotification(endsAtMs, kind, exerciseName);
      await reload();
    },
    [reload, session, userId],
  );

  const currentExerciseId = resolveCurrentExerciseId(session?.exercises ?? []);
  const handleSkipTimer = useCallback(async () => {
    if (!userId || !session) return;
    const next = findNextOpenSet(session.exercises, session.timerActiveSetId);
    await cancelRestTimerNotification();
    await updateSessionTimerState(userId, session.id, {
      timerEndsAtMs: null,
      timerTotalSeconds: null,
      timerActiveSetId: null,
      timerKind: null,
    });
    if (next) {
      setAccordionOverride({ anchor: currentExerciseId, openId: next.exerciseId });
      const y = slotYRef.current[next.exerciseId];
      if (y !== undefined) {
        scrollRef.current?.scrollTo({ y: Math.max(0, y - spacing.sm), animated: true });
      }
    }
    await reload();
  }, [currentExerciseId, reload, session, userId]);

  const handleAdjustTimer = useCallback(
    async (deltaSec: number) => {
      if (!userId || !session || !session.timerEndsAtMs) return;
      const now = Date.now();
      const nextEndsAt = Math.max(now, session.timerEndsAtMs + deltaSec * 1000);
      const nextRemainingSec = Math.ceil((nextEndsAt - now) / 1000);
      const nextTotal = Math.max(
        session.timerTotalSeconds ?? nextRemainingSec,
        nextRemainingSec,
      );
      if (nextEndsAt <= now) {
        await handleSkipTimer();
        return;
      }
      const kind = session.timerKind ?? 'rest';
      await updateSessionTimerState(userId, session.id, {
        timerEndsAtMs: nextEndsAt,
        timerTotalSeconds: nextTotal,
        timerActiveSetId: session.timerActiveSetId,
        timerKind: kind,
      });
      void scheduleRestTimerNotification(nextEndsAt, kind, session.title);
      await reload();
    },
    [handleSkipTimer, reload, session, userId],
  );

  const handleScrubExerciseRest = useCallback(
    (exerciseId: string, seconds: number) => {
      if (!userId) return;
      const snapped = Math.max(0, Math.min(300, Math.round(seconds / 5) * 5));
      setSession((prev) =>
        prev
          ? {
              ...prev,
              exercises: prev.exercises.map((ex) =>
                ex.id === exerciseId ? { ...ex, restSeconds: snapped } : ex,
              ),
            }
          : prev,
      );
      if (exerciseRestTimeoutRef.current !== null) {
        clearTimeout(exerciseRestTimeoutRef.current);
      }
      exerciseRestTimeoutRef.current = setTimeout(() => {
        exerciseRestTimeoutRef.current = null;
        void updateSessionExerciseConfig(userId, exerciseId, {
          restSeconds: snapped,
        })
          .then(reload)
          .catch(() => undefined);
      }, 180);
    },
    [reload, userId],
  );

  const handleScrubSideSwitchRest = useCallback(
    (exerciseId: string, seconds: number) => {
      if (!userId) return;
      const snapped = Math.max(0, Math.min(300, Math.round(seconds / 5) * 5));
      setSession((prev) =>
        prev
          ? {
              ...prev,
              exercises: prev.exercises.map((ex) =>
                ex.id === exerciseId
                  ? { ...ex, sideSwitchRestSeconds: snapped }
                  : ex,
              ),
            }
          : prev,
      );
      if (sideSwitchRestTimeoutRef.current !== null) {
        clearTimeout(sideSwitchRestTimeoutRef.current);
      }
      sideSwitchRestTimeoutRef.current = setTimeout(() => {
        sideSwitchRestTimeoutRef.current = null;
        void updateSessionExerciseConfig(userId, exerciseId, {
          sideSwitchRestSeconds: snapped,
        })
          .then(reload)
          .catch(() => undefined);
      }, 180);
    },
    [reload, userId],
  );

  const handleScrubSetRestOverride = useCallback(
    (sessionExerciseId: string, setNumber: number, seconds: number) => {
      if (!userId) return;
      const snapped = Math.max(0, Math.min(300, Math.round(seconds / 5) * 5));
      setRestTarget((prev) =>
        prev &&
        prev.sessionExerciseId === sessionExerciseId &&
        prev.setNumber === setNumber
          ? { ...prev, currentSeconds: snapped, hasOverride: true }
          : prev,
      );
      if (setRestTimeoutRef.current !== null) {
        clearTimeout(setRestTimeoutRef.current);
      }
      setRestTimeoutRef.current = setTimeout(() => {
        setRestTimeoutRef.current = null;
        void updateSetBlockTypeOrRest(userId, sessionExerciseId, setNumber, {
          restSecondsOverride: snapped,
        })
          .then(reload)
          .catch(() => undefined);
      }, 180);
    },
    [reload, userId],
  );

  const openExerciseId = resolveOpenExerciseId(
    currentExerciseId,
    accordionOverride,
  );

  const lastHandledFocusSeqRef = useRef<string | null>(null);
  useEffect(() => {
    if (!focusSeq || !focusExerciseId || !session) return;
    if (lastHandledFocusSeqRef.current === focusSeq) return;
    lastHandledFocusSeqRef.current = focusSeq;
    setAccordionOverride({
      anchor: currentExerciseId,
      openId: focusExerciseId,
    });
    const targetY = slotYRef.current[focusExerciseId];
    if (typeof targetY === 'number') {
      scrollRef.current?.scrollTo({
        y: Math.max(0, targetY - 12),
        animated: true,
      });
    }
  }, [currentExerciseId, focusExerciseId, focusSeq, session]);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    reloadRef.current = reload;
  }, [reload]);

  const getDragHeights = useCallback(
    (exercises: readonly ActiveExerciseDetail[], draggingExerciseId?: string | null) => {
      const measured = Object.values(collapsedHeightRef.current).filter(
        (h) => Number.isFinite(h) && h > 0,
      );
      const avgCollapsed =
        measured.length > 0
          ? measured.reduce((sum, h) => sum + h, 0) / measured.length
          : EXERCISE_COLLAPSED_FALLBACK_HEIGHT;
      return exercises.map((ex) => {
        if (ex.id === draggingExerciseId) {
          return collapsedHeightRef.current[ex.id] ?? avgCollapsed;
        }
        if (ex.id === openExerciseId) {
          return (
            slotHeightRef.current[ex.id] ??
            collapsedHeightRef.current[ex.id] ??
            avgCollapsed
          );
        }
        return collapsedHeightRef.current[ex.id] ?? avgCollapsed;
      });
    },
    [openExerciseId],
  );

  const stopAutoScroll = useCallback(() => {
    if (autoScrollTimerRef.current !== null) {
      clearInterval(autoScrollTimerRef.current);
      autoScrollTimerRef.current = null;
    }
    activeDragFromIndexRef.current = null;
    lastAbsoluteYRef.current = null;
    lastRawTranslationYRef.current = 0;
  }, []);

  useEffect(() => stopAutoScroll, [stopAutoScroll]);

  const syncDragPlaceholderFromMeasured = useCallback(() => {
    const currentSession = sessionRef.current;
    if (!currentSession) return;
    setDragVisual((prev) => {
      if (prev.fromIndex === null || prev.targetIndex === null) return prev;
      const heights = getDragHeights(
        currentSession.exercises,
        dragAccordionRef.current.draggingId,
      );
      const nextPlaceholderHeight =
        heights[prev.fromIndex] ?? EXERCISE_COLLAPSED_FALLBACK_HEIGHT;
      const nextPlaceholderTop = computePlaceholderTop(
        prev.fromIndex,
        prev.targetIndex,
        heights,
        spacing.md,
      );
      const nextShifts = computeItemShifts(
        prev.fromIndex,
        prev.targetIndex,
        heights,
        spacing.md,
      );
      placeholderTopSV.set(withSpring(nextPlaceholderTop, DRAG_SPRING_CONFIG));
      const sameHeight =
        Math.abs(prev.placeholderHeight - nextPlaceholderHeight) < 0.5;
      const sameShifts =
        prev.shifts.length === nextShifts.length &&
        prev.shifts.every((val, idx) => Math.abs(val - nextShifts[idx]!) < 0.5);
      if (sameHeight && sameShifts) return prev;
      return {
        ...prev,
        shifts: nextShifts,
        placeholderHeight: nextPlaceholderHeight,
      };
    });
  }, [getDragHeights, placeholderTopSV]);

  const handleMeasureSlot = useCallback(
    (
      exerciseId: string,
      _index: number,
      height: number,
      y: number,
      isCollapsed: boolean,
    ) => {
      if (height > 0) {
        const prevSlot = slotHeightRef.current[exerciseId];
        slotHeightRef.current[exerciseId] = height;
        if (isCollapsed) {
          collapsedHeightRef.current[exerciseId] = height;
        }
        if (
          dragAccordionRef.current.draggingId !== null &&
          (prevSlot === undefined || Math.abs(prevSlot - height) >= 0.5)
        ) {
          syncDragPlaceholderFromMeasured();
        }
      }
      slotYRef.current[exerciseId] = y;
    },
    [syncDragPlaceholderFromMeasured],
  );

  const updateDragTargetForTranslation = useCallback(
    (fromIndex: number, effectiveTranslationY: number) => {
      const currentSession = sessionRef.current;
      if (!currentSession) return;
      const heights = getDragHeights(
        currentSession.exercises,
        dragAccordionRef.current.draggingId,
      );
      const nextTarget = resolveInsertionIndex(
        fromIndex,
        effectiveTranslationY,
        heights,
        spacing.md,
      );
      if (nextTarget === lastDragTargetRef.current) {
        return;
      }
      lastDragTargetRef.current = nextTarget;
      void Haptics.selectionAsync().catch(() => undefined);
      const nextShifts = computeItemShifts(
        fromIndex,
        nextTarget,
        heights,
        spacing.md,
      );
      const nextPlaceholderTop = computePlaceholderTop(
        fromIndex,
        nextTarget,
        heights,
        spacing.md,
      );
      placeholderTopSV.set(withSpring(nextPlaceholderTop, DRAG_SPRING_CONFIG));
      setDragVisual({
        fromIndex,
        targetIndex: nextTarget,
        shifts: nextShifts,
        placeholderHeight: heights[fromIndex] ?? EXERCISE_COLLAPSED_FALLBACK_HEIGHT,
      });
    },
    [getDragHeights, placeholderTopSV],
  );

  const startAutoScrollLoop = useCallback(() => {
    if (autoScrollTimerRef.current !== null) return;
    autoScrollTimerRef.current = setInterval(() => {
      const fromIndex = activeDragFromIndexRef.current;
      const absY = lastAbsoluteYRef.current;
      const viewportH = scrollViewportHRef.current;
      if (fromIndex === null || absY === null || viewportH <= 0) return;

      const viewportTop = scrollViewTopOnScreenRef.current;
      const viewportBottom = viewportTop + viewportH;
      let step = 0;

      if (absY < viewportTop + DRAG_AUTOSCROLL_EDGE_PX) {
        const ratio = Math.min(
          1,
          Math.max(0, (viewportTop + DRAG_AUTOSCROLL_EDGE_PX - absY) / DRAG_AUTOSCROLL_EDGE_PX),
        );
        step = -Math.ceil(ratio * DRAG_AUTOSCROLL_MAX_SPEED);
      } else if (absY > viewportBottom - DRAG_AUTOSCROLL_EDGE_PX) {
        const ratio = Math.min(
          1,
          Math.max(0, (absY - (viewportBottom - DRAG_AUTOSCROLL_EDGE_PX)) / DRAG_AUTOSCROLL_EDGE_PX),
        );
        step = Math.ceil(ratio * DRAG_AUTOSCROLL_MAX_SPEED);
      }

      if (step === 0) return;
      const maxScrollY = Math.max(0, scrollContentHRef.current - viewportH);
      const nextY = Math.max(0, Math.min(maxScrollY, scrollOffsetYRef.current + step));
      if (Math.abs(nextY - scrollOffsetYRef.current) < 0.5) return;

      scrollOffsetYRef.current = nextY;
      scrollRef.current?.scrollTo({ y: nextY, animated: false });
      const delta = nextY - dragStartScrollYRef.current;
      scrollDeltaSV.set(delta);
      const effectiveY = lastRawTranslationYRef.current + delta;
      dragYSV.set(effectiveY);
      updateDragTargetForTranslation(fromIndex, effectiveY);
    }, 16);
  }, [dragYSV, scrollDeltaSV, updateDragTargetForTranslation]);

  const handleFreshDragStart = useCallback(
    (exerciseId: string, index: number, absoluteY: number) => {
      if (isSettlingRef.current) return;
      const currentSession = sessionRef.current;
      if (!currentSession) return;
      didHandleDragEndRef.current = false;
      instantResetSV.set(0);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
        () => undefined,
      );
      dragAccordionRef.current = beginDragCollapse(exerciseId, openExerciseId);
      setScrollLocked(true);
      lastDragTargetRef.current = index;
      activeDragFromIndexRef.current = index;
      dragStartScrollYRef.current = scrollOffsetYRef.current;
      lastRawTranslationYRef.current = 0;
      lastAbsoluteYRef.current = absoluteY;
      scrollDeltaSV.set(0);
      scrollRef.current?.measureInWindow?.((_x, y) => {
        scrollViewTopOnScreenRef.current = y;
      });
      startAutoScrollLoop();
      const heights = getDragHeights(currentSession.exercises, exerciseId);
      const top = computePlaceholderTop(index, index, heights, spacing.md);
      placeholderTopSV.set(top);
      setDragVisual({
        fromIndex: index,
        targetIndex: index,
        shifts: new Array<number>(currentSession.exercises.length).fill(0),
        placeholderHeight: heights[index] ?? EXERCISE_COLLAPSED_FALLBACK_HEIGHT,
      });
    },
    [
      getDragHeights,
      instantResetSV,
      openExerciseId,
      placeholderTopSV,
      scrollDeltaSV,
      startAutoScrollLoop,
    ],
  );

  const handleFreshDragMove = useCallback(
    (fromIndex: number, translationY: number, absoluteY: number) => {
      lastRawTranslationYRef.current = translationY;
      lastAbsoluteYRef.current = absoluteY;
      const effectiveTranslationY = translationY + scrollDeltaSV.get();
      updateDragTargetForTranslation(fromIndex, effectiveTranslationY);
    },
    [scrollDeltaSV, updateDragTargetForTranslation],
  );

  const commitDragResultAfterSettle = useCallback(
    (reordered: ActiveExerciseDetail[] | null, nextAnchorId: string | null) => {
      const currentSession = sessionRef.current;
      isSettlingRef.current = false;
      stopAutoScroll();
      lastDragTargetRef.current = null;
      setScrollLocked(false);

      const { nextExpandedId, nextState } = endDragRestore(
        dragAccordionRef.current,
      );
      dragAccordionRef.current = nextState;

      // Reset shared transforms synchronously on the exact frame the array reorders
      // so the settled card and shifted neighbors do not teleport or spring backwards.
      instantResetSV.set(1);
      scrollDeltaSV.set(0);
      dragYSV.set(0);
      setDisableLayoutAnim(true);

      if (reordered) {
        setSession((prev) => (prev ? { ...prev, exercises: reordered } : prev));
      }
      setDragVisual({
        fromIndex: null,
        targetIndex: null,
        shifts: [],
        placeholderHeight: EXERCISE_COLLAPSED_FALLBACK_HEIGHT,
      });
      // Always anchor override to post-reorder currentExerciseId so collapsed
      // exercises stay collapsed and previously open exercises stay open.
      setAccordionOverride({
        anchor: nextAnchorId,
        openId: nextExpandedId,
      });

      requestAnimationFrame(() => {
        instantResetSV.set(0);
        setDisableLayoutAnim(false);
      });

      if (reordered && currentSession && userId) {
        void reorderSessionExercises(
          userId,
          currentSession.id,
          reordered.map((item) => item.id),
        );
      }
    },
    [dragYSV, instantResetSV, scrollDeltaSV, stopAutoScroll, userId],
  );

  const finishFreshDragVisuals = useCallback(() => {
    // Do not clobber an active settle animation or a finished onEnd commit.
    if (didHandleDragEndRef.current || isSettlingRef.current) {
      return;
    }
    if (dragAccordionRef.current.draggingId === null) {
      return;
    }
    commitDragResultAfterSettle(null, currentExerciseId);
  }, [commitDragResultAfterSettle, currentExerciseId]);

  const handleFreshDragEnd = useCallback(
    (fromIndex: number, effectiveTranslationY: number) => {
      didHandleDragEndRef.current = true;
      stopAutoScroll();
      const currentSession = sessionRef.current;
      if (!currentSession || !userId) {
        commitDragResultAfterSettle(null, currentExerciseId);
        return;
      }
      const heights = getDragHeights(
        currentSession.exercises,
        dragAccordionRef.current.draggingId,
      );
      const toIndex = resolveInsertionIndex(
        fromIndex,
        effectiveTranslationY,
        heights,
        spacing.md,
      );

      if (toIndex !== fromIndex) {
        const reordered = reorderArray(
          currentSession.exercises,
          fromIndex,
          toIndex,
        );
        const nextCurrentId = resolveCurrentExerciseId(reordered);
        const bounds = computeSlotBounds(
          heights,
          spacing.md,
          EXERCISE_COLLAPSED_FALLBACK_HEIGHT,
        );
        const fromTop = bounds[fromIndex]?.top ?? 0;
        const targetTop = computePlaceholderTop(
          fromIndex,
          toIndex,
          heights,
          spacing.md,
        );
        const settleY = targetTop - fromTop;
        isSettlingRef.current = true;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
          () => undefined,
        );
        dragYSV.set(
          withTiming(
            settleY,
            { duration: 150, easing: Easing.out(Easing.cubic) },
            (finished) => {
              'worklet';
              if (finished) {
                runOnJS(commitDragResultAfterSettle)(reordered, nextCurrentId);
              }
            },
          ),
        );
      } else {
        isSettlingRef.current = true;
        dragYSV.set(
          withTiming(
            0,
            { duration: 140, easing: Easing.out(Easing.cubic) },
            (finished) => {
              'worklet';
              if (finished) {
                runOnJS(commitDragResultAfterSettle)(null, currentExerciseId);
              }
            },
          ),
        );
      }
    },
    [
      commitDragResultAfterSettle,
      currentExerciseId,
      dragYSV,
      getDragHeights,
      stopAutoScroll,
      userId,
    ],
  );

  const toggleExerciseCollapsed = useCallback(
    (exerciseId: string) => {
      setAccordionOverride({
        anchor: currentExerciseId,
        openId: openExerciseId === exerciseId ? null : exerciseId,
      });
    },
    [currentExerciseId, openExerciseId],
  );

  const openNoteEditor = useCallback((ex: ActiveExerciseDetail) => {
    setNoteTarget({
      exerciseName: ex.exerciseNameSnapshot,
      exerciseSource: ex.exerciseSource,
      catalogExerciseId: ex.catalogExerciseId,
      customExerciseId: ex.customExerciseId,
      hasExistingNote: ex.exerciseNote !== null,
    });
    setNoteDraftText(ex.exerciseNote?.note.text ?? '');
    setNoteDraftScope(ex.exerciseNote?.note.scope ?? 'persistent');
    noteSheetRef.current?.present();
  }, []);

  const dismissOptionsThen = useCallback((action: () => void) => {
    pendingOptionsActionRef.current = action;
    optionsSheetRef.current?.dismiss();
  }, []);

  const handleOptionsDismiss = useCallback(() => {
    const action = pendingOptionsActionRef.current;
    pendingOptionsActionRef.current = null;
    if (!action) return;
    if (optionsActionTimerRef.current !== null) {
      clearTimeout(optionsActionTimerRef.current);
    }
    // Wait briefly after Modal unmount so iOS UIKit completes dismissal
    // before presenting a follow-up Modal-backed BottomSheetShell.
    optionsActionTimerRef.current = setTimeout(() => {
      optionsActionTimerRef.current = null;
      action();
    }, 60);
  }, []);

  const handleSaveNote = useCallback(async () => {
    if (!userId || !session || !noteTarget) return;
    saveExerciseNote(
      userId,
      session.id,
      noteTarget,
      noteDraftText,
      noteDraftScope,
    );
    noteSheetRef.current?.dismiss();
    await reload();
  }, [noteDraftScope, noteDraftText, noteTarget, reload, session, userId]);

  const handleDeleteNote = useCallback(async () => {
    if (!userId || !noteTarget) return;
    clearExerciseNote(userId, noteTarget);
    noteSheetRef.current?.dismiss();
    await reload();
  }, [noteTarget, reload, userId]);

  const handleTimerComplete = useCallback(async () => {
    if (!userId || !session) return;
    await cancelRestTimerNotification();
    playForegroundRestCompleteCue();
    await updateSessionTimerState(userId, session.id, {
      timerEndsAtMs: null,
      timerTotalSeconds: null,
      timerActiveSetId: null,
      timerKind: null,
    });
    await reload();
  }, [reload, session, userId]);

  const handleToggleBilateral = async (
    ex: ActiveExerciseDetail,
    s: ActiveSetRecord,
    nextCompleted: boolean,
  ) => {
    if (!userId) return;
    if (isPendingStart) {
      Alert.alert(
        'Training noch nicht gestartet',
        'Tippe zuerst auf Start, um das Training zu beginnen.',
        [
          { text: 'Abbrechen', style: 'cancel' },
          {
            text: 'Jetzt starten',
            onPress: () => void handleBeginWorkout(),
          },
        ],
      );
      return;
    }
    await toggleSetCompletion(userId, s.id, nextCompleted);
    if (nextCompleted) {
      const restSec = resolveRestSeconds({
        setRestOverrideSec: s.restSecondsOverride,
        exerciseRestSec: ex.restSeconds,
        setType: s.setType,
        globalDefaults: globalRest,
      });
      await startTimer(restSec, 'rest', s.id, ex.exerciseNameSnapshot);
    } else {
      await reload();
    }
  };

  const handleToggleSplitSide = async (
    ex: ActiveExerciseDetail,
    left: ActiveSetRecord,
    right: ActiveSetRecord,
    side: SplitSide,
    setId: string,
    nextCompleted: boolean,
  ) => {
    if (!userId) return;
    if (isPendingStart) {
      Alert.alert(
        'Training noch nicht gestartet',
        'Tippe zuerst auf Start, um das Training zu beginnen.',
        [
          { text: 'Abbrechen', style: 'cancel' },
          {
            text: 'Jetzt starten',
            onPress: () => void handleBeginWorkout(),
          },
        ],
      );
      return;
    }
    await toggleSetCompletion(userId, setId, nextCompleted);
    const event = getSplitCompletionEvent(
      left.isCompleted,
      right.isCompleted,
      side,
      nextCompleted,
      ex.sideSwitchRestSeconds,
    );
    if (event === 'full_set_rest') {
      const restSec = resolveRestSeconds({
        setRestOverrideSec: left.restSecondsOverride ?? right.restSecondsOverride,
        exerciseRestSec: ex.restSeconds,
        setType: left.setType,
        globalDefaults: globalRest,
      });
      await startTimer(restSec, 'rest', setId, ex.exerciseNameSnapshot);
    } else if (event === 'side_switch_rest') {
      await startTimer(
        ex.sideSwitchRestSeconds,
        'side_switch',
        setId,
        ex.exerciseNameSnapshot,
      );
    } else {
      await reload();
    }
  };

  const handleCopyAllPriors = async (ex: ActiveExerciseDetail) => {
    if (!userId) return;
    for (const s of ex.sets) {
      if (!s.isCompleted && s.prior) {
        await copyPriorToSet(userId, s.id, s.prior, ex.couplingMode);
      }
    }
    await reload();
  };

  const handleApplyKeyboardStepper = async (delta: number) => {
    if (!userId || !session || !focusedField) return;
    const ex = session.exercises.find((e) => e.id === focusedField.exerciseId);
    const set = ex?.sets.find((s) => s.id === focusedField.setId);
    if (!ex || !set) return;
    const current = focusedField.field === 'weightKg' ? set.weightKg : set.reps;
    const nextVal = applyStepperDelta(current, delta, focusedField.field);
    await updateSetFieldValue(
      userId,
      set.id,
      focusedField.field,
      nextVal,
      ex.couplingMode,
    );
    await reload();
  };

  const handleApplyKeyboardPrior = async () => {
    if (!userId || !session || !focusedField || !focusedField.prior) return;
    const ex = session.exercises.find((e) => e.id === focusedField.exerciseId);
    if (!ex) return;
    await copyPriorToSet(
      userId,
      focusedField.setId,
      focusedField.prior,
      ex.couplingMode,
    );
    await reload();
  };

  const handleAddExercise = () => {
    if (!userId || !session) return;
    registerExercisePickerCallback(async (picked) => {
      await addExerciseToSession(userId, session.id, picked, 3);
      await reload();
    });
    router.push('/exercises/picker?mode=select');
  };

  const handleSwapExercise = (exId: string) => {
    if (!userId) return;
    optionsSheetRef.current?.dismiss();
    registerExercisePickerCallback(async (picked) => {
      await swapSessionExercise(userId, exId, picked);
      await reload();
    });
    router.push('/exercises/picker?mode=select');
  };

  const handleMoveExercise = async (index: number, delta: -1 | 1) => {
    if (!userId || !session) return;
    const target = index + delta;
    if (target < 0 || target >= session.exercises.length) return;
    const ids = session.exercises.map((e) => e.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(target, 0, moved);
    await reorderSessionExercises(userId, session.id, ids);
    await reload();
  };

  const handleFinishPress = async () => {
    if (!userId || !session || busy) return;
    await promptFinishActiveWorkout({
      userId,
      session,
      onBusyChange: setBusy,
      onFinished: (sessionId, showSummary) => {
        if (showSummary) {
          router.replace(`/workout/summary/${sessionId}`);
        } else {
          router.replace('/(tabs)');
        }
      },
    });
  };

  const handleDiscard = () => {
    if (!userId || !session) return;
    Alert.alert(
      'Training verwerfen?',
      'Alle Eingaben dieser aktiven Session werden verworfen.',
      [
        { text: 'Weiter trainieren', style: 'cancel' },
        {
          text: 'Verwerfen',
          style: 'destructive',
          onPress: () => {
            void cancelRestTimerNotification()
              .then(() => discardSession(userId, session.id))
              .then(() => router.replace('/(tabs)/workout'));
          },
        },
      ],
    );
  };

  const placeholderAnimatedStyle = useAnimatedStyle(
    () => ({
      transform: [{ translateY: placeholderTopSV.get() }],
    }),
    [],
  );

  if (!session) {
    return (
      <View style={[styles.centered, { backgroundColor: tokens.canvas }]}>
        <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
          Kein aktives Training gefunden.
        </Text>
        <ActionButton
          variant="primary"
          label="Zur Trainingsübersicht"
          onPress={() => router.replace('/(tabs)/workout')}
        />
      </View>
    );
  }

  const sheetEx =
    sheetExerciseId !== null
      ? session.exercises.find((e) => e.id === sheetExerciseId) ?? null
      : null;

  const isDragMode = dragVisual.fromIndex !== null;

  const idleProgress = Math.max(
    0,
    Math.min(1, idleState?.remainingFraction ?? 0),
  );

  return (
    <View style={[styles.screen, { backgroundColor: tokens.canvas }]}>
      {/* Sticky top session header */}
      <View
        style={[
          styles.sessionHeader,
          {
            backgroundColor: tokens.card,
            borderBottomColor: tokens.hairline,
          },
        ]}
      >
        <View style={styles.sessionMeta}>
          <Text
            style={[styles.sessionTitle, { color: tokens.inkBlack }]}
            numberOfLines={1}
          >
            {session.title}
          </Text>
          <Text style={[styles.durationText, { color: tokens.inkMuted }]}>
            {isPendingStart
              ? 'Bereit · noch nicht gestartet'
              : `${formatRestDuration(elapsedSec)} · ${session.logicalDate}`}
          </Text>
        </View>
        <View style={styles.headerActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              liveShared
                ? 'Live-Teilen für dieses Training beenden'
                : 'Dieses Training live mit Freunden teilen'
            }
            accessibilityState={{ selected: liveShared }}
            disabled={liveShareBusy || isPendingStart}
            onPress={() => void handleToggleLiveShare()}
            style={({ pressed }) => [
              styles.liveChip,
              {
                backgroundColor: liveShared
                  ? tokens.accent.accentSubtleBg
                  : tokens.inset,
                borderColor: liveShared
                  ? tokens.accent.accentBorder
                  : tokens.hairlineStrong,
                opacity: pressed || liveShareBusy || isPendingStart ? 0.55 : 1,
              },
            ]}
          >
            <Radio
              size={14}
              strokeWidth={1.75}
              color={liveShared ? tokens.accent.accentText : tokens.inkSecondary}
            />
            <Text
              style={[
                styles.liveChipText,
                {
                  color: liveShared ? tokens.accent.accentText : tokens.ink,
                },
              ]}
            >
              {liveShared ? 'Live' : 'Privat'}
            </Text>
          </Pressable>

          {isPendingStart ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Training starten"
              disabled={busy}
              onPress={() => void handleBeginWorkout()}
              style={({ pressed }) => [
                styles.finishBtn,
                {
                  backgroundColor: tokens.accent.accentFill,
                  borderColor: tokens.accent.accentBorder,
                  opacity: pressed || busy ? 0.8 : 1,
                },
              ]}
            >
              <Play size={16} strokeWidth={2.25} color={tokens.accent.onAccentText} />
              <Text
                style={[styles.finishText, { color: tokens.accent.onAccentText }]}
              >
                Start
              </Text>
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Training beenden"
              disabled={busy}
              onPress={() => void handleFinishPress()}
              style={({ pressed }) => [
                styles.finishBtn,
                {
                  backgroundColor: tokens.accent.accentFill,
                  borderColor: tokens.accent.accentBorder,
                  opacity: pressed || busy ? 0.8 : 1,
                },
              ]}
            >
              <Check size={16} strokeWidth={2.25} color={tokens.accent.onAccentText} />
              <Text
                style={[styles.finishText, { color: tokens.accent.onAccentText }]}
              >
                Beenden
              </Text>
            </Pressable>
          )}
        </View>
      </View>

      {showIdleWarning ? (
        <View
          accessibilityLabel="Auto-Ende Countdown-Balken"
          style={[
            styles.idleBarTrack,
            { backgroundColor: tokens.semantic.error.subtleBg },
          ]}
        >
          <View
            style={[
              styles.idleBarFill,
              {
                width: `${idleProgress * 100}%`,
                backgroundColor: tokens.semantic.error.fg,
              },
            ]}
          />
        </View>
      ) : null}

      {isPendingStart ? (
        <View
          style={[
            styles.pinnedTimerWrap,
            {
              backgroundColor: tokens.accent.accentSubtleBg,
              borderBottomColor: tokens.accent.accentBorder,
            },
          ]}
        >
          <ActionButton
            variant="primary"
            icon={Play}
            label="Training starten"
            loading={busy}
            onPress={() => void handleBeginWorkout()}
          />
          <Text style={[styles.caption, { color: tokens.ink, textAlign: 'center' }]}>
            Die Trainingszeit und Live-Anzeige starten erst nach Druck auf „Start“.
          </Text>
        </View>
      ) : session.timerEndsAtMs && session.timerEndsAtMs > clockMs ? (
        <Animated.View
          entering={FadeInUp.springify().damping(15).stiffness(240).mass(0.75)}
          exiting={FadeOutUp.duration(160)}
          style={[
            styles.pinnedTimerWrap,
            {
              backgroundColor: tokens.canvas,
              borderBottomColor: tokens.hairline,
            },
          ]}
        >
          <StickyRestTimer
            endsAtMs={session.timerEndsAtMs}
            totalSeconds={session.timerTotalSeconds ?? 120}
            kind={session.timerKind ?? 'rest'}
            onAdjust={(d) => void handleAdjustTimer(d)}
            onSkip={() => void handleSkipTimer()}
            onComplete={() => void handleTimerComplete()}
          />
        </Animated.View>
      ) : null}

      {activeCheer ? (
        <Animated.View
          entering={FadeInDown.duration(220)}
          exiting={FadeOutUp.duration(180)}
          style={[
            styles.cheerBanner,
            {
              backgroundColor: tokens.accent.accentSubtleBg,
              borderBottomColor: tokens.accent.accentBorder,
            },
          ]}
        >
          {activeCheer.iconKey === 'zap' ? (
            <Zap size={18} strokeWidth={2} color={tokens.accent.accentText} />
          ) : activeCheer.iconKey === 'trophy' ? (
            <Trophy size={18} strokeWidth={2} color={tokens.accent.accentText} />
          ) : (
            <Flame size={18} strokeWidth={2} color={tokens.accent.accentText} />
          )}
          <View style={styles.sessionMeta}>
            <Text
              style={[styles.cheerTitle, { color: tokens.accent.accentText }]}
              numberOfLines={1}
            >
              {activeCheer.senderDisplayName}
              {activeCheer.senderHandle ? ` (@${activeCheer.senderHandle})` : ''}{' '}
              feuert dich an
            </Text>
            <Text style={[styles.bodySm, { color: tokens.ink }]} numberOfLines={2}>
              {activeCheer.message}
            </Text>
          </View>
        </Animated.View>
      ) : null}

      <ScrollView
        ref={scrollRef}
        scrollEnabled={!scrollLocked && !isDragMode}
        scrollEventThrottle={16}
        onScroll={(e) => {
          scrollOffsetYRef.current = e.nativeEvent.contentOffset.y;
        }}
        onLayout={(e) => {
          scrollViewportHRef.current = e.nativeEvent.layout.height;
        }}
        onContentSizeChange={(_w, h) => {
          scrollContentHRef.current = h;
        }}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, spacing.md) + 120 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.exerciseListContainer}>
        {isDragMode ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.dragPlaceholder,
              {
                height: dragVisual.placeholderHeight,
                borderColor: tokens.accent.accentBorder,
              },
              placeholderAnimatedStyle,
            ]}
          />
        ) : null}
        {session.exercises.map((ex, exIdx) => {
          const isDragging = dragVisual.fromIndex === exIdx;
          // Only collapse the dragged card itself; dragging a closed card keeps the open one open.
          const isCollapsed = isDragging || ex.id !== openExerciseId;
          const collapsedSummary = formatCollapsedExerciseSummary({
            sets: ex.sets,
            sideMode: ex.sideMode,
            loadMode: ex.loadMode,
          });
          const hasOpenPriors = ex.sets.some(
            (s) => !s.isCompleted && s.prior !== null,
          );

          // Group sets by `setNumber` so unilateral L|R render as 1 visual block.
          const blockNumbers = Array.from(
            new Set(ex.sets.map((s) => s.setNumber)),
          ).sort((a, b) => a - b);

          const noteScopeLabel = ex.exerciseNote
            ? ex.exerciseNote.note.scope === 'persistent'
              ? 'Dauerhafte Notiz'
              : ex.exerciseNote.queuedForNextWorkout
                ? 'Für nächstes Training'
                : 'Nur dieses Training'
            : null;

          return (
            <DraggableExerciseSlot
              key={ex.id}
              exerciseId={ex.id}
              index={exIdx}
              isDragged={isDragging}
              isCollapsed={isCollapsed}
              shiftY={dragVisual.shifts[exIdx] ?? 0}
              dragYSV={dragYSV}
              instantResetSV={instantResetSV}
              disableLayoutAnim={disableLayoutAnim}
              onMeasure={handleMeasureSlot}
            >
            <HairlineCard padding="compact">
              <View style={styles.exCard}>
                {/* Exercise header */}
                <View style={styles.exHeader}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Details und Muskelkarte für ${ex.exerciseNameSnapshot} anzeigen`}
                    onPress={() => void openExerciseDetail(ex)}
                    style={({ pressed }) => [
                      styles.exThumbBtn,
                      { opacity: pressed ? 0.78 : 1 },
                    ]}
                  >
                    <ExerciseThumbnail
                      catalogExerciseId={
                        ex.exerciseSource === 'catalog'
                          ? ex.catalogExerciseId
                          : null
                      }
                      fallbackGifUrl={ex.gifUrl}
                      size={46}
                    />
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      isCollapsed
                        ? `${ex.exerciseNameSnapshot} aufklappen`
                        : `${ex.exerciseNameSnapshot} einklappen`
                    }
                    accessibilityState={{ expanded: !isCollapsed }}
                    onPress={() => toggleExerciseCollapsed(ex.id)}
                    style={({ pressed }) => [
                      styles.exTitleCol,
                      { opacity: pressed ? 0.78 : 1 },
                    ]}
                  >
                    <Text style={[styles.exTitle, { color: tokens.inkBlack }]}>
                      {ex.exerciseNameSnapshot}
                    </Text>
                    {isCollapsed ? (
                      <>
                        <Text
                          style={[styles.collapsedSummary, { color: tokens.inkSecondary }]}
                          numberOfLines={2}
                        >
                          {collapsedSummary}
                        </Text>
                        {ex.exerciseNote ? (
                          <View style={styles.collapsedNoteRow}>
                            <StickyNote
                              size={12}
                              strokeWidth={1.75}
                              color={tokens.accent.accentText}
                            />
                            <Text
                              style={[styles.caption, { color: tokens.inkMuted, flex: 1 }]}
                              numberOfLines={1}
                            >
                              {ex.exerciseNote.note.text}
                            </Text>
                          </View>
                        ) : null}
                      </>
                    ) : (
                      <>
                        {ex.volumeKg !== null ? (
                          <Text style={[styles.monoMeta, { color: tokens.inkMuted }]}>
                            {String(ex.volumeKg).replace('.', ',')} kg Volumen
                          </Text>
                        ) : null}
                        {ex.primaryMuscles.length > 0 ? (
                          <View style={styles.muscleRow}>
                            {ex.primaryMuscles.slice(0, 3).map((m) => (
                              <MuscleChip key={m} label={MUSCLE_LABELS_DE[m]} />
                            ))}
                          </View>
                        ) : null}
                      </>
                    )}
                  </Pressable>

                  <View style={styles.exHeaderRight}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={
                        isCollapsed
                          ? `${ex.exerciseNameSnapshot} aufklappen`
                          : `${ex.exerciseNameSnapshot} einklappen`
                      }
                      onPress={() => toggleExerciseCollapsed(ex.id)}
                      style={({ pressed }) => [
                        styles.iconBtn,
                        { opacity: pressed ? 0.7 : 1 },
                      ]}
                    >
                      {isCollapsed ? (
                        <ChevronDown
                          size={20}
                          strokeWidth={1.75}
                          color={tokens.inkSecondary}
                        />
                      ) : (
                        <ChevronUp
                          size={20}
                          strokeWidth={1.75}
                          color={tokens.inkSecondary}
                        />
                      )}
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Optionen für ${ex.exerciseNameSnapshot}`}
                      onPress={() => {
                        setSheetExerciseId(ex.id);
                        optionsSheetRef.current?.present();
                      }}
                      style={({ pressed }) => [
                        styles.iconBtn,
                        { opacity: pressed ? 0.7 : 1 },
                      ]}
                    >
                      <MoreHorizontal
                        size={20}
                        strokeWidth={1.75}
                        color={tokens.inkSecondary}
                      />
                    </Pressable>

                    {session.exercises.length > 1 ? (
                      <FreshExerciseDragGrip
                        index={exIdx}
                        exerciseId={ex.id}
                        exerciseName={ex.exerciseNameSnapshot}
                        isDragged={isDragging}
                        activeColor={tokens.accent.accentText}
                        idleColor={tokens.inkMuted}
                        dragYSV={dragYSV}
                        scrollDeltaSV={scrollDeltaSV}
                        onLockScroll={setScrollLocked}
                        onDragStart={handleFreshDragStart}
                        onDragMove={handleFreshDragMove}
                        onDragEnd={handleFreshDragEnd}
                        onDragFinalize={finishFreshDragVisuals}
                      />
                    ) : null}
                  </View>
                </View>

                {!isCollapsed ? (
                  <Animated.View
                    entering={FadeIn.duration(160)}
                    exiting={FadeOut.duration(120)}
                  >
                    {/* Active Exercise Note Banner */}
                    {ex.exerciseNote ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Notiz für ${ex.exerciseNameSnapshot} bearbeiten`}
                        onPress={() => openNoteEditor(ex)}
                        style={({ pressed }) => [
                          styles.noteBanner,
                          {
                            backgroundColor: tokens.accent.accentSubtleBg,
                            borderColor: tokens.accent.accentBorder,
                            opacity: pressed ? 0.85 : 1,
                          },
                        ]}
                      >
                        <View style={styles.noteBannerHeader}>
                          <StickyNote
                            size={14}
                            strokeWidth={2}
                            color={tokens.accent.accentText}
                          />
                          <Text
                            style={[
                              styles.noteScopeTag,
                              { color: tokens.accent.accentText },
                            ]}
                          >
                            {noteScopeLabel}
                          </Text>
                        </View>
                        <Text style={[styles.bodySm, { color: tokens.ink }]}>
                          {ex.exerciseNote.note.text}
                        </Text>
                      </Pressable>
                    ) : null}

                    {/* Exercise-level unilateral coupling control directly under the name */}
                    {ex.sideMode === 'unilateral_split' ? (
                      <View style={styles.couplingHeaderRow}>
                        <Text style={[styles.caption, { color: tokens.inkMuted }]}>
                          Kopplung
                        </Text>
                        <CouplerButton
                          mode={ex.couplingMode}
                          onPress={() =>
                            void updateSessionExerciseConfig(userId!, ex.id, {
                              couplingMode: nextCouplingMode(ex.couplingMode),
                            }).then(reload)
                          }
                        />
                      </View>
                    ) : null}

                    {/* Bilateral ↔ Links & Rechts toggle + bulk copy priors */}
                    <SegmentedSwitch
                      options={SIDE_OPTIONS}
                      value={ex.sideMode}
                      onChange={(mode) =>
                        void updateSessionExerciseConfig(userId!, ex.id, {
                          sideMode: mode,
                        }).then(reload)
                      }
                    />

                    {hasOpenPriors ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => void handleCopyAllPriors(ex)}
                        style={({ pressed }) => [
                          styles.copyAllBtn,
                          {
                            backgroundColor: tokens.inset,
                            borderColor: tokens.hairlineStrong,
                            opacity: pressed ? 0.8 : 1,
                          },
                        ]}
                      >
                        <CopyCheck
                          size={15}
                          strokeWidth={1.75}
                          color={tokens.accent.accentText}
                        />
                        <Text
                          style={[
                            styles.copyAllText,
                            { color: tokens.accent.accentText },
                          ]}
                        >
                          Alle Vorwerte übernehmen
                        </Text>
                      </Pressable>
                    ) : null}

                    {/* Set table with strict column headers */}
                    <View>
                      {ex.sideMode === 'unilateral_split' ? (
                        <SplitSetTableHeader
                          loadMode={ex.loadMode}
                          hideSetNumber
                        />
                      ) : (
                        <BilateralSetTableHeader
                          loadMode={ex.loadMode}
                          hideSetNumber
                        />
                      )}

                      {blockNumbers.map((setNumber) => {
                        const blockSets = ex.sets.filter(
                          (s) => s.setNumber === setNumber,
                        );
                        if (ex.sideMode === 'unilateral_split') {
                          const left = blockSets.find((s) => s.side === 'left');
                          const right = blockSets.find((s) => s.side === 'right');
                          if (!left || !right) return null;
                          const restSec = resolveRestSeconds({
                            setRestOverrideSec:
                              left.restSecondsOverride ?? right.restSecondsOverride,
                            exerciseRestSec: ex.restSeconds,
                            setType: left.setType,
                            globalDefaults: globalRest,
                          });
                          return (
                            <SplitSetRow
                              key={`${ex.id}-${setNumber}`}
                              setNumber={setNumber}
                              setType={left.setType}
                              loadMode={ex.loadMode}
                              resolvedRestSeconds={restSec}
                              hideSetNumber
                              left={left}
                              right={right}
                              onCycleSetType={() =>
                                void updateSetBlockTypeOrRest(
                                  userId!,
                                  ex.id,
                                  setNumber,
                                  { setType: SET_TYPE_CYCLE[left.setType] },
                                ).then(reload)
                              }
                              onPressRestChip={() => {
                                setRestTarget({
                                  sessionExerciseId: ex.id,
                                  setNumber,
                                  currentSeconds: restSec,
                                  hasOverride:
                                    left.restSecondsOverride !== null ||
                                    right.restSecondsOverride !== null,
                                });
                                restSheetRef.current?.present();
                              }}
                              onCopyPrior={(_, prior) => {
                                const targetId =
                                  _ === 'left' ? left.id : right.id;
                                void copyPriorToSet(
                                  userId!,
                                  targetId,
                                  prior,
                                  ex.couplingMode,
                                ).then(reload);
                              }}
                              onChangeField={(setId, field, value) =>
                                void updateSetFieldValue(
                                  userId!,
                                  setId,
                                  field,
                                  value,
                                  ex.couplingMode,
                                ).then(reload)
                              }
                              onToggleSide={(side, setId, nextDone) =>
                                void handleToggleSplitSide(
                                  ex,
                                  left,
                                  right,
                                  side,
                                  setId,
                                  nextDone,
                                )
                              }
                              onFocusField={(ctx) =>
                                setFocusedField({ exerciseId: ex.id, ...ctx })
                              }
                            />
                          );
                        }

                        const single = blockSets[0];
                        if (!single) return null;
                        const restSec = resolveRestSeconds({
                          setRestOverrideSec: single.restSecondsOverride,
                          exerciseRestSec: ex.restSeconds,
                          setType: single.setType,
                          globalDefaults: globalRest,
                        });
                        return (
                          <BilateralSetRow
                            key={single.id}
                            setId={single.id}
                            setNumber={setNumber}
                            setType={single.setType}
                            loadMode={ex.loadMode}
                            weightKg={single.weightKg}
                            reps={single.reps}
                            isCompleted={single.isCompleted}
                            prior={single.prior}
                            resolvedRestSeconds={restSec}
                            hideSetNumber
                            onCycleSetType={() =>
                              void updateSetBlockTypeOrRest(
                                userId!,
                                ex.id,
                                setNumber,
                                { setType: SET_TYPE_CYCLE[single.setType] },
                              ).then(reload)
                            }
                            onPressRestChip={() => {
                              setRestTarget({
                                sessionExerciseId: ex.id,
                                setNumber,
                                currentSeconds: restSec,
                                hasOverride: single.restSecondsOverride !== null,
                              });
                              restSheetRef.current?.present();
                            }}
                            onCopyPrior={(prior) =>
                              void copyPriorToSet(
                                userId!,
                                single.id,
                                prior,
                                ex.couplingMode,
                              ).then(reload)
                            }
                            onChangeField={(field, value) =>
                              void updateSetFieldValue(
                                userId!,
                                single.id,
                                field,
                                value,
                                ex.couplingMode,
                              ).then(reload)
                            }
                            onToggleComplete={(nextDone) =>
                              void handleToggleBilateral(ex, single, nextDone)
                            }
                            onFocusField={(ctx) =>
                              setFocusedField({ exerciseId: ex.id, ...ctx })
                            }
                          />
                        );
                      })}
                    </View>

                    {/* Add / Remove set block controls */}
                    <View style={styles.setFooterRow}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() =>
                          void addSetToSessionExercise(
                            userId!,
                            ex.id,
                            ex.sideMode,
                          ).then(reload)
                        }
                        style={({ pressed }) => [
                          styles.addSetBtn,
                          {
                            backgroundColor: tokens.inset,
                            borderColor: tokens.hairlineStrong,
                            opacity: pressed ? 0.8 : 1,
                          },
                        ]}
                      >
                        <Plus size={15} strokeWidth={2} color={tokens.ink} />
                        <Text style={[styles.addSetText, { color: tokens.ink }]}>
                          Satz hinzufügen
                        </Text>
                      </Pressable>
                      {blockNumbers.length > 1 ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Letzten Satz entfernen"
                          onPress={() =>
                            void removeSetBlockFromSessionExercise(
                              userId!,
                              ex.id,
                              blockNumbers[blockNumbers.length - 1],
                            ).then(reload)
                          }
                          style={[
                            styles.removeLastBtn,
                            {
                              backgroundColor: tokens.card,
                              borderColor: tokens.hairlineStrong,
                            },
                          ]}
                        >
                          <Minus size={16} color={tokens.inkSecondary} />
                        </Pressable>
                      ) : null}
                    </View>

                    {/* Compact move arrows */}
                    <View style={styles.reorderStrip}>
                      <Pressable
                        accessibilityRole="button"
                        disabled={exIdx === 0}
                        onPress={() => void handleMoveExercise(exIdx, -1)}
                        style={[
                          styles.tinyAction,
                          { opacity: exIdx === 0 ? 0.35 : 1 },
                        ]}
                      >
                        <ArrowUp size={14} color={tokens.inkMuted} />
                        <Text style={[styles.caption, { color: tokens.inkMuted }]}>
                          Hoch
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        disabled={exIdx === session.exercises.length - 1}
                        onPress={() => void handleMoveExercise(exIdx, 1)}
                        style={[
                          styles.tinyAction,
                          {
                            opacity:
                              exIdx === session.exercises.length - 1 ? 0.35 : 1,
                          },
                        ]}
                      >
                        <ArrowDown size={14} color={tokens.inkMuted} />
                        <Text style={[styles.caption, { color: tokens.inkMuted }]}>
                          Runter
                        </Text>
                      </Pressable>
                    </View>
                  </Animated.View>
                ) : null}
              </View>
            </HairlineCard>
            </DraggableExerciseSlot>
          );
        })}
        </View>
      </ScrollView>

      {/* Keyboard-attached >= 44pt Stepper & Vorwert Accessory Bar (DESIGN.md §6.1) */}
      {keyboardVisible && focusedField ? (
        <KeyboardStickyView offset={{ closed: 0, opened: 0 }}>
          <View
            style={[
              styles.stepperBar,
              {
                backgroundColor: tokens.card,
                borderTopColor: tokens.hairlineStrong,
              },
            ]}
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="always"
              contentContainerStyle={styles.stepperBarContent}
            >
              {(focusedField.field === 'weightKg'
                ? WEIGHT_DELTAS
                : REPS_DELTAS
              ).map((delta) => (
                <Pressable
                  key={delta}
                  accessibilityRole="button"
                  onPress={() => void handleApplyKeyboardStepper(delta)}
                  style={({ pressed }) => [
                    styles.stepperChip,
                    {
                      backgroundColor: tokens.inset,
                      borderColor: tokens.hairlineStrong,
                      opacity: pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.stepperChipText, { color: tokens.ink }]}>
                    {delta > 0 ? `+${String(delta).replace('.', ',')}` : String(delta).replace('.', ',')}
                    {focusedField.field === 'weightKg' ? ' kg' : ' Wdh.'}
                  </Text>
                </Pressable>
              ))}
              {focusedField.prior ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleApplyKeyboardPrior()}
                  style={({ pressed }) => [
                    styles.stepperChip,
                    {
                      backgroundColor: tokens.accent.accentSubtleBg,
                      borderColor: tokens.accent.accentBorder,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.stepperChipText,
                      { color: tokens.accent.accentText },
                    ]}
                  >
                    Vorwert
                  </Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                onPress={() => Keyboard.dismiss()}
                style={[
                  styles.stepperChip,
                  {
                    backgroundColor: tokens.primaryBtn,
                    borderColor: tokens.primaryBtn,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.stepperChipText,
                    { color: tokens.onPrimaryBtn },
                  ]}
                >
                  Fertig
                </Text>
              </Pressable>
            </ScrollView>
          </View>
        </KeyboardStickyView>
      ) : null}

      {/* Exercise Options Bottom Sheet */}
      <BottomSheetShell
        ref={optionsSheetRef}
        title={sheetEx?.exerciseNameSnapshot ?? 'Übungsoptionen'}
        onDismiss={handleOptionsDismiss}
      >
        {sheetEx ? (
          <View style={styles.sheetBody}>
            <Pressable
              accessibilityRole="button"
              onPress={() => dismissOptionsThen(() => openNoteEditor(sheetEx))}
              style={({ pressed }) => [
                styles.sheetActionRow,
                {
                  borderColor: sheetEx.exerciseNote
                    ? tokens.accent.accentBorder
                    : tokens.hairlineStrong,
                  backgroundColor: sheetEx.exerciseNote
                    ? tokens.accent.accentSubtleBg
                    : tokens.inset,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <StickyNote
                size={16}
                strokeWidth={1.75}
                color={
                  sheetEx.exerciseNote
                    ? tokens.accent.accentText
                    : tokens.ink
                }
              />
              <Text
                style={[
                  styles.sheetActionText,
                  {
                    color: sheetEx.exerciseNote
                      ? tokens.accent.accentText
                      : tokens.ink,
                  },
                ]}
              >
                {sheetEx.exerciseNote ? 'Notiz bearbeiten' : 'Notiz'}
              </Text>
            </Pressable>

            <View style={styles.sheetGroup}>
              <LoadModeSelector
                label={`Lastmodus · ${LOAD_MODE_LABELS[sheetEx.loadMode].label}`}
                value={sheetEx.loadMode}
                onChange={(mode) =>
                  void updateSessionExerciseConfig(userId!, sheetEx.id, {
                    loadMode: mode,
                  }).then(reload)
                }
              />
            </View>

            <View style={styles.sheetGroup}>
              <RulerPicker
                label={
                  sheetEx.restSeconds !== null
                    ? 'Standard-Satzpause (Übung)'
                    : 'Standard-Satzpause (Auto)'
                }
                value={sheetEx.restSeconds ?? globalRest.working}
                min={0}
                max={300}
                step={5}
                majorTickEvery={6}
                formatValue={(sec) =>
                  sheetEx.restSeconds !== null
                    ? formatRestDuration(sec)
                    : `Auto (${formatRestDuration(sec)})`
                }
                formatTickLabel={formatRestDuration}
                onChange={(sec) => handleScrubExerciseRest(sheetEx.id, sec)}
              />
              {sheetEx.restSeconds !== null ? (
                <ActionButton
                  variant="secondary"
                  label="Satzpause auf Auto zurücksetzen"
                  onPress={() => {
                    if (exerciseRestTimeoutRef.current !== null) {
                      clearTimeout(exerciseRestTimeoutRef.current);
                      exerciseRestTimeoutRef.current = null;
                    }
                    void updateSessionExerciseConfig(userId!, sheetEx.id, {
                      restSeconds: null,
                    }).then(reload);
                  }}
                />
              ) : null}
            </View>

            {sheetEx.sideMode === 'unilateral_split' ? (
              <View style={styles.sheetGroup}>
                <RulerPicker
                  label="Seitenwechsel-Pause"
                  value={sheetEx.sideSwitchRestSeconds}
                  min={0}
                  max={300}
                  step={5}
                  majorTickEvery={6}
                  formatValue={formatRestDuration}
                  formatTickLabel={formatRestDuration}
                  onChange={(sec) => handleScrubSideSwitchRest(sheetEx.id, sec)}
                />
              </View>
            ) : null}

            <Pressable
              accessibilityRole="button"
              onPress={() =>
                dismissOptionsThen(() => {
                  void openExerciseDetail(sheetEx);
                })
              }
              style={[
                styles.sheetActionRow,
                {
                  borderColor: tokens.hairlineStrong,
                  backgroundColor: tokens.inset,
                },
              ]}
            >
              <Info size={16} strokeWidth={1.75} color={tokens.ink} />
              <Text style={[styles.sheetActionText, { color: tokens.ink }]}>
                Übungsdetails &amp; Ausführung
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => handleSwapExercise(sheetEx.id)}
              style={[
                styles.sheetActionRow,
                {
                  borderColor: tokens.hairlineStrong,
                  backgroundColor: tokens.inset,
                },
              ]}
            >
              <RefreshCw size={16} strokeWidth={1.75} color={tokens.ink} />
              <Text style={[styles.sheetActionText, { color: tokens.ink }]}>
                Übung tauschen
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => {
                optionsSheetRef.current?.dismiss();
                void removeExerciseFromSession(userId!, sheetEx.id).then(reload);
              }}
              style={[
                styles.sheetActionRow,
                {
                  borderColor: tokens.semantic.error.border,
                  backgroundColor: tokens.semantic.error.subtleBg,
                },
              ]}
            >
              <Trash2
                size={16}
                strokeWidth={1.75}
                color={tokens.semantic.error.fg}
              />
              <Text
                style={[
                  styles.sheetActionText,
                  { color: tokens.semantic.error.fg },
                ]}
              >
                Übung aus Training entfernen
              </Text>
            </Pressable>
          </View>
        ) : null}
      </BottomSheetShell>

      {/* Exercise Note Bottom Sheet */}
      <BottomSheetShell
        ref={noteSheetRef}
        title={
          noteTarget ? `Notiz · ${noteTarget.exerciseName}` : 'Übungsnotiz'
        }
      >
        {noteTarget ? (
          <View style={styles.sheetBody}>
            <BottomSheetTextInput
              value={noteDraftText}
              onChangeText={setNoteDraftText}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              placeholder="Notiz zur Ausführung, Sitzhöhe oder Gewicht…"
              placeholderTextColor={tokens.inkMuted}
              accessibilityLabel="Notiztext"
              style={[
                styles.noteInput,
                {
                  backgroundColor: tokens.canvas,
                  borderColor: tokens.inputBorder,
                  color: tokens.ink,
                },
              ]}
            />

            <View style={styles.sheetGroup}>
              <Text style={[styles.caption, { color: tokens.inkMuted }]}>
                Gültigkeit der Notiz
              </Text>
              <View
                accessibilityRole="radiogroup"
                accessibilityLabel="Gültigkeit der Notiz"
                style={styles.scopeList}
              >
                {NOTE_SCOPE_OPTIONS.map((opt) => {
                  const selected = noteDraftScope === opt.value;
                  return (
                    <Pressable
                      key={opt.value}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      onPress={() => setNoteDraftScope(opt.value)}
                      style={({ pressed }) => [
                        styles.scopeOption,
                        {
                          backgroundColor: selected
                            ? tokens.accent.accentSubtleBg
                            : tokens.inset,
                          borderColor: selected
                            ? tokens.accent.accentBorder
                            : tokens.hairlineStrong,
                          opacity: pressed ? 0.85 : 1,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.scopeRadio,
                          {
                            backgroundColor: selected
                              ? tokens.accent.accentFill
                              : 'transparent',
                            borderColor: selected
                              ? tokens.accent.accentBorder
                              : tokens.inputBorder,
                          },
                        ]}
                      >
                        {selected ? (
                          <Check
                            size={12}
                            strokeWidth={2.5}
                            color={tokens.accent.onAccentText}
                          />
                        ) : null}
                      </View>
                      <View style={styles.scopeTextCol}>
                        <Text
                          style={[
                            styles.sheetActionText,
                            { color: selected ? tokens.inkBlack : tokens.ink },
                          ]}
                        >
                          {opt.label}
                        </Text>
                        <Text
                          style={[
                            styles.caption,
                            { color: selected ? tokens.ink : tokens.inkMuted },
                          ]}
                        >
                          {opt.description}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <ActionButton
              variant="primary"
              label="Notiz speichern"
              onPress={() => void handleSaveNote()}
            />

            {noteTarget.hasExistingNote ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleDeleteNote()}
                style={({ pressed }) => [
                  styles.sheetActionRow,
                  {
                    borderColor: tokens.semantic.error.border,
                    backgroundColor: tokens.semantic.error.subtleBg,
                    justifyContent: 'center',
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <Trash2
                  size={16}
                  strokeWidth={1.75}
                  color={tokens.semantic.error.fg}
                />
                <Text
                  style={[
                    styles.sheetActionText,
                    { color: tokens.semantic.error.fg },
                  ]}
                >
                  Notiz löschen
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </BottomSheetShell>

      {/* Per-Set Rest Override Bottom Sheet */}
      <BottomSheetShell ref={restSheetRef} title="Satzpause anpassen">
        {restTarget ? (
          <View style={styles.sheetBody}>
            <Text style={[styles.caption, { color: tokens.inkSecondary }]}>
              Priorität: Satzwert &gt; Übungswert &gt; Global
            </Text>
            <RulerPicker
              label="Satzpause (0:00 – 5:00)"
              value={restTarget.currentSeconds}
              min={0}
              max={300}
              step={5}
              majorTickEvery={6}
              formatValue={formatRestDuration}
              formatTickLabel={formatRestDuration}
              onChange={(next) =>
                handleScrubSetRestOverride(
                  restTarget.sessionExerciseId,
                  restTarget.setNumber,
                  next,
                )
              }
            />
            {restTarget.hasOverride ? (
              <ActionButton
                variant="secondary"
                label="Auf Standard zurücksetzen"
                onPress={() => {
                  if (setRestTimeoutRef.current !== null) {
                    clearTimeout(setRestTimeoutRef.current);
                    setRestTimeoutRef.current = null;
                  }
                  restSheetRef.current?.dismiss();
                  void updateSetBlockTypeOrRest(
                    userId!,
                    restTarget.sessionExerciseId,
                    restTarget.setNumber,
                    { restSecondsOverride: null },
                  ).then(reload);
                }}
              />
            ) : null}
          </View>
        ) : null}
      </BottomSheetShell>

      <ExerciseDetailSheet
        ref={detailSheetRef}
        exercise={detailExercise}
      />

      {!keyboardVisible ? (
        <View
          style={[
            styles.pinnedFooter,
            {
              backgroundColor: tokens.canvas,
              borderTopColor: tokens.hairline,
              paddingBottom: Math.max(insets.bottom, spacing.xs),
            },
          ]}
        >
          <View style={styles.pinnedFooterRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Übung hinzufügen"
              onPress={handleAddExercise}
              style={({ pressed }) => [
                styles.pinnedAddBtn,
                {
                  backgroundColor: tokens.card,
                  borderColor: tokens.hairlineStrong,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Plus size={13} strokeWidth={2} color={tokens.ink} />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
                style={[styles.pinnedAddText, { color: tokens.ink }]}
              >
                Übung hinzufügen
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                isPendingStart ? 'Vorbereitung abbrechen' : 'Training verwerfen'
              }
              onPress={handleDiscard}
              style={({ pressed }) => [
                styles.pinnedAddBtn,
                {
                  backgroundColor: tokens.semantic.error.subtleBg,
                  borderColor: tokens.semantic.error.border,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Trash2
                size={13}
                strokeWidth={1.75}
                color={tokens.semantic.error.fg}
              />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
                style={[
                  styles.pinnedAddText,
                  { color: tokens.semantic.error.fg },
                ]}
              >
                {isPendingStart ? 'Vorbereitung abbrechen' : 'Training verwerfen'}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    position: 'relative',
  },
  idleBarTrack: {
    height: 4,
    width: '100%',
    overflow: 'hidden',
  },
  idleBarFill: {
    height: '100%',
  },
  headerTimerPill: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 4,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  headerTimerText: {
    ...typography.monoCaption,
  },
  exerciseListContainer: {
    position: 'relative',
    gap: spacing.md,
  },
  dragPlaceholder: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    borderRadius: radii.lg,
    borderWidth: 1.5,
    borderStyle: 'solid',
    zIndex: 0,
  },
  dragGripBtn: {
    minWidth: MIN_TOUCH_TARGET - 4,
    minHeight: MIN_TOUCH_TARGET - 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinnedFooter: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SCREEN_MARGIN,
    paddingTop: spacing.xs,
    alignItems: 'center',
  },
  pinnedFooterRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  pinnedAddBtn: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: radii.full,
    borderWidth: 1,
    overflow: 'hidden',
  },
  pinnedAddText: {
    ...typography.label,
    fontSize: 12,
    lineHeight: 16,
    flexShrink: 1,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.md,
    gap: spacing.md,
  },
  sessionHeader: {
    paddingHorizontal: SCREEN_MARGIN,
    paddingVertical: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  sessionMeta: {
    flex: 1,
    minWidth: 0,
  },
  sessionTitle: {
    ...typography.titleSm,
  },
  durationText: {
    ...typography.monoCaption,
  },
  finishBtn: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  finishText: {
    ...typography.label,
  },
  pinnedTimerWrap: {
    paddingHorizontal: SCREEN_MARGIN,
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    gap: spacing.xs,
  },
  content: {
    padding: SCREEN_MARGIN,
    gap: spacing.md,
  },
  exCard: {
    gap: spacing.xs,
  },
  exHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  exThumbBtn: {
    borderRadius: radii.sm,
  },
  exTitleCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  exHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  exTitle: {
    ...typography.titleSm,
  },
  collapsedSummary: {
    ...typography.monoCaption,
  },
  collapsedNoteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  noteBanner: {
    borderWidth: 1,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    gap: 4,
  },
  noteBannerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  noteScopeTag: {
    ...typography.badge,
  },
  noteInput: {
    minHeight: 96,
    borderWidth: 1,
    borderRadius: radii.sm,
    padding: spacing.sm,
    ...typography.bodySm,
  },
  scopeList: {
    gap: spacing.xs,
  },
  scopeOption: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  scopeRadio: {
    width: 20,
    height: 20,
    borderRadius: radii.full,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scopeTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  muscleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: 2,
  },
  couplingHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  iconBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyAllBtn: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.sm,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  copyAllText: {
    ...typography.label,
  },
  setFooterRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingTop: 4,
  },
  addSetBtn: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  addSetText: {
    ...typography.label,
  },
  removeLastBtn: {
    width: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reorderStrip: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.xs,
  },
  tinyAction: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  discardBtn: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  discardText: {
    ...typography.label,
  },
  stepperBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 6,
  },
  stepperBarContent: {
    paddingHorizontal: spacing.sm,
    gap: 6,
    alignItems: 'center',
  },
  stepperChip: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperChipText: {
    ...typography.monoData,
  },
  sheetBody: {
    gap: spacing.sm,
  },
  sheetGroup: {
    gap: 6,
  },
  sheetActionRow: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  sheetActionText: {
    ...typography.label,
  },
  monoMeta: {
    ...typography.monoCaption,
  },
  caption: {
    ...typography.caption,
  },
  bodySm: {
    ...typography.bodySm,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  liveChip: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  liveChipText: {
    ...typography.caption,
  },
  cheerBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: SCREEN_MARGIN,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
  },
  cheerTitle: {
    ...typography.label,
  },
});
