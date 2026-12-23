import { describe, expect, it } from 'vitest';

import mediaMap from '../../assets/data/exercise-media-map.json';
import catalog from '../../assets/data/exercisedb-v1-normalized.json';
import { resolveExerciseMedia } from '@/providers/exercise/exerciseMediaResolver';
import {
  DEFAULT_EXERCISE_MEDIA_SOURCE,
  isExerciseMediaSource,
} from '@/storage/keys';

describe('exerciseMediaResolver', () => {
  it('defaults to repdb and validates media source values strictly', () => {
    expect(DEFAULT_EXERCISE_MEDIA_SOURCE).toBe('repdb');
    expect(isExerciseMediaSource('repdb')).toBe(true);
    expect(isExerciseMediaSource('movekit')).toBe(true);
    expect(isExerciseMediaSource('exercisedb')).toBe(false);
    expect(isExerciseMediaSource(null)).toBe(false);
  });

  it('maps only valid catalog IDs with strong RepDB and MoveKit coverage', () => {
    const validIds = new Set(catalog.map((e) => e.id));
    const entries = Object.entries(mediaMap.byCatalogId);
    expect(entries.length).toBeGreaterThan(300);

    let repdbCount = 0;
    let movekitCount = 0;
    for (const [id, entry] of entries) {
      expect(validIds.has(id)).toBe(true);
      if ('r' in entry && Array.isArray(entry.r) && entry.r.length > 0) {
        repdbCount += 1;
      }
      if ('m' in entry && typeof entry.m === 'string' && entry.m.length > 0) {
        movekitCount += 1;
      }
    }
    expect(repdbCount).toBeGreaterThan(200);
    expect(movekitCount).toBeGreaterThan(200);
  });

  it('resolves barbell bench press to RepDB WebP loop and MoveKit MP4 video loop', () => {
    const benchId = 'EIeI8Vf';
    const fallbackGif = 'https://static.exercisedb.dev/media/EIeI8Vf.gif';

    const repdb = resolveExerciseMedia(benchId, fallbackGif, 'repdb');
    expect(repdb.sourceUsed).toBe('repdb');
    expect(repdb.detailKind).toBe('images_loop');
    expect(repdb.imageUrls.length).toBe(2);
    expect(repdb.thumbnailUrl).toContain('cdn.jsdelivr.net/gh/RepDB/exercise-dataset@main/');
    expect(repdb.videoUrl).toBeNull();

    const movekit = resolveExerciseMedia(benchId, fallbackGif, 'movekit');
    expect(movekit.sourceUsed).toBe('movekit');
    expect(movekit.detailKind).toBe('video_loop');
    expect(movekit.thumbnailUrl).toContain('previews.movekit.com/exercises/barbell-bench-press/poster-thumb.webp');
    expect(movekit.videoUrl).toContain('previews.movekit.com/exercises/barbell-bench-press/video.mp4');
  });

  it('falls back cleanly for unmapped catalog IDs and custom exercises', () => {
    const fallbackGif = 'https://static.exercisedb.dev/media/unknown.gif';
    const unmapped = resolveExerciseMedia('DOES_NOT_EXIST', fallbackGif, 'repdb');
    expect(unmapped.sourceUsed).toBe('exercisedb');
    expect(unmapped.detailKind).toBe('gif');
    expect(unmapped.thumbnailUrl).toBe(fallbackGif);

    const custom = resolveExerciseMedia(null, null, 'movekit');
    expect(custom.sourceUsed).toBe('none');
    expect(custom.detailKind).toBe('none');
    expect(custom.thumbnailUrl).toBeNull();
    expect(custom.videoUrl).toBeNull();
  });
});
