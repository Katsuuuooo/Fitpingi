import * as Haptics from 'expo-haptics';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CopyCheck,
  Flame,
  Minus,
  MoreHorizontal,
  Plus,
  Radio,
  RefreshCw,
  Trash2,
  Trophy,
  Zap,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import Animated, { FadeInDown, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ActionButton,
  BilateralSetRow,
  BottomSheetShell,
  CouplerButton,
  ExerciseDetailSheet,
  ExerciseThumbnail,
  HairlineCard,
  LOAD_MODE_LABELS,
  MuscleChip,
  SegmentedSwitch,
  SplitSetRow,
  StickyRestTimer,
  type BottomSheetModalHandle as BottomSheetModal,
  type ExerciseDetailSheetData,
} from '@/components/ui';
import type { LoadMode, SetType, SideMode, TimerKind } from '@/db/schema';
import { MUSCLE_LABELS_DE } from '@/domain/muscles';
import {
  applyStepperDelta,
  countExerciseSetProgress,
  getSplitCompletionEvent,
  nextCouplingMode,
  type SplitEditableField,
  type SplitSide,
} from '@/domain/workouts/couplingState';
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
  completeSession,
  copyPriorToSet,
  discardSession,
  getActiveSession,
  hasTemplateDivergence,
  removeExerciseFromSession,
  removeSetBlockFromSessionExercise,
  reorderSessionExercises,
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
import { MIN_TOUCH_TARGET, radii, SCREEN_MARGIN, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

const SIDE_OPTIONS: { value: SideMode; label: string }[] = [
  { value: 'bilateral', label: 'Beidseitig' },
  { value: 'unilateral_split', label: 'Links & Rechts' },
];

const LOAD_OPTIONS: { value: LoadMode; label: string; accessibilityLabel?: string }[] = [
  { value: 'external_weight', label: 'kg', accessibilityLabel: 'Externes Gewicht' },
  { value: 'weighted_bodyweight', label: '+kg', accessibilityLabel: 'Eigengewicht + Zusatz' },
  { value: 'bodyweight', label: 'BW', accessibilityLabel: 'Eigengewicht' },
  { value: 'assisted_bodyweight', label: '-kg', accessibilityLabel: 'Unterstützt' },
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

export default function ActiveWorkoutScreen() {
  const { tokens } = useTheme();
  const { userId } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const optionsSheetRef = useRef<BottomSheetModal>(null);
  const restSheetRef = useRef<BottomSheetModal>(null);
  const detailSheetRef = useRef<BottomSheetModal>(null);
  const [detailExercise, setDetailExercise] =
    useState<ExerciseDetailSheetData | null>(null);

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

  // Live session elapsed clock + rest-timer visibility clock.
  useEffect(() => {
    if (!session) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setClockMs(now);
      setElapsedSec(Math.max(0, Math.floor((now - session.startedAt) / 1000)));
    }, 1000);
    return () => clearInterval(timer);
  }, [session]);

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

  const handleSkipTimer = useCallback(async () => {
    if (!userId || !session) return;
    await cancelRestTimerNotification();
    await updateSessionTimerState(userId, session.id, {
      timerEndsAtMs: null,
      timerTotalSeconds: null,
      timerActiveSetId: null,
      timerKind: null,
    });
    await reload();
  }, [reload, session, userId]);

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
    setBusy(true);
    try {
      const diverged = await hasTemplateDivergence(userId, session.id);
      if (diverged && session.templateId) {
        setBusy(false);
        Alert.alert(
          'Änderungen speichern?',
          'Änderungen auch im Template speichern?',
          [
            { text: 'Abbrechen', style: 'cancel' },
            {
              text: 'Nur Training beenden',
              onPress: () => {
                void finalizeSession(false);
              },
            },
            {
              text: 'Im Template speichern',
              onPress: () => {
                void finalizeSession(true);
              },
            },
          ],
        );
        return;
      }
      await finalizeSession(false);
    } catch (error) {
      setBusy(false);
      Alert.alert(
        'Fehler',
        error instanceof Error ? error.message : 'Abschließen fehlgeschlagen.',
      );
    }
  };

  const finalizeSession = async (saveChangesToTemplate: boolean) => {
    if (!userId || !session) return;
    setBusy(true);
    try {
      await cancelRestTimerNotification();
      await completeSession(userId, session.id, { saveChangesToTemplate });
      router.replace(`/workout/summary/${session.id}`);
    } catch (error) {
      Alert.alert(
        'Fehler',
        error instanceof Error ? error.message : 'Abschließen fehlgeschlagen.',
      );
    } finally {
      setBusy(false);
    }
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
            {formatRestDuration(elapsedSec)} · {session.logicalDate}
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
            disabled={liveShareBusy}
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
                opacity: pressed || liveShareBusy ? 0.75 : 1,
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
        </View>
      </View>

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
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, spacing.md) + 120 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {session.timerEndsAtMs && session.timerEndsAtMs > clockMs ? (
          <StickyRestTimer
            endsAtMs={session.timerEndsAtMs}
            totalSeconds={session.timerTotalSeconds ?? 120}
            kind={session.timerKind ?? 'rest'}
            onAdjust={(d) => void handleAdjustTimer(d)}
            onSkip={() => void handleSkipTimer()}
            onComplete={() => void handleTimerComplete()}
          />
        ) : null}

        {session.exercises.map((ex, exIdx) => {
          const progress = countExerciseSetProgress(ex.sets, ex.sideMode);
          const hasOpenPriors = ex.sets.some(
            (s) => !s.isCompleted && s.prior !== null,
          );

          // Group sets by `setNumber` so unilateral L|R render as 1 visual block.
          const blockNumbers = Array.from(
            new Set(ex.sets.map((s) => s.setNumber)),
          ).sort((a, b) => a - b);

          return (
            <HairlineCard key={ex.id} padding="compact">
              <View style={styles.exCard}>
                {/* Exercise header */}
                <View style={styles.exHeader}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Details und Muskelkarte für ${ex.exerciseNameSnapshot} anzeigen`}
                    onPress={() => void openExerciseDetail(ex)}
                    style={({ pressed }) => [
                      styles.exHeaderTrigger,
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
                    <View style={styles.exTitleCol}>
                      <Text style={[styles.exTitle, { color: tokens.inkBlack }]}>
                        {ex.exerciseNameSnapshot}
                      </Text>
                      <Text style={[styles.monoMeta, { color: tokens.inkMuted }]}>
                        Satz {progress.completedSets}/{progress.totalSets}
                        {ex.volumeKg !== null
                          ? ` · ${String(ex.volumeKg).replace('.', ',')} kg Volumen`
                          : ''}
                      </Text>
                      {ex.primaryMuscles.length > 0 ? (
                        <View style={styles.muscleRow}>
                          {ex.primaryMuscles.slice(0, 3).map((m) => (
                            <MuscleChip key={m} label={MUSCLE_LABELS_DE[m]} />
                          ))}
                        </View>
                      ) : null}
                    </View>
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
                </View>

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

                {/* Set blocks */}
                <View>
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
                        prs={single.prs}
                        resolvedRestSeconds={restSec}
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

                {/* Compact move arrows inside header sheet alternative */}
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
              </View>
            </HairlineCard>
          );
        })}

        <ActionButton
          variant="secondary"
          label="+ Übung hinzufügen"
          onPress={handleAddExercise}
        />

        <Pressable
          accessibilityRole="button"
          onPress={handleDiscard}
          style={({ pressed }) => [
            styles.discardBtn,
            {
              borderColor: tokens.semantic.error.border,
              backgroundColor: tokens.semantic.error.subtleBg,
              opacity: pressed ? 0.8 : 1,
            },
          ]}
        >
          <Trash2 size={16} strokeWidth={1.75} color={tokens.semantic.error.fg} />
          <Text
            style={[styles.discardText, { color: tokens.semantic.error.fg }]}
          >
            Training verwerfen
          </Text>
        </Pressable>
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
      >
        {sheetEx ? (
          <View style={styles.sheetBody}>
            <View style={styles.sheetGroup}>
              <Text style={[styles.caption, { color: tokens.inkMuted }]}>
                Lastmodus · {LOAD_MODE_LABELS[sheetEx.loadMode].label}
              </Text>
              <SegmentedSwitch
                options={LOAD_OPTIONS}
                value={sheetEx.loadMode}
                onChange={(mode) =>
                  void updateSessionExerciseConfig(userId!, sheetEx.id, {
                    loadMode: mode,
                  }).then(reload)
                }
              />
            </View>

            <View style={styles.sheetGroup}>
              <Text style={[styles.caption, { color: tokens.inkMuted }]}>
                Standard-Satzpause für diese Übung
              </Text>
              <View style={styles.restAdjustRow}>
                <ActionButton
                  variant="secondary"
                  label="-15s"
                  onPress={() =>
                    void updateSessionExerciseConfig(userId!, sheetEx.id, {
                      restSeconds: Math.max(
                        0,
                        (sheetEx.restSeconds ?? 120) - 15,
                      ),
                    }).then(reload)
                  }
                />
                <Text style={[styles.monoVal, { color: tokens.ink }]}>
                  {sheetEx.restSeconds !== null
                    ? formatRestDuration(sheetEx.restSeconds)
                    : 'Auto'}
                </Text>
                <ActionButton
                  variant="secondary"
                  label="+15s"
                  onPress={() =>
                    void updateSessionExerciseConfig(userId!, sheetEx.id, {
                      restSeconds: (sheetEx.restSeconds ?? 120) + 15,
                    }).then(reload)
                  }
                />
              </View>
            </View>

            {sheetEx.sideMode === 'unilateral_split' ? (
              <View style={styles.sheetGroup}>
                <Text style={[styles.caption, { color: tokens.inkMuted }]}>
                  Seitenwechsel-Pause
                </Text>
                <View style={styles.restAdjustRow}>
                  <ActionButton
                    variant="secondary"
                    label="-15s"
                    onPress={() =>
                      void updateSessionExerciseConfig(userId!, sheetEx.id, {
                        sideSwitchRestSeconds: Math.max(
                          0,
                          sheetEx.sideSwitchRestSeconds - 15,
                        ),
                      }).then(reload)
                    }
                  />
                  <Text style={[styles.monoVal, { color: tokens.ink }]}>
                    {sheetEx.sideSwitchRestSeconds}s
                  </Text>
                  <ActionButton
                    variant="secondary"
                    label="+15s"
                    onPress={() =>
                      void updateSessionExerciseConfig(userId!, sheetEx.id, {
                        sideSwitchRestSeconds:
                          sheetEx.sideSwitchRestSeconds + 15,
                      }).then(reload)
                    }
                  />
                </View>
              </View>
            ) : null}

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

      {/* Per-Set Rest Override Bottom Sheet */}
      <BottomSheetShell ref={restSheetRef} title="Satzpause anpassen">
        {restTarget ? (
          <View style={styles.sheetBody}>
            <Text style={[styles.caption, { color: tokens.inkSecondary }]}>
              Priorität: Satzwert &gt; Übungswert &gt; Global
            </Text>
            <View style={styles.restAdjustRow}>
              <ActionButton
                variant="secondary"
                label="-15s"
                onPress={() => {
                  const next = Math.max(0, restTarget.currentSeconds - 15);
                  setRestTarget({
                    ...restTarget,
                    currentSeconds: next,
                    hasOverride: true,
                  });
                  void updateSetBlockTypeOrRest(
                    userId!,
                    restTarget.sessionExerciseId,
                    restTarget.setNumber,
                    { restSecondsOverride: next },
                  ).then(reload);
                }}
              />
              <Text style={[styles.monoHero, { color: tokens.inkBlack }]}>
                {formatRestDuration(restTarget.currentSeconds)}
              </Text>
              <ActionButton
                variant="secondary"
                label="+15s"
                onPress={() => {
                  const next = restTarget.currentSeconds + 15;
                  setRestTarget({
                    ...restTarget,
                    currentSeconds: next,
                    hasOverride: true,
                  });
                  void updateSetBlockTypeOrRest(
                    userId!,
                    restTarget.sessionExerciseId,
                    restTarget.setNumber,
                    { restSecondsOverride: next },
                  ).then(reload);
                }}
              />
            </View>
            {restTarget.hasOverride ? (
              <ActionButton
                variant="secondary"
                label="Auf Standard zurücksetzen"
                onPress={() => {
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
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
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
  exHeaderTrigger: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  exTitleCol: {
    flex: 1,
    gap: 2,
  },
  exTitle: {
    ...typography.titleSm,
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
  restAdjustRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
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
  monoVal: {
    ...typography.monoData,
  },
  monoHero: {
    ...typography.monoHero,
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
