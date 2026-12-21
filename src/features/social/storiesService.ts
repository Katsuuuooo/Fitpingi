import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { File } from 'expo-file-system';

import { db } from '@/db/client';
import {
  customExercises,
  exerciseCatalog,
  nutritionEntries,
  sessionExercises,
} from '@/db/schema';
import { getCurrentLogicalDate } from '@/domain/date/logicalDate';
import { isMuscleGroup15, type MuscleGroup15 } from '@/domain/muscles';
import { summarizeNutritionDay } from '@/domain/nutrition/nutritionMath';
import {
  isCheerRateLimited,
  type CheerPreset,
  type FriendProfileBrief,
  type IncomingCheerEvent,
} from '@/domain/social/socialDomain';
import {
  buildStoryOverlayPayload,
  groupStoriesByAuthor,
  isStoryBackgroundToken,
  parseStoryOverlayPayload,
  STORY_CAPTION_MAX_LEN,
  STORY_TTL_MS,
  type MacroRingStickerData,
  type MuscleMapStickerData,
  type StoryAuthorGroup,
  type StoryBackgroundToken,
  type StoryRecord,
  type StoryStickerData,
  type StoryType,
  type WorkoutSummaryStickerData,
} from '@/domain/social/storiesDomain';
import { getProfile } from '@/features/profile/profileRepo';
import { getStreakSnapshot } from '@/features/streaks/streakRepo';
import {
  getSessionSummary,
  listRecentCompletedSessions,
} from '@/features/workouts/workoutRepo';
import { getSocialPrivacyJson } from '@/storage/mmkv';
import { getSupabaseClientOrNull } from '@/sync/supabaseClient';

export const STORY_BUCKET = 'fitpingi-stories';
const MAX_STORY_UPLOAD_BYTES = 5 * 1024 * 1024;
const SIGNED_URL_TTL_SECONDS = 3600;

let cachedStoryGroups: StoryAuthorGroup[] = [];
const lastStoryCheerByKey = new Map<string, number>();

export function setCachedStoryGroups(groups: StoryAuthorGroup[]): void {
  cachedStoryGroups = groups;
}

export function getCachedStoryGroups(): StoryAuthorGroup[] {
  return cachedStoryGroups;
}

function generateStoryUuid(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(new ArrayBuffer(16));
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function parseMusclesJson(raw: string | null | undefined): MuscleGroup15[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((m): m is MuscleGroup15 => isMuscleGroup15(m));
  } catch {
    return [];
  }
}

function resolveImageMimeAndExt(mimeType?: string | null): {
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  ext: 'jpg' | 'png' | 'webp';
} {
  const normalized = (mimeType ?? '').toLowerCase();
  if (normalized === 'image/png') {
    return { contentType: 'image/png', ext: 'png' };
  }
  if (normalized === 'image/webp') {
    return { contentType: 'image/webp', ext: 'webp' };
  }
  return { contentType: 'image/jpeg', ext: 'jpg' };
}

async function fetchAuthorProfileMap(
  userIds: readonly string[],
): Promise<Map<string, FriendProfileBrief>> {
  const map = new Map<string, FriendProfileBrief>();
  const supabase = getSupabaseClientOrNull();
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (!supabase || uniqueIds.length === 0) {
    return map;
  }

  const { data } = await supabase
    .from('social_profiles')
    .select('user_id, handle, display_name')
    .in('user_id', uniqueIds);

  for (const row of data ?? []) {
    const uid = String(row.user_id);
    map.set(uid, {
      userId: uid,
      handle: String(row.handle),
      displayName: String(row.display_name),
    });
  }
  return map;
}

/**
 * Loads all active (< 24h) stories visible to the user (own + accepted friends),
 * resolves short-lived signed URLs for private bucket photos, and groups them by author.
 */
