import { Dumbbell } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import {
  getCachedExerciseGifUri,
  resolveOrCacheExerciseGif,
} from '@/providers/exercise/exerciseMediaCache';
import { radii, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

export interface ExerciseMediaStageProps {
  exerciseId: string;
  gifUrl: string | null;
  equipment: string;
  instructions: readonly string[];
}

/**
 * Neutral framed media stage (`DESIGN.md` §6.4).
 * Resolves local cached GIF first; loads lazily when online; shows monochrome
 * fallback immediately when offline so workout flows never block.
 */
export function ExerciseMediaStage({
  exerciseId,
  gifUrl,
  equipment,
  instructions,
}: ExerciseMediaStageProps) {
  const { tokens } = useTheme();
  const [downloaded, setDownloaded] = useState<{
    exerciseId: string;
    uri: string;
  } | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);

  const cachedUri = getCachedExerciseGifUri(exerciseId);
  const localUri =
    cachedUri ?? (downloaded?.exerciseId === exerciseId ? downloaded.uri : null);
  const imageError = failedId === exerciseId;

  useEffect(() => {
    if (cachedUri || !gifUrl) {
      return;
    }
    let active = true;
    void resolveOrCacheExerciseGif(exerciseId, gifUrl).then((uri) => {
      if (active && uri) {
        setDownloaded({ exerciseId, uri });
      }
    });
    return () => {
      active = false;
    };
  }, [cachedUri, exerciseId, gifUrl]);

  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.stage,
          {
            backgroundColor: tokens.inset,
            borderColor: tokens.hairline,
          },
        ]}
      >
        {localUri && !imageError ? (
          <Image
            source={{ uri: localUri }}
            style={styles.gif}
            resizeMode="contain"
            onError={() => setFailedId(exerciseId)}
          />
        ) : (
          <View style={styles.fallback}>
            <Dumbbell size={40} strokeWidth={1.5} color={tokens.inkMuted} />
            <Text style={[styles.fallbackText, { color: tokens.inkMuted }]}>
              Offline-Vorschau · {equipment}
            </Text>
          </View>
        )}
      </View>

      {instructions.length > 0 ? (
        <View style={styles.steps}>
          <Text style={[styles.stepsHeading, { color: tokens.ink }]}>
            Ausführung
          </Text>
          {instructions.slice(0, 6).map((step, idx) => (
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
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.sm,
  },
  stage: {
    height: 180,
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gif: {
    width: '100%',
    height: '100%',
  },
  fallback: {
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.md,
  },
  fallbackText: {
    ...typography.caption,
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
