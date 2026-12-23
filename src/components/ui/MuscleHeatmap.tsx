import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Rect } from 'react-native-svg';

import { MUSCLE_LABELS_DE, type MuscleGroup15 } from '@/domain/muscles';
import { radii, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

import { MuscleChip } from './Badges';

export interface MuscleSilhouetteProps {
  primarySet: ReadonlySet<MuscleGroup15>;
  secondarySet: ReadonlySet<MuscleGroup15>;
  baseFill: string;
  primaryFill: string;
  secondaryFill: string;
  secondaryOpacity?: number;
  secondaryStroke?: string;
  outlineStroke: string;
  width?: number;
  height?: number;
}

/**
 * Shared front & back SVG muscle silhouette covering all 15 `MuscleGroup15` zones.
 * Reused by `StoryStickers` and `ExerciseDetailSheet`.
 */
export function MuscleSilhouette({
  primarySet,
  secondarySet,
  baseFill,
  primaryFill,
  secondaryFill,
  secondaryOpacity = 1,
  secondaryStroke,
  outlineStroke,
  width = 212,
  height = 156,
}: MuscleSilhouetteProps) {
  const propsFor = (m: MuscleGroup15) => {
    if (primarySet.has(m)) {
      return { fill: primaryFill, fillOpacity: 1 };
    }
    if (secondarySet.has(m)) {
      return {
        fill: secondaryFill,
        fillOpacity: secondaryOpacity,
        ...(secondaryStroke
          ? { stroke: secondaryStroke, strokeWidth: 0.9 }
          : {}),
      };
    }
    return { fill: baseFill, fillOpacity: 1 };
  };

  return (
    <Svg width={width} height={height} viewBox="0 0 212 156">
      {/* FRONT FIGURE (left half: x 0..100) */}
      <G>
        <Circle cx={50} cy={14} r={9} fill={baseFill} stroke={outlineStroke} strokeWidth={1} />
        {/* Side & Front Delts */}
        <Rect x={24} y={27} width={9} height={13} rx={4} {...propsFor('side_delts')} />
        <Rect x={67} y={27} width={9} height={13} rx={4} {...propsFor('side_delts')} />
        <Rect x={31} y={27} width={8} height={12} rx={3} {...propsFor('front_delts')} />
        <Rect x={61} y={27} width={8} height={12} rx={3} {...propsFor('front_delts')} />
        {/* Chest */}
        <Rect x={38} y={28} width={24} height={16} rx={4} {...propsFor('chest')} />
        {/* Biceps & Forearms */}
        <Rect x={24} y={42} width={8} height={18} rx={3} {...propsFor('biceps')} />
        <Rect x={68} y={42} width={8} height={18} rx={3} {...propsFor('biceps')} />
        <Rect x={23} y={62} width={8} height={18} rx={3} {...propsFor('forearms')} />
        <Rect x={69} y={62} width={8} height={18} rx={3} {...propsFor('forearms')} />
        {/* Abs */}
        <Rect x={40} y={46} width={20} height={28} rx={4} {...propsFor('abs')} />
        {/* Quads */}
        <Rect x={36} y={77} width={12} height={36} rx={5} {...propsFor('quads')} />
        <Rect x={52} y={77} width={12} height={36} rx={5} {...propsFor('quads')} />
        {/* Calves (front lower legs) */}
        <Rect x={37} y={116} width={10} height={30} rx={4} {...propsFor('calves')} />
        <Rect x={53} y={116} width={10} height={30} rx={4} {...propsFor('calves')} />
      </G>

      {/* BACK FIGURE (right half: x 112..212) */}
      <G>
        <Circle cx={162} cy={14} r={9} fill={baseFill} stroke={outlineStroke} strokeWidth={1} />
        {/* Rear Delts */}
        <Rect x={136} y={27} width={10} height={12} rx={4} {...propsFor('rear_delts')} />
        <Rect x={178} y={27} width={10} height={12} rx={4} {...propsFor('rear_delts')} />
        {/* Upper Back */}
        <Rect x={148} y={26} width={28} height={16} rx={4} {...propsFor('upper_back')} />
        {/* Lats */}
        <Rect x={145} y={43} width={12} height={18} rx={3} {...propsFor('lats')} />
        <Rect x={167} y={43} width={12} height={18} rx={3} {...propsFor('lats')} />
        {/* Lower Back */}
        <Rect x={155} y={55} width={14} height={16} rx={3} {...propsFor('lower_back')} />
        {/* Triceps & Forearms */}
        <Rect x={136} y={41} width={8} height={19} rx={3} {...propsFor('triceps')} />
        <Rect x={180} y={41} width={8} height={19} rx={3} {...propsFor('triceps')} />
        <Rect x={135} y={62} width={8} height={18} rx={3} {...propsFor('forearms')} />
        <Rect x={181} y={62} width={8} height={18} rx={3} {...propsFor('forearms')} />
        {/* Glutes */}
        <Rect x={147} y={73} width={30} height={16} rx={6} {...propsFor('glutes')} />
        {/* Hamstrings */}
        <Rect x={148} y={91} width={12} height={24} rx={4} {...propsFor('hamstrings')} />
        <Rect x={164} y={91} width={12} height={24} rx={4} {...propsFor('hamstrings')} />
        {/* Calves */}
        <Rect x={149} y={118} width={10} height={28} rx={4} {...propsFor('calves')} />
        <Rect x={165} y={118} width={10} height={28} rx={4} {...propsFor('calves')} />
      </G>
    </Svg>
  );
}

export interface MuscleHeatmapProps {
  primaryMuscles: readonly MuscleGroup15[];
  secondaryMuscles: readonly MuscleGroup15[];
}

/**
 * Front/back muscle heatmap with legend and explicitly labeled primary &
 * secondary muscle lists underneath (German names via `MUSCLE_LABELS_DE`).
 */
export function MuscleHeatmap({
  primaryMuscles,
  secondaryMuscles,
}: MuscleHeatmapProps) {
  const { tokens } = useTheme();
  const primarySet = new Set<MuscleGroup15>(primaryMuscles);
  const secondarySet = new Set<MuscleGroup15>(
    secondaryMuscles.filter((m) => !primarySet.has(m)),
  );
  const uniqueSecondary = Array.from(secondarySet);

  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.heatmapCard,
          {
            backgroundColor: tokens.inset,
            borderColor: tokens.hairline,
          },
        ]}
      >
        <View style={styles.svgWrap}>
          <MuscleSilhouette
            primarySet={primarySet}
            secondarySet={secondarySet}
            baseFill={tokens.card}
            primaryFill={tokens.accent.accentFill}
            secondaryFill={tokens.accent.accentFill}
            secondaryOpacity={0.35}
            secondaryStroke={tokens.accent.accentBorder}
            outlineStroke={tokens.hairlineStrong}
            width={236}
            height={174}
          />
          <View style={styles.sideLabels}>
            <Text style={[styles.sideLabel, { color: tokens.inkSecondary }]}>
              Vorderseite
            </Text>
            <Text style={[styles.sideLabel, { color: tokens.inkSecondary }]}>
              Rückseite
            </Text>
          </View>
        </View>

        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View
              style={[
                styles.legendDot,
                { backgroundColor: tokens.accent.accentFill },
              ]}
            />
            <Text style={[styles.legendText, { color: tokens.ink }]}>
              Primär
            </Text>
          </View>
          <View style={styles.legendItem}>
            <View
              style={[
                styles.legendDot,
                {
                  backgroundColor: tokens.accent.accentSubtleBg,
                  borderColor: tokens.accent.accentBorder,
                  borderWidth: 1,
                },
              ]}
            />
            <Text style={[styles.legendText, { color: tokens.ink }]}>
              Sekundär
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.listSection}>
        <Text style={[styles.sectionLabel, { color: tokens.ink }]}>
          Primäre Muskeln
        </Text>
        {primaryMuscles.length > 0 ? (
          <View style={styles.chipWrap}>
            {primaryMuscles.map((m) => (
              <MuscleChip key={m} label={MUSCLE_LABELS_DE[m]} selected />
            ))}
          </View>
        ) : (
          <Text style={[styles.emptyText, { color: tokens.inkMuted }]}>
            Keine angegeben
          </Text>
        )}
      </View>

      <View style={styles.listSection}>
        <Text style={[styles.sectionLabel, { color: tokens.ink }]}>
          Sekundäre Muskeln
        </Text>
        {uniqueSecondary.length > 0 ? (
          <View style={styles.chipWrap}>
            {uniqueSecondary.map((m) => (
              <MuscleChip key={m} label={MUSCLE_LABELS_DE[m]} />
            ))}
          </View>
        ) : (
          <Text style={[styles.emptyText, { color: tokens.inkMuted }]}>
            Keine
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.sm,
  },
  heatmapCard: {
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    alignItems: 'center',
    gap: spacing.xs,
  },
  svgWrap: {
    alignItems: 'center',
    gap: 2,
  },
  sideLabels: {
    width: 236,
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  sideLabel: {
    ...typography.caption,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    paddingTop: 2,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: radii.full,
  },
  legendText: {
    ...typography.caption,
  },
  listSection: {
    gap: 6,
  },
  sectionLabel: {
    ...typography.label,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  emptyText: {
    ...typography.caption,
  },
});
