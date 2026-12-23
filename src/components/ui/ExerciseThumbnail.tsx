import { Dumbbell } from 'lucide-react-native';
import React, { memo, useEffect, useMemo, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';

import {
  getCachedMediaUri,
  resolveOrCacheMedia,
} from '@/providers/exercise/exerciseMediaCache';
import { resolveExerciseMedia } from '@/providers/exercise/exerciseMediaResolver';
import { useExerciseMediaSource } from '@/providers/exercise/useExerciseMediaSource';
import { radii } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';

export interface ExerciseThumbnailProps {
  catalogExerciseId: string | null;
  fallbackGifUrl?: string | null;
  size?: number;
}

/**
 * Compact square framed exercise thumbnail shown to the left of an exercise
 * name in active workouts and template editors. Resolves RepDB (default) or
 * MoveKit Preview (toggleable in Settings), caches locally for offline use,
 * and falls back immediately to a monochrome `Dumbbell` icon.
 */
export const ExerciseThumbnail = memo(function ExerciseThumbnail({
  catalogExerciseId,
  fallbackGifUrl = null,
  size = 44,
}: ExerciseThumbnailProps) {
  const { tokens } = useTheme();
  const [mediaSource] = useExerciseMediaSource();

  const resolved = useMemo(
    () => resolveExerciseMedia(catalogExerciseId, fallbackGifUrl, mediaSource),
    [catalogExerciseId, fallbackGifUrl, mediaSource],
  );

  const cacheKey = resolved.thumbnailCacheKey;
  const remoteUrl = resolved.thumbnailUrl;
  const cachedUri = cacheKey ? getCachedMediaUri(cacheKey) : null;

  const [downloaded, setDownloaded] = useState<{
    key: string;
    uri: string;
  } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!cacheKey || !remoteUrl || cachedUri) {
      return;
    }
    let active = true;
    void resolveOrCacheMedia(cacheKey, remoteUrl).then((uri) => {
      if (active && uri) {
        setDownloaded({ key: cacheKey, uri });
      }
    });
    return () => {
      active = false;
    };
  }, [cacheKey, cachedUri, remoteUrl]);

  const localUri =
    cachedUri ?? (downloaded?.key === cacheKey ? downloaded.uri : null);
  const hasFailed = cacheKey !== null && failedKey === cacheKey;
  const showImage = Boolean(localUri) && !hasFailed;

  return (
    <View
      style={[
        styles.frame,
        {
          width: size,
          height: size,
          borderRadius: radii.sm,
          backgroundColor: showImage ? '#FFFFFF' : tokens.inset,
          borderColor: tokens.hairlineStrong,
        },
      ]}
    >
      {showImage ? (
        <Image
          source={{ uri: localUri! }}
          style={styles.img}
          resizeMode="contain"
          onError={() => {
            if (cacheKey) {
              setFailedKey(cacheKey);
            }
          }}
        />
      ) : (
        <Dumbbell
          size={Math.round(size * 0.45)}
          strokeWidth={1.6}
          color={tokens.inkMuted}
        />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  frame: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  img: {
    width: '100%',
    height: '100%',
  },
});
