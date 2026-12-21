import { isMuscleGroup15, type MuscleGroup15 } from '../muscles';
import type { FriendProfileBrief } from './socialDomain';

// ============================================================================
// Pure Phase 3.2 Stories & Overlay Stickers Logic (zero RN / Expo imports)
// ============================================================================

export type StoryType = 'photo' | 'text';

export type StoryBackgroundToken =
  | 'monochrome_dark'
  | 'monochrome_light'
  | 'accent_subtle'
  | 'accent_solid';

export type StoryStickerType =
  | 'none'
  | 'workout_summary'
  | 'muscle_map'
  | 'macro_ring';

export interface WorkoutSummaryStickerData {
  type: 'workout_summary';
  title: string;
  logicalDate: string;
  durationSec: number;
  totalVolumeKg: number;
  exerciseCount: number;
  totalPrCount: number;
  trainingStreakDays: number;
}

export interface MuscleMapStickerData {
  type: 'muscle_map';
  title: string;
  primaryMuscles: MuscleGroup15[];
  secondaryMuscles: MuscleGroup15[];
}

export interface MacroRingStickerData {
  type: 'macro_ring';
  logicalDate: string;
  consumedKcal: number;
  targetKcal: number | null;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export type StoryStickerData =
  | WorkoutSummaryStickerData
  | MuscleMapStickerData
  | MacroRingStickerData;

export interface StoryOverlayPayload {
  version: 1;
  sticker: StoryStickerData | null;
}

export interface StoryRecord {
  id: string;
  userId: string;
  storyType: StoryType;
  storageObjectPath: string | null;
  signedImageUrl: string | null;
  backgroundToken: StoryBackgroundToken;
  overlay: StoryOverlayPayload;
  caption: string | null;
  createdAt: string;
  expiresAt: string;
  viewedByMe: boolean;
  viewCount: number;
  author: FriendProfileBrief;
}

export interface StoryAuthorGroup {
  author: FriendProfileBrief;
  isOwn: boolean;
  stories: StoryRecord[];
  hasUnseen: boolean;
}

export interface StoryViewerPosition {
  authorIndex: number;
  storyIndex: number;
}

export const STORY_TTL_MS = 24 * 60 * 60 * 1000;
export const STORY_AUTO_ADVANCE_MS = 6_000;
export const STORY_CAPTION_MAX_LEN = 200;

export const STORY_BACKGROUNDS: readonly {
  token: StoryBackgroundToken;
  labelDe: string;
}[] = [
  { token: 'monochrome_dark', labelDe: 'Obsidian' },
  { token: 'monochrome_light', labelDe: 'Papier' },
  { token: 'accent_subtle', labelDe: 'Akzent sanft' },
  { token: 'accent_solid', labelDe: 'Akzent voll' },
];

export function isStoryBackgroundToken(
  value: unknown,
): value is StoryBackgroundToken {
  return (
    value === 'monochrome_dark' ||
    value === 'monochrome_light' ||
    value === 'accent_subtle' ||
    value === 'accent_solid'
  );
}

export function isStoryActive(expiresAtIso: string, nowMs: number): boolean {
  const expMs = Date.parse(expiresAtIso);
  return Number.isFinite(expMs) && expMs > nowMs;
}

export function buildStoryOverlayPayload(
  sticker: StoryStickerData | null,
): StoryOverlayPayload {
  return { version: 1, sticker };
}

function sanitizeMuscleList(raw: unknown): MuscleGroup15[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: MuscleGroup15[] = [];
  for (const item of raw) {
    if (isMuscleGroup15(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

/**
 * Safely parses `overlay_json` from Supabase into a strictly typed
 * `StoryOverlayPayload` (never throws on malformed JSON).
 */
export function parseStoryOverlayPayload(raw: unknown): StoryOverlayPayload {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { version: 1, sticker: null };
  }
  const obj = raw as Record<string, unknown>;
  const stickerRaw = obj.sticker;
  if (!stickerRaw || typeof stickerRaw !== 'object' || Array.isArray(stickerRaw)) {
    return { version: 1, sticker: null };
  }
  const s = stickerRaw as Record<string, unknown>;

  if (s.type === 'workout_summary' && typeof s.title === 'string') {
    return {
      version: 1,
      sticker: {
        type: 'workout_summary',
        title: s.title.slice(0, 100),
        logicalDate: typeof s.logicalDate === 'string' ? s.logicalDate : '',
        durationSec:
          typeof s.durationSec === 'number' && Number.isFinite(s.durationSec)
            ? Math.max(0, Math.round(s.durationSec))
            : 0,
        totalVolumeKg:
          typeof s.totalVolumeKg === 'number' && Number.isFinite(s.totalVolumeKg)
            ? Math.max(0, Math.round(s.totalVolumeKg * 10) / 10)
            : 0,
        exerciseCount:
          typeof s.exerciseCount === 'number' && Number.isFinite(s.exerciseCount)
            ? Math.max(0, Math.round(s.exerciseCount))
            : 0,
        totalPrCount:
          typeof s.totalPrCount === 'number' && Number.isFinite(s.totalPrCount)
            ? Math.max(0, Math.round(s.totalPrCount))
            : 0,
        trainingStreakDays:
          typeof s.trainingStreakDays === 'number' &&
          Number.isFinite(s.trainingStreakDays)
            ? Math.max(0, Math.round(s.trainingStreakDays))
            : 0,
      },
    };
  }

  if (s.type === 'muscle_map') {
    return {
      version: 1,
      sticker: {
        type: 'muscle_map',
        title:
          typeof s.title === 'string' && s.title.trim()
            ? s.title.trim().slice(0, 80)
            : 'Trainierte Muskelgruppen',
        primaryMuscles: sanitizeMuscleList(s.primaryMuscles),
        secondaryMuscles: sanitizeMuscleList(s.secondaryMuscles),
      },
    };
  }

  if (s.type === 'macro_ring') {
    return {
      version: 1,
      sticker: {
        type: 'macro_ring',
        logicalDate: typeof s.logicalDate === 'string' ? s.logicalDate : '',
        consumedKcal:
          typeof s.consumedKcal === 'number' && Number.isFinite(s.consumedKcal)
            ? Math.max(0, Math.round(s.consumedKcal))
            : 0,
        targetKcal:
          typeof s.targetKcal === 'number' &&
          Number.isFinite(s.targetKcal) &&
          s.targetKcal > 0
            ? Math.round(s.targetKcal)
            : null,
        proteinG:
          typeof s.proteinG === 'number' && Number.isFinite(s.proteinG)
            ? Math.max(0, Math.round(s.proteinG))
            : 0,
        carbsG:
          typeof s.carbsG === 'number' && Number.isFinite(s.carbsG)
            ? Math.max(0, Math.round(s.carbsG))
            : 0,
        fatG:
          typeof s.fatG === 'number' && Number.isFinite(s.fatG)
            ? Math.max(0, Math.round(s.fatG))
            : 0,
      },
    };
  }

  return { version: 1, sticker: null };
}

/**
 * Filters expired stories, groups remaining active stories by author (ordered
 * oldest -> newest inside each author), places the current user first, then
 * unseen friend groups before fully-seen friend groups.
 */
export function groupStoriesByAuthor(
  stories: readonly StoryRecord[],
  currentUserId: string,
  nowMs: number,
): StoryAuthorGroup[] {
  const byUser = new Map<string, StoryRecord[]>();

  for (const story of stories) {
    if (!isStoryActive(story.expiresAt, nowMs)) {
      continue;
    }
    const list = byUser.get(story.userId) ?? [];
    list.push(story);
    byUser.set(story.userId, list);
  }

  const groups: StoryAuthorGroup[] = [];
  for (const [uid, list] of byUser.entries()) {
    list.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    const isOwn = uid === currentUserId;
    const hasUnseen = !isOwn && list.some((s) => !s.viewedByMe);
    groups.push({
      author: list[0].author,
      isOwn,
      stories: list,
      hasUnseen,
    });
  }

  groups.sort((a, b) => {
    if (a.isOwn !== b.isOwn) return a.isOwn ? -1 : 1;
    if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
    const aLatest = Date.parse(a.stories[a.stories.length - 1].createdAt);
    const bLatest = Date.parse(b.stories[b.stories.length - 1].createdAt);
    return bLatest - aLatest;
  });

  return groups;
}

/**
 * Deterministic tap-left / tap-right / auto-advance navigation across stories
 * and author groups. Returns `null` when reaching the end (close viewer).
 */
export function resolveStoryViewerNavigation(
  groups: readonly StoryAuthorGroup[],
  current: StoryViewerPosition,
  direction: 'next' | 'prev',
): StoryViewerPosition | null {
  const group = groups[current.authorIndex];
  if (!group) {
    return null;
  }

  if (direction === 'next') {
    if (current.storyIndex + 1 < group.stories.length) {
      return {
        authorIndex: current.authorIndex,
        storyIndex: current.storyIndex + 1,
      };
    }
    if (current.authorIndex + 1 < groups.length) {
      return {
        authorIndex: current.authorIndex + 1,
        storyIndex: 0,
      };
    }
    return null;
  }

  if (current.storyIndex > 0) {
    return {
      authorIndex: current.authorIndex,
      storyIndex: current.storyIndex - 1,
    };
  }
  if (current.authorIndex > 0) {
    const prevGroup = groups[current.authorIndex - 1];
    return {
      authorIndex: current.authorIndex - 1,
      storyIndex: Math.max(0, prevGroup.stories.length - 1),
    };
  }
  return { authorIndex: 0, storyIndex: 0 };
}

export function formatStoryAgeDe(createdAtIso: string, nowMs: number): string {
  const createdMs = Date.parse(createdAtIso);
  if (!Number.isFinite(createdMs)) {
    return 'Gerade eben';
  }
  const diffMin = Math.max(0, Math.floor((nowMs - createdMs) / 60_000));
  if (diffMin < 1) {
    return 'Gerade eben';
  }
  if (diffMin < 60) {
    return `vor ${diffMin} Min.`;
  }
  const hours = Math.floor(diffMin / 60);
  return `vor ${hours} Std.`;
}

export function computeMacroRingProgress(
  consumedKcal: number,
  targetKcal: number | null,
): { ratio: number; percent: number } {
  if (targetKcal === null || !Number.isFinite(targetKcal) || targetKcal <= 0) {
    return { ratio: consumedKcal > 0 ? 1 : 0, percent: consumedKcal > 0 ? 100 : 0 };
  }
  const raw = Math.max(0, consumedKcal / targetKcal);
  return {
    ratio: Math.min(1, Math.round(raw * 1000) / 1000),
    percent: Math.round(raw * 100),
  };
}
