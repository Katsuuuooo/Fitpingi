// ============================================================================
// Pure JSON Envelope & 5-CSV RFC-4180 Export Serializer (SCHEMA.md §7)
// Zero RN / Expo / Drizzle / JSZip runtime imports.
// ============================================================================

export type ExportCsvFilename =
  | 'profile.csv'
  | 'workouts.csv'
  | 'workout_sets.csv'
  | 'plan_overrides.csv'
  | 'nutrition.csv';

export const CSV_HEADERS: Readonly<Record<ExportCsvFilename, string>> = {
  'profile.csv':
    'id,user_id,display_name,height_cm,weight_kg,birth_date,birth_date_precision,mifflin_variant,activity_level,activity_factor,goal_type,goal_offset_kcal,calorie_target_kcal,is_calorie_manual_override,protein_g,carbs_g,fat_g,is_protein_fixed,is_carbs_fixed,is_fat_fixed,default_warmup_rest_sec,default_working_rest_sec,default_dropset_rest_sec,default_failure_rest_sec,updated_at_iso',
  'workouts.csv':
    'session_id,logical_date,title,status,template_id,plan_revision_id,plan_slot_index,started_at_iso,completed_at_iso,notes',
  'workout_sets.csv':
    'set_id,session_id,logical_date,exercise_sort_order,exercise_name,exercise_source,catalog_exercise_id,custom_exercise_id,load_mode,side_mode,coupling_mode,set_number,side,set_type,weight_kg,reps,rest_seconds_override,is_completed,completed_at_iso',
  'plan_overrides.csv':
    'override_id,training_plan_id,revision_id,logical_date,override_type,origin_date,shift_days,swapped_with_date,target_slot_index,target_template_id,shift_batch_id,reverted_at_iso,created_at_iso',
  'nutrition.csv':
    'entry_id,logical_date,logged_at_iso,food_item_id,item_name,brand,amount_value,amount_unit,grams_equivalent,kcal,protein_g,carbs_g,fat_g,source,verification_status',
};

