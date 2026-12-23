import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { TimerKind } from '@/db/schema';
import { formatRestDuration } from '@/domain/workouts/prAndVolume';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

export interface StickyRestTimerProps {
  endsAtMs: number;
  totalSeconds: number;
  kind: TimerKind;
  onAdjust: (deltaSec: number) => void;
  onSkip: () => void;
  onComplete: () => void;
}

/**
 * Guided rest timer banner (`DESIGN.md` §6.3) driven purely by the persisted
 * absolute timestamp `endsAtMs` so backgrounding or app restarts stay exact.
 */
export function StickyRestTimer({
  endsAtMs,
  totalSeconds,
  kind,
  onAdjust,
  onSkip,
  onComplete,
}: StickyRestTimerProps) {
  const { tokens } = useTheme();
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= endsAtMs) {
        clearInterval(interval);
        onComplete();
      }
    }, 250);
    return () => clearInterval(interval);
  }, [endsAtMs, onComplete]);

  const remainingMs = Math.max(0, endsAtMs - nowMs);
  const remainingSec = Math.ceil(remainingMs / 1000);
  const safeTotalMs = Math.max(1000, totalSeconds * 1000);
  const progress = Math.max(0, Math.min(1, remainingMs / safeTotalMs));

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: tokens.card,
          borderColor: tokens.accent.accentBorder,
        },
      ]}
    >
      <View
        style={[
          styles.track,
          { backgroundColor: tokens.inset },
        ]}
      >
        <View
          style={[
            styles.fill,
            {
              width: `${progress * 100}%`,
              backgroundColor: tokens.accent.accentFill,
              borderColor: tokens.accent.accentBorder,
            },
          ]}
        />
      </View>

      <View style={styles.row}>
        <View style={styles.timeCol}>
          <Text style={[styles.kindLabel, { color: tokens.inkMuted }]}>
            {kind === 'side_switch' ? 'Seitenwechsel' : 'Satzpause'}
          </Text>
          <Text style={[styles.countdown, { color: tokens.inkBlack }]}>
            {formatRestDuration(remainingSec)}
          </Text>
        </View>

        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Pause um 15 Sekunden verkürzen"
            onPress={() => onAdjust(-15)}
            style={({ pressed }) => [
              styles.chipBtn,
              {
                backgroundColor: tokens.inset,
                borderColor: tokens.hairlineStrong,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Text style={[styles.chipText, { color: tokens.ink }]}>-15s</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Pause um 15 Sekunden verlängern"
            onPress={() => onAdjust(15)}
            style={({ pressed }) => [
              styles.chipBtn,
              {
                backgroundColor: tokens.inset,
                borderColor: tokens.hairlineStrong,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Text style={[styles.chipText, { color: tokens.ink }]}>+15s</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Pause überspringen"
            onPress={onSkip}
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
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.sm,
    gap: spacing.xs,
  },
  track: {
    height: 4,
    width: '100%',
    borderRadius: radii.full,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: radii.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  timeCol: {
    minWidth: 0,
  },
  kindLabel: {
    ...typography.caption,
  },
  countdown: {
    ...typography.monoHero,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chipBtn: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.xs,
    borderRadius: radii.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: {
    ...typography.monoData,
  },
  skipBtn: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipText: {
    ...typography.label,
  },
});
