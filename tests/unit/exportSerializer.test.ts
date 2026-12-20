import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';

import {
  buildExportCsvFiles,
  buildExportFilenames,
  buildExportJsonEnvelope,
  CSV_HEADERS,
  escapeCsvCell,
  type ExportDatabaseSnapshot,
} from '../../src/domain/export/exportSerializer';

function makeSampleSnapshot(): ExportDatabaseSnapshot {
  const ts = Date.UTC(2026, 11, 20, 12, 0, 0);
  return {
    userId: 'user-123',
    profile: {
      id: 'prof-1',
      userId: 'user-123',
      displayName: 'Alex, "Pro"',
      heightCm: 180,
      weightKg: 80,
      birthDate: '1995-05-10',
      birthDatePrecision: 'full',
      mifflinVariant: 'male',
      activityLevel: 'moderate',
      activityFactor: 1.55,
      goalType: 'maintain',
      goalOffsetKcal: 0,
      calorieTargetKcal: 2600,
      isCalorieManualOverride: false,
      proteinG: 128,
      carbsG: 360,
      fatG: 72,
      isProteinFixed: false,
      isCarbsFixed: false,
      isFatFixed: false,
      defaultWarmupRestSec: 120,
      defaultWorkingRestSec: 120,
      defaultDropsetRestSec: 60,
      defaultFailureRestSec: 150,
      onboardingCompletedAt: ts,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    },
    customExercises: [],
    workoutTemplates: [
      {
        id: 'tpl-active',
        userId: 'user-123',
        name: 'Push',
        description: null,
        isArchived: false,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      },
      {
        id: 'tpl-deleted',
        userId: 'user-123',
        name: 'Gelöscht',
        description: null,
        isArchived: false,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: ts + 100,
      },
    ],
    templateExercises: [
      {
        id: 'te-1',
        userId: 'user-123',
        templateId: 'tpl-active',
        exerciseSource: 'catalog',
        catalogExerciseId: 'ex-1',
        customExerciseId: null,
        sortOrder: 0,
        defaultLoadMode: 'external_weight',
        defaultSideMode: 'unilateral_split',
        defaultCouplingMode: 'both',
        restSeconds: 120,
        sideSwitchRestSeconds: 0,
        notes: null,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      },
      {
        id: 'te-deleted',
        userId: 'user-123',
        templateId: 'tpl-active',
        exerciseSource: 'catalog',
        catalogExerciseId: 'ex-2',
        customExerciseId: null,
        sortOrder: 1,
        defaultLoadMode: 'external_weight',
        defaultSideMode: 'bilateral',
        defaultCouplingMode: 'both',
        restSeconds: 90,
        sideSwitchRestSeconds: 0,
        notes: null,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: ts + 100,
      },
    ],
    templateSets: [
      {
        id: 'ts-1',
        userId: 'user-123',
        templateExerciseId: 'te-1',
        setNumber: 1,
        side: 'left',
        setType: 'working',
        targetWeightKg: 25,
        targetReps: 10,
        restSecondsOverride: null,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      },
      {
        id: 'ts-deleted',
        userId: 'user-123',
        templateExerciseId: 'te-1',
        setNumber: 2,
        side: 'right',
        setType: 'working',
        targetWeightKg: 25,
        targetReps: 10,
        restSecondsOverride: null,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: ts + 100,
      },
    ],
    trainingPlans: [],
    planRevisions: [
      {
        id: 'rev-1',
        userId: 'user-123',
        trainingPlanId: 'plan-1',
        revisionNumber: 1,
        effectiveFromDate: '2026-12-01',
        cycleStartDate: '2026-12-01',
        plannedTimeLocal: '18:00',
        cycleLengthDays: 1,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      },
    ],
    planRevisionSlots: [
      {
        id: 'slot-1',
        userId: 'user-123',
        planRevisionId: 'rev-1',
        slotIndex: 0,
        slotType: 'rest',
        templateId: null,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      },
    ],
    planOverrides: [
      {
        id: 'ov-1',
        userId: 'user-123',
        trainingPlanId: 'plan-1',
        revisionId: 'rev-1',
        logicalDate: '2026-12-20',
        overrideType: 'auto_shift',
        originDate: '2026-12-19',
        shiftDays: 1,
        swappedWithDate: null,
        targetSlotIndex: null,
        targetTemplateId: null,
        shiftBatchId: 'batch-1',
        revertedAt: null,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      },
    ],
    workoutSessions: [
      {
        id: 'sess-1',
        userId: 'user-123',
        templateId: 'tpl-active',
        planRevisionId: 'rev-1',
        planSlotIndex: 0,
        title: 'Push, Tag 1',
        status: 'completed',
        startedAt: ts,
        logicalDate: '2026-12-20',
        completedAt: ts + 3_600_000,
        notes: 'Zeile 1\nZeile 2, "stark"',
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      },
    ],
    sessionExercises: [
      {
        id: 'se-1',
        userId: 'user-123',
        sessionId: 'sess-1',
        exerciseSource: 'catalog',
        catalogExerciseId: 'ex-1',
        customExerciseId: null,
        exerciseNameSnapshot: 'Bankdrücken',
        sortOrder: 0,
        loadMode: 'external_weight',
        sideMode: 'bilateral',
        couplingMode: 'both',
        restSeconds: 120,
        sideSwitchRestSeconds: 0,
        notes: null,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      },
    ],
    workoutSets: [
      {
        id: 'ws-1',
        userId: 'user-123',
        sessionExerciseId: 'se-1',
        setNumber: 1,
        side: 'both',
        setType: 'working',
        weightKg: 80,
        reps: 8,
        restSecondsOverride: null,
        isCompleted: true,
        completedAt: ts + 600_000,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      },
      {
        id: 'ws-deleted',
        userId: 'user-123',
        sessionExerciseId: 'se-1',
        setNumber: 2,
        side: 'both',
        setType: 'working',
        weightKg: 80,
        reps: 8,
        restSecondsOverride: null,
        isCompleted: false,
        completedAt: null,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: ts + 50,
      },
    ],
    foodItems: [],
    nutritionEntries: [
      {
        id: 'nut-1',
        userId: 'user-123',
        foodItemId: null,
        itemName: 'Döner, "ohne Soße"',
        brandSnapshot: null,
        amountValue: 1,
        amountUnit: 'serving',
        gramsEquivalent: 320,
        kcal: 640,
        proteinG: 34,
        carbsG: 62,
        fatG: 26,
        source: 'ai',
        verificationStatus: 'unverified_estimate',
        loggedAt: ts,
        logicalDate: '2026-12-20',
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      },
      {
        id: 'nut-deleted',
        userId: 'user-123',
        foodItemId: null,
        itemName: 'Gelöschter Snack',
        brandSnapshot: null,
        amountValue: 100,
        amountUnit: 'g',
        gramsEquivalent: 100,
        kcal: 200,
        proteinG: 5,
        carbsG: 20,
        fatG: 10,
        source: 'manual',
        verificationStatus: 'verified',
        loggedAt: ts,
        logicalDate: '2026-12-20',
        createdAt: ts,
        updatedAt: ts,
        deletedAt: ts + 10,
      },
    ],
  };
}

