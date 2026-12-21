import { and, asc, eq, inArray, isNull } from 'drizzle-orm';

import { db } from '@/db/client';
import {
  customExercises,
  exerciseCatalog,
  nutritionEntries,
  templateExercises,
} from '@/db/schema';
import { getCurrentLogicalDate } from '@/domain/date/logicalDate';
import { summarizeNutritionDay } from '@/domain/nutrition/nutritionMath';
import {
  findNextScheduledWorkout,
  resolveScheduledDay,
} from '@/domain/planner/scheduler';
import {
  buildNutritionWidgetSnapshot,
  buildTrainingWidgetSnapshot,
  createEmptyNutritionWidgetProps,
  createEmptyTrainingWidgetProps,
} from '@/domain/widgets/widgetSnapshots';
import { getActivePlanContext } from '@/features/planner/planRepo';
import { getProfile } from '@/features/profile/profileRepo';
import { getStreakSnapshot } from '@/features/streaks/streakRepo';
import { getActiveSession } from '@/features/workouts/workoutRepo';
import { getHueAngle } from '@/storage/mmkv';
import FitpingiNutritionWidget from '@/widgets/FitpingiNutritionWidget';
import FitpingiTrainingWidget from '@/widgets/FitpingiTrainingWidget';

function parseMusclesJson(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((m): m is string => typeof m === 'string')
      : [];
  } catch {
    return [];
  }
}

async function loadTemplatePrimaryMuscles(
  userId: string,
  templateId: string,
): Promise<string[]> {
  const rows = await db
    .select({
      catalogExerciseId: templateExercises.catalogExerciseId,
      customExerciseId: templateExercises.customExerciseId,
    })
    .from(templateExercises)
    .where(
      and(
        eq(templateExercises.userId, userId),
        eq(templateExercises.templateId, templateId),
        isNull(templateExercises.deletedAt),
      ),
    )
    .orderBy(asc(templateExercises.sortOrder));

  const catalogIds = rows
    .map((r) => r.catalogExerciseId)
    .filter((id): id is string => id !== null);
  const customIds = rows
    .map((r) => r.customExerciseId)
    .filter((id): id is string => id !== null);

  const [catRows, custRows] = await Promise.all([
    catalogIds.length > 0
      ? db
          .select({
            id: exerciseCatalog.id,
            primaryMusclesJson: exerciseCatalog.primaryMusclesJson,
          })
          .from(exerciseCatalog)
          .where(inArray(exerciseCatalog.id, catalogIds))
      : Promise.resolve([]),
    customIds.length > 0
      ? db
          .select({
            id: customExercises.id,
            primaryMusclesJson: customExercises.primaryMusclesJson,
          })
          .from(customExercises)
          .where(inArray(customExercises.id, customIds))
      : Promise.resolve([]),
  ]);

  const catMap = new Map(
    catRows.map((r) => [r.id, parseMusclesJson(r.primaryMusclesJson)]),
  );
  const custMap = new Map(
    custRows.map((r) => [r.id, parseMusclesJson(r.primaryMusclesJson)]),
  );

  const muscles: string[] = [];
  for (const row of rows) {
    if (row.catalogExerciseId) {
      muscles.push(...(catMap.get(row.catalogExerciseId) ?? []));
    } else if (row.customExerciseId) {
      muscles.push(...(custMap.get(row.customExerciseId) ?? []));
    }
  }
  return muscles;
}

/**
 * Computes today's (`04:00 Uhr`) nutrition totals vs profile targets and pushes
 * a fresh snapshot into the iOS WidgetKit & Android Glance Nutrition Widget.
 */
