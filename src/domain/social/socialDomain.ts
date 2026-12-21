import { isValidIsoDate } from '../date/logicalDate';
import type { WorkoutLiveActivityProps } from '../widgets/widgetSnapshots';

// ============================================================================
// Pure Phase 3.1 Social Domain Logic (zero RN / Expo / Supabase imports)
// ============================================================================

export type FriendshipStatus = 'pending' | 'accepted' | 'blocked';
export type ActivityEventType =
  | 'workout_completed'
  | 'pr_achieved'
  | 'goal_reached';
export type CheerIconKey = 'flame' | 'zap' | 'trophy';

export interface SocialProfileRecord {
  userId: string;
  handle: string;
  displayName: string;
  inviteCode: string;
  shareLiveWorkoutDefault: boolean;
  shareMacrosEnabled: boolean;
  shareActivityEnabled: boolean;
}

export interface FriendProfileBrief {
  userId: string;
  handle: string;
  displayName: string;
}

export interface FriendshipRecord {
  id: string;
  requesterId: string;
  addresseeId: string;
  status: FriendshipStatus;
  createdAt: string;
  friend: FriendProfileBrief;
}

export interface PartitionedFriendships {
  accepted: FriendshipRecord[];
  incomingPending: FriendshipRecord[];
  outgoingPending: FriendshipRecord[];
  blocked: FriendshipRecord[];
}

export interface SharedDailySummaryPayload {
  user_id: string;
  logical_date: string;
  calories_consumed: number;
  calorie_target: number | null;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  workout_completed: boolean;
  share_macros_enabled: boolean;
  updated_at: string;
}

export interface ActiveLiveWorkoutPayload {
  user_id: string;
  session_id: string;
  workout_title: string;
  current_exercise_name: string;
  current_set_index: number;
  total_sets: number;
  side_status_label: string;
  target_label: string;
  started_at: string;
  is_live_shared: boolean;
  updated_at: string;
}

export interface ActivityEventPayload {
  user_id: string;
  logical_date: string;
  event_type: ActivityEventType;
  title: string;
  subtitle: string | null;
}

export interface CheerPreset {
  id: string;
  iconKey: CheerIconKey;
  label: string;
  message: string;
}

export interface IncomingCheerEvent {
  id: string;
  sessionId: string;
  senderId: string;
  senderDisplayName: string;
  senderHandle: string | null;
  iconKey: CheerIconKey;
  message: string;
  createdAtMs: number;
}

const HANDLE_REGEX = /^[a-z0-9_]{3,24}$/;
const INVITE_CODE_REGEX = /^[A-Za-z0-9_-]{8,32}$/;

export const CHEER_COOLDOWN_MS = 5_000;

export const CHEER_PRESETS: readonly CheerPreset[] = [
  {
    id: 'push',
    iconKey: 'flame',
    label: 'Zieh durch',
    message: 'Stark! Zieh den nächsten Satz voll durch.',
  },
  {
    id: 'focus',
    iconKey: 'zap',
    label: 'Fokus',
    message: 'Voller Fokus — saubere Wiederholungen!',
  },
  {
    id: 'pr',
    iconKey: 'trophy',
    label: 'PR-Alarm',
    message: 'Heute fällt ein neuer Bestwert!',
  },
];

/**
 * Normalizes and validates a user handle (`3..24` lowercase `[a-z0-9_]`).
 * Strips optional leading `@` and surrounding whitespace.
 */
