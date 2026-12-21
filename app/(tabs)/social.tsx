import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Dumbbell,
  Flame,
  Lock,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Share2,
  Shield,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  Utensils,
  X,
  Zap,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  ActionButton,
  HairlineCard,
  SegmentedSwitch,
  StatusBanner,
  type SegmentedOption,
} from '@/components/ui';
import { getCurrentLogicalDate } from '@/domain/date/logicalDate';
import {
  buildInviteLink,
  CHEER_PRESETS,
  formatLiveElapsedMinutesDe,
  partitionFriendships,
  type CheerIconKey,
  type CheerPreset,
  type FriendProfileBrief,
  type FriendshipRecord,
  type SocialProfileRecord,
} from '@/domain/social/socialDomain';
import type { StoryAuthorGroup } from '@/domain/social/storiesDomain';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  getCachedSocialPrivacy,
  listFriendActivityEvents,
  listFriendDailySummaries,
  listFriendLiveWorkouts,
  listFriendshipsWithProfiles,
  loadOwnSocialProfile,
  removeFriendship,
  respondFriendRequest,
  searchFriendCandidate,
  sendFriendRequest,
  sendWorkoutCheer,
  subscribeToFriendLiveWorkouts,
  upsertOwnSocialProfile,
  type FriendActivityEventItem,
  type FriendDailySummaryItem,
  type FriendLiveWorkoutItem,
} from '@/features/social/socialService';
import {
  getCachedStoryGroups,
  listActiveStories,
  setCachedStoryGroups,
} from '@/features/social/storiesService';
import {
  MIN_TOUCH_TARGET,
  radii,
  SCREEN_MARGIN,
  spacing,
} from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

type SocialSection = 'feed' | 'friends' | 'privacy';

const SECTION_OPTIONS: readonly SegmentedOption<SocialSection>[] = [
  { value: 'feed', label: 'Live & Feed', accessibilityLabel: 'Live und Aktivitäten' },
  { value: 'friends', label: 'Freunde', accessibilityLabel: 'Freunde verwalten' },
  { value: 'privacy', label: 'Freigaben', accessibilityLabel: 'Datenschutz und Freigaben' },
];

const BOOL_OPTIONS: readonly SegmentedOption<'off' | 'on'>[] = [
  { value: 'off', label: 'Aus' },
  { value: 'on', label: 'Ein' },
];

function getCheerIcon(iconKey: CheerIconKey) {
  switch (iconKey) {
    case 'zap':
      return Zap;
    case 'trophy':
      return Trophy;
    case 'flame':
    default:
      return Flame;
  }
}