export async function listActiveStories(
  userId: string,
  nowMs: number = Date.now(),
): Promise<StoryAuthorGroup[]> {
  const supabase = getSupabaseClientOrNull();
  if (!supabase || !userId) {
    return [];
  }

  const nowIso = new Date(nowMs).toISOString();
  const { data: storyRows, error } = await supabase
    .from('stories')
    .select(
      'id, user_id, story_type, storage_object_path, background_token, overlay_json, caption, created_at, expires_at',
    )
    .gt('expires_at', nowIso)
    .order('created_at', { ascending: true });

  if (error || !storyRows || storyRows.length === 0) {
    setCachedStoryGroups([]);
    return [];
  }

  const storyIds = storyRows.map((r) => String(r.id));
  const authorIds = storyRows.map((r) => String(r.user_id));
  const photoPaths = storyRows
    .map((r) =>
      typeof r.storage_object_path === 'string' && r.storage_object_path.length > 0
        ? r.storage_object_path
        : null,
    )
    .filter((p): p is string => p !== null);

  const [profileMap, viewsResult, signedUrlsResult] = await Promise.all([
    fetchAuthorProfileMap(authorIds),
    supabase
      .from('story_views')
      .select('story_id, viewer_id')
      .in('story_id', storyIds),
    photoPaths.length > 0
      ? supabase.storage
          .from(STORY_BUCKET)
          .createSignedUrls(photoPaths, SIGNED_URL_TTL_SECONDS)
      : Promise.resolve({ data: [] as { path: string | null; signedUrl: string }[], error: null }),
  ]);

  const viewedByMeSet = new Set<string>();
  const viewCountMap = new Map<string, number>();
  for (const v of viewsResult.data ?? []) {
    const sid = String(v.story_id);
    const vid = String(v.viewer_id);
    viewCountMap.set(sid, (viewCountMap.get(sid) ?? 0) + 1);
    if (vid === userId) {
      viewedByMeSet.add(sid);
    }
  }

  const signedUrlByPath = new Map<string, string>();
  for (const item of signedUrlsResult.data ?? []) {
    if (item.path && item.signedUrl) {
      signedUrlByPath.set(item.path, item.signedUrl);
    }
  }

  const ownPrivacy = getSocialPrivacyJson();
  const records: StoryRecord[] = storyRows.map((row) => {
    const id = String(row.id);
    const authorId = String(row.user_id);
    const storyType: StoryType = row.story_type === 'photo' ? 'photo' : 'text';
    const storageObjectPath =
      typeof row.storage_object_path === 'string' ? row.storage_object_path : null;
    const backgroundToken: StoryBackgroundToken = isStoryBackgroundToken(
      row.background_token,
    )
      ? row.background_token
      : 'monochrome_dark';

    const author: FriendProfileBrief = profileMap.get(authorId) ?? {
      userId: authorId,
      handle: authorId === userId ? (ownPrivacy.handle ?? 'du') : 'freund',
      displayName:
        authorId === userId ? (ownPrivacy.displayName ?? 'Du') : 'Freund',
    };

    return {
      id,
      userId: authorId,
      storyType,
      storageObjectPath,
      signedImageUrl: storageObjectPath
        ? (signedUrlByPath.get(storageObjectPath) ?? null)
        : null,
      backgroundToken,
      overlay: parseStoryOverlayPayload(row.overlay_json),
      caption: typeof row.caption === 'string' ? row.caption : null,
      createdAt: String(row.created_at),
      expiresAt: String(row.expires_at),
      viewedByMe: viewedByMeSet.has(id),
      viewCount: viewCountMap.get(id) ?? 0,
      author,
    };
  });

  const grouped = groupStoriesByAuthor(records, userId, nowMs);
  setCachedStoryGroups(grouped);
  return grouped;
}

export interface CreateStoryInput {
  storyType: StoryType;
  backgroundToken: StoryBackgroundToken;
  localImageUri?: string | null;
  imageMimeType?: string | null;
  sticker: StoryStickerData | null;
  caption?: string | null;
}

/**
 * Publishes a 24-hour Photo or Text Story (with optional SVG/Workout/Macro
 * sticker overlay) into `public.stories` and the private `fitpingi-stories` bucket.
 */
