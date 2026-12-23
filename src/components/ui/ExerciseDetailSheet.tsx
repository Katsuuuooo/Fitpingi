import React, { forwardRef, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { LoadMode } from '@/db/schema';
import type { MuscleGroup15 } from '@/domain/muscles';
import { spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

import { LoadModeBadge } from './Badges';
import {
  BottomSheetShell,
  type BottomSheetModalHandle,
} from './BottomSheetShell';
import { ExerciseMediaStage } from './ExerciseMediaStage';
import { MuscleHeatmap } from './MuscleHeatmap';

export interface ExerciseDetailSheetData {
  id: string;
  catalogExerciseId: string | null;
  nameDe: string;
  nameEn?: string | null;
  equipment: string;
  defaultLoadMode?: LoadMode;
  primaryMuscles: MuscleGroup15[];
  secondaryMuscles: MuscleGroup15[];
  gifUrl: string | null;
  instructions: readonly string[];
}

export interface ExerciseDetailSheetProps {
  exercise: ExerciseDetailSheetData | null;
  footer?: ReactNode;
  onDismiss?: () => void;
}

/**
 * Reusable exercise detail modal built on `BottomSheetShell`.
 * Displays full looping media (RepDB / MoveKit Preview / GIF fallback),
 * a front/back muscle heatmap with primary & secondary muscles listed by name,
 * and step-by-step execution instructions.
 */
export const ExerciseDetailSheet = forwardRef<
  BottomSheetModalHandle,
  ExerciseDetailSheetProps
>(function ExerciseDetailSheet({ exercise, footer, onDismiss }, ref) {
  const { tokens } = useTheme();

  return (
    <BottomSheetShell
      ref={ref}
      title={exercise?.nameDe ?? 'Übungsdetails'}
      onDismiss={onDismiss}
    >
      {exercise ? (
        <View style={styles.body}>
          {exercise.defaultLoadMode || exercise.nameEn ? (
            <View style={styles.metaRow}>
              {exercise.defaultLoadMode ? (
                <LoadModeBadge loadMode={exercise.defaultLoadMode} />
              ) : null}
              {exercise.nameEn ? (
                <Text
                  style={[styles.metaText, { color: tokens.inkMuted }]}
                  numberOfLines={1}
                >
                  {exercise.nameEn}
                </Text>
              ) : null}
            </View>
          ) : null}

          <ExerciseMediaStage
            exerciseId={exercise.id}
            catalogExerciseId={exercise.catalogExerciseId}
            gifUrl={exercise.gifUrl}
            equipment={exercise.equipment}
            instructions={exercise.instructions}
            showInstructions={false}
          />

          <MuscleHeatmap
            primaryMuscles={exercise.primaryMuscles}
            secondaryMuscles={exercise.secondaryMuscles}
          />

          {exercise.instructions.length > 0 ? (
            <View style={styles.steps}>
              <Text style={[styles.stepsHeading, { color: tokens.ink }]}>
                Ausführung
              </Text>
              {exercise.instructions.slice(0, 6).map((step, idx) => (
                <View key={idx} style={styles.stepRow}>
                  <Text style={[styles.stepIndex, { color: tokens.inkMuted }]}>
                    {idx + 1}.
                  </Text>
                  <Text style={[styles.stepBody, { color: tokens.inkSecondary }]}>
                    {step}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          {footer}
        </View>
      ) : null}
    </BottomSheetShell>
  );
});

const styles = StyleSheet.create({
  body: {
    gap: spacing.sm,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexWrap: 'wrap',
  },
  metaText: {
    ...typography.caption,
    flexShrink: 1,
  },
  steps: {
    gap: 6,
  },
  stepsHeading: {
    ...typography.label,
  },
  stepRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    alignItems: 'flex-start',
  },
  stepIndex: {
    ...typography.monoCaption,
    width: 18,
    paddingTop: 2,
  },
  stepBody: {
    ...typography.bodySm,
    flex: 1,
  },
});
