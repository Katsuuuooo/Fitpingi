import { and, eq, isNull } from 'drizzle-orm';

import { db } from '@/db/client';
import { nutritionEntries, workoutSessions } from '@/db/schema';
import { getCurrentLogicalDate } from '@/domain/date/logicalDate';
import { summarizeNutritionDay } from '@/domain/nutrition/nutritionMath';
import {
  buildActiveLiveWorkoutPayload,
  buildActivityEventPayload,
  buildSharedDailySummaryPayload,
  generateInviteCode,
  isCheerRateLimited,
  normalizeSocialHandle,
  parseFriendLookupQuery,
  type ActivityEventType,
  type CheerIconKey,
  type CheerPreset,
  type FriendProfileBrief,
  type FriendshipRecord,
  type FriendshipStatus,
  type IncomingCheerEvent,
  type SocialProfileRecord,
} from '@/domain/social/socialDomain';
import { buildWorkoutLiveActivitySnapshot } from '@/domain/widgets/widgetSnapshots';
import { getProfile } from '@/features/profile/profileRepo';
import {
  getActiveSession,
  type ActiveSessionDetail,
} from '@/features/workouts/workoutRepo';
import {
  getActiveLiveShareSessionId,
  getHueAngle,
  getSocialPrivacyJson,
  setActiveLiveShareSessionId,
  setSocialPrivacyJson,
} from '@/storage/mmkv';
import { getSupabaseClientOrNull } from '@/sync/supabaseClient';

export interface FriendLiveWorkoutItem {
  userId: string;
  sessionId: string;
  workoutTitle: string;
  currentExerciseName: string;
  currentSetIndex: number;
  totalSets: number;
  sideStatusLabel: string;
  targetLabel: string;
  startedAt: string;
  updatedAt: string;
  friend: FriendProfileBrief;
}

export interface FriendDailySummaryItem {
  userId: string;
  logicalDate: string;
  caloriesConsumed: number;
  calorieTarget: number | null;
  proteinG: number;
  carbsG: number;
  fatG: number;
  workoutCompleted: boolean;
  updatedAt: string;
  friend: FriendProfileBrief;
}

export interface FriendActivityEventItem {
  id: string;
  userId: string;
  logicalDate: string;
  eventType: ActivityEventType;
  title: string;
  subtitle: string | null;
  createdAt: string;
  friend: FriendProfileBrief;
}

const lastCheerSentBySession = new Map<string, number>();

function mapSocialProfileRow(row: Record<string, unknown>): SocialProfileRecord {
  return {
    userId: String(row.user_id),
    handle: String(row.handle),
    displayName: String(row.display_name),
    inviteCode: String(row.invite_code),
    shareLiveWorkoutDefault: Boolean(row.share_live_workout_default),
    shareMacrosEnabled: Boolean(row.share_macros_enabled),
    shareActivityEnabled: Boolean(row.share_activity_enabled),
  };
}

function cacheSocialProfileLocally(profile: SocialProfileRecord): void {
  setSocialPrivacyJson({
    handle: profile.handle,
    displayName: profile.displayName,
    inviteCode: profile.inviteCode,
    shareLiveWorkoutDefault: profile.shareLiveWorkoutDefault,
    shareMacrosEnabled: profile.shareMacrosEnabled,
    shareActivityEnabled: profile.shareActivityEnabled,
  });
}

export function getCachedSocialPrivacy() {
  return getSocialPrivacyJson();
}

/**
 * Loads the signed-in user's social profile from Supabase and mirrors its
 * opt-in flags into MMKV for 0-ms offline checks.
 */
export async function loadOwnSocialProfile(
  userId: string,
): Promise<SocialProfileRecord | null> {
  const supabase = getSupabaseClientOrNull();
  if (!supabase || !userId) {
    return null;
  }

  const { data, error } = await supabase
    .from('social_profiles')
    .select(
      'user_id, handle, display_name, invite_code, share_live_workout_default, share_macros_enabled, share_activity_enabled',
    )
    .eq('user_id', userId)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  const mapped = mapSocialProfileRow(data as Record<string, unknown>);
  cacheSocialProfileLocally(mapped);
  return mapped;
}

/**
 * Creates or updates the user's social handle, display name, and individual
 * revocable opt-in sharing switches (all default OFF).
 */