export async function createStory(
  userId: string,
  input: CreateStoryInput,
  nowMs: number = Date.now(),
): Promise<StoryRecord> {
  const supabase = getSupabaseClientOrNull();
  if (!supabase) {
    throw new Error('Offline oder Supabase nicht konfiguriert.');
  }

  const cachedPrivacy = getSocialPrivacyJson();
  let author: FriendProfileBrief | null = cachedPrivacy.handle
    ? {
        userId,
        handle: cachedPrivacy.handle,
        displayName: cachedPrivacy.displayName ?? 'Du',
      }
    : null;

  if (!author) {
    const profileMap = await fetchAuthorProfileMap([userId]);
    author = profileMap.get(userId) ?? null;
  }
  if (!author) {
    throw new Error(
      'Bitte lege zuerst im Freunde-Tab unter „Teilen“ deinen @Handle an.',
    );
  }

  const cleanCaption =
    input.caption && input.caption.trim().length > 0
      ? input.caption.trim().slice(0, STORY_CAPTION_MAX_LEN)
      : null;

  const storyId = generateStoryUuid();
  let storageObjectPath: string | null = null;

  if (input.storyType === 'photo') {
    if (!input.localImageUri) {
      throw new Error('Bitte wähle zuerst ein Foto aus.');
    }
    const { contentType, ext } = resolveImageMimeAndExt(input.imageMimeType);
    const localFile = new File(input.localImageUri);
    const arrayBuffer = await localFile.arrayBuffer();
    if (arrayBuffer.byteLength === 0) {
      throw new Error('Das gewählte Foto konnte nicht gelesen werden.');
    }
    if (arrayBuffer.byteLength > MAX_STORY_UPLOAD_BYTES) {
      throw new Error('Das Foto ist größer als 5 MB. Bitte wähle ein kleineres Bild.');
    }

    storageObjectPath = `${userId}/${storyId}.${ext}`;
    const { error: uploadErr } = await supabase.storage
      .from(STORY_BUCKET)
      .upload(storageObjectPath, arrayBuffer, {
        contentType,
        upsert: false,
      });

    if (uploadErr) {
      throw new Error(`Foto-Upload fehlgeschlagen: ${uploadErr.message}`);
    }
  }

  const overlay = buildStoryOverlayPayload(input.sticker);
  const createdAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + STORY_TTL_MS).toISOString();

  const { error: insertErr } = await supabase.from('stories').insert({
    id: storyId,
    user_id: userId,
    story_type: input.storyType,
    storage_object_path: storageObjectPath,
    background_token: input.backgroundToken,
    overlay_json: overlay,
    caption: cleanCaption,
    created_at: createdAt,
    expires_at: expiresAt,
  });

  if (insertErr) {
    if (storageObjectPath) {
      void supabase.storage.from(STORY_BUCKET).remove([storageObjectPath]);
    }
    throw new Error(`Story konnte nicht gespeichert werden: ${insertErr.message}`);
  }

  let signedImageUrl: string | null = null;
  if (storageObjectPath) {
    const { data: signed } = await supabase.storage
      .from(STORY_BUCKET)
      .createSignedUrl(storageObjectPath, SIGNED_URL_TTL_SECONDS);
    signedImageUrl = signed?.signedUrl ?? input.localImageUri ?? null;
  }

  return {
    id: storyId,
    userId,
    storyType: input.storyType,
    storageObjectPath,
    signedImageUrl,
    backgroundToken: input.backgroundToken,
    overlay,
    caption: cleanCaption,
    createdAt,
    expiresAt,
    viewedByMe: true,
    viewCount: 0,
    author,
  };
}

/**
 * Marks a story as viewed by the current user (idempotent upsert) and updates
 * the in-memory Story Bar cache so seen rings update immediately.
 */
