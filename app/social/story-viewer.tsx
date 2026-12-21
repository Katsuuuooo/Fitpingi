import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Eye, Flame, Trash2, Trophy, X, Zap } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { StoryStickerOverlay } from '@/components/ui';
import {
  CHEER_PRESETS,
  type CheerIconKey,
  type CheerPreset,
} from '@/domain/social/socialDomain';
import {
  formatStoryAgeDe,
  resolveStoryViewerNavigation,
  STORY_AUTO_ADVANCE_MS,
  type StoryAuthorGroup,
  type StoryBackgroundToken,
  type StoryViewerPosition,
} from '@/domain/social/storiesDomain';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  deleteOwnStory,
  getCachedStoryGroups,
  listActiveStories,
  markStoryViewed,
  sendStoryCheer,
} from '@/features/social/storiesService';
import {
  DARK_NEUTRALS,
  LIGHT_NEUTRALS,
  MIN_TOUCH_TARGET,
  radii,
  spacing,
  type ThemeTokens,
} from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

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

function resolveStoryBackdrop(
  token: StoryBackgroundToken,
  themeTokens: ThemeTokens,
): { bg: string; fg: string; subFg: string } {
  switch (token) {
    case 'monochrome_light':
      return {
        bg: LIGHT_NEUTRALS.card,
        fg: LIGHT_NEUTRALS.inkBlack,
        subFg: LIGHT_NEUTRALS.inkSecondary,
      };
    case 'accent_subtle':
      return {
        bg: themeTokens.accent.accentSubtleBg,
        fg: themeTokens.inkBlack,
        subFg: themeTokens.accent.accentText,
      };
    case 'accent_solid':
      return {
        bg: themeTokens.accent.accentFill,
        fg: themeTokens.accent.onAccentText,
        subFg: themeTokens.accent.onAccentText,
      };
    case 'monochrome_dark':
    default:
      return {
        bg: DARK_NEUTRALS.canvas,
        fg: DARK_NEUTRALS.inkBlack,
        subFg: DARK_NEUTRALS.ink,
      };
  }
}

