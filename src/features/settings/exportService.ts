import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import JSZip from 'jszip';

import { db } from '@/db/client';
import {
  customExercises,
  foodItems,
  nutritionEntries,
  planOverrides,
  planRevisions,
  planRevisionSlots,
  profiles,
  sessionExercises,
  templateExercises,
  templateSets,
  trainingPlans,
  workoutSessions,
  workoutSets,
  workoutTemplates,
} from '@/db/schema';
import { getCurrentLogicalDate } from '@/domain/date/logicalDate';
import {
  buildExportCsvFiles,
  buildExportFilenames,
  buildExportJsonEnvelope,
  type ExportDatabaseSnapshot,
} from '@/domain/export/exportSerializer';

export interface ExportShareResult {
  filename: string;
  uri: string;
  shared: boolean;
}

/**
 * Loads all 14 active (`deleted_at IS NULL`) user tables from local SQLite
 * into a pure `ExportDatabaseSnapshot`.
 */
export async function loadExportSnapshot(
  userId: string,
): Promise<ExportDatabaseSnapshot> {
  const [
    profileRows,
    customExerciseRows,
    templateRows,
    templateExerciseRows,
    templateSetRows,
    trainingPlanRows,
    planRevisionRows,
    planRevisionSlotRows,
    planOverrideRows,
    workoutSessionRows,
    sessionExerciseRows,
    workoutSetRows,
    foodItemRows,
    nutritionEntryRows,
  ] = await Promise.all([
    db
      .select()
      .from(profiles)
      .where(and(eq(profiles.userId, userId), isNull(profiles.deletedAt)))
      .limit(1),
    db
      .select()
      .from(customExercises)
      .where(and(eq(customExercises.userId, userId), isNull(customExercises.deletedAt))),
    db
      .select()
      .from(workoutTemplates)
      .where(and(eq(workoutTemplates.userId, userId), isNull(workoutTemplates.deletedAt))),
    db
      .select()
      .from(templateExercises)
      .where(and(eq(templateExercises.userId, userId), isNull(templateExercises.deletedAt))),
    db
      .select()
      .from(templateSets)
      .where(and(eq(templateSets.userId, userId), isNull(templateSets.deletedAt))),
    db
      .select()
      .from(trainingPlans)
      .where(and(eq(trainingPlans.userId, userId), isNull(trainingPlans.deletedAt))),
    db
      .select()
      .from(planRevisions)
      .where(and(eq(planRevisions.userId, userId), isNull(planRevisions.deletedAt))),
    db
      .select()
      .from(planRevisionSlots)
      .where(and(eq(planRevisionSlots.userId, userId), isNull(planRevisionSlots.deletedAt))),
    db
      .select()
      .from(planOverrides)
      .where(and(eq(planOverrides.userId, userId), isNull(planOverrides.deletedAt))),
    db
      .select()
      .from(workoutSessions)
      .where(and(eq(workoutSessions.userId, userId), isNull(workoutSessions.deletedAt))),
    db
      .select()
      .from(sessionExercises)
      .where(and(eq(sessionExercises.userId, userId), isNull(sessionExercises.deletedAt))),
    db
      .select()
      .from(workoutSets)
      .where(and(eq(workoutSets.userId, userId), isNull(workoutSets.deletedAt))),
    db
      .select()
      .from(foodItems)
      .where(
        and(
          eq(foodItems.userId, userId),
          isNull(foodItems.deletedAt),
          isNotNull(foodItems.id),
        ),
      ),
    db
      .select()
      .from(nutritionEntries)
      .where(and(eq(nutritionEntries.userId, userId), isNull(nutritionEntries.deletedAt))),
  ]);

  return {
    userId,
    profile: profileRows[0] ?? null,
    customExercises: customExerciseRows,
    workoutTemplates: templateRows,
    templateExercises: templateExerciseRows,
    templateSets: templateSetRows,
    trainingPlans: trainingPlanRows,
    planRevisions: planRevisionRows,
    planRevisionSlots: planRevisionSlotRows,
    planOverrides: planOverrideRows,
    workoutSessions: workoutSessionRows,
    sessionExercises: sessionExerciseRows,
    workoutSets: workoutSetRows,
    foodItems: foodItemRows,
    nutritionEntries: nutritionEntryRows,
  };
}

async function writeCacheFileAndShare(
  filename: string,
  content: string | Uint8Array,
  mimeType: string,
  dialogTitle: string,
): Promise<ExportShareResult> {
  const file = new File(Paths.cache, filename);
  if (!file.exists) {
    file.create({ overwrite: true });
  }
  await file.write(content);

  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(file.uri, {
      mimeType,
      dialogTitle,
    });
  }

  return {
    filename,
    uri: file.uri,
    shared: canShare,
  };
}

/**
 * Exports all active user data as `fitpingi-export-YYYY-MM-DD.json` and opens
 * the native OS share sheet.
 */
export async function exportUserDataAsJson(
  userId: string,
  nowMs: number = Date.now(),
): Promise<ExportShareResult> {
  const snapshot = await loadExportSnapshot(userId);
  const logicalDate = getCurrentLogicalDate(nowMs);
  const { jsonFilename } = buildExportFilenames(logicalDate);
  const envelope = buildExportJsonEnvelope(snapshot, new Date(nowMs).toISOString());
  const jsonContent = JSON.stringify(envelope, null, 2);

  return writeCacheFileAndShare(
    jsonFilename,
    jsonContent,
    'application/json',
    'Fitpingi JSON-Export',
  );
}

/**
 * Exports all active user data as a 5-CSV `.zip` archive
 * (`profile.csv`, `workouts.csv`, `workout_sets.csv`, `plan_overrides.csv`, `nutrition.csv`)
 * and opens the native OS share sheet.
 */
export async function exportUserDataAsCsvZip(
  userId: string,
  nowMs: number = Date.now(),
): Promise<ExportShareResult> {
  const snapshot = await loadExportSnapshot(userId);
  const logicalDate = getCurrentLogicalDate(nowMs);
  const { zipFilename } = buildExportFilenames(logicalDate);
  const csvFiles = buildExportCsvFiles(snapshot);

  const zip = new JSZip();
  for (const [name, csv] of Object.entries(csvFiles)) {
    zip.file(name, csv);
  }
  const zipBytes = await zip.generateAsync({ type: 'uint8array' });

  return writeCacheFileAndShare(
    zipFilename,
    zipBytes,
    'application/zip',
    'Fitpingi CSV-Export (.zip)',
  );
}
