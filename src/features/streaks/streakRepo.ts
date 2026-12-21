import { and, eq, isNull } from 'drizzle-orm';

import { db } from '@/db/client';
import { nutritionEntries, workoutSessions } from '@/db/schema';
import { getCurrentLogicalDate } from '@/domain/date/logicalDate';
import {
  computeNutritionStreak,
  computeTrainingStreak,
  type NutritionStreakResult,
  type TrainingStreakResult,
} from '@/domain/streaks/streaks';
import { getActivePlanContext } from '@/features/planner/planRepo';

export interface StreakSnapshot {
  logicalToday: string;
  training: TrainingStreakResult;
  nutrition: NutritionStreakResult;
}

/**
 * Loads active plan context, completed workout dates, and nutrition logging
 * dates from SQLite to compute live Phase-2 intelligent streaks.
 */
export async function getStreakSnapshot(
  userId: string,
  logicalToday: string = getCurrentLogicalDate(),
): Promise<StreakSnapshot> {
  const [activePlan, completedSessions, nutritionDates] = await Promise.all([
    getActivePlanContext(userId, logicalToday),
    db
      .select({ logicalDate: workoutSessions.logicalDate })
      .from(workoutSessions)
      .where(
        and(
          eq(workoutSessions.userId, userId),
          eq(workoutSessions.status, 'completed'),
          isNull(workoutSessions.deletedAt),
        ),
      ),
    db
      .select({ logicalDate: nutritionEntries.logicalDate })
      .from(nutritionEntries)
      .where(
        and(
          eq(nutritionEntries.userId, userId),
          isNull(nutritionEntries.deletedAt),
        ),
      ),
  ]);

  const training = computeTrainingStreak({
    plannerContext: activePlan?.context ?? null,
    completedSessionDates: completedSessions.map((r) => r.logicalDate),
    logicalToday,
  });

  const nutrition = computeNutritionStreak({
    loggedLogicalDates: nutritionDates.map((r) => r.logicalDate),
    logicalToday,
  });

  return {
    logicalToday,
    training,
    nutrition,
  };
}
