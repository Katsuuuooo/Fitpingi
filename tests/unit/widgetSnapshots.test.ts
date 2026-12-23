import { describe, expect, it } from 'vitest';

import type { ResolvedScheduleDay } from '../../src/domain/planner/scheduler';
import {
  buildAndroidOngoingNotificationCopy,
  buildNutritionWidgetSnapshot,
  buildTrainingWidgetSnapshot,
  buildWorkoutLiveActivitySnapshot,
  countRemainingWorkoutSets,
  createEmptyNutritionWidgetProps,
  createEmptyTrainingWidgetProps,
  formatTargetMusclesSummary,
  resolveFocusedLiveExercise,
} from '../../src/domain/widgets/widgetSnapshots';

function makeResolvedDay(
  overrides: Partial<ResolvedScheduleDay> = {},
): ResolvedScheduleDay {
  return {
    date: '2026-12-21',
    status: 'workout_planned',
    revisionId: 'rev-1',
    revisionNumber: 1,
    plannedTimeLocal: '18:00',
    slotIndex: 0,
    slotType: 'workout',
    templateId: 'tpl-push',
    templateName: 'Push A',
    sourceRevisionId: 'rev-1',
    matchedSessionId: null,
    appliedOverrideType: null,
    swappedWithDate: null,
    shiftBatchId: null,
    ...overrides,
  };
}

