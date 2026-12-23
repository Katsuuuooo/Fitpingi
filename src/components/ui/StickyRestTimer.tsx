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
  onAdjust?: (deltaSec: number) => void;
  onSkip: () => void;
  onComplete: () => void;
  compact?: boolean;
}

/**
 * Guided rest timer banner driven purely by the persisted absolute timestamp
 * `endsAtMs` so backgrounding or app restarts stay exact.
 * Provides direct `-15s` / `+15s` adjustment buttons and `Weiter` (skip).
 */
export function StickyRestTimer({
  endsAtMs,
  totalSeconds,
  kind,
  onAdjust,
  onSkip,
  onComplete,
  compact = false,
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
        compact && styles.containerCompact,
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
          <Text
            style={[
              compact ? styles.countdownCompact : styles.countdown,
              { color: tokens.inkBlack },
            ]}
          >
            {formatRestDuration(remainingSec)}
          </Text>
        </View>

        <View style={styles.controlsRow}>
          {onAdjust ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="15 Sekunden abziehen"
                onPress={() => onAdjust(-15)}
                style={({ pressed }) => [
                  styles.adjustBtn,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
              >
                <Text style={[styles.adjustText, { color: tokens.ink }]}>
                  −15s
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="15 Sekunden hinzufügen"
                onPress={() => onAdjust(15)}
                style={({ pressed }) => [
                  styles.adjustBtn,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
              >
                <Text style={[styles.adjustText, { color: tokens.ink }]}>
                  +15s
                </Text>
              </Pressable>
            </>
          ) : null}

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
  containerCompact: {
    padding: spacing.xs,
    borderRadius: radii.md,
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
  countdownCompact: {
    ...typography.monoData,
    fontSize: 22,
    lineHeight: 26,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  adjustBtn: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.xs,
    borderRadius: radii.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  adjustText: {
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