export async function markStoryViewed(
  storyId: string,
  viewerId: string,
): Promise<void> {
  // Optimistically mark as seen in cache
  cachedStoryGroups = cachedStoryGroups.map((group) => {
    const updatedStories = group.stories.map((s) =>
      s.id === storyId ? { ...s, viewedByMe: true } : s,
    );
    return {
      ...group,
      stories: updatedStories,
      hasUnseen: !group.isOwn && updatedStories.some((s) => !s.viewedByMe),
    };
  });

  const supabase = getSupabaseClientOrNull();
  if (!supabase || !storyId || !viewerId) {
    return;
  }
  try {
    await supabase.from('story_views').upsert(
      {
        story_id: storyId,
        viewer_id: viewerId,
        viewed_at: new Date().toISOString(),
      },
      { onConflict: 'story_id,viewer_id' },
    );
  } catch {
    // Non-blocking.
  }
}

/**
 * Sends a Quick-Anfeuern cheer on a friend's Story (`story_cheers` + Realtime
 * broadcast on `fitpingi:cheers:<recipientId>`).
 */
export async function sendStoryCheer(
  senderId: string,
  recipientId: string,
  storyId: string,
  preset: CheerPreset,
  nowMs: number = Date.now(),
): Promise<void> {
  const rateKey = `${recipientId}:${storyId}`;
  if (isCheerRateLimited(lastStoryCheerByKey.get(rateKey), nowMs)) {
    throw new Error('Kurz warten, bevor du erneut anfeuerst.');
  }

  const supabase = getSupabaseClientOrNull();
  if (!supabase) {
    throw new Error('Offline oder Supabase nicht konfiguriert.');
  }

  const { data, error } = await supabase
    .from('story_cheers')
    .insert({
      story_id: storyId,
      sender_id: senderId,
      recipient_id: recipientId,
      icon_key: preset.iconKey,
      message: preset.message,
    })
    .select('id')
    .single();

  if (error) {
    throw new Error('Anfeuern fehlgeschlagen (Story evtl. abgelaufen).');
  }

  lastStoryCheerByKey.set(rateKey, nowMs);

  const ownPrivacy = getSocialPrivacyJson();
  const cheerPayload: IncomingCheerEvent = {
    id: String(data?.id ?? `${nowMs}`),
    sessionId: storyId,
    senderId,
    senderDisplayName: ownPrivacy.displayName ?? 'Freund',
    senderHandle: ownPrivacy.handle,
    iconKey: preset.iconKey,
    message: preset.message,
    createdAtMs: nowMs,
  };

  try {
    const channel = supabase.channel(`fitpingi:cheers:${recipientId}`);
    await channel.send({
      type: 'broadcast',
      event: 'cheer',
      payload: cheerPayload,
    });
    void supabase.removeChannel(channel);
  } catch {
    // Best-effort live broadcast.
  }
}

/**
 * Deletes the user's own story row and best-effort deletes its private storage object.
 */
export async function deleteOwnStory(
  userId: string,
  storyId: string,
  storageObjectPath: string | null,
): Promise<void> {
  const supabase = getSupabaseClientOrNull();
  if (!supabase) {
    throw new Error('Offline oder Supabase nicht konfiguriert.');
  }

  const { error } = await supabase
    .from('stories')
    .delete()
    .eq('id', storyId)
    .eq('user_id', userId);

  if (error) {
    throw new Error(error.message);
  }

  if (storageObjectPath) {
    void supabase.storage.from(STORY_BUCKET).remove([storageObjectPath]);
  }

  cachedStoryGroups = cachedStoryGroups
    .map((group) => ({
      ...group,
      stories: group.stories.filter((s) => s.id !== storyId),
    }))
    .filter((group) => group.stories.length > 0);
}

/**
 * Builds both the Workout Summary Sticker and the 15-Muscle-Group SVG Sticker
 * directly from a local SQLite workout session (works 100% offline).
 */
