import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { TimerKind } from '@/db/schema';
import { formatRestDuration } from '@/domain/workouts/prAndVolume';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

import { clampAndSnap, RulerPicker } from './RulerPicker';

export interface StickyRestTimerProps {
  endsAtMs: number;
  totalSeconds: number;
  kind: TimerKind;
  onSetSeconds?: (seconds: number) => void;
  onAdjust?: (deltaSec: number) => void;
  onSkip: () => void;
  onComplete: () => void;
}

/**
 * Guided rest timer banner (`DESIGN.md` §6.3) driven purely by the persisted
 * absolute timestamp `endsAtMs` so backgrounding or app restarts stay exact.
 * Includes a compact 0:00–5:00 (5s step) ruler scrubber to adjust remaining rest.
 */
export function StickyRestTimer({
  endsAtMs,
  totalSeconds,
  kind,
  onSetSeconds,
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
  const sliderSeconds = clampAndSnap(remainingSec, 0, 300, 5);

  const handleSliderChange = (nextSeconds: number) => {
    const snapped = clampAndSnap(nextSeconds, 0, 300, 5);
    if (onSetSeconds) {
      onSetSeconds(snapped);
    } else if (onAdjust) {
      onAdjust(snapped - remainingSec);
    }
  };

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

      <RulerPicker
        value={sliderSeconds}
        min={0}
        max={300}
        step={5}
        majorTickEvery={6}
        compact
        formatValue={formatRestDuration}
        formatTickLabel={formatRestDuration}
        onChange={handleSliderChange}
      />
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
