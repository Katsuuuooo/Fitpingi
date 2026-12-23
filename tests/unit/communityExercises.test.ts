import { describe, expect, it } from 'vitest';

import {
  fromCommunityCatalogId,
  normalizeCommunityExerciseRow,
  toCommunityCatalogId,
} from '../../src/domain/workouts/communityExercises';

describe('communityExercises helpers', () => {
  it('round-trips community catalog ids cleanly and rejects non-community ids', () => {
    const raw = '550e8400-e29b-41d4-a716-446655440000';
    const catId = toCommunityCatalogId(raw);
    expect(catId).toBe(`community:${raw}`);
    expect(fromCommunityCatalogId(catId)).toBe(raw);
    expect(fromCommunityCatalogId('exercisedb_0001')).toBeNull();
  });

  it('normalizes valid Supabase community_exercises rows and filters invalid ones', () => {
    const valid = normalizeCommunityExerciseRow({
      id: 'ex-1',
      creator_user_id: 'u-1',
      name: '  Pendlay Row  ',
      aliases: 'Rudern',
      equipment: '  Langhantel ',
      primary_muscles: ['upper_back', 'lats', 'invalid'],
      secondary_muscles: ['lats', 'biceps'],
      default_load_mode: 'external_weight',
      default_side_mode: 'bilateral',
      default_coupling_mode: 'both',
      notes: 'Explosiv ziehen',
    });

    expect(valid).not.toBeNull();
    expect(valid?.name).toBe('Pendlay Row');
    expect(valid?.equipment).toBe('Langhantel');
    expect(valid?.primaryMuscles).toEqual(['upper_back', 'lats']);
    expect(valid?.secondaryMuscles).toEqual(['biceps']);
    expect(valid?.notes).toBe('Explosiv ziehen');

    expect(
      normalizeCommunityExerciseRow({
        id: 'ex-bad',
        name: 'No muscles',
        primary_muscles: [],
      }),
    ).toBeNull();
  });
});
