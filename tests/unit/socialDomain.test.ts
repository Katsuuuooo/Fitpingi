import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  buildActiveLiveWorkoutPayload,
  buildActivityEventPayload,
  buildInviteLink,
  buildSharedDailySummaryPayload,
  CHEER_COOLDOWN_MS,
  CHEER_PRESETS,
  formatLiveElapsedMinutesDe,
  generateInviteCode,
  isCheerRateLimited,
  isValidInviteCode,
  normalizeSocialHandle,
  parseFriendLookupQuery,
  partitionFriendships,
  type FriendshipRecord,
} from '../../src/domain/social/socialDomain';
import { buildWorkoutLiveActivitySnapshot } from '../../src/domain/widgets/widgetSnapshots';

describe('Social handle & invite link parsing', () => {
  it('normalizes valid handles and rejects invalid formats', () => {
    expect(normalizeSocialHandle('  @Katsu_Fit01  ')).toBe('katsu_fit01');
    expect(normalizeSocialHandle('abc')).toBe('abc');
    expect(normalizeSocialHandle('ab')).toBeNull();
    expect(normalizeSocialHandle('bad-handle!')).toBeNull();
    expect(normalizeSocialHandle('a'.repeat(25))).toBeNull();
  });

  it('builds and parses invite links, raw codes, and @handles', () => {
    const code = generateInviteCode((len) => Uint8Array.from({ length: len }, (_, i) => i));
    expect(code).toHaveLength(12);
    expect(isValidInviteCode(code)).toBe(true);

    const link = buildInviteLink(code);
    expect(link).toBe(`fitpingi://social?invite=${code}`);
    expect(parseFriendLookupQuery(link)).toBe(code);
    expect(parseFriendLookupQuery(code)).toBe(code);
    expect(parseFriendLookupQuery('@Max_Train')).toBe('max_train');
    expect(parseFriendLookupQuery('   ')).toBeNull();
  });
});

describe('partitionFriendships & cheer cooldown', () => {
  const me = 'user-me';
  const rows: FriendshipRecord[] = [
    {
      id: 'f1',
      requesterId: me,
      addresseeId: 'u2',
      status: 'accepted',
      createdAt: '2026-12-20T10:00:00Z',
      friend: { userId: 'u2', handle: 'anna', displayName: 'Anna' },
    },
    {
      id: 'f2',
      requesterId: 'u3',
      addresseeId: me,
      status: 'pending',
      createdAt: '2026-12-20T11:00:00Z',
      friend: { userId: 'u3', handle: 'ben', displayName: 'Ben' },
    },
    {
      id: 'f3',
      requesterId: me,
      addresseeId: 'u4',
      status: 'pending',
      createdAt: '2026-12-20T12:00:00Z',
      friend: { userId: 'u4', handle: 'clara', displayName: 'Clara' },
    },
    {
      id: 'f4',
      requesterId: 'u5',
      addresseeId: me,
      status: 'blocked',
      createdAt: '2026-12-20T13:00:00Z',
      friend: { userId: 'u5', handle: 'spam', displayName: 'Spam' },
    },
  ];

  it('partitions friendships into accepted, incoming, outgoing, and blocked', () => {
    const parts = partitionFriendships(rows, me);
    expect(parts.accepted.map((r) => r.id)).toEqual(['f1']);
    expect(parts.incomingPending.map((r) => r.id)).toEqual(['f2']);
    expect(parts.outgoingPending.map((r) => r.id)).toEqual(['f3']);
    expect(parts.blocked.map((r) => r.id)).toEqual(['f4']);
  });

  it('enforces cheer cooldown and ships non-empty German presets', () => {
    expect(CHEER_PRESETS.length).toBeGreaterThanOrEqual(3);
    expect(isCheerRateLimited(null, 10_000)).toBe(false);
    expect(isCheerRateLimited(10_000, 10_000 + CHEER_COOLDOWN_MS - 1)).toBe(true);
    expect(isCheerRateLimited(10_000, 10_000 + CHEER_COOLDOWN_MS)).toBe(false);
  });
});