export default function SocialScreen() {
  const { tokens } = useTheme();
  const { userId, isConfigured } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ invite?: string }>();

  const initialInvite =
    typeof params.invite === 'string' ? params.invite.trim() : '';

  const [section, setSection] = useState<SocialSection>(
    initialInvite ? 'friends' : 'feed',
  );
  const [logicalToday, setLogicalToday] = useState(() => getCurrentLogicalDate());
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [ownProfile, setOwnProfile] = useState<SocialProfileRecord | null>(null);
  const [friendships, setFriendships] = useState<FriendshipRecord[]>([]);
  const [liveWorkouts, setLiveWorkouts] = useState<FriendLiveWorkoutItem[]>([]);
  const [dailySummaries, setDailySummaries] = useState<FriendDailySummaryItem[]>(
    [],
  );
  const [activityEvents, setActivityEvents] = useState<FriendActivityEventItem[]>(
    [],
  );
  const [storyGroups, setStoryGroups] = useState<StoryAuthorGroup[]>(() =>
    getCachedStoryGroups(),
  );

  // Search & invite state
  const [lookupQuery, setLookupQuery] = useState(initialInvite);
  const [foundCandidate, setFoundCandidate] =
    useState<FriendProfileBrief | null>(null);
  const [lookupNotFound, setLookupNotFound] = useState(false);

  // Privacy form state
  const cached = getCachedSocialPrivacy();
  const [handleInput, setHandleInput] = useState(cached.handle ?? '');
  const [displayNameInput, setDisplayNameInput] = useState(
    cached.displayName ?? '',
  );
  const [shareLiveDefault, setShareLiveDefault] = useState(
    cached.shareLiveWorkoutDefault,
  );
  const [shareMacros, setShareMacros] = useState(cached.shareMacrosEnabled);
  const [shareActivity, setShareActivity] = useState(cached.shareActivityEnabled);

  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cheerTargetSessionId, setCheerTargetSessionId] = useState<
    string | null
  >(null);
  const [banner, setBanner] = useState<{
    variant: 'success' | 'error' | 'info';
    label: string;
    description: string;
  } | null>(null);

  // Handle incoming `fitpingi://social?invite=<code>` deep links arriving while mounted.
  const lastHandledInviteRef = React.useRef(initialInvite);
  useEffect(() => {
    const inviteParam =
      typeof params.invite === 'string' ? params.invite.trim() : '';
    if (!inviteParam || inviteParam === lastHandledInviteRef.current) {
      return;
    }
    lastHandledInviteRef.current = inviteParam;
    const timer = setTimeout(() => {
      setSection('friends');
      setLookupQuery(inviteParam);
    }, 0);
    return () => clearTimeout(timer);
  }, [params.invite]);

  const loadAll = useCallback(async () => {
    if (!userId || !isConfigured) {
      return;
    }
    const todayIso = getCurrentLogicalDate();
    setLogicalToday(todayIso);
    setNowMs(Date.now());
    setLoading(true);
    try {
      const [profile, friendRows, lives, summaries, events, stories] =
        await Promise.all([
          loadOwnSocialProfile(userId),
          listFriendshipsWithProfiles(userId),
          listFriendLiveWorkouts(userId),
          listFriendDailySummaries(userId, todayIso),
          listFriendActivityEvents(userId),
          listActiveStories(userId),
        ]);
      setOwnProfile(profile);
      if (profile) {
        setHandleInput(profile.handle);
        setDisplayNameInput(profile.displayName);
        setShareLiveDefault(profile.shareLiveWorkoutDefault);
        setShareMacros(profile.shareMacrosEnabled);
        setShareActivity(profile.shareActivityEnabled);
      }
      setFriendships(friendRows);
      setLiveWorkouts(lives);
      setDailySummaries(summaries);
      setActivityEvents(events);
      setStoryGroups(stories);
    } finally {
      setLoading(false);
    }
  }, [isConfigured, userId]);

  useFocusEffect(
    useCallback(() => {
      void loadAll();
      if (!userId || !isConfigured) {
        return;
      }
      const unsub = subscribeToFriendLiveWorkouts(userId, () => {
        void listFriendLiveWorkouts(userId).then((rows) => {
          setLiveWorkouts(rows);
          setNowMs(Date.now());
        });
      });
      return () => {
        unsub();
      };
    }, [isConfigured, loadAll, userId]),
  );

  const partitioned = useMemo(
    () => partitionFriendships(friendships, userId ?? ''),
    [friendships, userId],
  );

  const handleSavePrivacyProfile = useCallback(async () => {
    if (!userId) return;
    setBusy(true);
    setBanner(null);
    try {
      const saved = await upsertOwnSocialProfile(userId, {
        handle: handleInput,
        displayName: displayNameInput,
        shareLiveWorkoutDefault: shareLiveDefault,
        shareMacrosEnabled: shareMacros,
        shareActivityEnabled: shareActivity,
      });
      setOwnProfile(saved);
      setHandleInput(saved.handle);
      setDisplayNameInput(saved.displayName);
      setBanner({
        variant: 'success',
        label: 'Freigaben gespeichert',
        description: `Dein Handle @${saved.handle} und deine Opt-in-Freigaben sind aktualisiert.`,
      });
    } catch (err: unknown) {
      setBanner({
        variant: 'error',
        label: 'Speichern fehlgeschlagen',
        description:
          err instanceof Error ? err.message : 'Bitte prüfe deine Eingaben.',
      });
    } finally {
      setBusy(false);
    }
  }, [
    displayNameInput,
    handleInput,
    shareActivity,
    shareLiveDefault,
    shareMacros,
    userId,
  ]);

  const handleSearchCandidate = useCallback(async () => {
    setBusy(true);
    setBanner(null);
    setFoundCandidate(null);
    setLookupNotFound(false);
    try {
      const res = await searchFriendCandidate(lookupQuery);
      if (!res) {
        setLookupNotFound(true);
      } else {
        setFoundCandidate(res);
      }
    } catch (err: unknown) {
      setBanner({
        variant: 'error',
        label: 'Suche fehlgeschlagen',
        description:
          err instanceof Error ? err.message : 'Nutzer konnte nicht gesucht werden.',
      });
    } finally {
      setBusy(false);
    }
  }, [lookupQuery]);

  const handleSendFriendRequest = useCallback(
    async (target: FriendProfileBrief) => {
      if (!userId) return;
      setBusy(true);
      setBanner(null);
      try {
        await sendFriendRequest(userId, target.userId);
        setFoundCandidate(null);
        setLookupQuery('');
        await loadAll();
        setBanner({
          variant: 'success',
          label: 'Anfrage gesendet',
          description: `Freundschaftsanfrage an @${target.handle} verschickt.`,
        });
      } catch (err: unknown) {
        setBanner({
          variant: 'error',
          label: 'Anfrage fehlgeschlagen',
          description:
            err instanceof Error ? err.message : 'Anfrage konnte nicht gesendet werden.',
        });
      } finally {
        setBusy(false);
      }
    },
    [loadAll, userId],
  );

  const handleRespondRequest = useCallback(
    async (friendshipId: string, status: 'accepted' | 'blocked') => {
      setBusy(true);
      setBanner(null);
      try {
        await respondFriendRequest(friendshipId, status);
        await loadAll();
        setBanner({
          variant: 'info',
          label: status === 'accepted' ? 'Freundschaft bestätigt' : 'Blockiert',
          description:
            status === 'accepted'
              ? 'Ihr könnt jetzt explizit freigegebene Updates sehen.'
              : 'Die Anfrage wurde blockiert.',
        });
      } catch (err: unknown) {
        setBanner({
          variant: 'error',
          label: 'Aktion fehlgeschlagen',
          description:
            err instanceof Error ? err.message : 'Bitte versuche es erneut.',
        });
      } finally {
        setBusy(false);
      }
    },
    [loadAll],
  );

  const handleRemoveFriendship = useCallback(
    async (friendshipId: string) => {
      setBusy(true);
      setBanner(null);
      try {
        await removeFriendship(friendshipId);
        await loadAll();
        setBanner({
          variant: 'info',
          label: 'Verbindung entfernt',
          description: 'Der Zugriff auf deine Freigaben wurde sofort entzogen.',
        });
      } catch (err: unknown) {
        setBanner({
          variant: 'error',
          label: 'Entfernen fehlgeschlagen',
          description:
            err instanceof Error ? err.message : 'Bitte versuche es erneut.',
        });
      } finally {
        setBusy(false);
      }
    },
    [loadAll],
  );

  const handleShareInvite = useCallback(async () => {
    if (!ownProfile) return;
    const link = buildInviteLink(ownProfile.inviteCode);
    try {
      await Share.share({
        message: `Füge mich bei Fitpingi hinzu (@${ownProfile.handle}): ${link}`,
      });
    } catch {
      // Ignore user cancel.
    }
  }, [ownProfile]);

  const handleSendCheer = useCallback(
    async (live: FriendLiveWorkoutItem, preset: CheerPreset) => {
      if (!userId) return;
      setBusy(true);
      setBanner(null);
      try {
        await sendWorkoutCheer(
          userId,
          live.userId,
          live.sessionId,
          preset,
          Date.now(),
        );
        setCheerTargetSessionId(null);
        setBanner({
          variant: 'success',
          label: `${live.friend.displayName} angefeuert`,
          description: preset.message,
        });
      } catch (err: unknown) {
        setBanner({
          variant: 'error',
          label: 'Anfeuern fehlgeschlagen',
          description:
            err instanceof Error ? err.message : 'Bitte versuche es erneut.',
        });
      } finally {
        setBusy(false);
      }
    },
    [userId],
  );

  return (
    <ScrollView
      style={{ backgroundColor: tokens.canvas }}
      contentContainerStyle={styles.content}
    >
      <View style={styles.headerRow}>
        <View style={styles.headerCopy}>
          <Text style={[styles.title, { color: tokens.inkBlack }]}>Freunde</Text>
          <Text style={[styles.monoCaption, { color: tokens.inkSecondary }]}>
            {ownProfile ? `@${ownProfile.handle}` : 'Privater Freundeskreis'} ·{' '}
            {logicalToday}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Freunde-Feed aktualisieren"
          disabled={loading || !isConfigured}
          onPress={() => void loadAll()}
          style={({ pressed }) => [
            styles.iconBtn,
            {
              backgroundColor: tokens.inset,
              borderColor: tokens.hairlineStrong,
              opacity: pressed || loading ? 0.7 : 1,
            },
          ]}
        >
          <RefreshCw size={18} strokeWidth={1.75} color={tokens.ink} />
        </Pressable>
      </View>

      {!isConfigured ? (
        <StatusBanner
          variant="info"
          icon={Lock}
          label="Offline-Modus"
          description="Freunde, Live-Workouts und Anfeuern benötigen eine konfigurierte Supabase-Verbindung."
        />
      ) : null}

      {banner ? (
        <StatusBanner
          variant={banner.variant}
          icon={
            banner.variant === 'error'
              ? AlertTriangle
              : banner.variant === 'success'
                ? CheckCircle2
                : Shield
          }
          label={banner.label}
          description={banner.description}
        />
      ) : null}

      {isConfigured && !ownProfile && section !== 'privacy' ? (
        <HairlineCard>
          <View style={styles.section}>
            <View style={styles.rowTitle}>
              <UserPlus
                size={18}
                strokeWidth={1.75}
                color={tokens.accent.accentText}
              />
              <Text style={[styles.cardTitle, { color: tokens.inkBlack }]}>
                @Handle einrichten
              </Text>
            </View>
            <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
              Lege deinen privaten Handle fest, um Freunde einzuladen. Alle
              Freigaben bleiben standardmäßig deaktiviert.
            </Text>
            <ActionButton
              variant="primary"
              label="Freigaben & Handle öffnen"
              onPress={() => setSection('privacy')}
            />
          </View>
        </HairlineCard>
      ) : null}

      {isConfigured ? (
        <View style={styles.storyBarWrap}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.storyBarContent}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Neue 24-Stunden-Story erstellen"
              onPress={() => router.push('/social/story-create')}
              style={({ pressed }) => [
                styles.storyItem,
                { opacity: pressed ? 0.75 : 1 },
              ]}
            >
              <View
                style={[
                  styles.storyRing,
                  {
                    borderWidth: 1,
                    borderColor: tokens.accent.accentBorder,
                    backgroundColor: tokens.accent.accentSubtleBg,
                  },
                ]}
              >
                <Plus
                  size={22}
                  strokeWidth={2}
                  color={tokens.accent.accentText}
                />
              </View>
              <Text
                style={[styles.storyName, { color: tokens.ink }]}
                numberOfLines={1}
              >
                + Story
              </Text>
            </Pressable>

            {storyGroups.map((group, idx) => {
              const initial = (
                group.author.displayName.trim()[0] ??
                group.author.handle[0] ??
                'F'
              ).toUpperCase();
              const isHighlighted = group.hasUnseen || group.isOwn;
              return (
                <Pressable
                  key={group.author.userId}
                  accessibilityRole="button"
                  accessibilityLabel={
                    group.isOwn
                      ? 'Eigene Story ansehen'
                      : `Story von ${group.author.displayName} ansehen`
                  }
                  onPress={() => {
                    setCachedStoryGroups(storyGroups);
                    router.push({
                      pathname: '/social/story-viewer',
                      params: { authorIndex: String(idx) },
                    });
                  }}
                  style={({ pressed }) => [
                    styles.storyItem,
                    { opacity: pressed ? 0.75 : 1 },
                  ]}
                >
                  <View
                    style={[
                      styles.storyRing,
                      {
                        borderWidth: isHighlighted ? 2 : 1,
                        borderColor: isHighlighted
                          ? tokens.accent.accentFill
                          : tokens.hairlineStrong,
                        backgroundColor: tokens.card,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.storyAvatarInner,
                        { backgroundColor: tokens.inset },
                      ]}
                    >
                      <Text
                        style={[
                          styles.storyAvatarInitial,
                          { color: tokens.inkBlack },
                        ]}
                      >
                        {initial}
                      </Text>
                    </View>
                  </View>
                  <Text
                    style={[
                      styles.storyName,
                      {
                        color: isHighlighted
                          ? tokens.inkBlack
                          : tokens.inkSecondary,
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {group.isOwn ? 'Du' : group.author.displayName}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      <SegmentedSwitch
        options={SECTION_OPTIONS}
        value={section}
        onChange={setSection}
        accessibilityLabel="Freunde-Bereich wählen"
      />

      {section === 'feed' ? (
        <>
          <HairlineCard>
            <View style={styles.section}>
              <View style={styles.rowTitle}>
                <Radio
                  size={18}
                  strokeWidth={1.75}
                  color={tokens.accent.accentText}
                />
                <Text style={[styles.cardTitle, { color: tokens.inkBlack }]}>
                  Gerade im Training
                </Text>
              </View>

              {liveWorkouts.length === 0 ? (
                <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                  Aktuell teilt niemand aus deinem Freundeskreis ein Live-Training.
                </Text>
              ) : (
                <View style={styles.stack}>
                  {liveWorkouts.map((live) => {
                    const isCheerOpen = cheerTargetSessionId === live.sessionId;
                    return (
                      <View
                        key={live.sessionId}
                        style={[
                          styles.itemBox,
                          {
                            backgroundColor: tokens.inset,
                            borderColor: tokens.accent.accentBorder,
                          },
                        ]}
                      >
                        <View style={styles.itemHeader}>
                          <View style={styles.flexOne}>
                            <Text
                              style={[styles.itemTitle, { color: tokens.inkBlack }]}
                              numberOfLines={1}
                            >
                              {live.friend.displayName} · @{live.friend.handle}
                            </Text>
                            <Text
                              style={[
                                styles.monoCaption,
                                { color: tokens.accent.accentText },
                              ]}
                            >
                              LIVE · {live.workoutTitle} ·{' '}
                              {formatLiveElapsedMinutesDe(live.startedAt, nowMs)}
                            </Text>
                          </View>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`${live.friend.displayName} anfeuern`}
                            onPress={() =>
                              setCheerTargetSessionId(
                                isCheerOpen ? null : live.sessionId,
                              )
                            }
                            style={({ pressed }) => [
                              styles.cheerBtn,
                              {
                                backgroundColor: tokens.accent.accentFill,
                                opacity: pressed ? 0.85 : 1,
                              },
                            ]}
                          >
                            <Flame
                              size={15}
                              strokeWidth={2}
                              color={tokens.accent.onAccentText}
                            />
                            <Text
                              style={[
                                styles.cheerBtnText,
                                { color: tokens.accent.onAccentText },
                              ]}
                            >
                              Anfeuern
                            </Text>
                          </Pressable>
                        </View>

                        <Text
                          style={[styles.bodySm, { color: tokens.ink }]}
                          numberOfLines={1}
                        >
                          {live.currentExerciseName} · Satz {live.currentSetIndex}/
                          {live.totalSets}
                          {live.sideStatusLabel !== 'Beidseitig'
                            ? ` (${live.sideStatusLabel})`
                            : ''}
                        </Text>
                        {live.targetLabel ? (
                          <Text
                            style={[
                              styles.monoCaption,
                              { color: tokens.inkSecondary },
                            ]}
                          >
                            {live.targetLabel}
                          </Text>
                        ) : null}

                        {isCheerOpen ? (
                          <View style={styles.cheerPresetsRow}>
                            {CHEER_PRESETS.map((preset) => {
                              const Icon = getCheerIcon(preset.iconKey);
                              return (
                                <Pressable
                                  key={preset.id}
                                  accessibilityRole="button"
                                  accessibilityLabel={`Anfeuern: ${preset.label}`}
                                  disabled={busy}
                                  onPress={() => void handleSendCheer(live, preset)}
                                  style={({ pressed }) => [
                                    styles.presetChip,
                                    {
                                      backgroundColor: tokens.card,
                                      borderColor: tokens.hairlineStrong,
                                      opacity: pressed || busy ? 0.75 : 1,
                                    },
                                  ]}
                                >
                                  <Icon
                                    size={14}
                                    strokeWidth={1.75}
                                    color={tokens.accent.accentText}
                                  />
                                  <Text
                                    style={[
                                      styles.presetText,
                                      { color: tokens.ink },
                                    ]}
                                  >
                                    {preset.label}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          </HairlineCard>

          <HairlineCard>
            <View style={styles.section}>
              <View style={styles.rowTitle}>
                <Utensils
                  size={18}
                  strokeWidth={1.75}
                  color={tokens.accent.accentText}
                />
                <Text style={[styles.cardTitle, { color: tokens.inkBlack }]}>
                  Tagesstand heute
                </Text>
              </View>

              {dailySummaries.length === 0 ? (
                <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                  Keine freigegebenen Makro-Tagesstände für heute vorhanden.
                </Text>
              ) : (
                <View style={styles.stack}>
                  {dailySummaries.map((sum) => (
                    <View
                      key={`${sum.userId}-${sum.logicalDate}`}
                      style={[
                        styles.itemBox,
                        {
                          backgroundColor: tokens.inset,
                          borderColor: tokens.hairline,
                        },
                      ]}
                    >
                      <View style={styles.itemHeader}>
                        <Text
                          style={[styles.itemTitle, { color: tokens.inkBlack }]}
                          numberOfLines={1}
                        >
                          {sum.friend.displayName} · @{sum.friend.handle}
                        </Text>
                        <Text
                          style={[
                            styles.monoData,
                            { color: tokens.accent.accentText },
                          ]}
                        >
                          {sum.caloriesConsumed}
                          {sum.calorieTarget ? `/${sum.calorieTarget}` : ''} kcal
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.monoCaption,
                          { color: tokens.inkSecondary },
                        ]}
                      >
                        P {sum.proteinG}g · K {sum.carbsG}g · F {sum.fatG}g
                        {sum.workoutCompleted ? ' · Training erledigt' : ''}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </View>
          </HairlineCard>

          <HairlineCard>
            <View style={styles.section}>
              <View style={styles.rowTitle}>
                <Trophy
                  size={18}
                  strokeWidth={1.75}
                  color={tokens.accent.accentText}
                />
                <Text style={[styles.cardTitle, { color: tokens.inkBlack }]}>
                  Aktivitäten
                </Text>
              </View>

              {activityEvents.length === 0 ? (
                <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                  Noch keine freigegebenen Aktivitäten im Freundeskreis.
                </Text>
              ) : (
                <View style={styles.stack}>
                  {activityEvents.map((ev) => (
                    <View
                      key={ev.id}
                      style={[
                        styles.activityRow,
                        { borderBottomColor: tokens.hairline },
                      ]}
                    >
                      {ev.eventType === 'pr_achieved' ? (
                        <Trophy
                          size={16}
                          strokeWidth={1.75}
                          color={tokens.accent.accentText}
                        />
                      ) : (
                        <Dumbbell
                          size={16}
                          strokeWidth={1.75}
                          color={tokens.ink}
                        />
                      )}
                      <View style={styles.flexOne}>
                        <Text style={[styles.itemTitle, { color: tokens.inkBlack }]}>
                          {ev.friend.displayName}: {ev.title}
                        </Text>
                        {ev.subtitle ? (
                          <Text
                            style={[
                              styles.caption,
                              { color: tokens.inkSecondary },
                            ]}
                          >
                            {ev.subtitle}
                          </Text>
                        ) : null}
                      </View>
                      <Text
                        style={[
                          styles.monoCaption,
                          { color: tokens.inkMuted },
                        ]}
                      >
                        {ev.logicalDate.slice(8, 10)}.{ev.logicalDate.slice(5, 7)}.
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </View>
          </HairlineCard>
        </>
      ) : null}

      {section === 'friends' ? (
        <>
          <HairlineCard>
            <View style={styles.section}>
              <View style={styles.rowTitle}>
                <Search
                  size={18}
                  strokeWidth={1.75}
                  color={tokens.accent.accentText}
                />
                <Text style={[styles.cardTitle, { color: tokens.inkBlack }]}>
                  Freund finden
                </Text>
              </View>
              <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                Exakte Suche über @Handle oder privaten Einladungs-Link/Code.
              </Text>

              <View style={styles.searchRow}>
                <TextInput
                  value={lookupQuery}
                  onChangeText={setLookupQuery}
                  placeholder="@handle oder Einladungs-Code"
                  placeholderTextColor={tokens.inkMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[
                    styles.input,
                    styles.flexOne,
                    {
                      color: tokens.inkBlack,
                      backgroundColor: tokens.inset,
                      borderColor: tokens.hairlineStrong,
                    },
                  ]}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Nach Handle oder Code suchen"
                  disabled={busy || !isConfigured || !lookupQuery.trim()}
                  onPress={() => void handleSearchCandidate()}
                  style={({ pressed }) => [
                    styles.searchBtn,
                    {
                      backgroundColor: tokens.primaryBtn,
                      opacity:
                        pressed || busy || !isConfigured || !lookupQuery.trim()
                          ? 0.6
                          : 1,
                    },
                  ]}
                >
                  <Search
                    size={18}
                    strokeWidth={1.75}
                    color={tokens.onPrimaryBtn}
                  />
                </Pressable>
              </View>

              {foundCandidate ? (
                <View
                  style={[
                    styles.itemBox,
                    {
                      backgroundColor: tokens.inset,
                      borderColor: tokens.accent.accentBorder,
                    },
                  ]}
                >
                  <Text style={[styles.itemTitle, { color: tokens.inkBlack }]}>
                    {foundCandidate.displayName}
                  </Text>
                  <Text
                    style={[
                      styles.monoCaption,
                      { color: tokens.inkSecondary },
                    ]}
                  >
                    @{foundCandidate.handle}
                  </Text>
                  <ActionButton
                    variant="primary"
                    icon={UserPlus}
                    label="Anfrage senden"
                    disabled={busy}
                    onPress={() => void handleSendFriendRequest(foundCandidate)}
                  />
                </View>
              ) : lookupNotFound ? (
                <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                  Kein passendes Profil gefunden. Prüfe Schreibweise oder
                  Einladungs-Code.
                </Text>
              ) : null}

              {ownProfile ? (
                <ActionButton
                  variant="secondary"
                  icon={Share2}
                  label={`Einladungs-Link teilen (${ownProfile.inviteCode})`}
                  onPress={() => void handleShareInvite()}
                />
              ) : null}
            </View>
          </HairlineCard>

          {partitioned.incomingPending.length > 0 ? (
            <HairlineCard>
              <View style={styles.section}>
                <Text style={[styles.cardTitle, { color: tokens.inkBlack }]}>
                  Offene Anfragen ({partitioned.incomingPending.length})
                </Text>
                <View style={styles.stack}>
                  {partitioned.incomingPending.map((req) => (
                    <View
                      key={req.id}
                      style={[
                        styles.itemBox,
                        {
                          backgroundColor: tokens.inset,
                          borderColor: tokens.hairlineStrong,
                        },
                      ]}
                    >
                      <Text style={[styles.itemTitle, { color: tokens.inkBlack }]}>
                        {req.friend.displayName} · @{req.friend.handle}
                      </Text>
                      <View style={styles.actionRow}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Anfrage von ${req.friend.displayName} annehmen`}
                          disabled={busy}
                          onPress={() =>
                            void handleRespondRequest(req.id, 'accepted')
                          }
                          style={({ pressed }) => [
                            styles.smallBtn,
                            {
                              backgroundColor: tokens.accent.accentFill,
                              opacity: pressed || busy ? 0.75 : 1,
                            },
                          ]}
                        >
                          <Check
                            size={15}
                            strokeWidth={2}
                            color={tokens.accent.onAccentText}
                          />
                          <Text
                            style={[
                              styles.smallBtnText,
                              { color: tokens.accent.onAccentText },
                            ]}
                          >
                            Annehmen
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Anfrage von ${req.friend.displayName} ablehnen`}
                          disabled={busy}
                          onPress={() => void handleRemoveFriendship(req.id)}
                          style={({ pressed }) => [
                            styles.smallBtn,
                            {
                              backgroundColor: tokens.card,
                              borderWidth: 1,
                              borderColor: tokens.hairlineStrong,
                              opacity: pressed || busy ? 0.75 : 1,
                            },
                          ]}
                        >
                          <X size={15} strokeWidth={2} color={tokens.ink} />
                          <Text
                            style={[
                              styles.smallBtnText,
                              { color: tokens.ink },
                            ]}
                          >
                            Ablehnen
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </View>
              </View>
            </HairlineCard>
          ) : null}

          <HairlineCard>
            <View style={styles.section}>
              <View style={styles.rowTitle}>
                <Users
                  size={18}
                  strokeWidth={1.75}
                  color={tokens.accent.accentText}
                />
                <Text style={[styles.cardTitle, { color: tokens.inkBlack }]}>
                  Verbundene Freunde ({partitioned.accepted.length})
                </Text>
              </View>
              {partitioned.accepted.length === 0 ? (
                <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                  Noch keine bestätigten Freunde.
                </Text>
              ) : (
                <View style={styles.stack}>
                  {partitioned.accepted.map((fr) => (
                    <View
                      key={fr.id}
                      style={[
                        styles.friendRow,
                        {
                          backgroundColor: tokens.inset,
                          borderColor: tokens.hairline,
                        },
                      ]}
                    >
                      <UserCheck
                        size={16}
                        strokeWidth={1.75}
                        color={tokens.semantic.success.fg}
                      />
                      <View style={styles.flexOne}>
                        <Text
                          style={[styles.itemTitle, { color: tokens.inkBlack }]}
                        >
                          {fr.friend.displayName}
                        </Text>
                        <Text
                          style={[
                            styles.monoCaption,
                            { color: tokens.inkSecondary },
                          ]}
                        >
                          @{fr.friend.handle}
                        </Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${fr.friend.displayName} entfernen`}
                        disabled={busy}
                        onPress={() => void handleRemoveFriendship(fr.id)}
                        style={({ pressed }) => [
                          styles.iconBtn,
                          {
                            backgroundColor: tokens.card,
                            borderColor: tokens.semantic.error.border,
                            opacity: pressed || busy ? 0.75 : 1,
                          },
                        ]}
                      >
                        <X
                          size={16}
                          strokeWidth={1.75}
                          color={tokens.semantic.error.fg}
                        />
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}

              {partitioned.outgoingPending.length > 0 ? (
                <View style={styles.stack}>
                  <Text style={[styles.caption, { color: tokens.inkSecondary }]}>
                    Gesendete Anfragen
                  </Text>
                  {partitioned.outgoingPending.map((req) => (
                    <View
                      key={req.id}
                      style={[
                        styles.friendRow,
                        {
                          backgroundColor: tokens.inset,
                          borderColor: tokens.hairline,
                        },
                      ]}
                    >
                      <View style={styles.flexOne}>
                        <Text style={[styles.itemTitle, { color: tokens.ink }]}>
                          {req.friend.displayName} (@{req.friend.handle})
                        </Text>
                        <Text
                          style={[styles.caption, { color: tokens.inkMuted }]}
                        >
                          Ausstehend
                        </Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Gesendete Anfrage zurückziehen"
                        disabled={busy}
                        onPress={() => void handleRemoveFriendship(req.id)}
                        style={({ pressed }) => [
                          styles.iconBtn,
                          {
                            backgroundColor: tokens.card,
                            borderColor: tokens.hairlineStrong,
                            opacity: pressed || busy ? 0.75 : 1,
                          },
                        ]}
                      >
                        <X size={16} strokeWidth={1.75} color={tokens.ink} />
                      </Pressable>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          </HairlineCard>
        </>
      ) : null}

      {section === 'privacy' ? (
        <HairlineCard>
          <View style={styles.section}>
            <View style={styles.rowTitle}>
              <Shield
                size={18}
                strokeWidth={1.75}
                color={tokens.accent.accentText}
              />
              <Text style={[styles.cardTitle, { color: tokens.inkBlack }]}>
                Profil & Opt-in-Freigaben
              </Text>
            </View>
            <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
              Deine privaten Trainings-, Satz- und Ernährungs-Tabellen bleiben
              per RLS dauerhaft gesperrt. Freunde sehen ausschließlich die unten
              ausdrücklich aktivierten Projektionen — jederzeit widerrufbar.
            </Text>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: tokens.ink }]}>@Handle *</Text>
              <TextInput
                value={handleInput}
                onChangeText={setHandleInput}
                placeholder="z. B. katsu_fit"
                placeholderTextColor={tokens.inkMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={[
                  styles.monoInput,
                  {
                    color: tokens.inkBlack,
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                  },
                ]}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: tokens.ink }]}>
                Anzeigename *
              </Text>
              <TextInput
                value={displayNameInput}
                onChangeText={setDisplayNameInput}
                placeholder="Dein Name für Freunde"
                placeholderTextColor={tokens.inkMuted}
                style={[
                  styles.input,
                  {
                    color: tokens.inkBlack,
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                  },
                ]}
              />
            </View>

            <View style={styles.toggleGroup}>
              <Text style={[styles.label, { color: tokens.ink }]}>
                Live-Workout standardmäßig teilen
              </Text>
              <Text style={[styles.caption, { color: tokens.inkSecondary }]}>
                Kann im aktiven Training jederzeit pro Session an-/abgeschaltet werden.
              </Text>
              <SegmentedSwitch
                options={BOOL_OPTIONS}
                value={shareLiveDefault ? 'on' : 'off'}
                onChange={(v) => setShareLiveDefault(v === 'on')}
                accessibilityLabel="Live-Workout standardmäßig teilen"
              />
            </View>

            <View style={styles.toggleGroup}>
              <Text style={[styles.label, { color: tokens.ink }]}>
                Tages-Kalorien & Makros teilen
              </Text>
              <Text style={[styles.caption, { color: tokens.inkSecondary }]}>
                Zeigt Freunden nur die Tagessumme — niemals einzelne Lebensmittel.
              </Text>
              <SegmentedSwitch
                options={BOOL_OPTIONS}
                value={shareMacros ? 'on' : 'off'}
                onChange={(v) => setShareMacros(v === 'on')}
                accessibilityLabel="Tages-Kalorien und Makros teilen"
              />
            </View>

            <View style={styles.toggleGroup}>
              <Text style={[styles.label, { color: tokens.ink }]}>
                Aktivitäts-Events teilen (Workouts & PRs)
              </Text>
              <Text style={[styles.caption, { color: tokens.inkSecondary }]}>
                Informiert Freunde über abgeschlossene Trainings und neue PRs.
              </Text>
              <SegmentedSwitch
                options={BOOL_OPTIONS}
                value={shareActivity ? 'on' : 'off'}
                onChange={(v) => setShareActivity(v === 'on')}
                accessibilityLabel="Aktivitäts-Events teilen"
              />
            </View>

            <ActionButton
              variant="primary"
              icon={Check}
              label={busy ? 'Speichere…' : 'Freigaben speichern'}
              loading={busy}
              disabled={busy || !isConfigured}
              onPress={() => void handleSavePrivacyProfile()}
            />
          </View>
        </HairlineCard>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: SCREEN_MARGIN,
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  headerCopy: {
    flex: 1,
    gap: 2,
  },
  title: {
    ...typography.headingLg,
  },
  section: {
    gap: spacing.sm,
  },
  rowTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  cardTitle: {
    ...typography.titleSm,
  },
  bodySm: {
    ...typography.bodySm,
  },
  caption: {
    ...typography.caption,
  },
  label: {
    ...typography.label,
  },
  monoData: {
    ...typography.monoData,
  },
  monoCaption: {
    ...typography.monoCaption,
  },
  flexOne: {
    flex: 1,
  },
  stack: {
    gap: spacing.xs,
  },
  itemBox: {
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.sm,
    gap: 6,
  },
  itemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  itemTitle: {
    ...typography.label,
  },
  cheerBtn: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cheerBtnText: {
    ...typography.label,
  },
  cheerPresetsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    paddingTop: 4,
  },
  presetChip: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderRadius: radii.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  presetText: {
    ...typography.caption,
  },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  searchBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  smallBtn: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  smallBtnText: {
    ...typography.label,
  },
  friendRow: {
    minHeight: MIN_TOUCH_TARGET + 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldGroup: {
    gap: 6,
  },
  toggleGroup: {
    gap: 6,
  },
  input: {
    ...typography.body,
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
  },
  monoInput: {
    ...typography.monoInput,
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
  },
  storyBarWrap: {
    marginHorizontal: -SCREEN_MARGIN,
  },
  storyBarContent: {
    paddingHorizontal: SCREEN_MARGIN,
    gap: spacing.sm,
    alignItems: 'center',
  },
  storyItem: {
    width: 68,
    alignItems: 'center',
    gap: 6,
  },
  storyRing: {
    width: 56,
    height: 56,
    borderRadius: radii.full,
    padding: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyAvatarInner: {
    width: '100%',
    height: '100%',
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyAvatarInitial: {
    ...typography.headingMd,
  },
  storyName: {
    ...typography.caption,
    textAlign: 'center',
    width: '100%',
  },
});