export default function StoryViewerScreen() {
  const { tokens } = useTheme();
  const { userId } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ authorIndex?: string }>();

  const initialAuthorIdx = useMemo(() => {
    const parsed = Number.parseInt(
      typeof params.authorIndex === 'string' ? params.authorIndex : '0',
      10,
    );
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }, [params.authorIndex]);

  const [groups, setGroups] = useState<StoryAuthorGroup[]>(() =>
    getCachedStoryGroups(),
  );
  const [loading, setLoading] = useState(() => getCachedStoryGroups().length === 0);
  const [position, setPosition] = useState<StoryViewerPosition>({
    authorIndex: initialAuthorIdx,
    storyIndex: 0,
  });
  const [paused, setPaused] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [progressFraction, setProgressFraction] = useState(0);
  const [cheerStatus, setCheerStatus] = useState<string | null>(null);
  const [busyCheer, setBusyCheer] = useState(false);

  const viewedIdsRef = useRef<Set<string>>(new Set());

  // Fallback load if cache was empty (e.g. direct deep link).
  useEffect(() => {
    if (!userId || groups.length > 0) {
      return;
    }
    let active = true;
    void listActiveStories(userId)
      .then((loaded) => {
        if (!active) return;
        setGroups(loaded);
        setNowMs(Date.now());
        if (loaded.length === 0) {
          router.back();
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [groups.length, router, userId]);

  const safeAuthorIndex =
    groups.length > 0 ? Math.min(position.authorIndex, groups.length - 1) : 0;
  const currentGroup = groups[safeAuthorIndex] ?? null;
  const safeStoryIndex =
    currentGroup && currentGroup.stories.length > 0
      ? Math.min(position.storyIndex, currentGroup.stories.length - 1)
      : 0;
  const currentStory = currentGroup?.stories[safeStoryIndex] ?? null;

  const advance = useCallback(
    (direction: 'next' | 'prev') => {
      const nextPos = resolveStoryViewerNavigation(
        groups,
        { authorIndex: safeAuthorIndex, storyIndex: safeStoryIndex },
        direction,
      );
      if (!nextPos) {
        router.back();
        return;
      }
      setProgressFraction(0);
      setCheerStatus(null);
      setNowMs(Date.now());
      setPosition(nextPos);
    },
    [groups, router, safeAuthorIndex, safeStoryIndex],
  );

  // Mark story viewed once per unique story ID.
  useEffect(() => {
    if (!currentStory || !userId) {
      return;
    }
    if (!viewedIdsRef.current.has(currentStory.id)) {
      viewedIdsRef.current.add(currentStory.id);
      void markStoryViewed(currentStory.id, userId);
    }
  }, [currentStory, userId]);

  // Preload next story's signed image URL so tap transitions stay snappy.
  useEffect(() => {
    if (groups.length === 0) {
      return;
    }
    const nextPos = resolveStoryViewerNavigation(
      groups,
      { authorIndex: safeAuthorIndex, storyIndex: safeStoryIndex },
      'next',
    );
    if (!nextPos) return;
    const nextStory = groups[nextPos.authorIndex]?.stories[nextPos.storyIndex];
    if (nextStory?.signedImageUrl) {
      void Image.prefetch(nextStory.signedImageUrl).catch(() => undefined);
    }
  }, [groups, safeAuthorIndex, safeStoryIndex]);

  // 6-second auto-advance progress ticker (pauses cleanly while holding).
  useEffect(() => {
    if (!currentStory || paused) {
      return;
    }
    const tickMs = 100;
    const step = tickMs / STORY_AUTO_ADVANCE_MS;
    const interval = setInterval(() => {
      setProgressFraction((prev) => {
        const next = prev + step;
        if (next >= 1) {
          setTimeout(() => advance('next'), 0);
          return 1;
        }
        return next;
      });
    }, tickMs);

    return () => clearInterval(interval);
  }, [advance, currentStory, paused]);

  const handleSendCheer = useCallback(
    async (preset: CheerPreset) => {
      if (!userId || !currentStory || currentGroup?.isOwn || busyCheer) {
        return;
      }
      setBusyCheer(true);
      try {
        await sendStoryCheer(userId, currentStory.userId, currentStory.id, preset);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setCheerStatus(`„${preset.label}“ gesendet`);
      } catch (err: unknown) {
        setCheerStatus(
          err instanceof Error ? err.message : 'Anfeuern fehlgeschlagen',
        );
      } finally {
        setBusyCheer(false);
      }
    },
    [busyCheer, currentGroup?.isOwn, currentStory, userId],
  );

  const handleDeleteOwn = useCallback(() => {
    if (!userId || !currentStory || !currentGroup?.isOwn) {
      return;
    }
    setPaused(true);
    Alert.alert(
      'Story löschen?',
      'Deine Story wird sofort für dich und alle Freunde entfernt.',
      [
        {
          text: 'Abbrechen',
          style: 'cancel',
          onPress: () => setPaused(false),
        },
        {
          text: 'Löschen',
          style: 'destructive',
          onPress: () => {
            void deleteOwnStory(
              userId,
              currentStory.id,
              currentStory.storageObjectPath,
            )
              .then(() => {
                const updated = getCachedStoryGroups();
                setGroups(updated);
                setPaused(false);
                if (updated.length === 0) {
                  router.back();
                } else {
                  setProgressFraction(0);
                  setPosition({ authorIndex: 0, storyIndex: 0 });
                }
              })
              .catch(() => setPaused(false));
          },
        },
      ],
    );
  }, [currentGroup?.isOwn, currentStory, router, userId]);

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: DARK_NEUTRALS.canvas }]}>
        <ActivityIndicator size="large" color={tokens.accent.accentText} />
      </View>
    );
  }

  if (!currentGroup || !currentStory) {
    return (
      <SafeAreaView
        style={[styles.centered, { backgroundColor: DARK_NEUTRALS.canvas }]}
      >
        <Text style={[styles.emptyText, { color: DARK_NEUTRALS.ink }]}>
          Keine aktiven Stories vorhanden.
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.back()}
          style={[
            styles.closeFallbackBtn,
            {
              backgroundColor: tokens.card,
              borderColor: tokens.hairlineStrong,
            },
          ]}
        >
          <Text style={[styles.closeFallbackLabel, { color: tokens.ink }]}>
            Schließen
          </Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  const backdrop = resolveStoryBackdrop(currentStory.backgroundToken, tokens);
  const ageLabel = formatStoryAgeDe(currentStory.createdAt, nowMs);

  return (
    <View style={[styles.root, { backgroundColor: backdrop.bg }]}>
      {currentStory.storyType === 'photo' && currentStory.signedImageUrl ? (
        <Image
          source={{ uri: currentStory.signedImageUrl }}
          style={styles.fullImage}
          resizeMode="cover"
        />
      ) : null}

      {/* Left / Right tap navigation & long-press pause zones behind header/footer controls */}
      <View style={styles.tapLayer} pointerEvents="box-none">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Vorherige Story"
          onPress={() => advance('prev')}
          onPressIn={() => setPaused(true)}
          onPressOut={() => setPaused(false)}
          style={styles.tapZoneLeft}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Nächste Story"
          onPress={() => advance('next')}
          onPressIn={() => setPaused(true)}
          onPressOut={() => setPaused(false)}
          style={styles.tapZoneRight}
        />
      </View>

      <SafeAreaView style={styles.overlaySafe} pointerEvents="box-none">
        {/* Top segmented progress bar + Author header */}
        <View style={styles.topSection}>
          <View style={styles.progressTrackRow}>
            {currentGroup.stories.map((story, idx) => {
              const fillPercent =
                idx < safeStoryIndex
                  ? 100
                  : idx === safeStoryIndex
                    ? Math.min(100, Math.round(progressFraction * 100))
                    : 0;
              return (
                <View
                  key={story.id}
                  style={[
                    styles.progressSegmentTrack,
                    { backgroundColor: tokens.hairlineStrong },
                  ]}
                >
                  <View
                    style={[
                      styles.progressSegmentFill,
                      {
                        backgroundColor: tokens.accent.accentFill,
                        width: `${fillPercent}%`,
                      },
                    ]}
                  />
                </View>
              );
            })}
          </View>

          <View
            style={[
              styles.authorHeaderPill,
              {
                backgroundColor: tokens.card,
                borderColor: tokens.hairlineStrong,
              },
            ]}
          >
            <View style={styles.authorMeta}>
              <Text
                style={[styles.authorName, { color: tokens.inkBlack }]}
                numberOfLines={1}
              >
                {currentGroup.isOwn ? 'Deine Story' : currentGroup.author.displayName}
              </Text>
              <Text
                style={[styles.authorHandle, { color: tokens.inkSecondary }]}
                numberOfLines={1}
              >
                @{currentGroup.author.handle} · {ageLabel}
              </Text>
            </View>

            <View style={styles.headerActions}>
              {currentGroup.isOwn ? (
                <View style={styles.viewCountPill}>
                  <Eye size={14} strokeWidth={1.75} color={tokens.inkSecondary} />
                  <Text
                    style={[styles.monoCount, { color: tokens.inkSecondary }]}
                  >
                    {currentStory.viewCount}
                  </Text>
                </View>
              ) : null}

              {currentGroup.isOwn ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Story löschen"
                  onPress={handleDeleteOwn}
                  style={styles.headerIconBtn}
                >
                  <Trash2
                    size={18}
                    strokeWidth={1.75}
                    color={tokens.semantic.error.fg}
                  />
                </Pressable>
              ) : null}

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Story-Ansicht schließen"
                onPress={() => router.back()}
                style={styles.headerIconBtn}
              >
                <X size={20} strokeWidth={1.75} color={tokens.ink} />
              </Pressable>
            </View>
          </View>
        </View>

        {/* Center sticker + caption */}
        <View style={styles.centerContent} pointerEvents="none">
          {currentStory.overlay.sticker ? (
            <StoryStickerOverlay overlay={currentStory.overlay} />
          ) : null}

          {currentStory.caption ? (
            currentStory.overlay.sticker || currentStory.storyType === 'photo' ? (
              <View
                style={[
                  styles.captionCard,
                  {
                    backgroundColor: tokens.card,
                    borderColor: tokens.hairlineStrong,
                  },
                ]}
              >
                <Text style={[styles.captionText, { color: tokens.inkBlack }]}>
                  {currentStory.caption}
                </Text>
              </View>
            ) : (
              <Text style={[styles.textOnlyQuote, { color: backdrop.fg }]}>
                {currentStory.caption}
              </Text>
            )
          ) : null}
        </View>

        {/* Bottom quick-cheer bar for friends' stories */}
        <View style={styles.bottomSection}>
          {cheerStatus ? (
            <View
              style={[
                styles.cheerFeedbackPill,
                {
                  backgroundColor: tokens.card,
                  borderColor: tokens.accent.accentBorder,
                },
              ]}
            >
              <Text
                style={[
                  styles.cheerFeedbackText,
                  { color: tokens.accent.accentText },
                ]}
              >
                {cheerStatus}
              </Text>
            </View>
          ) : null}

          {!currentGroup.isOwn ? (
            <View style={styles.cheerBarRow}>
              {CHEER_PRESETS.map((preset) => {
                const Icon = getCheerIcon(preset.iconKey);
                return (
                  <Pressable
                    key={preset.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Anfeuern: ${preset.label}`}
                    disabled={busyCheer}
                    onPress={() => void handleSendCheer(preset)}
                    style={({ pressed }) => [
                      styles.cheerBtn,
                      {
                        backgroundColor: tokens.card,
                        borderColor: tokens.hairlineStrong,
                        opacity: pressed || busyCheer ? 0.75 : 1,
                      },
                    ]}
                  >
                    <Icon
                      size={16}
                      strokeWidth={1.75}
                      color={tokens.accent.accentText}
                    />
                    <Text
                      style={[styles.cheerBtnLabel, { color: tokens.inkBlack }]}
                      numberOfLines={1}
                    >
                      {preset.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    gap: spacing.md,
  },
  emptyText: {
    ...typography.body,
    textAlign: 'center',
  },
  closeFallbackBtn: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeFallbackLabel: {
    ...typography.label,
  },
  fullImage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  tapLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    flexDirection: 'row',
  },
  tapZoneLeft: {
    flex: 1,
  },
  tapZoneRight: {
    flex: 2,
  },
  overlaySafe: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  topSection: {
    gap: spacing.xs,
  },
  progressTrackRow: {
    flexDirection: 'row',
    gap: 4,
  },
  progressSegmentTrack: {
    flex: 1,
    height: 3,
    borderRadius: radii.full,
    overflow: 'hidden',
  },
  progressSegmentFill: {
    height: '100%',
    borderRadius: radii.full,
  },
  authorHeaderPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: radii.md,
    borderWidth: 1,
    paddingLeft: spacing.sm,
    paddingRight: spacing.xxs,
    paddingVertical: spacing.xxs,
    gap: spacing.xs,
  },
  authorMeta: {
    flex: 1,
    gap: 2,
  },
  authorName: {
    ...typography.label,
  },
  authorHandle: {
    ...typography.monoCaption,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
  },
  viewCountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs,
  },
  monoCount: {
    ...typography.monoCaption,
    fontVariant: ['tabular-nums'],
  },
  headerIconBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.md,
  },
  captionCard: {
    width: '100%',
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  captionText: {
    ...typography.body,
    textAlign: 'center',
  },
  textOnlyQuote: {
    ...typography.headingLg,
    textAlign: 'center',
    paddingHorizontal: spacing.md,
  },
  bottomSection: {
    gap: spacing.xs,
    alignItems: 'center',
  },
  cheerFeedbackPill: {
    borderRadius: radii.full,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
  },
  cheerFeedbackText: {
    ...typography.caption,
  },
  cheerBarRow: {
    width: '100%',
    flexDirection: 'row',
    gap: spacing.xs,
  },
  cheerBtn: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.full,
    borderWidth: 1,
    paddingHorizontal: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  cheerBtnLabel: {
    ...typography.caption,
  },
});