describe('exportSerializer', () => {
  it('escapes RFC-4180 CSV cells correctly', () => {
    expect(escapeCsvCell('plain')).toBe('plain');
    expect(escapeCsvCell('a,b')).toBe('"a,b"');
    expect(escapeCsvCell('a"b')).toBe('"a""b"');
    expect(escapeCsvCell('line1\nline2')).toBe('"line1\nline2"');
    expect(escapeCsvCell('line1\r\nline2')).toBe('"line1\r\nline2"');
    expect(escapeCsvCell(null)).toBe('');
    expect(escapeCsvCell(undefined)).toBe('');
    expect(escapeCsvCell(true)).toBe('true');
    expect(escapeCsvCell(false)).toBe('false');
  });

  it('builds nested JSON envelope strictly excluding soft-deleted parents and children', () => {
    const snap = makeSampleSnapshot();
    const exportedAt = '2026-12-20T12:30:00.000Z';
    const json = buildExportJsonEnvelope(snap, exportedAt);

    expect(json.schema_version).toBe(1);
    expect(json.exported_at_utc).toBe(exportedAt);
    expect(json.app).toBe('fitpingi');
    expect(json.user_id).toBe('user-123');

    const templates = json.workout_templates as { id: string; exercises: { id: string; sets: { id: string }[] }[] }[];
    expect(templates).toHaveLength(1);
    expect(templates[0].id).toBe('tpl-active');
    expect(templates[0].exercises).toHaveLength(1);
    expect(templates[0].exercises[0].sets).toHaveLength(1);

    const sessions = json.workout_sessions as { exercises: { sets: { id: string }[] }[] }[];
    expect(sessions[0].exercises[0].sets).toHaveLength(1);

    const entries = json.nutrition_entries as { id: string }[];
    expect(entries).toHaveLength(1);
    expect(entries[0].id).toBe('nut-1');

    expect(buildExportFilenames('2026-12-20')).toEqual({
      jsonFilename: 'fitpingi-export-2026-12-20.json',
      zipFilename: 'fitpingi-export-2026-12-20.zip',
    });
  });

  it('generates exact SCHEMA.md headers for all 5 CSVs and roundtrips through JSZip', async () => {
    const csvFiles = buildExportCsvFiles(makeSampleSnapshot());
    const expectedFiles = [
      'profile.csv',
      'workouts.csv',
      'workout_sets.csv',
      'plan_overrides.csv',
      'nutrition.csv',
    ] as const;

    for (const filename of expectedFiles) {
      const firstLine = csvFiles[filename].split('\r\n')[0];
      expect(firstLine).toBe(CSV_HEADERS[filename]);
    }

    // Verify RFC-4180 quoting in generated data rows.
    expect(csvFiles['profile.csv']).toContain('"Alex, ""Pro"""');
    expect(csvFiles['workouts.csv']).toContain('"Zeile 1\nZeile 2, ""stark"""');
    expect(csvFiles['workout_sets.csv']).not.toContain('ws-deleted');
    expect(csvFiles['nutrition.csv']).toContain('"Döner, ""ohne Soße"""');
    expect(csvFiles['nutrition.csv']).not.toContain('nut-deleted');

    // Roundtrip all 5 files through JSZip uint8array.
    const zip = new JSZip();
    for (const filename of expectedFiles) {
      zip.file(filename, csvFiles[filename]);
    }
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const reopened = await JSZip.loadAsync(bytes);

    expect(Object.keys(reopened.files).sort()).toEqual([...expectedFiles].sort());
    for (const filename of expectedFiles) {
      const content = await reopened.file(filename)?.async('string');
      expect(content).toBe(csvFiles[filename]);
    }
  });
});
