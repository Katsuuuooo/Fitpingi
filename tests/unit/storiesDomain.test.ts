import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  buildStoryOverlayPayload,
  computeMacroRingProgress,
  formatStoryAgeDe,
  groupStoriesByAuthor,
  isStoryActive,
  isStoryBackgroundToken,
  parseStoryOverlayPayload,
  resolveStoryViewerNavigation,
  STORY_TTL_MS,
  type StoryRecord,
} from '@/domain/social/storiesDomain';

const NOW_MS = Date.parse('2026-12-21T12:00:00.000Z');

function makeStory(overrides: Partial<StoryRecord>): StoryRecord {
  const userId = overrides.userId ?? 'friend-a';
  return {
    id: overrides.id ?? 'story-1',
    userId,
    storyType: overrides.storyType ?? 'text',
    storageObjectPath: overrides.storageObjectPath ?? null,
    signedImageUrl: overrides.signedImageUrl ?? null,
    backgroundToken: overrides.backgroundToken ?? 'monochrome_dark',
    overlay: overrides.overlay ?? { version: 1, sticker: null },
    caption: overrides.caption ?? 'Push Day fertig',
    createdAt: overrides.createdAt ?? '2026-12-21T10:00:00.000Z',
    expiresAt:
      overrides.expiresAt ??
      new Date(NOW_MS + STORY_TTL_MS - 3_600_000).toISOString(),
    viewedByMe: overrides.viewedByMe ?? false,
    viewCount: overrides.viewCount ?? 0,
    author: overrides.author ?? {
      userId,
      handle: userId.replace('-', '_'),
      displayName: userId.toUpperCase(),
    },
  };
}

describe('Phase 3.2 Stories Domain', () => {
  it('validates StoryBackgroundToken and active 24h expiry window', () => {
    expect(isStoryBackgroundToken('monochrome_dark')).toBe(true);
    expect(isStoryBackgroundToken('monochrome_light')).toBe(true);
    expect(isStoryBackgroundToken('accent_subtle')).toBe(true);
    expect(isStoryBackgroundToken('accent_solid')).toBe(true);
    expect(isStoryBackgroundToken('neon_rainbow')).toBe(false);

    expect(isStoryActive('2026-12-21T12:00:01.000Z', NOW_MS)).toBe(true);
    expect(isStoryActive('2026-12-21T12:00:00.000Z', NOW_MS)).toBe(false);
    expect(isStoryActive('2026-12-21T11:59:59.000Z', NOW_MS)).toBe(false);
    expect(isStoryActive('not-a-date', NOW_MS)).toBe(false);
  });

  it('roundtrips all three sticker payload types safely and deduplicates invalid muscles', () => {
    const workoutOverlay = buildStoryOverlayPayload({
      type: 'workout_summary',
      title: 'Oberkörper A',
      logicalDate: '2026-12-21',
      durationSec: 3420,
      totalVolumeKg: 9850.5,
      exerciseCount: 6,
      totalPrCount: 2,
      trainingStreakDays: 14,
    });
    expect(parseStoryOverlayPayload(workoutOverlay)).toEqual(workoutOverlay);

    const parsedMuscle = parseStoryOverlayPayload({
      version: 1,
      sticker: {
        type: 'muscle_map',
        title: 'Push',
        primaryMuscles: ['chest', 'chest', 'invalid_muscle', 'front_delts'],
        secondaryMuscles: ['triceps', 'triceps', 'not_real'],
      },
    });
    expect(parsedMuscle).toEqual({
      version: 1,
      sticker: {
        type: 'muscle_map',
        title: 'Push',
        primaryMuscles: ['chest', 'front_delts'],
        secondaryMuscles: ['triceps'],
      },
    });

    const macroOverlay = buildStoryOverlayPayload({
      type: 'macro_ring',
      logicalDate: '2026-12-21',
      consumedKcal: 2150,
      targetKcal: 2600,
      proteinG: 175,
      carbsG: 230,
      fatG: 62,
    });
    expect(parseStoryOverlayPayload(macroOverlay)).toEqual(macroOverlay);

    // Malformed payloads never throw
    expect(parseStoryOverlayPayload(null)).toEqual({ version: 1, sticker: null });
    expect(parseStoryOverlayPayload('bad')).toEqual({ version: 1, sticker: null });
    expect(parseStoryOverlayPayload({ sticker: { type: 'unknown' } })).toEqual({
      version: 1,
      sticker: null,
    });
  });

  it('groups active stories: own first, unseen friends before seen friends, oldest->newest within author', () => {
    const expired = makeStory({
      id: 'expired',
      userId: 'friend-expired',
      expiresAt: '2026-12-21T11:59:00.000Z',
    });
    const ownLate = makeStory({
      id: 'own-2',
      userId: 'me',
      createdAt: '2026-12-21T11:30:00.000Z',
    });
    const ownEarly = makeStory({
      id: 'own-1',
      userId: 'me',
      createdAt: '2026-12-21T09:00:00.000Z',
    });
    const friendSeen = makeStory({
      id: 'seen-1',
      userId: 'friend-seen',
      createdAt: '2026-12-21T11:55:00.000Z',
      viewedByMe: true,
    });
    const friendUnseenOlder = makeStory({
      id: 'unseen-1',
      userId: 'friend-unseen',
      createdAt: '2026-12-21T10:15:00.000Z',
      viewedByMe: false,
    });

    const groups = groupStoriesByAuthor(
      [expired, friendSeen, ownLate, friendUnseenOlder, ownEarly],
      'me',
      NOW_MS,
    );

    expect(groups.map((g) => g.author.userId)).toEqual([
      'me',
      'friend-unseen',
      'friend-seen',
    ]);
    expect(groups[0].isOwn).toBe(true);
    expect(groups[0].hasUnseen).toBe(false);
    expect(groups[0].stories.map((s) => s.id)).toEqual(['own-1', 'own-2']);
    expect(groups[1].hasUnseen).toBe(true);
    expect(groups[2].hasUnseen).toBe(false);
  });

  it('resolves deterministic tap-left/tap-right/auto-advance viewer navigation', () => {
    const groups = groupStoriesByAuthor(
      [
        makeStory({ id: 'me-1', userId: 'me', createdAt: '2026-12-21T08:00:00.000Z' }),
        makeStory({ id: 'me-2', userId: 'me', createdAt: '2026-12-21T09:00:00.000Z' }),
        makeStory({
          id: 'f-1',
          userId: 'friend-1',
          createdAt: '2026-12-21T10:00:00.000Z',
        }),
      ],
      'me',
      NOW_MS,
    );

    expect(
      resolveStoryViewerNavigation(groups, { authorIndex: 0, storyIndex: 0 }, 'next'),
    ).toEqual({ authorIndex: 0, storyIndex: 1 });

    expect(
      resolveStoryViewerNavigation(groups, { authorIndex: 0, storyIndex: 1 }, 'next'),
    ).toEqual({ authorIndex: 1, storyIndex: 0 });

    // End of last story returns null (closes viewer)
    expect(
      resolveStoryViewerNavigation(groups, { authorIndex: 1, storyIndex: 0 }, 'next'),
    ).toBeNull();

    // Stepping backwards crosses into previous author's last story and clamps at [0, 0]
    expect(
      resolveStoryViewerNavigation(groups, { authorIndex: 1, storyIndex: 0 }, 'prev'),
    ).toEqual({ authorIndex: 0, storyIndex: 1 });

    expect(
      resolveStoryViewerNavigation(groups, { authorIndex: 0, storyIndex: 0 }, 'prev'),
    ).toEqual({ authorIndex: 0, storyIndex: 0 });
  });

  it('formats German story age and computes Macro Ring progress accurately', () => {
    expect(formatStoryAgeDe('2026-12-21T11:59:30.000Z', NOW_MS)).toBe('Gerade eben');
    expect(formatStoryAgeDe('2026-12-21T11:35:00.000Z', NOW_MS)).toBe('vor 25 Min.');
    expect(formatStoryAgeDe('2026-12-21T08:00:00.000Z', NOW_MS)).toBe('vor 4 Std.');

    expect(computeMacroRingProgress(1300, 2600)).toEqual({
      ratio: 0.5,
      percent: 50,
    });
    expect(computeMacroRingProgress(3120, 2600)).toEqual({
      ratio: 1,
      percent: 120,
    });
    expect(computeMacroRingProgress(0, null)).toEqual({ ratio: 0, percent: 0 });
    expect(computeMacroRingProgress(900, null)).toEqual({
      ratio: 1,
      percent: 100,
    });
  });
});