export async function upsertOwnSocialProfile(
  userId: string,
  input: {
    handle: string;
    displayName: string;
    shareLiveWorkoutDefault: boolean;
    shareMacrosEnabled: boolean;
    shareActivityEnabled: boolean;
  },
): Promise<SocialProfileRecord> {
  const supabase = getSupabaseClientOrNull();
  if (!supabase) {
    throw new Error('Supabase ist nicht konfiguriert.');
  }

  const normalizedHandle = normalizeSocialHandle(input.handle);
  if (!normalizedHandle) {
    throw new Error(
      'Ungültiger Benutzername (3–24 Zeichen, nur Kleinbuchstaben, Ziffern und _).',
    );
  }
  const cleanDisplayName = input.displayName.trim();
  if (!cleanDisplayName || cleanDisplayName.length > 60) {
    throw new Error('Bitte gib einen Anzeigenamen (1–60 Zeichen) an.');
  }

  const existing = getSocialPrivacyJson();
  const inviteCode = existing.inviteCode ?? generateInviteCode();

  const { data, error } = await supabase
    .from('social_profiles')
    .upsert(
      {
        user_id: userId,
        handle: normalizedHandle,
        display_name: cleanDisplayName,
        invite_code: inviteCode,
        share_live_workout_default: Boolean(input.shareLiveWorkoutDefault),
        share_macros_enabled: Boolean(input.shareMacrosEnabled),
        share_activity_enabled: Boolean(input.shareActivityEnabled),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    )
    .select(
      'user_id, handle, display_name, invite_code, share_live_workout_default, share_macros_enabled, share_activity_enabled',
    )
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error('Dieser Benutzername ist bereits vergeben.');
    }
    throw new Error(error.message);
  }

  const saved = mapSocialProfileRow(data as Record<string, unknown>);
  cacheSocialProfileLocally(saved);

  // Immediately enforce revocations / initial opt-in projections.
  if (saved.shareMacrosEnabled) {
    void publishDailySummaryProjection(userId);
  } else {
    void supabase
      .from('shared_daily_summaries')
      .update({
        share_macros_enabled: false,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId);
  }

  if (!saved.shareLiveWorkoutDefault) {
    // Keep current session opt-in untouched unless user explicitly revokes it;
    // future sessions default to OFF.
  }

  return saved;
}

/**
 * Looks up a single friend candidate via exact `@handle`, invite code, or
 * `fitpingi://social?invite=...` link using the narrow SECURITY DEFINER RPC.
 */
export async function searchFriendCandidate(
  rawQuery: string,
): Promise<FriendProfileBrief | null> {
  const supabase = getSupabaseClientOrNull();
  if (!supabase) {
    throw new Error('Offline oder Supabase nicht konfiguriert.');
  }
  const clean = parseFriendLookupQuery(rawQuery);
  if (!clean) {
    throw new Error('Bitte gib einen gültigen Benutzernamen oder Einladungs-Code ein.');
  }

  const { data, error } = await supabase.rpc(
    'find_social_profile_by_handle_or_invite',
    { p_query: clean },
  );

  if (error) {
    throw new Error(error.message);
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== 'object') {
    return null;
  }
  const rec = row as Record<string, unknown>;
  return {
    userId: String(rec.user_id),
    handle: String(rec.handle),
    displayName: String(rec.display_name),
  };
}