export async function syncNutritionWidget(
  userId: string,
  logicalToday: string = getCurrentLogicalDate(),
): Promise<void> {
  if (!userId) return;
  try {
    const [profile, entries] = await Promise.all([
      getProfile(userId),
      db
        .select({
          kcal: nutritionEntries.kcal,
          proteinG: nutritionEntries.proteinG,
          carbsG: nutritionEntries.carbsG,
          fatG: nutritionEntries.fatG,
        })
        .from(nutritionEntries)
        .where(
          and(
            eq(nutritionEntries.userId, userId),
            eq(nutritionEntries.logicalDate, logicalToday),
            isNull(nutritionEntries.deletedAt),
          ),
        ),
    ]);

    const totals = summarizeNutritionDay(entries, {
      calorieTargetKcal: profile?.calorieTargetKcal ?? null,
      proteinG: profile?.proteinG ?? null,
      carbsG: profile?.carbsG ?? null,
      fatG: profile?.fatG ?? null,
    });
    const props = buildNutritionWidgetSnapshot({
      logicalDate: logicalToday,
      consumedKcal: totals.kcal,
      consumedProteinG: totals.proteinG,
      consumedCarbsG: totals.carbsG,
      consumedFatG: totals.fatG,
      targetKcal: profile?.calorieTargetKcal ?? null,
      targetProteinG: profile?.proteinG ?? null,
      targetCarbsG: profile?.carbsG ?? null,
      targetFatG: profile?.fatG ?? null,
      hueAngle: getHueAngle(),
    });

    FitpingiNutritionWidget.updateSnapshot(props);
  } catch {
    // Non-fatal on Expo Go, web, or headless test runners.
  }
}

/**
 * Computes today's (`04:00 Uhr`) training plan state, target muscle groups,
 * active session status, and streak, then updates the Training Widget.
 */
export async function syncTrainingWidget(
  userId: string,
  logicalToday: string = getCurrentLogicalDate(),
): Promise<void> {
  if (!userId) return;
  try {
    const [activePlan, activeSession, streak] = await Promise.all([
      getActivePlanContext(userId, logicalToday),
      getActiveSession(userId),
      getStreakSnapshot(userId, logicalToday).catch(() => null),
    ]);

    const todayDay = activePlan
      ? resolveScheduledDay(logicalToday, activePlan.context, logicalToday)
      : null;
    const nextWorkout = activePlan
      ? findNextScheduledWorkout(activePlan.context, logicalToday, logicalToday)
      : null;

    let targetMuscles: string[] = [];
    if (activeSession) {
      targetMuscles = activeSession.exercises.flatMap((e) => e.primaryMuscles);
    } else if (todayDay?.templateId) {
      targetMuscles = await loadTemplatePrimaryMuscles(
        userId,
        todayDay.templateId,
      );
    }

    const props = buildTrainingWidgetSnapshot({
      logicalDate: logicalToday,
      todayDay,
      nextWorkout,
      activeSessionTitle: activeSession?.title ?? null,
      targetMuscles,
      trainingStreakDays: streak?.training.currentStreakDays ?? 0,
      hueAngle: getHueAngle(),
    });

    FitpingiTrainingWidget.updateSnapshot(props);
  } catch {
    // Non-fatal on Expo Go, web, or headless test runners.
  }
}

/**
 * Refreshes both Home Screen Widgets synchronously from local SQLite state.
 */
export async function syncAllWidgets(
  userId: string,
  logicalToday: string = getCurrentLogicalDate(),
): Promise<void> {
  if (!userId) return;
  await Promise.all([
    syncNutritionWidget(userId, logicalToday),
    syncTrainingWidget(userId, logicalToday),
  ]);
}

/**
 * Clears user data from Home Screen Widgets on logout or account deletion.
 */
export function clearWidgetsOnSignOut(): void {
  try {
    const hue = getHueAngle();
    FitpingiNutritionWidget.updateSnapshot(createEmptyNutritionWidgetProps(hue));
    FitpingiTrainingWidget.updateSnapshot(createEmptyTrainingWidgetProps(hue));
  } catch {
    // Non-fatal on unsupported runtimes.
  }
}