describe('Phase 3.2 Stories SQL Migration Privacy & Expiry Audit', () => {
  const sql = readFileSync(
    resolve(process.cwd(), 'supabase/migrations/0005_phase3_stories.sql'),
    'utf8',
  );

  it('enables RLS on stories, story_views, and story_cheers and restricts to owner or accepted friends', () => {
    expect(sql).toContain('ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;');
    expect(sql).toContain(
      'ALTER TABLE public.story_views ENABLE ROW LEVEL SECURITY;',
    );
    expect(sql).toContain(
      'ALTER TABLE public.story_cheers ENABLE ROW LEVEL SECURITY;',
    );
    expect(sql).toContain('public.are_accepted_friends((SELECT auth.uid()), user_id)');
    expect(sql).toContain('expires_at > now()');
  });

  it('creates a private fitpingi-stories bucket with storage.objects RLS and pg_cron hourly cleanup', () => {
    expect(sql).toContain("'fitpingi-stories'");
    expect(sql).toMatch(/VALUES\s*\(\s*'fitpingi-stories',\s*'fitpingi-stories',\s*false/i);
    expect(sql).toContain('ON storage.objects');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.purge_expired_stories()');
    expect(sql).toContain('fitpingi_purge_expired_stories');
    expect(sql).toContain('cron.schedule');
  });

  it('never relaxes RLS on private core tables', () => {
    const privateTables = [
      'public.profiles',
      'public.workout_sessions',
      'public.workout_sets',
      'public.nutrition_entries',
      'public.food_items',
    ];
    for (const table of privateTables) {
      expect(sql).not.toMatch(new RegExp(`CREATE\\s+POLICY[^;]+ON\\s+${table}`, 'i'));
    }
  });
});
