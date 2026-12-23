import { describe, expect, it } from 'vitest';

import exercisesEn from '../../assets/data/exercisedb-v1-normalized.json';
import exercisesDe from '../../assets/data/exercises-de.json';
import {
  getExercisePopularityScore,
  rankExercises,
  type ExerciseRankingCandidate,
} from '@/domain/workouts/exercisePopularity';

interface RawCatalogExercise {
  id: string;
  nameEn: string;
  equipment: string;
  primaryMuscles: string[];
  secondaryMuscles: string[];
}

interface RawTranslationDe {
  exerciseId: string;
  nameDe: string;
  aliasesDe: string;
}

const deById = new Map<string, RawTranslationDe>(
  (exercisesDe as RawTranslationDe[]).map((row) => [row.exerciseId, row]),
);

const allCatalogCandidates: (ExerciseRankingCandidate & {
  secondaryMuscles: string[];
})[] = (exercisesEn as RawCatalogExercise[]).map((ex) => {
  const tr = deById.get(ex.id);
  const candidate: ExerciseRankingCandidate & { secondaryMuscles: string[] } = {
    id: ex.id,
    source: 'catalog',
    nameEn: ex.nameEn,
    nameDe: tr?.nameDe ?? ex.nameEn,
    aliases: tr?.aliasesDe ?? '',
    equipment: ex.equipment,
    primaryMuscles: ex.primaryMuscles,
    secondaryMuscles: ex.secondaryMuscles,
  };
  candidate.popularityScore = getExercisePopularityScore(candidate);
  return candidate;
});

function findByNameEn(nameEn: string): ExerciseRankingCandidate {
  const hit = allCatalogCandidates.find(
    (c) => c.nameEn.toLowerCase() === nameEn.toLowerCase(),
  );
  if (!hit) {
    throw new Error(`Expected catalog exercise not found: ${nameEn}`);
  }
  return hit;
}

