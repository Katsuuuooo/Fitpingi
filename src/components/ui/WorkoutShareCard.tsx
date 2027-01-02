import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PrBadge } from '@/components/ui/Badges';
import { MuscleHeatmap } from '@/components/ui/MuscleHeatmap';
import { formatRestDuration } from '@/domain/workouts/prAndVolume';
import type { SessionSummaryDetail } from '@/features/workouts/workoutRepo';
import { radii, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

export interface WorkoutShareCardProps {
  summary: SessionSummaryDetail;
  /** When true (e.g. during PNG export/share), displays every exercise with no collapse limit. */
  forceShowAllExercises?: boolean;
}

const MAX_SHARED_EXERCISES = 5;

function formatVolumeDe(kg: number): string {
  return String(Math.round(kg * 10) / 10).replace('.', ',');
}

/**
 * Monochrome + accent Swiss editorial workout summary card designed for
 * clean PNG capture via `react-native-view-shot`.
 */
export function WorkoutShareCard({
  summary,
  forceShowAllExercises = false,
}: WorkoutShareCardProps) {
  const { tokens } = useTheme();
  const [expanded, setExpanded] = useState(false);
  const showAll = forceShowAllExercises || expanded;
  const visibleExercises = showAll
    ? summary.exercises
    : summary.exercises.slice(0, MAX_SHARED_EXERCISES);
  const remainingCount = Math.max(
    0,
    summary.exercises.length - MAX_SHARED_EXERCISES,
  );

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: tokens.card,
          borderColor: tokens.hairlineStrong,
        },
      ]}
    >
      <View
        style={[styles.topBar, { borderBottomColor: tokens.hairline }]}
      >
        <Text style={[styles.brandMark, { color: tokens.accent.accentText }]}>
          FITPINGI
        </Text>
        <Text style={[styles.metaMono, { color: tokens.inkSecondary }]}>
          {summary.logicalDate} · {formatRestDuration(summary.durationSec)}
        </Text>
      </View>

      <Text style={[styles.title, { color: tokens.inkBlack }]} numberOfLines={2}>
        {summary.title}
      </Text>

      <View style={styles.metricsGrid}>
        <View
          style={[
            styles.metricCell,
            {
              backgroundColor: tokens.inset,
              borderColor: tokens.hairline,
            },
          ]}
        >
          <Text style={[styles.metricValue, { color: tokens.inkBlack }]}>
            {formatVolumeDe(summary.totalVolumeKg)}
          </Text>
          <Text style={[styles.metricLabel, { color: tokens.inkSecondary }]}>
            Volumen (kg)
          </Text>
        </View>

        <View
          style={[
            styles.metricCell,
            {
              backgroundColor: tokens.inset,
              borderColor: tokens.hairline,
            },
          ]}
        >
          <Text style={[styles.metricValue, { color: tokens.inkBlack }]}>
            {summary.exerciseCount}
          </Text>
          <Text style={[styles.metricLabel, { color: tokens.inkSecondary }]}>
            Übungen
          </Text>
        </View>

        <View
          style={[
            styles.metricCell,
            {
              backgroundColor:
                summary.totalPrCount > 0
                  ? tokens.accent.accentSubtleBg
                  : tokens.inset,
              borderColor:
                summary.totalPrCount > 0
                  ? tokens.accent.accentBorder
                  : tokens.hairline,
            },
          ]}
        >
          <Text
            style={[
              styles.metricValue,
              {
                color:
                  summary.totalPrCount > 0
                    ? tokens.accent.accentText
                    : tokens.inkBlack,
              },
            ]}
          >
            {summary.totalPrCount}
          </Text>
          <Text
            style={[
              styles.metricLabel,
              {
                color:
                  summary.totalPrCount > 0
                    ? tokens.ink
                    : tokens.inkSecondary,
              },
            ]}
          >
            {summary.totalPrCount === 1 ? 'Bestleistung' : 'Bestleistungen'}
          </Text>
        </View>
      </View>

      {visibleExercises.length > 0 ? (
        <View
          style={[styles.exerciseList, { borderTopColor: tokens.hairline }]}
        >
          {visibleExercises.map((ex) => (
            <View
              key={ex.id}
              style={[
                styles.exerciseRow,
                { borderBottomColor: tokens.hairline },
              ]}
            >
              <View style={styles.exerciseTop}>
                <Text
                  style={[styles.exerciseName, { color: tokens.ink }]}
                  numberOfLines={1}
                >
                  {ex.name}
                </Text>
                <Text style={[styles.metaMono, { color: tokens.inkSecondary }]}>
                  {ex.completedBlocks}/{ex.totalBlocks}
                  {ex.volumeKg !== null ? ` · ${formatVolumeDe(ex.volumeKg)} kg` : ''}
                </Text>
              </View>
              {ex.prs.length > 0 ? (
                <View style={styles.prRow}>
                  {ex.prs.slice(0, 2).map((pr, idx) => (
                    <PrBadge key={`${pr.metric}-${idx}`} pr={pr} />
                  ))}
                </View>
              ) : null}
            </View>
          ))}
          {remainingCount > 0 && !forceShowAllExercises ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                expanded
                  ? 'Weniger Übungen anzeigen'
                  : `${remainingCount} weitere Übungen anzeigen`
              }
              onPress={() => setExpanded((prev) => !prev)}
              style={({ pressed }) => ({
                paddingTop: spacing.xs,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Text style={[styles.moreHint, { color: tokens.accent.accentText }]}>
                {expanded
                  ? 'Weniger anzeigen'
                  : `+${remainingCount} weitere ${remainingCount === 1 ? 'Übung' : 'Übungen'} anzeigen`}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {summary.primaryMuscles.length > 0 ||
      summary.secondaryMuscles.length > 0 ? (
        <View style={[styles.heatmapWrap, { borderTopColor: tokens.hairline }]}>
          <MuscleHeatmap
            primaryMuscles={summary.primaryMuscles}
            secondaryMuscles={summary.secondaryMuscles}
            muscleIntensities={summary.muscleIntensities}
            compact
            size="sm"
            showSideLabels
            showIntensityScale
            showLegend={false}
            showLists={false}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
    paddingBottom: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  brandMark: {
    ...typography.badge,
    letterSpacing: 1.4,
  },
  metaMono: {
    ...typography.monoCaption,
  },
  title: {
    ...typography.headingLg,
  },
  metricsGrid: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  metricCell: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
    gap: 2,
  },
  metricValue: {
    ...typography.monoHero,
  },
  metricLabel: {
    ...typography.caption,
  },
  exerciseList: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  exerciseRow: {
    paddingVertical: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  exerciseTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  exerciseName: {
    ...typography.label,
    flex: 1,
  },
  prRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  moreHint: {
    ...typography.monoCaption,
    textAlign: 'center',
  },
  heatmapWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.sm,
    alignItems: 'center',
  },
});