export async function listFriendshipsWithProfiles(
  userId: string,
): Promise<FriendshipRecord[]> {
  const supabase = getSupabaseClientOrNull();
  if (!supabase || !userId) {
    return [];
  }

  const { data: rows, error } = await supabase
    .from('friendships')
    .select('id, requester_id, addressee_id, status, created_at')
    .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`)
    .order('created_at', { ascending: false });

  if (error || !rows || rows.length === 0) {
    return [];
  }

  const peerIds = Array.from(
    new Set(
      rows.map((r) =>
        r.requester_id === userId
          ? String(r.addressee_id)
          : String(r.requester_id),
      ),
    ),
  );

  const { data: profiles } = await supabase
    .from('social_profiles')
    .select('user_id, handle, display_name')
    .in('user_id', peerIds);

  const profileMap = new Map<string, FriendProfileBrief>();
  for (const p of profiles ?? []) {
    profileMap.set(String(p.user_id), {
      userId: String(p.user_id),
      handle: String(p.handle),
      displayName: String(p.display_name),
    });
  }

  return rows.map((r) => {
    const peerId =
      r.requester_id === userId
        ? String(r.addressee_id)
        : String(r.requester_id);
    const friend = profileMap.get(peerId) ?? {
      userId: peerId,
      handle: 'freund',
      displayName: 'Fitpingi-Mitglied',
    };
    return {
      id: String(r.id),
      requesterId: String(r.requester_id),
      addresseeId: String(r.addressee_id),
      status: r.status as FriendshipStatus,
      createdAt: String(r.created_at),
      friend,
    };
  });
}

export async function sendFriendRequest(
  userId: string,
  targetUserId: string,
): Promise<void> {
  const supabase = getSupabaseClientOrNull();
  if (!supabase) {
    throw new Error('Offline oder Supabase nicht konfiguriert.');
  }
  const { error } = await supabase.from('friendships').insert({
    requester_id: userId,
    addressee_id: targetUserId,
    status: 'pending',
  });
  if (error) {
    if (error.code === '23505') {
      throw new Error('Zwischen euch besteht bereits eine Anfrage oder Freundschaft.');
    }
    throw new Error(error.message);
  }
}

export async function respondFriendRequest(
  friendshipId: string,
  status: 'accepted' | 'blocked',
): Promise<void> {
  const supabase = getSupabaseClientOrNull();
  if (!supabase) {
    throw new Error('Offline oder Supabase nicht konfiguriert.');
  }
  const { error } = await supabase
    .from('friendships')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', friendshipId);
  if (error) {
    throw new Error(error.message);
  }
}

export async function removeFriendship(friendshipId: string): Promise<void> {
  const supabase = getSupabaseClientOrNull();
  if (!supabase) {
    throw new Error('Offline oder Supabase nicht konfiguriert.');
  }
  const { error } = await supabase
    .from('friendships')
    .delete()
    .eq('id', friendshipId);
  if (error) {
    throw new Error(error.message);
  }
}

async function fetchFriendProfileMap(
  friendUserIds: readonly string[],
): Promise<Map<string, FriendProfileBrief>> {
  const map = new Map<string, FriendProfileBrief>();
  const supabase = getSupabaseClientOrNull();
  if (!supabase || friendUserIds.length === 0) {
    return map;
  }
  const { data } = await supabase
    .from('social_profiles')
    .select('user_id, handle, display_name')
    .in('user_id', Array.from(new Set(friendUserIds)));

  for (const row of data ?? []) {
    map.set(String(row.user_id), {
      userId: String(row.user_id),
      handle: String(row.handle),
      displayName: String(row.display_name),
    });
  }
  return map;
}

export async function listFriendLiveWorkouts(
  userId: string,
): Promise<FriendLiveWorkoutItem[]> {
  const supabase = getSupabaseClientOrNull();
  if (!supabase || !userId) {
    return [];
  }

  const { data, error } = await supabase
    .from('active_workout_sessions')
    .select(
      'user_id, session_id, workout_title, current_exercise_name, current_set_index, total_sets, side_status_label, target_label, started_at, updated_at',
    )
    .eq('is_live_shared', true)
    .neq('user_id', userId)
    .order('updated_at', { ascending: false });

  if (error || !data || data.length === 0) {
    return [];
  }

  const profileMap = await fetchFriendProfileMap(
    data.map((r) => String(r.user_id)),
  );

  return data.map((r) => {
    const uid = String(r.user_id);
    return {
      userId: uid,
      sessionId: String(r.session_id),
      workoutTitle: String(r.workout_title),
      currentExerciseName: String(r.current_exercise_name),
      currentSetIndex: Number(r.current_set_index ?? 1),
      totalSets: Number(r.total_sets ?? 0),
      sideStatusLabel: String(r.side_status_label ?? 'Beidseitig'),
      targetLabel: String(r.target_label ?? ''),
      startedAt: String(r.started_at),
      updatedAt: String(r.updated_at),
      friend: profileMap.get(uid) ?? {
        userId: uid,
        handle: 'freund',
        displayName: 'Freund',
      },
    };
  });
}

export async function listFriendDailySummaries(
  userId: string,
  logicalDate: string = getCurrentLogicalDate(),
): Promise<FriendDailySummaryItem[]> {
  const supabase = getSupabaseClientOrNull();
  if (!supabase || !userId) {
    return [];
  }

  const { data, error } = await supabase
    .from('shared_daily_summaries')
    .select(
      'user_id, logical_date, calories_consumed, calorie_target, protein_g, carbs_g, fat_g, workout_completed, updated_at',
    )
    .eq('logical_date', logicalDate)
    .eq('share_macros_enabled', true)
    .neq('user_id', userId)
    .order('updated_at', { ascending: false });

  if (error || !data || data.length === 0) {
    return [];
  }

  const profileMap = await fetchFriendProfileMap(
    data.map((r) => String(r.user_id)),
  );

  return data.map((r) => {
    const uid = String(r.user_id);
    return {
      userId: uid,
      logicalDate: String(r.logical_date),
      caloriesConsumed: Number(r.calories_consumed ?? 0),
      calorieTarget:
        r.calorie_target !== null && r.calorie_target !== undefined
          ? Number(r.calorie_target)
          : null,
      proteinG: Number(r.protein_g ?? 0),
      carbsG: Number(r.carbs_g ?? 0),
      fatG: Number(r.fat_g ?? 0),
      workoutCompleted: Boolean(r.workout_completed),
      updatedAt: String(r.updated_at),
      friend: profileMap.get(uid) ?? {
        userId: uid,
        handle: 'freund',
        displayName: 'Freund',
      },
    };
  });
}

export async function listFriendActivityEvents(
  userId: string,
  limit = 20,
): Promise<FriendActivityEventItem[]> {
  const supabase = getSupabaseClientOrNull();
  if (!supabase || !userId) {
    return [];
  }

  const { data, error } = await supabase
    .from('shared_activity_events')
    .select('id, user_id, logical_date, event_type, title, subtitle, created_at')
    .neq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error || !data || data.length === 0) {
    return [];
  }

  const profileMap = await fetchFriendProfileMap(
    data.map((r) => String(r.user_id)),
  );

  return data.map((r) => {
    const uid = String(r.user_id);
    return {
      id: String(r.id),
      userId: uid,
      logicalDate: String(r.logical_date),
      eventType: r.event_type as ActivityEventType,
      title: String(r.title),
      subtitle: r.subtitle ? String(r.subtitle) : null,
      createdAt: String(r.created_at),
      friend: profileMap.get(uid) ?? {
        userId: uid,
        handle: 'freund',
        displayName: 'Freund',
      },
    };
  });
}

/**
 * Publishes today's sanitized macro & workout summary projection ONLY when
 * `shareMacrosEnabled === true`.
 */
export async function publishDailySummaryProjection(
  userId: string,
  logicalDate: string = getCurrentLogicalDate(),
): Promise<void> {
  const privacy = getSocialPrivacyJson();
  if (!privacy.shareMacrosEnabled || !userId) {
    return;
  }
  const supabase = getSupabaseClientOrNull();
  if (!supabase) {
    return;
  }

  try {
    const [profile, entries, completedWorkouts] = await Promise.all([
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
            eq(nutritionEntries.logicalDate, logicalDate),
            isNull(nutritionEntries.deletedAt),
          ),
        ),
      db
        .select({ id: workoutSessions.id })
        .from(workoutSessions)
        .where(
          and(
            eq(workoutSessions.userId, userId),
            eq(workoutSessions.logicalDate, logicalDate),
            eq(workoutSessions.status, 'completed'),
            isNull(workoutSessions.deletedAt),
          ),
        )
        .limit(1),
    ]);

    const summary = summarizeNutritionDay(entries, {
      calorieTargetKcal: profile?.calorieTargetKcal ?? null,
      proteinG: profile?.proteinG ?? null,
      carbsG: profile?.carbsG ?? null,
      fatG: profile?.fatG ?? null,
    });

    const payload = buildSharedDailySummaryPayload({
      userId,
      logicalDate,
      caloriesConsumed: summary.kcal,
      calorieTarget: profile?.calorieTargetKcal ?? null,
      proteinG: summary.proteinG,
      carbsG: summary.carbsG,
      fatG: summary.fatG,
      workoutCompleted: completedWorkouts.length > 0,
      shareMacrosEnabled: true,
    });

    await supabase
      .from('shared_daily_summaries')
      .upsert(payload, { onConflict: 'user_id,logical_date' });
  } catch {
    // Non-blocking background projection; never interrupts local logging.
  }
}

/**
 * Publishes an opt-in activity feed event ONLY when `shareActivityEnabled === true`.
 */
export async function publishActivityEventProjection(
  userId: string,
  input: {
    logicalDate: string;
    eventType: ActivityEventType;
    title: string;
    subtitle?: string | null;
  },
): Promise<void> {
  const privacy = getSocialPrivacyJson();
  if (!privacy.shareActivityEnabled || !userId) {
    return;
  }
  const supabase = getSupabaseClientOrNull();
  if (!supabase) {
    return;
  }

  try {
    const payload = buildActivityEventPayload({
      userId,
      logicalDate: input.logicalDate,
      eventType: input.eventType,
      title: input.title,
      subtitle: input.subtitle ?? null,
    });
    await supabase.from('shared_activity_events').insert(payload);
  } catch {
    // Non-blocking background projection.
  }
}

export function isSessionLiveShared(sessionId: string): boolean {
  return getActiveLiveShareSessionId() === sessionId;
}

/**
 * Explicitly enables or revokes live workout sharing for the active session.
 */
export async function setLiveWorkoutSharingEnabled(
  userId: string,
  session: ActiveSessionDetail,
  enabled: boolean,
): Promise<boolean> {
  if (!enabled) {
    setActiveLiveShareSessionId(null);
    await stopLiveWorkoutProjection(userId);
    return false;
  }

  const supabase = getSupabaseClientOrNull();
  if (!supabase) {
    throw new Error('Live-Teilen benötigt eine aktive Internetverbindung.');
  }

  const privacy = getSocialPrivacyJson();
  if (!privacy.handle) {
    throw new Error(
      'Richte zuerst im Tab „Freunde“ unter „Freigaben“ deinen Benutzernamen ein.',
    );
  }

  setActiveLiveShareSessionId(session.id);
  await syncLiveWorkoutProjection(userId, session);
  return true;
}

/**
 * Syncs live workout state into `active_workout_sessions` ONLY if this session
 * is explicitly opted-in via `activeLiveShareSessionId`.
 */
export async function syncLiveWorkoutProjection(
  userId: string,
  session: ActiveSessionDetail | null,
  nowMs: number = Date.now(),
): Promise<void> {
  if (!userId || !session || session.status !== 'in_progress') {
    await stopLiveWorkoutProjection(userId);
    return;
  }
  if (getActiveLiveShareSessionId() !== session.id) {
    return;
  }
  const supabase = getSupabaseClientOrNull();
  if (!supabase) {
    return;
  }

  try {
    const snapshot = buildWorkoutLiveActivitySnapshot({
      sessionId: session.id,
      workoutTitle: session.title,
      workoutStartedAtMs: session.startedAt,
      timerKind: session.timerKind,
      timerEndsAtMs: session.timerEndsAtMs,
      timerTotalSeconds: session.timerTotalSeconds,
      exercises: session.exercises.map((ex) => ({
        id: ex.id,
        exerciseNameSnapshot: ex.exerciseNameSnapshot,
        loadMode: ex.loadMode,
        sideMode: ex.sideMode,
        sets: ex.sets.map((s) => ({
          id: s.id,
          setNumber: s.setNumber,
          side: s.side,
          weightKg: s.weightKg,
          reps: s.reps,
          isCompleted: s.isCompleted,
        })),
      })),
      nowMs,
      hueAngle: getHueAngle(),
    });

    const payload = buildActiveLiveWorkoutPayload({
      userId,
      snapshot,
      startedAtMs: session.startedAt,
      isLiveShared: true,
      nowMs,
    });

    await supabase
      .from('active_workout_sessions')
      .upsert(payload, { onConflict: 'user_id' });
  } catch {
    // Non-blocking live projection.
  }
}

export async function syncLiveWorkoutProjectionForUser(
  userId: string,
): Promise<void> {
  if (!userId || !getActiveLiveShareSessionId()) {
    return;
  }
  try {
    const session = await getActiveSession(userId);
    await syncLiveWorkoutProjection(userId, session);
  } catch {
    // Non-blocking.
  }
}

/**
 * Immediately removes the user's `active_workout_sessions` row and clears the
 * local opt-in marker.
 */
export async function stopLiveWorkoutProjection(userId: string): Promise<void> {
  setActiveLiveShareSessionId(null);
  const supabase = getSupabaseClientOrNull();
  if (!supabase || !userId) {
    return;
  }
  try {
    await supabase.from('active_workout_sessions').delete().eq('user_id', userId);
  } catch {
    // Best-effort remote cleanup.
  }
}

/**
 * Sends a cheer ("Anfeuern") to a friend's actively shared live workout via
 * `workout_cheers` insert + Supabase Realtime broadcast.
 */
export async function sendWorkoutCheer(
  senderId: string,
  recipientId: string,
  sessionId: string,
  preset: CheerPreset,
  nowMs: number = Date.now(),
): Promise<void> {
  const rateKey = `${recipientId}:${sessionId}`;
  if (isCheerRateLimited(lastCheerSentBySession.get(rateKey), nowMs)) {
    throw new Error('Kurz warten, bevor du erneut anfeuerst.');
  }

  const supabase = getSupabaseClientOrNull();
  if (!supabase) {
    throw new Error('Offline oder Supabase nicht konfiguriert.');
  }

  const { data, error } = await supabase
    .from('workout_cheers')
    .insert({
      session_id: sessionId,
      sender_id: senderId,
      recipient_id: recipientId,
      icon_key: preset.iconKey,
      message: preset.message,
    })
    .select('id, created_at')
    .single();

  if (error) {
    throw new Error('Anfeuern fehlgeschlagen (Training evtl. bereits beendet).');
  }

  lastCheerSentBySession.set(rateKey, nowMs);

  const ownPrivacy = getSocialPrivacyJson();
  const cheerPayload: IncomingCheerEvent = {
    id: String(data?.id ?? `${nowMs}`),
    sessionId,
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
    // DB postgres_changes listener still delivers the cheer.
  }
}

/**
 * Subscribes to live incoming cheers ("Anfeuern") for the active workout user
 * via both Supabase Realtime broadcast and `workout_cheers` postgres_changes.
 */
export function subscribeToIncomingCheers(
  userId: string,
  onCheer: (event: IncomingCheerEvent) => void,
): () => void {
  const supabase = getSupabaseClientOrNull();
  if (!supabase || !userId) {
    return () => undefined;
  }

  const seenIds = new Set<string>();
  const emitOnce = (event: IncomingCheerEvent) => {
    if (seenIds.has(event.id)) {
      return;
    }
    seenIds.add(event.id);
    onCheer(event);
  };

  const channel = supabase
    .channel(`fitpingi:cheers:${userId}`)
    .on('broadcast', { event: 'cheer' }, ({ payload }) => {
      if (!payload || typeof payload !== 'object') return;
      const p = payload as Partial<IncomingCheerEvent>;
      if (!p.id || !p.message || !p.senderId) return;
      emitOnce({
        id: String(p.id),
        sessionId: String(p.sessionId ?? ''),
        senderId: String(p.senderId),
        senderDisplayName: String(p.senderDisplayName ?? 'Freund'),
        senderHandle: typeof p.senderHandle === 'string' ? p.senderHandle : null,
        iconKey: (p.iconKey as CheerIconKey) ?? 'flame',
        message: String(p.message),
        createdAtMs:
          typeof p.createdAtMs === 'number' ? p.createdAtMs : Date.now(),
      });
    })
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'workout_cheers',
        filter: `recipient_id=eq.${userId}`,
      },
      (change) => {
        const rec = change.new as Record<string, unknown> | null;
        if (!rec || !rec.id || !rec.message) return;
        const senderId = String(rec.sender_id ?? '');
        const cheerId = String(rec.id);
        if (seenIds.has(cheerId)) return;

        void fetchFriendProfileMap([senderId]).then((map) => {
          const sender = map.get(senderId);
          emitOnce({
            id: cheerId,
            sessionId: String(rec.session_id ?? ''),
            senderId,
            senderDisplayName: sender?.displayName ?? 'Freund',
            senderHandle: sender?.handle ?? null,
            iconKey: (rec.icon_key as CheerIconKey) ?? 'flame',
            message: String(rec.message),
            createdAtMs: Date.now(),
          });
        });
      },
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

/**
 * Subscribes to realtime updates on friends' `active_workout_sessions` so the
 * Social tab refreshes automatically while open.
 */
export function subscribeToFriendLiveWorkouts(
  userId: string,
  onChange: () => void,
): () => void {
  const supabase = getSupabaseClientOrNull();
  if (!supabase || !userId) {
    return () => undefined;
  }

  const channel = supabase
    .channel(`fitpingi:live-feed:${userId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'active_workout_sessions',
      },
      () => {
        onChange();
      },
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