describe('Opt-in projection payload builders', () => {
  it('builds sanitized shared_daily_summaries payloads and validates dates', () => {
    const payload = buildSharedDailySummaryPayload({
      userId: 'u1',
      logicalDate: '2026-12-21',
      caloriesConsumed: 2140.6,
      calorieTarget: 2400.2,
      proteinG: 162.34,
      carbsG: 210.89,
      fatG: 64.11,
      workoutCompleted: true,
      shareMacrosEnabled: true,
      nowMs: 1_766_300_000_000,
    });

    expect(payload.calories_consumed).toBe(2141);
    expect(payload.calorie_target).toBe(2400);
    expect(payload.protein_g).toBe(162.3);
    expect(payload.carbs_g).toBe(210.9);
    expect(payload.fat_g).toBe(64.1);
    expect(payload.share_macros_enabled).toBe(true);

    expect(() =>
      buildSharedDailySummaryPayload({
        userId: 'u1',
        logicalDate: '2026-02-30',
        caloriesConsumed: 100,
        calorieTarget: null,
        proteinG: 10,
        carbsG: 10,
        fatG: 5,
        workoutCompleted: false,
        shareMacrosEnabled: true,
      }),
    ).toThrow(RangeError);
  });

  it('builds active_workout_sessions projection from WorkoutLiveActivityProps', () => {
    const nowMs = 1_766_300_000_000;
    const snap = buildWorkoutLiveActivitySnapshot({
      sessionId: 'sess-live-1',
      workoutTitle: 'Pull A',
      workoutStartedAtMs: nowMs - 600_000,
      timerKind: 'rest',
      timerEndsAtMs: nowMs + 60_000,
      timerTotalSeconds: 90,
      nowMs,
      exercises: [
        {
          id: 'ex1',
          exerciseNameSnapshot: 'Einarmiges Rudern',
          loadMode: 'external_weight',
          sideMode: 'unilateral_split',
          sets: [
            {
              id: 'l1',
              setNumber: 1,
              side: 'left',
              weightKg: 34,
              reps: 10,
              isCompleted: true,
            },
            {
              id: 'r1',
              setNumber: 1,
              side: 'right',
              weightKg: 34,
              reps: 10,
              isCompleted: false,
            },
          ],
        },
      ],
    });

    const row = buildActiveLiveWorkoutPayload({
      userId: 'u1',
      snapshot: snap,
      startedAtMs: nowMs - 25 * 60_000,
      isLiveShared: true,
      nowMs,
    });

    expect(row.session_id).toBe('sess-live-1');
    expect(row.current_exercise_name).toBe('Einarmiges Rudern');
    expect(row.current_set_index).toBe(1);
    expect(row.total_sets).toBe(1);
    expect(row.side_status_label).toBe('L ✓ · R offen');
    expect(row.is_live_shared).toBe(true);
    expect(formatLiveElapsedMinutesDe(row.started_at, nowMs)).toBe('25 Min.');
  });

  it('builds validated shared_activity_events payloads', () => {
    const ev = buildActivityEventPayload({
      userId: 'u1',
      logicalDate: '2026-12-21',
      eventType: 'pr_achieved',
      title: '  2 neue PRs  ',
      subtitle: 'Push A',
    });
    expect(ev.title).toBe('2 neue PRs');
    expect(ev.subtitle).toBe('Push A');
  });
});

describe('Phase 3.1 SQL migration privacy invariants', () => {
  it('enables RLS on all 6 projection tables and never alters private core table RLS', () => {
    const sqlPath = resolve(
      __dirname,
      '../../supabase/migrations/0004_phase3_social_projections.sql',
    );
    const sql = readFileSync(sqlPath, 'utf8');

    for (const table of [
      'social_profiles',
      'friendships',
      'shared_daily_summaries',
      'shared_activity_events',
      'active_workout_sessions',
      'workout_cheers',
    ]) {
      expect(sql).toContain(
        `ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`,
      );
    }

    expect(sql).toContain('uq_friendships_pair');
    expect(sql).toContain('are_accepted_friends');
    expect(sql).toContain('find_social_profile_by_handle_or_invite');
    // Private core tables must NEVER receive friend-facing policies.
    expect(sql).not.toMatch(/CREATE POLICY .* ON public\.(profiles|workout_sessions|workout_sets|nutrition_entries|food_items)\b/i);
  });
});
