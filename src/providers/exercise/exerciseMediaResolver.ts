import rawMediaMap from '../../../assets/data/exercise-media-map.json';
import type { ExerciseMediaSource } from '../../storage/keys';

interface MediaMapEntry {
  /** RepDB flat WebP relative paths (1 = main, 2 = [start, peak]). */
  r?: string[];
  /** MoveKit preview slug. */
  m?: string;
}

interface MediaMapFile {
  version: number;
  repdbBaseUrl: string;
  movekitBaseUrl: string;
  byCatalogId: Record<string, MediaMapEntry>;
}

const mediaMap = rawMediaMap as MediaMapFile;

export interface ResolvedExerciseMedia {
  sourceUsed: 'repdb' | 'movekit' | 'exercisedb' | 'none';
  thumbnailUrl: string | null;
  thumbnailCacheKey: string | null;
  detailKind: 'images_loop' | 'video_loop' | 'gif' | 'none';
  /** 1 or 2 image URLs for `images_loop` or `gif` (also poster for `video_loop`). */
  imageUrls: string[];
  imageCacheKeys: string[];
  videoUrl: string | null;
  videoCacheKey: string | null;
}

const EMPTY_MEDIA: ResolvedExerciseMedia = {
  sourceUsed: 'none',
  thumbnailUrl: null,
  thumbnailCacheKey: null,
  detailKind: 'none',
  imageUrls: [],
  imageCacheKeys: [],
  videoUrl: null,
  videoCacheKey: null,
};

function sanitizePart(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '');
}

function buildRepdbMedia(catalogId: string, relPaths: string[]): ResolvedExerciseMedia | null {
  const cleaned = relPaths.filter((p) => typeof p === 'string' && p.length > 0);
  if (cleaned.length === 0) {
    return null;
  }
  const safeId = sanitizePart(catalogId);
  const imageUrls = cleaned.map((rel) => `${mediaMap.repdbBaseUrl}${rel.replace(/^\/+/, '')}`);
  const imageCacheKeys = cleaned.map((_, idx) => `repdb_${safeId}_${idx}.webp`);
  return {
    sourceUsed: 'repdb',
    thumbnailUrl: imageUrls[0],
    thumbnailCacheKey: imageCacheKeys[0],
    detailKind: 'images_loop',
    imageUrls,
    imageCacheKeys,
    videoUrl: null,
    videoCacheKey: null,
  };
}

function buildMovekitMedia(slug: string): ResolvedExerciseMedia | null {
  const trimmed = slug.trim();
  if (!trimmed) {
    return null;
  }
  const safeSlug = sanitizePart(trimmed);
  const posterThumbUrl = `${mediaMap.movekitBaseUrl}${trimmed}/poster-thumb.webp`;
  const posterUrl = `${mediaMap.movekitBaseUrl}${trimmed}/poster.webp`;
  const videoUrl = `${mediaMap.movekitBaseUrl}${trimmed}/video.mp4`;
  return {
    sourceUsed: 'movekit',
    thumbnailUrl: posterThumbUrl,
    thumbnailCacheKey: `movekit_${safeSlug}_thumb.webp`,
    detailKind: 'video_loop',
    imageUrls: [posterUrl],
    imageCacheKeys: [`movekit_${safeSlug}_poster.webp`],
    videoUrl,
    videoCacheKey: `movekit_${safeSlug}_video.mp4`,
  };
}

function buildGifFallback(catalogId: string | null, fallbackGifUrl: string | null): ResolvedExerciseMedia {
  if (!fallbackGifUrl || !fallbackGifUrl.startsWith('https://')) {
    return EMPTY_MEDIA;
  }
  const safeId = sanitizePart(catalogId ?? 'ext');
  const cacheKey = `${safeId}.gif`;
  return {
    sourceUsed: 'exercisedb',
    thumbnailUrl: fallbackGifUrl,
    thumbnailCacheKey: cacheKey,
    detailKind: 'gif',
    imageUrls: [fallbackGifUrl],
    imageCacheKeys: [cacheKey],
    videoUrl: null,
    videoCacheKey: null,
  };
}

/**
 * Pure media resolver for Fitpingi's catalog exercises.
 *
 * Fallback chain:
 * - `repdb`: RepDB flat WebP → ExerciseDB GIF → none
 * - `movekit`: MoveKit 480p preview MP4 → RepDB flat WebP → ExerciseDB GIF → none
 */
export function resolveExerciseMedia(
  catalogExerciseId: string | null,
  fallbackGifUrl: string | null,
  preferredSource: ExerciseMediaSource,
): ResolvedExerciseMedia {
  const entry = catalogExerciseId ? mediaMap.byCatalogId[catalogExerciseId] : undefined;

  if (preferredSource === 'movekit') {
    if (entry?.m) {
      const movekit = buildMovekitMedia(entry.m);
      if (movekit) {
        return movekit;
      }
    }
    if (catalogExerciseId && entry?.r) {
      const repdb = buildRepdbMedia(catalogExerciseId, entry.r);
      if (repdb) {
        return repdb;
      }
    }
    return buildGifFallback(catalogExerciseId, fallbackGifUrl);
  }

  // Default: RepDB
  if (catalogExerciseId && entry?.r) {
    const repdb = buildRepdbMedia(catalogExerciseId, entry.r);
    if (repdb) {
      return repdb;
    }
  }
  return buildGifFallback(catalogExerciseId, fallbackGifUrl);
}