describe('exercisePopularity & ranking', () => {
  it('assigns every catalog exercise a valid integer score in [1, 100]', () => {
    expect(allCatalogCandidates.length).toBe(1500);
    for (const candidate of allCatalogCandidates) {
      expect(typeof candidate.popularityScore).toBe('number');
      expect(Number.isInteger(candidate.popularityScore)).toBe(true);
      expect(candidate.popularityScore!).toBeGreaterThanOrEqual(1);
      expect(candidate.popularityScore!).toBeLessThanOrEqual(100);
    }
  });

  it('scores Bankdrücken / Bench Press much higher than 45° Side Bend and gimmick entries', () => {
    const bench = findByNameEn('barbell bench press');
    const dbBench = findByNameEn('dumbbell bench press');
    const inclineBench = findByNameEn('barbell incline bench press');
    const sideBend = findByNameEn('45° side bend');
    const pottySquat = findByNameEn('potty squat');
    const impossibleDips = findByNameEn('impossible dips');

    expect(bench.popularityScore!).toBeGreaterThanOrEqual(95);
    expect(dbBench.popularityScore!).toBeGreaterThanOrEqual(95);
    expect(inclineBench.popularityScore!).toBeGreaterThanOrEqual(94);

    expect(sideBend.popularityScore!).toBeLessThanOrEqual(30);
    expect(pottySquat.popularityScore!).toBeLessThanOrEqual(25);
    expect(impossibleDips.popularityScore!).toBeLessThanOrEqual(25);

    expect(bench.popularityScore! - sideBend.popularityScore!).toBeGreaterThanOrEqual(70);
  });

  it('ranks universal staples in the top results for each major muscle group when browsing', () => {
    const topFor = (muscle: string, count = 10) =>
      rankExercises(
        allCatalogCandidates.filter(
          (c) =>
            c.primaryMuscles?.includes(muscle) ||
            c.secondaryMuscles.includes(muscle),
        ),
        '',
      )
        .slice(0, count)
        .map((c) => c.nameEn.toLowerCase());

    const topChest = topFor('chest');
    expect(topChest).toContain('barbell bench press');
    expect(topChest).toContain('dumbbell bench press');
    expect(topChest).toContain('barbell incline bench press');

    const topLats = topFor('lats');
    expect(topLats).toContain('pull-up');
    expect(topLats).toContain('cable pulldown');

    const topQuads = topFor('quads');
    expect(topQuads).toContain('barbell full squat');

    const topBiceps = topFor('biceps');
    expect(topBiceps).toContain('dumbbell biceps curl');
    expect(topBiceps).toContain('barbell curl');
    expect(topBiceps).toContain('dumbbell hammer curl');

    const topTriceps = topFor('triceps');
    expect(topTriceps).toContain('cable pushdown');

    const topSideDelts = topFor('side_delts');
    expect(topSideDelts).toContain('dumbbell lateral raise');

    const topAbs = topFor('abs');
    expect(topAbs).toContain('hanging leg raise');
    expect(topAbs).toContain('crunch floor');
    expect(topAbs).not.toContain('45° side bend');
  });

  it('ranks canonical Barbell Bench Press ahead of obscure variations when searching', () => {
    const benchMatches = allCatalogCandidates.filter(
      (c) =>
        c.nameEn.toLowerCase().includes('bench press') ||
        (c.nameDe ?? '').toLowerCase().includes('bankdrücken'),
    );
    const rankedEn = rankExercises(benchMatches, 'bench press');
    expect(rankedEn[0].nameEn).toBe('barbell bench press');
    expect(rankedEn.slice(0, 4).map((x) => x.nameEn)).toContain(
      'dumbbell bench press',
    );

    const rankedDe = rankExercises(benchMatches, 'Bankdrücken');
    expect(rankedDe[0].nameEn).toBe('barbell bench press');
  });

  it('places custom exercises above catalog entries when browsing with empty query', () => {
    const custom: ExerciseRankingCandidate = {
      id: 'custom-1',
      source: 'custom',
      nameEn: '',
      nameDe: 'Meine Spezialübung',
      equipment: 'Eigenes Gerät',
      primaryMuscles: ['chest'],
      popularityScore: 20,
    };
    const ranked = rankExercises([findByNameEn('barbell bench press'), custom], '');
    expect(ranked[0].id).toBe('custom-1');
  });

  it('maintains a clear separation between common staples and obscure v. 2 / pov / bosu variants', () => {
    const standardHammerCurl = findByNameEn('dumbbell hammer curl');
    const v2HammerCurl = findByNameEn('dumbbell hammer curl v. 2');
    expect(standardHammerCurl.popularityScore!).toBeGreaterThan(
      v2HammerCurl.popularityScore! + 20,
    );

    const standardPushUp = findByNameEn('push-up');
    const bosuPushUp = findByNameEn('push-up (bosu ball)');
    expect(standardPushUp.popularityScore!).toBeGreaterThan(
      bosuPushUp.popularityScore! + 40,
    );
  });

  it('scores rope triceps pushdown and barbell hip thrust (glute bridge on bench) as top staples', () => {
    const ropePushdown = findByNameEn('cable pushdown (with rope attachment)');
    const hipThrust = findByNameEn('barbell glute bridge two legs on bench (male)');
    expect(ropePushdown.popularityScore!).toBeGreaterThanOrEqual(90);
    expect(hipThrust.popularityScore!).toBeGreaterThanOrEqual(90);
  });

  it('ranks equipment-prefixed staples #1 when searching German/English base terms', () => {
    const matching = (term: string) => {
      const q = term.toLowerCase();
      return allCatalogCandidates.filter(
        (c) =>
          (c.nameDe ?? '').toLowerCase().includes(q) ||
          c.nameEn.toLowerCase().includes(q) ||
          (c.aliases ?? '').toLowerCase().includes(q),
      );
    };

    const schraegbankTop = rankExercises(matching('Schrägbank'), 'Schrägbank')
      .slice(0, 2)
      .map((x) => x.nameEn);
    expect(schraegbankTop).toContain('barbell incline bench press');
    expect(schraegbankTop).toContain('dumbbell incline bench press');

    const kniebeugeTop = rankExercises(matching('Kniebeuge'), 'Kniebeuge');
    expect(kniebeugeTop[0].nameEn).toBe('barbell full squat');

    const latzugTop = rankExercises(matching('Latzug'), 'Latzug');
    expect(latzugTop[0].nameEn).toBe('cable pulldown');

    const bicepsTop = rankExercises(matching('biceps'), 'biceps');
    expect(bicepsTop[0].nameEn).toBe('dumbbell biceps curl');
  });
});
