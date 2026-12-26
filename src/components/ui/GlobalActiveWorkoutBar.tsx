import * as Haptics from 'expo-haptics';
import { useRouter, useSegments } from 'expo-router';
import { Dumbbell } from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Rect } from 'react-native-svg';

import {
  countRemainingWorkoutSets,
} from '@/domain/widgets/widgetSnapshots';
import {
  formatIdleCountdown,
  resolveIdleAutoFinishState,
} from '@/domain/workouts/idleAutoFinish';
import { findNextOpenSet } from '@/domain/workouts/nextSet';
import { formatRestDuration } from '@/domain/workouts/prAndVolume';
import { useAuth } from '@/features/auth/AuthProvider';
import { subscribeActiveWorkoutChanged } from '@/features/workouts/activeWorkoutEvents';
import { promptFinishActiveWorkout } from '@/features/workouts/finishWorkoutFlow';
import {
  cancelRestTimerNotification,
  playForegroundRestCompleteCue,
  scheduleRestTimerNotification,
} from '@/features/workouts/restTimerService';
import {
  completeSession,
  getActiveSession,
  updateSessionTimerState,
  type ActiveSessionDetail,
} from '@/features/workouts/workoutRepo';
import { isSessionPendingStart } from '@/storage/mmkv';
import { radii, SCREEN_MARGIN, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

function formatElapsedDuration(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  if (safe >= 3600) {
    const hrs = Math.floor(safe / 3600);
    const mins = Math.floor((safe % 3600) / 60);
    const secs = safe % 60;
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return formatRestDuration(safe);
}

/**
 * Globally pinned top bar shown everywhere in the app (outside `workout/active`)
 * while a started workout session is in progress. Displays:
 * - active rest timer countdown with `-15s` / `+15s` / `Weiter` (when running)
 * - total workout duration and remaining sets
 * - tap to jump back to the active workout, long-press to finish it.
 */
export function GlobalActiveWorkoutBar({
  onVisibilityChange,
}: {
  onVisibilityChange?: (visible: boolean) => void;
} = {}) {
  const { tokens } = useTheme();
  const { isAuthenticated, userId } = useAuth();
  const router = useRouter();
  const segments = useSegments() as string[];
  const insets = useSafeAreaInsets();

  const [session, setSession] = useState<ActiveSessionDetail | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [completingTimerFor, setCompletingTimerFor] = useState<number | null>(
    null,
  );
  const autoFinishingIdRef = useRef<string | null>(null);
  const idleLiveSyncedForRef = useRef<string | null>(null);
  const [cardSize, setCardSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  const isInActiveWorkoutScreen =
    segments[0] === 'workout' && segments[1] === 'active';
  const isHiddenRoute =
    !isAuthenticated ||
    !userId ||
    isInActiveWorkoutScreen ||
    segments[0] === '(auth)' ||
    segments[0] === 'onboarding' ||
    (segments[0] === 'social' && segments[1] === 'story-viewer');

  const loadSession = useCallback(async () => {
    if (!userId || !isAuthenticated) {
      setSession(null);
      return;
    }
    try {
      const active = await getActiveSession(userId);
      if (!active || isSessionPendingStart(active.id)) {
        setSession(null);
        return;
      }
      setSession(active);
      setNowMs(Date.now());
    } catch {
      // Keep prior state on transient read error.
    }
  }, [isAuthenticated, userId]);

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!userId || !isAuthenticated) {
        if (active) setSession(null);
        return;
      }
      try {
        const current = await getActiveSession(userId);
        if (!active) return;
        if (!current || isSessionPendingStart(current.id)) {
          setSession(null);
          return;
        }
        setSession(current);
        setNowMs(Date.now());
      } catch {
        // Keep prior state on transient read error.
      }
    })();
    return () => {
      active = false;
    };
  }, [isAuthenticated, segments, userId]);

  useEffect(() => {
    const unsub = subscribeActiveWorkoutChanged(() => {
      void loadSession();
    });
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void loadSession();
      }
    });
    return () => {
      unsub();
      appSub.remove();
    };
  }, [loadSession]);

  const hasTimer =
    session !== null &&
    session.timerEndsAtMs !== null &&
    session.timerEndsAtMs > nowMs;

  const idleState = session
    ? resolveIdleAutoFinishState(session.startedAt, session.exercises, nowMs)
    : null;

  useEffect(() => {
    if (!session || !userId || !idleState) return;
    if (idleState.shouldAutoFinish && autoFinishingIdRef.current !== session.id) {
      autoFinishingIdRef.current = session.id;
      void cancelRestTimerNotification();
      void completeSession(userId, session.id, {
        saveChangesToTemplate: false,
        completedAtOverrideMs: idleState.finishCompletedAtMs,
        autoFinished: true,
      }).then(() => loadSession());
      return;
    }
    if (idleState.isWarningActive) {
      const key = `${session.id}:${idleState.anchorMs}`;
      if (idleLiveSyncedForRef.current !== key) {
        idleLiveSyncedForRef.current = key;
        void import('@/features/widgets/liveWorkoutBridge')
          .then((mod) => mod.syncActiveWorkoutLiveSurface(session, nowMs))
          .catch(() => undefined);
      }
    }
  }, [idleState, loadSession, nowMs, session, userId]);

  const isIdleWarning = Boolean(idleState?.isWarningActive && !hasTimer);

  useEffect(() => {
    if (!session || isHiddenRoute) {
      return;
    }
    const intervalMs = hasTimer || isIdleWarning ? 250 : 1000;
    const id = setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (
        session.timerEndsAtMs !== null &&
        current >= session.timerEndsAtMs &&
        completingTimerFor !== session.timerEndsAtMs &&
        userId
      ) {
        setCompletingTimerFor(session.timerEndsAtMs);
        void cancelRestTimerNotification();
        playForegroundRestCompleteCue();
        void updateSessionTimerState(userId, session.id, {
          timerEndsAtMs: null,
          timerTotalSeconds: null,
          timerActiveSetId: null,
          timerKind: null,
        }).then(() => loadSession());
      }
    }, intervalMs);
    return () => clearInterval(id);
  }, [completingTimerFor, hasTimer, isHiddenRoute, isIdleWarning, loadSession, session, userId]);

  const handleAdjust = useCallback(async (deltaSec: number) => {
    if (!userId || !session?.timerEndsAtMs) return;
    const current = Date.now();
    const nextEndsAt = Math.max(current, session.timerEndsAtMs + deltaSec * 1000);
    if (nextEndsAt <= current) {
      await cancelRestTimerNotification();
      await updateSessionTimerState(userId, session.id, {
        timerEndsAtMs: null,
        timerTotalSeconds: null,
        timerActiveSetId: null,
        timerKind: null,
      });
      await loadSession();
      return;
    }
    const nextRemainingSec = Math.ceil((nextEndsAt - current) / 1000);
    const nextTotal = Math.max(
      session.timerTotalSeconds ?? nextRemainingSec,
      nextRemainingSec,
    );
    const kind = session.timerKind ?? 'rest';
    await updateSessionTimerState(userId, session.id, {
      timerEndsAtMs: nextEndsAt,
      timerTotalSeconds: nextTotal,
      timerActiveSetId: session.timerActiveSetId,
      timerKind: kind,
    });
    void scheduleRestTimerNotification(nextEndsAt, kind, session.title);
    await loadSession();
  }, [loadSession, session, userId]);

  const handleSkip = useCallback(async () => {
    if (!userId || !session) return;
    const next = findNextOpenSet(session.exercises, session.timerActiveSetId);
    await cancelRestTimerNotification();
    await updateSessionTimerState(userId, session.id, {
      timerEndsAtMs: null,
      timerTotalSeconds: null,
      timerActiveSetId: null,
      timerKind: null,
    });
    await loadSession();
    router.push({
      pathname: '/workout/active',
      params: {
        focusExerciseId: next?.exerciseId ?? '',
        focusSetId: next?.setId ?? '',
        focusSeq: String(Date.now()),
      },
    });
  }, [loadSession, router, session, userId]);

  const handleLongPress = useCallback(() => {
    if (!userId || !session) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
      () => undefined,
    );
    void promptFinishActiveWorkout({
      userId,
      session,
      requireSimpleConfirm: true,
      onFinished: (sessionId, showSummary) => {
        if (showSummary) {
          router.replace(`/workout/summary/${sessionId}`);
        } else {
          router.replace('/(tabs)');
        }
      },
    });
  }, [router, session, userId]);

  const handleCardLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setCardSize((prev) =>
      Math.abs(prev.w - width) < 1 && Math.abs(prev.h - height) < 1
        ? prev
        : { w: width, h: height },
    );
  }, []);

  const isVisible =
    !isHiddenRoute && session !== null && !isSessionPendingStart(session.id);

  useEffect(() => {
    onVisibilityChange?.(isVisible);
  }, [isVisible, onVisibilityChange]);

  if (!isVisible) {
    return null;
  }

  const elapsedSec = Math.max(0, Math.floor((nowMs - session.startedAt) / 1000));
  const remainingSets = countRemainingWorkoutSets(session.exercises);
  const remainingMs =
    session.timerEndsAtMs !== null
      ? Math.max(0, session.timerEndsAtMs - nowMs)
      : 0;
  const remainingSec = Math.ceil(remainingMs / 1000);
  const safeTotalMs = Math.max(1000, (session.timerTotalSeconds ?? 60) * 1000);
  const progress = Math.max(0, Math.min(1, remainingMs / safeTotalMs));

  const showIdleBorder = Boolean(idleState?.isWarningActive && !hasTimer);
  const idleBorderRadius = radii.xl;
  const idleStroke = 2.5;
  const innerW = Math.max(0, cardSize.w - idleStroke);
  const innerH = Math.max(0, cardSize.h - idleStroke);
  const clampedR = Math.min(idleBorderRadius, innerW / 2, innerH / 2);
  const perimeter =
    innerW > 0 && innerH > 0
      ? 2 * (innerW + innerH) - (8 - 2 * Math.PI) * clampedR
      : 0;
  const remainingFrac = Math.max(
    0,
    Math.min(1, idleState?.remainingFraction ?? 0),
  );
  const idleDashOffset = perimeter * (1 - remainingFrac);

  return (
    <View
      style={[
        styles.wrapper,
        {
          paddingTop: insets.top + spacing.xxs,
          backgroundColor: tokens.canvas,
        },
      ]}
    >
      <View onLayout={handleCardLayout} style={styles.cardOuter}>
      <View
        style={[
          styles.card,
          {
            backgroundColor: tokens.card,
            borderColor: hasTimer
              ? tokens.accent.accentBorder
              : showIdleBorder
                ? 'transparent'
                : tokens.hairlineStrong,
          },
        ]}
      >
        {hasTimer ? (
          <View style={[styles.progressTrack, { backgroundColor: tokens.inset }]}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${progress * 100}%`,
                  backgroundColor: tokens.accent.accentFill,
                },
              ]}
            />
          </View>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Aktives Training ${session.title} öffnen. Gedrückt halten zum Beenden.`}
          delayLongPress={650}
          onPress={() => router.push('/workout/active')}
          onLongPress={handleLongPress}
          style={({ pressed }) => [
            styles.mainRow,
            { opacity: pressed ? 0.8 : 1 },
          ]}
        >
          <View style={styles.leftCol}>
            <View style={styles.titleLine}>
              <Dumbbell
                size={14}
                strokeWidth={2}
                color={tokens.accent.accentText}
              />
              <Text
                style={[styles.title, { color: tokens.inkBlack }]}
                numberOfLines={1}
              >
                {session.title}
              </Text>
            </View>
            <Text style={[styles.meta, { color: tokens.inkSecondary }]}>
              {formatElapsedDuration(elapsedSec)} · {remainingSets}{' '}
              {remainingSets === 1 ? 'Satz offen' : 'Sätze offen'}
              {showIdleBorder && idleState
                ? ` · Auto-Ende in ${formatIdleCountdown(idleState.remainingMs)}`
                : ' · Halten zum Beenden'}
            </Text>
          </View>

          {hasTimer ? (
            <View style={styles.timerBadge}>
              <Text
                style={[styles.timerLabel, { color: tokens.accent.accentText }]}
              >
                {session.timerKind === 'side_switch' ? 'Wechsel' : 'Pause'}
              </Text>
              <Text
                style={[styles.timerValue, { color: tokens.accent.accentText }]}
              >
                {formatRestDuration(remainingSec)}
              </Text>
            </View>
          ) : null}
        </Pressable>

        {hasTimer ? (
          <View style={styles.controlsRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="15 Sekunden abziehen"
              onPress={() => void handleAdjust(-15)}
              style={({ pressed }) => [
                styles.ctrlBtn,
                {
                  backgroundColor: tokens.inset,
                  borderColor: tokens.hairlineStrong,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
            >
              <Text style={[styles.ctrlText, { color: tokens.ink }]}>−15s</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="15 Sekunden hinzufügen"
              onPress={() => void handleAdjust(15)}
              style={({ pressed }) => [
                styles.ctrlBtn,
                {
                  backgroundColor: tokens.inset,
                  borderColor: tokens.hairlineStrong,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
            >
              <Text style={[styles.ctrlText, { color: tokens.ink }]}>+15s</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Pause überspringen"
              onPress={() => void handleSkip()}
              style={({ pressed }) => [
                styles.skipBtn,
                {
                  backgroundColor: tokens.accent.accentFill,
                  borderColor: tokens.accent.accentBorder,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <Text
                style={[styles.skipText, { color: tokens.accent.onAccentText }]}
              >
                Weiter
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
      {showIdleBorder && cardSize.w > 0 && cardSize.h > 0 ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width={cardSize.w} height={cardSize.h}>
            <Rect
              x={idleStroke / 2}
              y={idleStroke / 2}
              width={innerW}
              height={innerH}
              rx={clampedR}
              ry={clampedR}
              fill="none"
              stroke={tokens.hairlineStrong}
              strokeWidth={1}
            />
            <Rect
              x={idleStroke / 2}
              y={idleStroke / 2}
              width={innerW}
              height={innerH}
              rx={clampedR}
              ry={clampedR}
              fill="none"
              stroke={tokens.accent.accentFill}
              strokeWidth={idleStroke}
              strokeOpacity={0.9}
              strokeLinecap="round"
              strokeDasharray={`${perimeter}`}
              strokeDashoffset={idleDashOffset}
            />
          </Svg>
        </View>
      ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: SCREEN_MARGIN,
    paddingBottom: 2,
  },
  cardOuter: {
    position: 'relative',
  },
  card: {
    borderRadius: radii.xl,
    borderWidth: 1,
    overflow: 'hidden',
  },
  progressTrack: {
    height: 3,
    width: '100%',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
  },
  mainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    minHeight: 40,
  },
  leftCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    ...typography.label,
    flexShrink: 1,
  },
  meta: {
    ...typography.monoCaption,
  },
  timerBadge: {
    alignItems: 'flex-end',
    flexShrink: 0,
  },
  timerLabel: {
    ...typography.badge,
  },
  timerValue: {
    ...typography.monoData,
    fontSize: 17,
    lineHeight: 20,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingBottom: 6,
  },
  ctrlBtn: {
    flex: 1,
    minHeight: 32,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctrlText: {
    ...typography.monoCaption,
  },
  skipBtn: {
    flex: 1.2,
    minHeight: 32,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipText: {
    ...typography.label,
  },
});
