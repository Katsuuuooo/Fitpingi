import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { MUSCLE_LABELS_DE, type MuscleGroup15 } from '@/domain/muscles';
import {
  computeMacroRingProgress,
  type MacroRingStickerData,
  type MuscleMapStickerData,
  type StoryOverlayPayload,
  type WorkoutSummaryStickerData,
} from '@/domain/social/storiesDomain';
import { formatRestDuration } from '@/domain/workouts/prAndVolume';
import { radii, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

import { MuscleSilhouette } from './MuscleHeatmap';

export function MuscleMapSticker({ data }: { data: MuscleMapStickerData }) {
  const { tokens } = useTheme();
  const primarySet = new Set<MuscleGroup15>(data.primaryMuscles);
  const secondarySet = new Set<MuscleGroup15>(data.secondaryMuscles);

  return (
    <View
      style={[
        styles.stickerCard,
        {
          backgroundColor: tokens.card,
          borderColor: tokens.hairlineStrong,
        },
      ]}
    >
      <Text style={[styles.eyebrow, { color: tokens.accent.accentText }]}>
        MUSKELKARTE · 15 GRUPPEN
      </Text>
      <Text style={[styles.stickerTitle, { color: tokens.inkBlack }]} numberOfLines={1}>
        {data.title}
      </Text>

      <View style={styles.svgCenter}>
        <MuscleSilhouette
          primarySet={primarySet}
          secondarySet={secondarySet}
          baseFill={tokens.inset}
          primaryFill={tokens.accent.accentFill}
          secondaryFill={tokens.accent.accentBorder}
          outlineStroke={tokens.hairlineStrong}
        />
      </View>

      {data.primaryMuscles.length > 0 ? (
        <View style={styles.chipWrap}>
          {data.primaryMuscles.slice(0, 6).map((m) => (
            <View
              key={m}
              style={[
                styles.chip,
                {
                  backgroundColor: tokens.accent.accentSubtleBg,
                  borderColor: tokens.accent.accentBorder,
                },
              ]}
            >
              <Text style={[styles.chipText, { color: tokens.accent.accentText }]}>
                {MUSCLE_LABELS_DE[m]}
              </Text>
            </View>
          ))}
        </View>
      ) : (
        <Text style={[styles.caption, { color: tokens.inkSecondary }]}>
          Keine Muskelgruppen ausgewählt
        </Text>
      )}
    </View>
  );
}

export function MacroRingSticker({ data }: { data: MacroRingStickerData }) {
  const { tokens } = useTheme();
  const { ratio, percent } = computeMacroRingProgress(
    data.consumedKcal,
    data.targetKcal,
  );
  const size = 104;
  const strokeWidth = 9;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - ratio);

  return (
    <View
      style={[
        styles.stickerCard,
        {
          backgroundColor: tokens.card,
          borderColor: tokens.hairlineStrong,
        },
      ]}
    >
      <Text style={[styles.eyebrow, { color: tokens.accent.accentText }]}>
        MAKRO-TAGESRING · {data.logicalDate}
      </Text>
      <View style={styles.ringRow}>
        <View style={styles.ringWrap}>
          <Svg width={size} height={size}>
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              stroke={tokens.inset}
              strokeWidth={strokeWidth}
              fill="none"
            />
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              stroke={tokens.accent.accentFill}
              strokeWidth={strokeWidth}
              strokeDasharray={`${circumference} ${circumference}`}
              strokeDashoffset={dashOffset}
              strokeLinecap="round"
              rotation={-90}
              origin={`${size / 2}, ${size / 2}`}
              fill="none"
            />
          </Svg>
          <View style={styles.ringCenter}>
            <Text style={[styles.ringPct, { color: tokens.inkBlack }]}>
              {percent}%
            </Text>
            <Text style={[styles.monoCaption, { color: tokens.inkSecondary }]}>
              kcal
            </Text>
          </View>
        </View>

        <View style={styles.macroStatsCol}>
          <Text style={[styles.monoHero, { color: tokens.inkBlack }]}>
            {data.consumedKcal}
          </Text>
          <Text style={[styles.monoCaption, { color: tokens.inkSecondary }]}>
            {data.targetKcal ? `von ${data.targetKcal} kcal` : 'kcal geloggt'}
          </Text>
          <View style={styles.macroLine}>
            <Text style={[styles.monoCaption, { color: tokens.ink }]}>
              Protein {data.proteinG} g · Kohlenhydrate {data.carbsG} g · Fett {data.fatG} g
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
}

export function WorkoutSummarySticker({
  data,
}: {
  data: WorkoutSummaryStickerData;
}) {
  const { tokens } = useTheme();
  const volLabel = String(Math.round(data.totalVolumeKg * 10) / 10).replace(
    '.',
    ',',
  );

  return (
    <View
      style={[
        styles.stickerCard,
        {
          backgroundColor: tokens.card,
          borderColor: tokens.hairlineStrong,
        },
      ]}
    >
      <View style={styles.topRow}>
        <Text style={[styles.eyebrow, { color: tokens.accent.accentText }]}>
          FITPINGI · WORKOUT
        </Text>
        <Text style={[styles.monoCaption, { color: tokens.inkSecondary }]}>
          {data.logicalDate} · {formatRestDuration(data.durationSec)}
        </Text>
      </View>

      <Text style={[styles.stickerTitle, { color: tokens.inkBlack }]} numberOfLines={2}>
        {data.title}
      </Text>

      <View style={styles.metricsRow}>
        <View style={[styles.metricBox, { backgroundColor: tokens.inset }]}>
          <Text style={[styles.monoData, { color: tokens.inkBlack }]}>
            {volLabel} kg
          </Text>
          <Text style={[styles.caption, { color: tokens.inkSecondary }]}>
            Volumen
          </Text>
        </View>
        <View style={[styles.metricBox, { backgroundColor: tokens.inset }]}>
          <Text style={[styles.monoData, { color: tokens.inkBlack }]}>
            {data.exerciseCount}
          </Text>
          <Text style={[styles.caption, { color: tokens.inkSecondary }]}>
            Übungen
          </Text>
        </View>
        <View
          style={[
            styles.metricBox,
            { backgroundColor: tokens.accent.accentSubtleBg },
          ]}
        >
          <Text style={[styles.monoData, { color: tokens.accent.accentText }]}>
            {data.totalPrCount}
          </Text>
          <Text style={[styles.caption, { color: tokens.ink }]}>
            {data.totalPrCount === 1 ? 'Bestleistung' : 'Bestleistungen'}
          </Text>
        </View>
      </View>
    </View>
  );
}

export function StoryStickerOverlay({
  overlay,
}: {
  overlay: StoryOverlayPayload;
}) {
  if (!overlay.sticker) {
    return null;
  }
  switch (overlay.sticker.type) {
    case 'workout_summary':
      return <WorkoutSummarySticker data={overlay.sticker} />;
    case 'muscle_map':
      return <MuscleMapSticker data={overlay.sticker} />;
    case 'macro_ring':
      return <MacroRingSticker data={overlay.sticker} />;
    default:
      return null;
  }
}

const styles = StyleSheet.create({
  stickerCard: {
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.xs,
    width: '100%',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  eyebrow: {
    ...typography.badge,
    letterSpacing: 1,
  },
  stickerTitle: {
    ...typography.headingMd,
  },
  svgCenter: {
    alignItems: 'center',
    paddingVertical: spacing.xxs,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 3,
    borderRadius: radii.xs,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipText: {
    ...typography.monoCaption,
  },
  ringRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  ringWrap: {
    width: 104,
    height: 104,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringPct: {
    ...typography.monoData,
  },
  macroStatsCol: {
    flex: 1,
    gap: 2,
  },
  macroLine: {
    paddingTop: 4,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  metricBox: {
    flex: 1,
    borderRadius: radii.md,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
    gap: 2,
  },
  monoHero: {
    ...typography.monoHero,
  },
  monoData: {
    ...typography.monoData,
  },
  monoCaption: {
    ...typography.monoCaption,
  },
  caption: {
    ...typography.caption,
  },
});
