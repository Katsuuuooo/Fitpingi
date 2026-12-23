import { useVideoPlayer, VideoView } from 'expo-video';
import { Dumbbell } from 'lucide-react-native';
import React, { useEffect, useMemo, useState } from 'react';
import { Image, Platform, StyleSheet, Text, View } from 'react-native';

import {
  getCachedMediaUri,
  resolveOrCacheMedia,
} from '@/providers/exercise/exerciseMediaCache';
import { resolveExerciseMedia } from '@/providers/exercise/exerciseMediaResolver';
import { useExerciseMediaSource } from '@/providers/exercise/useExerciseMediaSource';
import { radii, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

export interface ExerciseMediaStageProps {
  exerciseId: string;
  /** Optional explicit catalog ID (defaults to `exerciseId` when null/omitted). */
  catalogExerciseId?: string | null;
  gifUrl: string | null;
  equipment: string;
  instructions: readonly string[];
  /** Set `false` when instructions are rendered separately (e.g. `ExerciseDetailSheet`). */
  showInstructions?: boolean;
}

const SOURCE_LABELS: Readonly<
  Record<'repdb' | 'movekit' | 'exercisedb', string | null>
> = {
  repdb: 'RepDB',
  movekit: null,
  exercisedb: 'ExerciseDB',
};

const REPDB_LOOP_INTERVAL_MS = 1100;

function LoopingVideoStage({
  uri,
  posterUri,
  onError,
}: {
  uri: string;
  posterUri: string | null;
  onError: () => void;
}) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = true;
    instance.muted = true;
    instance.audioMixingMode = 'mixWithOthers';
    instance.play();
  });

  useEffect(() => {
    const sub = player.addListener('statusChange', (event) => {
      if (event.status === 'error') {
        onError();
      }
    });
    return () => {
      sub.remove();
    };
  }, [onError, player]);

  return (
    <View style={styles.mediaFill}>
      {posterUri ? (
        <Image
          source={{ uri: posterUri }}
          style={styles.mediaAbs}
          resizeMode="contain"
        />
      ) : null}
      <VideoView
        player={player}
        contentFit="contain"
        nativeControls={false}
        fullscreenOptions={{ enable: false }}
        allowsPictureInPicture={false}
        style={styles.mediaAbs}
      />
    </View>
  );
}

/**
 * Neutral framed media stage (`DESIGN.md` §6.4).
 * Supports:
 * - RepDB free 512px WebP stills looping cleanly between start & peak frames
 * - MoveKit 480p watermarked MP4 preview looping via `expo-video` (muted, mixes with music)
 * - ExerciseDB v1 GIF fallback
 * - Monochrome silhouette fallback when offline/unavailable
 */