describe('buildNutritionWidgetSnapshot', () => {
  it('computes remaining calories, clamped macro ratios, and theme-derived accents', () => {
    const props = buildNutritionWidgetSnapshot({
      logicalDate: '2026-12-21',
      consumedKcal: 1650.4,
      consumedProteinG: 140,
      consumedCarbsG: 180,
      consumedFatG: 50,
      targetKcal: 2500,
      targetProteinG: 160,
      targetCarbsG: 250,
      targetFatG: 70,
      hueAngle: 215,
    });

    expect(props.isSignedIn).toBe(true);
    expect(props.hasTargets).toBe(true);
    expect(props.consumedKcal).toBe(1650);
    expect(props.remainingKcal).toBe(850);
    expect(props.isOverTarget).toBe(false);
    expect(props.calorieProgress).toBe(0.66);
    expect(props.proteinProgress).toBe(0.875);
    expect(props.carbsProgress).toBe(0.72);
    expect(props.fatProgress).toBeCloseTo(0.714, 3);
    expect(props.deepLinkUrl).toBe('fitpingi://(tabs)/nutrition');
    expect(props.accentLightHex).toMatch(/^#[0-9A-Fa-f]{6}$/);
    expect(props.accentDarkHex).toMatch(/^#[0-9A-Fa-f]{6}$/);
  });

  it('flags over-target calories and clamps progress ratios at 1', () => {
    const props = buildNutritionWidgetSnapshot({
      logicalDate: '2026-12-21',
      consumedKcal: 2750,
      consumedProteinG: 200,
      consumedCarbsG: 300,
      consumedFatG: 90,
      targetKcal: 2500,
      targetProteinG: 160,
      targetCarbsG: 250,
      targetFatG: 70,
    });

    expect(props.isOverTarget).toBe(true);
    expect(props.remainingKcal).toBe(250);
    expect(props.calorieProgress).toBe(1);
    expect(props.proteinProgress).toBe(1);
  });

  it('handles missing targets and signed-out empty state safely', () => {
    const noTargets = buildNutritionWidgetSnapshot({
      logicalDate: '2026-12-21',
      consumedKcal: 800,
      consumedProteinG: 60,
      consumedCarbsG: 70,
      consumedFatG: 20,
      targetKcal: null,
      targetProteinG: null,
      targetCarbsG: null,
      targetFatG: null,
    });
    expect(noTargets.hasTargets).toBe(false);
    expect(noTargets.remainingKcal).toBe(0);
    expect(noTargets.calorieProgress).toBe(0);

    const empty = createEmptyNutritionWidgetProps(215);
    expect(empty.isSignedIn).toBe(false);
    expect(empty.deepLinkUrl).toBe('fitpingi://(tabs)/nutrition');
  });
});

describe('buildTrainingWidgetSnapshot & formatTargetMusclesSummary', () => {
  it('deduplicates canonical 15 muscles and formats German labels with overflow', () => {
    expect(
      formatTargetMusclesSummary([
        'chest',
        'front_delts',
        'chest',
        'triceps',
        'side_delts',
        'invalid_key',
      ]),
    ).toBe('Brust · Vordere Schulter · Trizeps +1');
    expect(formatTargetMusclesSummary([])).toBeNull();
  });

  it('renders planned workout with planned time and target muscles', () => {
    const props = buildTrainingWidgetSnapshot({
      logicalDate: '2026-12-21',
      todayDay: makeResolvedDay(),
      nextWorkout: null,
      activeSessionTitle: null,
      targetMuscles: ['chest', 'triceps'],
    });

    expect(props.status).toBe('workout_planned');
    expect(props.statusLabel).toBe('18:00 Uhr');
    expect(props.title).toBe('Push A');
    expect(props.targetMusclesLabel).toBe('Brust · Trizeps');
    expect(props.ctaLabel).toBe('Starten');
    expect(props.deepLinkUrl).toBe('fitpingi://(tabs)');
  });

  it('prioritizes an active in-progress session with direct deep link', () => {
    const props = buildTrainingWidgetSnapshot({
      logicalDate: '2026-12-21',
      todayDay: makeResolvedDay({ status: 'workout_in_progress' }),
      nextWorkout: null,
      activeSessionTitle: 'Push A',
      targetMuscles: ['chest'],
    });

    expect(props.status).toBe('workout_in_progress');
    expect(props.ctaLabel).toBe('Fortsetzen');
    expect(props.deepLinkUrl).toBe('fitpingi://workout/active');
  });

  it('renders Rest Day with next scheduled workout subtitle and no-plan fallback', () => {
    const restProps = buildTrainingWidgetSnapshot({
      logicalDate: '2026-12-21',
      todayDay: makeResolvedDay({
        status: 'rest_planned',
        slotType: 'rest',
        templateId: null,
        templateName: null,
      }),
      nextWorkout: makeResolvedDay({
        date: '2026-12-22',
        templateName: 'Pull B',
      }),
      activeSessionTitle: null,
      targetMuscles: [],
    });

    expect(restProps.status).toBe('rest');
    expect(restProps.title).toBe('Heute ist Rest Day');
    expect(restProps.subtitle).toContain('Pull B');

    const empty = createEmptyTrainingWidgetProps();
    expect(empty.status).toBe('signed_out');
  });
});

describe('buildWorkoutLiveActivitySnapshot & Android ongoing copy', () => {
  const nowMs = 1_766_300_000_000;

  it('tracks bilateral set progress, active rest countdown, last-time prior, elapsed time, and Android copy', () => {
    const startedAtMs = nowMs - 1_500_000;
    const exercises = [
      {
        id: 'ex-1',
        exerciseNameSnapshot: 'Bankdrücken',
        loadMode: 'external_weight' as const,
        sideMode: 'bilateral' as const,
        sets: [
          {
            id: 's1',
            setNumber: 1,
            side: 'both' as const,
            weightKg: 80,
            reps: 8,
            isCompleted: true,
            prior: { weightKg: 77.5, reps: 8 },
          },
          {
            id: 's2',
            setNumber: 2,
            side: 'both' as const,
            weightKg: 82.5,
            reps: 8,
            isCompleted: false,
            prior: { weightKg: 80, reps: 8 },
          },
          {
            id: 's3',
            setNumber: 3,
            side: 'both' as const,
            weightKg: 82.5,
            reps: 8,
            isCompleted: false,
            prior: { weightKg: 80, reps: 7 },
          },
        ],
      },
    ];
    const props = buildWorkoutLiveActivitySnapshot({
      sessionId: 'sess-1',
      workoutTitle: 'Push A',
      workoutStartedAtMs: startedAtMs,
      exerciseImageUri: 'file:///app-group/live_ex_bench.webp',
      timerKind: 'rest',
      timerEndsAtMs: nowMs + 75_000,
      timerTotalSeconds: 120,
      nowMs,
      exercises,
    });

    expect(props.workoutStartedAtMs).toBe(startedAtMs);
    expect(props.exerciseImageUri).toBe('file:///app-group/live_ex_bench.webp');
    expect(props.exerciseName).toBe('Bankdrücken');
    expect(props.setProgressLabel).toBe('Satz 2/3');
    expect(props.sideStatusLabel).toBe('Beidseitig');
    expect(props.targetLabel).toBe('82,5 kg × 8 Wdh');
    expect(props.lastTimeLabel).toBe('Letztes Mal: 80 kg × 8 Wdh');
    expect(props.timerKind).toBe('rest');
    expect(props.timerLabel).toBe('Satzpause');
    expect(props.timerEndsAtMs).toBe(nowMs + 75_000);
    expect(props.timerStartedAtMs).toBe(nowMs - 45_000);
    expect(props.completedSetsTotal).toBe(1);
    expect(props.totalSetsTotal).toBe(3);
    expect(countRemainingWorkoutSets(exercises)).toBe(2);
    expect(resolveFocusedLiveExercise(exercises)?.id).toBe('ex-1');

    const copy = buildAndroidOngoingNotificationCopy(props, nowMs);
    expect(copy.title).toBe('Bankdrücken · Satz 2/3');
    expect(copy.text).toContain('Gesamt 25:00');
    expect(copy.text).toContain('Satzpause 1:15');
    expect(copy.text).toContain('Letztes Mal: 80 kg × 8 Wdh');
  });

  it('reports unilateral L | R split side progress and side-switch countdown accurately', () => {
    const props = buildWorkoutLiveActivitySnapshot({
      sessionId: 'sess-2',
      workoutTitle: 'Pull A',
      workoutStartedAtMs: nowMs - 600_000,
      timerKind: 'side_switch',
      timerEndsAtMs: nowMs + 25_000,
      timerTotalSeconds: 30,
      nowMs,
      exercises: [
        {
          id: 'ex-uni',
          exerciseNameSnapshot: 'Einarmiges Rudern',
          loadMode: 'external_weight',
          sideMode: 'unilateral_split',
          sets: [
            {
              id: 'l1',
              setNumber: 1,
              side: 'left',
              weightKg: 32,
              reps: 10,
              isCompleted: true,
            },
            {
              id: 'r1',
              setNumber: 1,
              side: 'right',
              weightKg: 32,
              reps: 10,
              isCompleted: false,
            },
          ],
        },
      ],
    });

    expect(props.setProgressLabel).toBe('Satz 1/1');
    expect(props.sideStatusLabel).toBe('L ✓ · R offen');
    expect(props.lastTimeLabel).toBe('Letztes Mal: —');
    expect(props.timerKind).toBe('side_switch');
    expect(props.timerLabel).toBe('Seitenwechsel');
    expect(props.completedSetsTotal).toBe(0);
    expect(props.totalSetsTotal).toBe(1);

    const copy = buildAndroidOngoingNotificationCopy(props, nowMs);
    expect(copy.text).toContain('Seitenwechsel 0:25');
    expect(copy.text).toContain('L ✓ · R offen');
  });

  it('formats weighted_bodyweight, bodyweight, assisted_bodyweight and clears expired timers', () => {
    const weighted = buildWorkoutLiveActivitySnapshot({
      sessionId: 's-w',
      workoutTitle: 'Pull',
      workoutStartedAtMs: nowMs - 300_000,
      timerKind: 'rest',
      timerEndsAtMs: nowMs - 5_000, // expired
      timerTotalSeconds: 90,
      nowMs,
      exercises: [
        {
          id: 'e1',
          exerciseNameSnapshot: 'Klimmzüge',
          loadMode: 'weighted_bodyweight',
          sideMode: 'bilateral',
          sets: [
            {
              id: 'x1',
              setNumber: 1,
              side: 'both',
              weightKg: 10,
              reps: 8,
              isCompleted: false,
            },
          ],
        },
      ],
    });
    expect(weighted.targetLabel).toBe('+10 kg × 8 Wdh');
    expect(weighted.timerKind).toBe('none');
    expect(weighted.timerEndsAtMs).toBeNull();

    const bw = buildWorkoutLiveActivitySnapshot({
      sessionId: 's-bw',
      workoutTitle: 'Core',
      workoutStartedAtMs: nowMs - 300_000,
      timerKind: null,
      timerEndsAtMs: null,
      timerTotalSeconds: null,
      nowMs,
      exercises: [
        {
          id: 'e2',
          exerciseNameSnapshot: 'Liegestütze',
          loadMode: 'bodyweight',
          sideMode: 'bilateral',
          sets: [
            {
              id: 'x2',
              setNumber: 1,
              side: 'both',
              weightKg: null,
              reps: 15,
              isCompleted: false,
            },
          ],
        },
      ],
    });
    expect(bw.targetLabel).toBe('BW × 15 Wdh');

    const assisted = buildWorkoutLiveActivitySnapshot({
      sessionId: 's-as',
      workoutTitle: 'Pull',
      workoutStartedAtMs: nowMs - 300_000,
      timerKind: null,
      timerEndsAtMs: null,
      timerTotalSeconds: null,
      nowMs,
      exercises: [
        {
          id: 'e3',
          exerciseNameSnapshot: 'Dips unterstützt',
          loadMode: 'assisted_bodyweight',
          sideMode: 'bilateral',
          sets: [
            {
              id: 'x3',
              setNumber: 1,
              side: 'both',
              weightKg: 15,
              reps: 10,
              isCompleted: false,
            },
          ],
        },
      ],
    });
    expect(assisted.targetLabel).toBe('-15 kg × 10 Wdh');
  });
});