export interface ExportProfileRow {
  id: string;
  userId: string;
  displayName: string | null;
  heightCm: number | null;
  weightKg: number | null;
  birthDate: string | null;
  birthDatePrecision: string;
  mifflinVariant: string;
  activityLevel: string;
  activityFactor: number;
  goalType: string;
  goalOffsetKcal: number;
  calorieTargetKcal: number | null;
  isCalorieManualOverride: boolean;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  isProteinFixed: boolean;
  isCarbsFixed: boolean;
  isFatFixed: boolean;
  defaultWarmupRestSec: number;
  defaultWorkingRestSec: number;
  defaultDropsetRestSec: number;
  defaultFailureRestSec: number;
  onboardingCompletedAt: number | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface ExportCustomExerciseRow {
  id: string;
  userId: string;
  name: string;
  aliases: string;
  equipment: string | null;
  primaryMusclesJson: string;
  secondaryMusclesJson: string;
  defaultLoadMode: string;
  defaultSideMode: string;
  defaultCouplingMode: string;
  notes: string | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface ExportTemplateRow {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  isArchived: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface ExportTemplateExerciseRow {
  id: string;
  userId: string;
  templateId: string;
  exerciseSource: string;
  catalogExerciseId: string | null;
  customExerciseId: string | null;
  sortOrder: number;
  defaultLoadMode: string;
  defaultSideMode: string;
  defaultCouplingMode: string;
  restSeconds: number | null;
  sideSwitchRestSeconds: number;
  notes: string | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface ExportTemplateSetRow {
  id: string;
  userId: string;
  templateExerciseId: string;
  setNumber: number;
  side: string;
  setType: string;
  targetWeightKg: number | null;
  targetReps: number | null;
  restSecondsOverride: number | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface ExportTrainingPlanRow {
  id: string;
  userId: string;
  name: string;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface ExportPlanRevisionRow {
  id: string;
  userId: string;
  trainingPlanId: string;
  revisionNumber: number;
  effectiveFromDate: string;
  cycleStartDate: string;
  plannedTimeLocal: string | null;
  cycleLengthDays: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface ExportPlanRevisionSlotRow {
  id: string;
  userId: string;
  planRevisionId: string;
  slotIndex: number;
  slotType: string;
  templateId: string | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface ExportPlanOverrideRow {
  id: string;
  userId: string;
  trainingPlanId: string;
  revisionId: string;
  logicalDate: string;
  overrideType: string;
  originDate: string | null;
  shiftDays: number | null;
  swappedWithDate: string | null;
  targetSlotIndex: number | null;
  targetTemplateId: string | null;
  shiftBatchId: string | null;
  revertedAt: number | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface ExportWorkoutSessionRow {
  id: string;
  userId: string;
  templateId: string | null;
  planRevisionId: string | null;
  planSlotIndex: number | null;
  title: string;
  status: string;
  startedAt: number;
  logicalDate: string;
  completedAt: number | null;
  notes: string | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface ExportSessionExerciseRow {
  id: string;
  userId: string;
  sessionId: string;
  exerciseSource: string;
  catalogExerciseId: string | null;
  customExerciseId: string | null;
  exerciseNameSnapshot: string;
  sortOrder: number;
  loadMode: string;
  sideMode: string;
  couplingMode: string;
  restSeconds: number | null;
  sideSwitchRestSeconds: number;
  notes: string | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface ExportWorkoutSetRow {
  id: string;
  userId: string;
  sessionExerciseId: string;
  setNumber: number;
  side: string;
  setType: string;
  weightKg: number | null;
  reps: number | null;
  restSecondsOverride: number | null;
  isCompleted: boolean;
  completedAt: number | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface ExportFoodItemRow {
  id: string;
  userId: string;
  seedKey: string | null;
  barcode: string | null;
  name: string;
  brand: string | null;
  kcalPer100: number;
  proteinPer100: number;
  carbsPer100: number;
  fatPer100: number;
  unitBase: string;
  servingName: string | null;
  servingSizeBaseUnits: number | null;
  source: string;
  verificationStatus: string;
  lastUsedAt: number | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface ExportNutritionEntryRow {
  id: string;
  userId: string;
  foodItemId: string | null;
  itemName: string;
  brandSnapshot: string | null;
  amountValue: number;
  amountUnit: string;
  gramsEquivalent: number | null;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  source: string;
  verificationStatus: string;
  loggedAt: number;
  logicalDate: string;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface ExportDatabaseSnapshot {
  userId: string;
  profile: ExportProfileRow | null;
  customExercises: ExportCustomExerciseRow[];
  workoutTemplates: ExportTemplateRow[];
  templateExercises: ExportTemplateExerciseRow[];
  templateSets: ExportTemplateSetRow[];
  trainingPlans: ExportTrainingPlanRow[];
  planRevisions: ExportPlanRevisionRow[];
  planRevisionSlots: ExportPlanRevisionSlotRow[];
  planOverrides: ExportPlanOverrideRow[];
  workoutSessions: ExportWorkoutSessionRow[];
  sessionExercises: ExportSessionExerciseRow[];
  workoutSets: ExportWorkoutSetRow[];
  foodItems: ExportFoodItemRow[];
  nutritionEntries: ExportNutritionEntryRow[];
}

function isActive<T extends { deletedAt: number | null | undefined }>(row: T): boolean {
  return row.deletedAt === null || row.deletedAt === undefined;
}

function toIsoOrEmpty(epochMs: number | null | undefined): string {
  if (typeof epochMs !== 'number' || !Number.isFinite(epochMs)) {
    return '';
  }
  return new Date(epochMs).toISOString();
}

/**
 * RFC-4180 cell serializer: escapes `"` as `""` and quotes cells containing
 * commas, quotes, CR, or LF.
 */
export function escapeCsvCell(
  value: string | number | boolean | null | undefined,
): string {
  if (value === null || value === undefined) {
    return '';
  }
  const str = typeof value === 'boolean' ? (value ? 'true' : 'false') : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

function joinCsv(
  header: string,
  rows: (string | number | boolean | null | undefined)[][],
): string {
  const lines = [header];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return lines.join('\r\n');
}

export function buildExportFilenames(logicalDate: string): {
  jsonFilename: string;
  zipFilename: string;
} {
  return {
    jsonFilename: `fitpingi-export-${logicalDate}.json`,
    zipFilename: `fitpingi-export-${logicalDate}.zip`,
  };
}

/**
 * Builds the full nested JSON export envelope containing strictly active
 * (`deleted_at IS NULL`) rows per `SCHEMA.md` §7.
 */
export function buildExportJsonEnvelope(
  snapshot: ExportDatabaseSnapshot,
  exportedAtUtcIso: string = new Date().toISOString(),
): Record<string, unknown> {
  const activeProfile =
    snapshot.profile && isActive(snapshot.profile) ? snapshot.profile : null;

  const activeTemplateSetsByEx = new Map<string, ExportTemplateSetRow[]>();
  for (const s of snapshot.templateSets.filter(isActive)) {
    const list = activeTemplateSetsByEx.get(s.templateExerciseId) ?? [];
    list.push(s);
    activeTemplateSetsByEx.set(s.templateExerciseId, list);
  }
  for (const list of activeTemplateSetsByEx.values()) {
    list.sort((a, b) => a.setNumber - b.setNumber || a.side.localeCompare(b.side));
  }

  const activeTemplateExByTpl = new Map<string, (ExportTemplateExerciseRow & { sets: ExportTemplateSetRow[] })[]>();
  for (const ex of snapshot.templateExercises.filter(isActive)) {
    const list = activeTemplateExByTpl.get(ex.templateId) ?? [];
    list.push({ ...ex, sets: activeTemplateSetsByEx.get(ex.id) ?? [] });
    activeTemplateExByTpl.set(ex.templateId, list);
  }
  for (const list of activeTemplateExByTpl.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder);
  }

  const activeSlotsByRev = new Map<string, ExportPlanRevisionSlotRow[]>();
  for (const slot of snapshot.planRevisionSlots.filter(isActive)) {
    const list = activeSlotsByRev.get(slot.planRevisionId) ?? [];
    list.push(slot);
    activeSlotsByRev.set(slot.planRevisionId, list);
  }
  for (const list of activeSlotsByRev.values()) {
    list.sort((a, b) => a.slotIndex - b.slotIndex);
  }

  const activeWorkoutSetsByEx = new Map<string, ExportWorkoutSetRow[]>();
  for (const ws of snapshot.workoutSets.filter(isActive)) {
    const list = activeWorkoutSetsByEx.get(ws.sessionExerciseId) ?? [];
    list.push(ws);
    activeWorkoutSetsByEx.set(ws.sessionExerciseId, list);
  }
  for (const list of activeWorkoutSetsByEx.values()) {
    list.sort((a, b) => a.setNumber - b.setNumber || a.side.localeCompare(b.side));
  }

  const activeSessionExBySession = new Map<string, (ExportSessionExerciseRow & { sets: ExportWorkoutSetRow[] })[]>();
  for (const se of snapshot.sessionExercises.filter(isActive)) {
    const list = activeSessionExBySession.get(se.sessionId) ?? [];
    list.push({ ...se, sets: activeWorkoutSetsByEx.get(se.id) ?? [] });
    activeSessionExBySession.set(se.sessionId, list);
  }
  for (const list of activeSessionExBySession.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder);
  }

  return {
    schema_version: 1,
    exported_at_utc: exportedAtUtcIso,
    app: 'fitpingi',
    user_id: snapshot.userId,
    profile: activeProfile,
    custom_exercises: snapshot.customExercises.filter(isActive),
    workout_templates: snapshot.workoutTemplates
      .filter(isActive)
      .map((tpl) => ({
        ...tpl,
        exercises: activeTemplateExByTpl.get(tpl.id) ?? [],
      })),
    training_plans: snapshot.trainingPlans.filter(isActive),
    plan_revisions: snapshot.planRevisions
      .filter(isActive)
      .sort((a, b) => a.revisionNumber - b.revisionNumber)
      .map((rev) => ({
        ...rev,
        slots: activeSlotsByRev.get(rev.id) ?? [],
      })),
    plan_overrides: snapshot.planOverrides
      .filter(isActive)
      .sort((a, b) => a.logicalDate.localeCompare(b.logicalDate) || a.createdAt - b.createdAt),
    workout_sessions: snapshot.workoutSessions
      .filter(isActive)
      .sort((a, b) => a.startedAt - b.startedAt)
      .map((sess) => ({
        ...sess,
        exercises: activeSessionExBySession.get(sess.id) ?? [],
      })),
    food_items: snapshot.foodItems.filter(isActive),
    nutrition_entries: snapshot.nutritionEntries
      .filter(isActive)
      .sort((a, b) => a.logicalDate.localeCompare(b.logicalDate) || a.loggedAt - b.loggedAt),
  };
}

/**
 * Generates all 5 UTF-8 RFC-4180 CSV strings matching `SCHEMA.md` §7 headers exactly.
 */
export function buildExportCsvFiles(
  snapshot: ExportDatabaseSnapshot,
): Record<ExportCsvFilename, string> {
  // 1. profile.csv
  const profileRows: (string | number | boolean | null | undefined)[][] = [];
  if (snapshot.profile && isActive(snapshot.profile)) {
    const p = snapshot.profile;
    profileRows.push([
      p.id,
      p.userId,
      p.displayName,
      p.heightCm,
      p.weightKg,
      p.birthDate,
      p.birthDatePrecision,
      p.mifflinVariant,
      p.activityLevel,
      p.activityFactor,
      p.goalType,
      p.goalOffsetKcal,
      p.calorieTargetKcal,
      p.isCalorieManualOverride,
      p.proteinG,
      p.carbsG,
      p.fatG,
      p.isProteinFixed,
      p.isCarbsFixed,
      p.isFatFixed,
      p.defaultWarmupRestSec,
      p.defaultWorkingRestSec,
      p.defaultDropsetRestSec,
      p.defaultFailureRestSec,
      toIsoOrEmpty(p.updatedAt),
    ]);
  }

  // 2. workouts.csv
  const activeSessions = snapshot.workoutSessions
    .filter(isActive)
    .sort((a, b) => a.startedAt - b.startedAt);
  const workoutRows = activeSessions.map((s) => [
    s.id,
    s.logicalDate,
    s.title,
    s.status,
    s.templateId,
    s.planRevisionId,
    s.planSlotIndex,
    toIsoOrEmpty(s.startedAt),
    toIsoOrEmpty(s.completedAt),
    s.notes,
  ]);

  // 3. workout_sets.csv
  const sessionById = new Map<string, ExportWorkoutSessionRow>();
  for (const s of activeSessions) {
    sessionById.set(s.id, s);
  }
  const activeSessionExercises = snapshot.sessionExercises
    .filter((se) => isActive(se) && sessionById.has(se.sessionId));
  const sessionExById = new Map<string, ExportSessionExerciseRow>();
  for (const se of activeSessionExercises) {
    sessionExById.set(se.id, se);
  }
  const workoutSetRows = snapshot.workoutSets
    .filter((ws) => isActive(ws) && sessionExById.has(ws.sessionExerciseId))
    .map((ws) => {
      const se = sessionExById.get(ws.sessionExerciseId) as ExportSessionExerciseRow;
      const sess = sessionById.get(se.sessionId) as ExportWorkoutSessionRow;
      return { ws, se, sess };
    })
    .sort(
      (a, b) =>
        a.sess.startedAt - b.sess.startedAt ||
        a.se.sortOrder - b.se.sortOrder ||
        a.ws.setNumber - b.ws.setNumber ||
        a.ws.side.localeCompare(b.ws.side),
    )
    .map(({ ws, se, sess }) => [
      ws.id,
      sess.id,
      sess.logicalDate,
      se.sortOrder,
      se.exerciseNameSnapshot,
      se.exerciseSource,
      se.catalogExerciseId,
      se.customExerciseId,
      se.loadMode,
      se.sideMode,
      se.couplingMode,
      ws.setNumber,
      ws.side,
      ws.setType,
      ws.weightKg,
      ws.reps,
      ws.restSecondsOverride,
      ws.isCompleted,
      toIsoOrEmpty(ws.completedAt),
    ]);

  // 4. plan_overrides.csv
  const overrideRows = snapshot.planOverrides
    .filter(isActive)
    .sort((a, b) => a.logicalDate.localeCompare(b.logicalDate) || a.createdAt - b.createdAt)
    .map((o) => [
      o.id,
      o.trainingPlanId,
      o.revisionId,
      o.logicalDate,
      o.overrideType,
      o.originDate,
      o.shiftDays,
      o.swappedWithDate,
      o.targetSlotIndex,
      o.targetTemplateId,
      o.shiftBatchId,
      toIsoOrEmpty(o.revertedAt),
      toIsoOrEmpty(o.createdAt),
    ]);

  // 5. nutrition.csv
  const nutritionRows = snapshot.nutritionEntries
    .filter(isActive)
    .sort((a, b) => a.logicalDate.localeCompare(b.logicalDate) || a.loggedAt - b.loggedAt)
    .map((n) => [
      n.id,
      n.logicalDate,
      toIsoOrEmpty(n.loggedAt),
      n.foodItemId,
      n.itemName,
      n.brandSnapshot,
      n.amountValue,
      n.amountUnit,
      n.gramsEquivalent,
      n.kcal,
      n.proteinG,
      n.carbsG,
      n.fatG,
      n.source,
      n.verificationStatus,
    ]);

  return {
    'profile.csv': joinCsv(CSV_HEADERS['profile.csv'], profileRows),
    'workouts.csv': joinCsv(CSV_HEADERS['workouts.csv'], workoutRows),
    'workout_sets.csv': joinCsv(CSV_HEADERS['workout_sets.csv'], workoutSetRows),
    'plan_overrides.csv': joinCsv(CSV_HEADERS['plan_overrides.csv'], overrideRows),
    'nutrition.csv': joinCsv(CSV_HEADERS['nutrition.csv'], nutritionRows),
  };
}