export function normalizeSocialHandle(raw: string): string | null {
  const cleaned = raw.trim().replace(/^@+/, '').toLowerCase();
  if (!HANDLE_REGEX.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export function isValidInviteCode(raw: string): boolean {
  return INVITE_CODE_REGEX.test(raw.trim());
}

/**
 * Generates a deterministic-format URL-safe invite link (`fitpingi://social?invite=<code>`).
 */
export function buildInviteLink(inviteCode: string): string {
  return `fitpingi://social?invite=${encodeURIComponent(inviteCode.trim())}`;
}

/**
 * Extracts either a clean invite code or a normalized `@handle` from user input
 * (supports raw `@handle`, raw invite code, or full `fitpingi://social?invite=...` URL).
 */
export function parseFriendLookupQuery(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  const inviteMatch = /[?&]invite=([A-Za-z0-9_-]{8,32})/.exec(trimmed);
  if (inviteMatch?.[1]) {
    return inviteMatch[1];
  }

  if (trimmed.startsWith('@')) {
    return normalizeSocialHandle(trimmed);
  }

  if (isValidInviteCode(trimmed) && /^[A-Z0-9_-]{8,32}$/.test(trimmed) && /[A-Z-]/.test(trimmed)) {
    return trimmed;
  }

  const normalizedHandle = normalizeSocialHandle(trimmed);
  if (normalizedHandle) {
    return normalizedHandle;
  }

  return isValidInviteCode(trimmed) ? trimmed : null;
}

/**
 * Generates a short alphanumeric invite code (12 chars) without ambiguous glyphs.
 */
export function generateInviteCode(
  randomBytesFn?: (len: number) => Uint8Array,
): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const length = 12;
  let bytes: Uint8Array;
  if (randomBytesFn) {
    bytes = randomBytesFn(length);
  } else {
    const buf = new Uint8Array(new ArrayBuffer(length));
    const c = globalThis.crypto;
    if (c && typeof c.getRandomValues === 'function') {
      c.getRandomValues(buf);
    } else {
      for (let i = 0; i < length; i += 1) {
        buf[i] = Math.floor(Math.random() * 256);
      }
    }
    bytes = buf;
  }
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

/**
 * Splits friendship rows cleanly into accepted, incoming pending, outgoing
 * pending, and blocked buckets for the current user.
 */
export function partitionFriendships(
  rows: readonly FriendshipRecord[],
  currentUserId: string,
): PartitionedFriendships {
  const accepted: FriendshipRecord[] = [];
  const incomingPending: FriendshipRecord[] = [];
  const outgoingPending: FriendshipRecord[] = [];
  const blocked: FriendshipRecord[] = [];

  for (const row of rows) {
    if (row.status === 'accepted') {
      accepted.push(row);
    } else if (row.status === 'blocked') {
      blocked.push(row);
    } else if (row.status === 'pending') {
      if (row.addresseeId === currentUserId) {
        incomingPending.push(row);
      } else {
        outgoingPending.push(row);
      }
    }
  }

  return { accepted, incomingPending, outgoingPending, blocked };
}

/**
 * Checks whether sending another cheer to the same session is rate-limited.
 */
export function isCheerRateLimited(
  lastSentAtMs: number | null | undefined,
  nowMs: number,
  cooldownMs: number = CHEER_COOLDOWN_MS,
): boolean {
  if (lastSentAtMs === null || lastSentAtMs === undefined) {
    return false;
  }
  return nowMs - lastSentAtMs < cooldownMs;
}

/**
 * Builds the strictly sanitized `shared_daily_summaries` opt-in projection row.
 * Never includes individual food items, notes, or private body metrics.
 */
export function buildSharedDailySummaryPayload(input: {
  userId: string;
  logicalDate: string;
  caloriesConsumed: number;
  calorieTarget: number | null;
  proteinG: number;
  carbsG: number;
  fatG: number;
  workoutCompleted: boolean;
  shareMacrosEnabled: boolean;
  nowMs?: number;
}): SharedDailySummaryPayload {
  if (!isValidIsoDate(input.logicalDate)) {
    throw new RangeError(`Invalid logicalDate: ${input.logicalDate}`);
  }
  const round1 = (n: number) => Math.max(0, Math.round(n * 10) / 10);
  return {
    user_id: input.userId,
    logical_date: input.logicalDate,
    calories_consumed: Math.max(0, Math.round(input.caloriesConsumed)),
    calorie_target:
      input.calorieTarget !== null && input.calorieTarget > 0
        ? Math.round(input.calorieTarget)
        : null,
    protein_g: round1(input.proteinG),
    carbs_g: round1(input.carbsG),
    fat_g: round1(input.fatG),
    workout_completed: Boolean(input.workoutCompleted),
    share_macros_enabled: Boolean(input.shareMacrosEnabled),
    updated_at: new Date(input.nowMs ?? Date.now()).toISOString(),
  };
}

/**
 * Extracts `currentSetIndex` and `totalSets` from a `Satz X/Y` label safely.
 */
function parseSetProgressLabel(label: string): {
  currentSetIndex: number;
  totalSets: number;
} {
  const match = /(\d+)\s*\/\s*(\d+)/.exec(label);
  if (!match) {
    return { currentSetIndex: 1, totalSets: 0 };
  }
  return {
    currentSetIndex: Math.max(0, Number(match[1])),
    totalSets: Math.max(0, Number(match[2])),
  };
}

/**
 * Builds the strictly opt-in `active_workout_sessions` projection payload from
 * a `WorkoutLiveActivityProps` snapshot (separate from private `workout_sessions`).
 */
export function buildActiveLiveWorkoutPayload(input: {
  userId: string;
  snapshot: WorkoutLiveActivityProps;
  startedAtMs: number;
  isLiveShared: boolean;
  nowMs?: number;
}): ActiveLiveWorkoutPayload {
  const { currentSetIndex, totalSets } = parseSetProgressLabel(
    input.snapshot.setProgressLabel,
  );
  return {
    user_id: input.userId,
    session_id: input.snapshot.sessionId,
    workout_title: input.snapshot.workoutTitle.slice(0, 100),
    current_exercise_name: input.snapshot.exerciseName.slice(0, 120),
    current_set_index: currentSetIndex,
    total_sets: totalSets,
    side_status_label: input.snapshot.sideStatusLabel,
    target_label: input.snapshot.targetLabel,
    started_at: new Date(input.startedAtMs).toISOString(),
    is_live_shared: Boolean(input.isLiveShared),
    updated_at: new Date(input.nowMs ?? Date.now()).toISOString(),
  };
}

/**
 * Builds an opt-in `shared_activity_events` projection row (`workout_completed`,
 * `pr_achieved`, or `goal_reached`).
 */
export function buildActivityEventPayload(input: {
  userId: string;
  logicalDate: string;
  eventType: ActivityEventType;
  title: string;
  subtitle?: string | null;
}): ActivityEventPayload {
  if (!isValidIsoDate(input.logicalDate)) {
    throw new RangeError(`Invalid logicalDate: ${input.logicalDate}`);
  }
  const cleanTitle = input.title.trim().slice(0, 120);
  if (!cleanTitle) {
    throw new RangeError('Activity event title must not be empty');
  }
  const cleanSubtitle = input.subtitle?.trim().slice(0, 200) || null;
  return {
    user_id: input.userId,
    logical_date: input.logicalDate,
    event_type: input.eventType,
    title: cleanTitle,
    subtitle: cleanSubtitle,
  };
}

export function formatLiveElapsedMinutesDe(
  startedAtIso: string,
  nowMs: number,
): string {
  const startMs = Date.parse(startedAtIso);
  if (!Number.isFinite(startMs)) {
    return 'Aktiv';
  }
  const mins = Math.max(0, Math.floor((nowMs - startMs) / 60_000));
  if (mins < 60) {
    return `${mins} Min.`;
  }
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  return `${h} Std. ${rem} Min.`;
}