export function ExerciseMediaStage({
  exerciseId,
  catalogExerciseId,
  gifUrl,
  equipment,
  instructions,
  showInstructions = true,
}: ExerciseMediaStageProps) {
  const { tokens } = useTheme();
  const [mediaSource] = useExerciseMediaSource();

  const resolvedCatalogId =
    catalogExerciseId === undefined ? exerciseId : catalogExerciseId;

  const resolved = useMemo(
    () => resolveExerciseMedia(resolvedCatalogId, gifUrl, mediaSource),
    [gifUrl, mediaSource, resolvedCatalogId],
  );

  const [downloadedMap, setDownloadedMap] = useState<Record<string, string>>({});
  const [failedKeys, setFailedKeys] = useState<Record<string, boolean>>({});
  const [frameIndex, setFrameIndex] = useState(0);

  // Cache images (RepDB frames, MoveKit poster, or ExerciseDB GIF)
  useEffect(() => {
    let active = true;
    resolved.imageUrls.forEach((url, idx) => {
      const key = resolved.imageCacheKeys[idx];
      if (!key || getCachedMediaUri(key)) {
        return;
      }
      void resolveOrCacheMedia(key, url).then((uri) => {
        if (active && uri) {
          setDownloadedMap((prev) => (prev[key] === uri ? prev : { ...prev, [key]: uri }));
        }
      });
    });
    return () => {
      active = false;
    };
  }, [resolved]);

  // Cache MoveKit MP4 video
  useEffect(() => {
    if (
      resolved.detailKind !== 'video_loop' ||
      !resolved.videoUrl ||
      !resolved.videoCacheKey ||
      Platform.OS === 'web'
    ) {
      return;
    }
    const key = resolved.videoCacheKey;
    if (getCachedMediaUri(key)) {
      return;
    }
    let active = true;
    void resolveOrCacheMedia(key, resolved.videoUrl).then((uri) => {
      if (active && uri) {
        setDownloadedMap((prev) => (prev[key] === uri ? prev : { ...prev, [key]: uri }));
      }
    });
    return () => {
      active = false;
    };
  }, [resolved]);

  const imageUris = resolved.imageCacheKeys.map((key) => {
    const uri = getCachedMediaUri(key) ?? downloadedMap[key] ?? null;
    return uri && !failedKeys[key] ? uri : null;
  });

  const activeImageUris = imageUris.filter((u): u is string => Boolean(u));
  const videoKey = resolved.videoCacheKey;
  const localVideoUri =
    videoKey && !failedKeys[videoKey]
      ? getCachedMediaUri(videoKey) ?? downloadedMap[videoKey] ?? null
      : null;

  // Loop between RepDB start/peak frames without flicker
  useEffect(() => {
    if (resolved.detailKind !== 'images_loop' || activeImageUris.length < 2) {
      return;
    }
    const timer = setInterval(() => {
      setFrameIndex((prev) => (prev + 1) % activeImageUris.length);
    }, REPDB_LOOP_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [activeImageUris.length, resolved.detailKind, resolvedCatalogId, mediaSource]);

  const markFailed = (key: string | null) => {
    if (!key) return;
    setFailedKeys((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  const canPlayVideo =
    resolved.detailKind === 'video_loop' &&
    Platform.OS !== 'web' &&
    Boolean(localVideoUri);
  const hasAnyVisual = canPlayVideo || activeImageUris.length > 0;
  const sourceBadge =
    resolved.sourceUsed !== 'none' ? SOURCE_LABELS[resolved.sourceUsed] : null;
  const showFrameBadge =
    resolved.detailKind === 'images_loop' && activeImageUris.length > 1;
  const showBadgeRow = hasAnyVisual && (Boolean(sourceBadge) || showFrameBadge);

  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.stage,
          {
            backgroundColor: hasAnyVisual ? '#FFFFFF' : tokens.inset,
            borderColor: tokens.hairline,
          },
        ]}
      >
        {canPlayVideo ? (
          <LoopingVideoStage
            uri={localVideoUri!}
            posterUri={activeImageUris[0] ?? null}
            onError={() => markFailed(videoKey)}
          />
        ) : resolved.detailKind === 'images_loop' && activeImageUris.length > 0 ? (
          <View style={styles.mediaFill}>
            {activeImageUris.map((uri, idx) => (
              <Image
                key={uri}
                source={{ uri }}
                style={[
                  styles.mediaAbs,
                  { opacity: idx === frameIndex % activeImageUris.length ? 1 : 0 },
                ]}
                resizeMode="contain"
                onError={() => markFailed(resolved.imageCacheKeys[idx] ?? null)}
              />
            ))}
          </View>
        ) : activeImageUris.length > 0 ? (
          <Image
            source={{ uri: activeImageUris[0] }}
            style={styles.media}
            resizeMode="contain"
            onError={() => markFailed(resolved.imageCacheKeys[0] ?? null)}
          />
        ) : (
          <View style={styles.fallback}>
            <Dumbbell size={40} strokeWidth={1.5} color={tokens.inkMuted} />
            <Text style={[styles.fallbackText, { color: tokens.inkMuted }]}>
              Offline-Vorschau · {equipment}
            </Text>
          </View>
        )}

        {showBadgeRow ? (
          <View style={styles.badgeRow}>
            {sourceBadge ? (
              <View style={styles.sourceBadge}>
                <Text style={styles.sourceBadgeText}>{sourceBadge}</Text>
              </View>
            ) : null}
            {showFrameBadge ? (
              <View style={styles.sourceBadge}>
                <Text style={styles.sourceBadgeText}>
                  {(frameIndex % activeImageUris.length) + 1}/{activeImageUris.length}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>

      {showInstructions && instructions.length > 0 ? (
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
    height: 220,
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaFill: {
    width: '100%',
    height: '100%',
    position: 'relative',
  },
  mediaAbs: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  media: {
    width: '100%',
    height: '100%',
  },
  badgeRow: {
    position: 'absolute',
    right: spacing.xs,
    bottom: spacing.xs,
    flexDirection: 'row',
    gap: 4,
  },
  sourceBadge: {
    backgroundColor: 'rgba(10,10,10,0.72)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.xs,
  },
  sourceBadgeText: {
    ...typography.badge,
    color: '#FFFFFF',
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