export async function buildWorkoutAndMuscleStickersForSession(
  userId: string,
  sessionId: string,
): Promise<{
  workoutSticker: WorkoutSummaryStickerData | null;
  muscleSticker: MuscleMapStickerData | null;
}> {
  const [summary, streak, seRows] = await Promise.all([
    getSessionSummary(userId, sessionId),
    getStreakSnapshot(userId),
    db
      .select({
        catalogExerciseId: sessionExercises.catalogExerciseId,
        customExerciseId: sessionExercises.customExerciseId,
      })
      .from(sessionExercises)
      .where(
        and(
          eq(sessionExercises.userId, userId),
          eq(sessionExercises.sessionId, sessionId),
          isNull(sessionExercises.deletedAt),
        ),
      )
      .orderBy(asc(sessionExercises.sortOrder)),
  ]);

  if (!summary) {
    return { workoutSticker: null, muscleSticker: null };
  }

  const workoutSticker: WorkoutSummaryStickerData = {
    type: 'workout_summary',
    title: summary.title,
    logicalDate: summary.logicalDate,
    durationSec: summary.durationSec,
    totalVolumeKg: summary.totalVolumeKg,
    exerciseCount: summary.exerciseCount,
    totalPrCount: summary.totalPrCount,
    trainingStreakDays: streak.training.currentStreakDays,
  };

  const catalogIds = seRows
    .map((r) => r.catalogExerciseId)
    .filter((id): id is string => id !== null);
  const customIds = seRows
    .map((r) => r.customExerciseId)
    .filter((id): id is string => id !== null);

  const [catRows, custRows] = await Promise.all([
    catalogIds.length > 0
      ? db
          .select({
            id: exerciseCatalog.id,
            primaryMusclesJson: exerciseCatalog.primaryMusclesJson,
            secondaryMusclesJson: exerciseCatalog.secondaryMusclesJson,
          })
          .from(exerciseCatalog)
          .where(inArray(exerciseCatalog.id, catalogIds))
      : Promise.resolve([]),
    customIds.length > 0
      ? db
          .select({
            id: customExercises.id,
            primaryMusclesJson: customExercises.primaryMusclesJson,
            secondaryMusclesJson: customExercises.secondaryMusclesJson,
          })
          .from(customExercises)
          .where(inArray(customExercises.id, customIds))
      : Promise.resolve([]),
  ]);

  const primarySet = new Set<MuscleGroup15>();
  const secondarySet = new Set<MuscleGroup15>();

  for (const row of [...catRows, ...custRows]) {
    for (const m of parseMusclesJson(row.primaryMusclesJson)) {
      primarySet.add(m);
    }
    for (const m of parseMusclesJson(row.secondaryMusclesJson)) {
      secondarySet.add(m);
    }
  }

  const primaryMuscles = Array.from(primarySet);
  const secondaryMuscles = Array.from(secondarySet).filter(
    (m) => !primarySet.has(m),
  );

  const muscleSticker: MuscleMapStickerData | null =
    primaryMuscles.length > 0 || secondaryMuscles.length > 0
      ? {
          type: 'muscle_map',
          title: summary.title,
          primaryMuscles,
          secondaryMuscles,
        }
      : null;

  return { workoutSticker, muscleSticker };
}

/**
 * Convenience helper for the Story Composer when opened without a `?sessionId`:
 * uses the user's most recent completed workout session if available.
 */
export async function buildLatestWorkoutAndMuscleStickers(
  userId: string,
): Promise<{
  workoutSticker: WorkoutSummaryStickerData | null;
  muscleSticker: MuscleMapStickerData | null;
}> {
  const recent = await listRecentCompletedSessions(userId, 1);
  if (recent.length === 0) {
    return { workoutSticker: null, muscleSticker: null };
  }
  return buildWorkoutAndMuscleStickersForSession(userId, recent[0].id);
}

/**
 * Builds today's (`04:00 Uhr`) Macro Ring Sticker from local SQLite nutrition
 * entries and profile targets.
 */
export async function buildTodayMacroSticker(
  userId: string,
  logicalToday: string = getCurrentLogicalDate(),
): Promise<MacroRingStickerData> {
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

  return {
    type: 'macro_ring',
    logicalDate: logicalToday,
    consumedKcal: Math.round(totals.kcal),
    targetKcal: profile?.calorieTargetKcal ?? null,
    proteinG: Math.round(totals.proteinG),
    carbsG: Math.round(totals.carbsG),
    fatG: Math.round(totals.fatG),
  };
}
