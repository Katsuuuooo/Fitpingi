import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Dumbbell,
  Image as ImageIcon,
  Layers,
  Send,
  Sparkles,
  Type,
  Utensils,
  X,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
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
  StoryStickerOverlay,
  type SegmentedOption,
} from '@/components/ui';
import {
  buildStoryOverlayPayload,
  STORY_BACKGROUNDS,
  STORY_CAPTION_MAX_LEN,
  type MacroRingStickerData,
  type MuscleMapStickerData,
  type StoryBackgroundToken,
  type StoryStickerData,
  type StoryStickerType,
  type StoryType,
  type WorkoutSummaryStickerData,
} from '@/domain/social/storiesDomain';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  buildLatestWorkoutAndMuscleStickers,
  buildTodayMacroSticker,
  buildWorkoutAndMuscleStickersForSession,
  createStory,
  listActiveStories,
} from '@/features/social/storiesService';
import {
  DARK_NEUTRALS,
  LIGHT_NEUTRALS,
  MIN_TOUCH_TARGET,
  radii,
  SCREEN_MARGIN,
  spacing,
  type ThemeTokens,
} from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

const MODE_OPTIONS: readonly SegmentedOption<StoryType>[] = [
  { value: 'text', label: 'Text & Sticker', accessibilityLabel: 'Text-Story erstellen' },
  { value: 'photo', label: 'Foto & Sticker', accessibilityLabel: 'Foto-Story erstellen' },
];

function resolveCanvasPalette(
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

export default function StoryCreateScreen() {
  const { tokens } = useTheme();
  const { userId, isConfigured } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ sessionId?: string }>();
  const prefillSessionId =
    typeof params.sessionId === 'string' && params.sessionId.trim().length > 0
      ? params.sessionId.trim()
      : null;

  const [storyType, setStoryType] = useState<StoryType>('text');
  const [backgroundToken, setBackgroundToken] =
    useState<StoryBackgroundToken>('monochrome_dark');
  const [selectedStickerType, setSelectedStickerType] =
    useState<StoryStickerType>(prefillSessionId ? 'workout_summary' : 'none');

  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [photoMimeType, setPhotoMimeType] = useState<string | null>(null);
  const [caption, setCaption] = useState('');

  const [workoutSticker, setWorkoutSticker] =
    useState<WorkoutSummaryStickerData | null>(null);
  const [muscleSticker, setMuscleSticker] =
    useState<MuscleMapStickerData | null>(null);
  const [macroSticker, setMacroSticker] =
    useState<MacroRingStickerData | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) {
      return;
    }
    let active = true;
    const loadStickers = async () => {
      try {
        const [workoutPair, macros] = await Promise.all([
          prefillSessionId
            ? buildWorkoutAndMuscleStickersForSession(userId, prefillSessionId)
            : buildLatestWorkoutAndMuscleStickers(userId),
          buildTodayMacroSticker(userId),
        ]);
        if (!active) return;
        setWorkoutSticker(workoutPair.workoutSticker);
        setMuscleSticker(workoutPair.muscleSticker);
        setMacroSticker(macros);
        if (prefillSessionId && workoutPair.workoutSticker) {
          setSelectedStickerType('workout_summary');
        }
      } catch {
        // Ignore non-fatal local sticker lookup errors.
      }
    };
    void loadStickers();
    return () => {
      active = false;
    };
  }, [prefillSessionId, userId]);

  const activeSticker: StoryStickerData | null = useMemo(() => {
    if (selectedStickerType === 'workout_summary') {
      return workoutSticker;
    }
    if (selectedStickerType === 'muscle_map') {
      return muscleSticker;
    }
    if (selectedStickerType === 'macro_ring') {
      return macroSticker;
    }
    return null;
  }, [macroSticker, muscleSticker, selectedStickerType, workoutSticker]);

  const previewOverlay = useMemo(
    () => buildStoryOverlayPayload(activeSticker),
    [activeSticker],
  );

  const canvasPalette = useMemo(
    () => resolveCanvasPalette(backgroundToken, tokens),
    [backgroundToken, tokens],
  );

  const handlePickFromLibrary = useCallback(async () => {
    setErrorMsg(null);
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setErrorMsg('Bitte erlaube den Zugriff auf deine Fotomediathek.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [9, 16],
        quality: 0.8,
      });
      if (!result.canceled && result.assets[0]) {
        const asset = result.assets[0];
        setPhotoUri(asset.uri);
        setPhotoMimeType(asset.mimeType ?? 'image/jpeg');
        setStoryType('photo');
      }
    } catch {
      setErrorMsg('Foto konnte nicht aus der Galerie geladen werden.');
    }
  }, []);

  const handleTakePhoto = useCallback(async () => {
    setErrorMsg(null);
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setErrorMsg('Bitte erlaube den Kamerazugriff in den Einstellungen.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [9, 16],
        quality: 0.8,
      });
      if (!result.canceled && result.assets[0]) {
        const asset = result.assets[0];
        setPhotoUri(asset.uri);
        setPhotoMimeType(asset.mimeType ?? 'image/jpeg');
        setStoryType('photo');
      }
    } catch {
      setErrorMsg('Kamera konnte auf diesem Gerät nicht gestartet werden.');
    }
  }, []);

  const handlePublish = useCallback(async () => {
    if (!userId || !isConfigured) {
      setErrorMsg('Stories benötigen eine konfigurierte Supabase-Verbindung.');
      return;
    }
    if (storyType === 'photo' && !photoUri) {
      setErrorMsg('Bitte wähle ein Foto aus oder wechsle auf Text & Sticker.');
      return;
    }
    if (storyType === 'text' && !activeSticker && caption.trim().length === 0) {
      setErrorMsg('Bitte füge mindestens einen Sticker oder einen Text hinzu.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      await createStory(userId, {
        storyType,
        backgroundToken,
        localImageUri: storyType === 'photo' ? photoUri : null,
        imageMimeType: storyType === 'photo' ? photoMimeType : null,
        sticker: activeSticker,
        caption: caption.trim() || null,
      });
      await listActiveStories(userId);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace('/(tabs)/social');
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Story konnte nicht gepostet werden.',
      );
    } finally {
      setSubmitting(false);
    }
  }, [
    activeSticker,
    backgroundToken,
    caption,
    isConfigured,
    photoMimeType,
    photoUri,
    router,
    storyType,
    userId,
  ]);

  const stickerChoices: {
    type: StoryStickerType;
    label: string;
    available: boolean;
    icon: typeof Sparkles;
  }[] = [
    { type: 'none', label: 'Ohne', available: true, icon: X },
    {
      type: 'workout_summary',
      label: 'Workout',
      available: workoutSticker !== null,
      icon: Dumbbell,
    },
    {
      type: 'muscle_map',
      label: 'Muskelkarte',
      available: muscleSticker !== null,
      icon: Layers,
    },
    {
      type: 'macro_ring',
      label: 'Makro-Ring',
      available: macroSticker !== null,
      icon: Utensils,
    },
  ];

  return (
    <ScrollView
      style={{ backgroundColor: tokens.canvas }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      {!isConfigured ? (
        <StatusBanner
          variant="info"
          label="Offline-Modus"
          description="24h-Stories werden nur im privaten Freundeskreis über Supabase geteilt."
        />
      ) : null}

      {errorMsg ? (
        <StatusBanner
          variant="error"
          icon={AlertTriangle}
          label="Story-Hinweis"
          description={errorMsg}
        />
      ) : null}

      {prefillSessionId && workoutSticker ? (
        <StatusBanner
          variant="accent"
          icon={CheckCircle2}
          label="Training übernommen"
          description={`Sticker für „${workoutSticker.title}“ und die 15-Muskelgruppen-Karte sind bereit.`}
        />
      ) : null}

      <SegmentedSwitch
        options={MODE_OPTIONS}
        value={storyType}
        onChange={setStoryType}
        accessibilityLabel="Story-Format wählen"
      />

      {/* Live 9:16-inspired preview frame */}
      <View
        style={[
          styles.previewFrame,
          {
            backgroundColor: canvasPalette.bg,
            borderColor: tokens.hairlineStrong,
          },
        ]}
      >
        {storyType === 'photo' && photoUri ? (
          <Image
            source={{ uri: photoUri }}
            style={styles.previewImage}
            resizeMode="cover"
          />
        ) : null}

        <View style={styles.previewTopBadgeRow}>
          <View
            style={[
              styles.badgePill,
              {
                backgroundColor: tokens.card,
                borderColor: tokens.hairlineStrong,
              },
            ]}
          >
            <Text style={[styles.badgeText, { color: tokens.ink }]}>
              24 STD. · NUR FREUNDE
            </Text>
          </View>
        </View>

        <View style={styles.previewCenter}>
          {activeSticker ? (
            <StoryStickerOverlay overlay={previewOverlay} />
          ) : storyType === 'photo' && !photoUri ? (
            <View style={styles.emptyPreviewCopy}>
              <ImageIcon
                size={28}
                strokeWidth={1.75}
                color={canvasPalette.subFg}
              />
              <Text style={[styles.emptyPreviewTitle, { color: canvasPalette.fg }]}>
                Foto auswählen
              </Text>
              <Text style={[styles.emptyPreviewSub, { color: canvasPalette.subFg }]}>
                Nutze Kamera oder Galerie für deine private 24h-Story.
              </Text>
            </View>
          ) : caption.trim().length > 0 ? (
            <Text style={[styles.textStoryQuote, { color: canvasPalette.fg }]}>
              {caption.trim()}
            </Text>
          ) : (
            <View style={styles.emptyPreviewCopy}>
              <Type size={28} strokeWidth={1.75} color={canvasPalette.subFg} />
              <Text style={[styles.emptyPreviewTitle, { color: canvasPalette.fg }]}>
                Deine Story-Vorschau
              </Text>
              <Text style={[styles.emptyPreviewSub, { color: canvasPalette.subFg }]}>
                Wähle unten einen Sticker oder schreibe einen kurzen Text.
              </Text>
            </View>
          )}
        </View>

        {caption.trim().length > 0 && (activeSticker || storyType === 'photo') ? (
          <View
            style={[
              styles.captionOverlayBox,
              {
                backgroundColor: tokens.card,
                borderColor: tokens.hairlineStrong,
              },
            ]}
          >
            <Text style={[styles.captionOverlayText, { color: tokens.inkBlack }]}>
              {caption.trim()}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Photo controls or Text background palette */}
      {storyType === 'photo' ? (
        <HairlineCard>
          <View style={styles.cardSection}>
            <Text style={[styles.sectionLabel, { color: tokens.inkSecondary }]}>
              FOTO (PRIVATER SPEICHER · MAX. 5 MB)
            </Text>
            <View style={styles.photoBtnRow}>
              <View style={styles.flexOne}>
                <ActionButton
                  variant="secondary"
                  icon={Camera}
                  label="Kamera"
                  onPress={() => void handleTakePhoto()}
                />
              </View>
              <View style={styles.flexOne}>
                <ActionButton
                  variant="secondary"
                  icon={ImageIcon}
                  label="Galerie"
                  onPress={() => void handlePickFromLibrary()}
                />
              </View>
            </View>
          </View>
        </HairlineCard>
      ) : (
        <HairlineCard>
          <View style={styles.cardSection}>
            <Text style={[styles.sectionLabel, { color: tokens.inkSecondary }]}>
              HINTERGRUND
            </Text>
            <View style={styles.chipRow}>
              {STORY_BACKGROUNDS.map((bg) => {
                const selected = backgroundToken === bg.token;
                return (
                  <Pressable
                    key={bg.token}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setBackgroundToken(bg.token)}
                    style={({ pressed }) => [
                      styles.chipBtn,
                      {
                        backgroundColor: selected
                          ? tokens.accent.accentSubtleBg
                          : tokens.inset,
                        borderColor: selected
                          ? tokens.accent.accentBorder
                          : tokens.hairlineStrong,
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipLabel,
                        {
                          color: selected
                            ? tokens.accent.accentText
                            : tokens.ink,
                        },
                      ]}
                    >
                      {bg.labelDe}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </HairlineCard>
      )}

      {/* Sticker picker */}
      <HairlineCard>
        <View style={styles.cardSection}>
          <Text style={[styles.sectionLabel, { color: tokens.inkSecondary }]}>
            OVERLAY-STICKER
          </Text>
          <View style={styles.chipRow}>
            {stickerChoices.map((choice) => {
              const Icon = choice.icon;
              const selected = selectedStickerType === choice.type;
              return (
                <Pressable
                  key={choice.type}
                  accessibilityRole="button"
                  accessibilityState={{ selected, disabled: !choice.available }}
                  disabled={!choice.available}
                  onPress={() => setSelectedStickerType(choice.type)}
                  style={({ pressed }) => [
                    styles.chipBtn,
                    {
                      backgroundColor: selected
                        ? tokens.accent.accentSubtleBg
                        : tokens.inset,
                      borderColor: selected
                        ? tokens.accent.accentBorder
                        : tokens.hairlineStrong,
                      opacity: !choice.available ? 0.4 : pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Icon
                    size={14}
                    strokeWidth={1.75}
                    color={selected ? tokens.accent.accentText : tokens.ink}
                  />
                  <Text
                    style={[
                      styles.chipLabel,
                      {
                        color: selected ? tokens.accent.accentText : tokens.ink,
                      },
                    ]}
                  >
                    {choice.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {!workoutSticker ? (
            <Text style={[styles.helperText, { color: tokens.inkMuted }]}>
              Workout- und Muskelkarten-Sticker stehen nach dem ersten
              abgeschlossenen Training bereit.
            </Text>
          ) : null}
        </View>
      </HairlineCard>

      {/* Caption input */}
      <HairlineCard>
        <View style={styles.cardSection}>
          <View style={styles.captionHeader}>
            <Text style={[styles.sectionLabel, { color: tokens.inkSecondary }]}>
              TEXT / CAPTION (OPTIONAL)
            </Text>
            <Text style={[styles.monoCaption, { color: tokens.inkMuted }]}>
              {caption.length}/{STORY_CAPTION_MAX_LEN}
            </Text>
          </View>
          <TextInput
            value={caption}
            onChangeText={(val) =>
              setCaption(val.slice(0, STORY_CAPTION_MAX_LEN))
            }
            placeholder="Kurzes Update für deine Freunde..."
            placeholderTextColor={tokens.inkMuted}
            multiline
            maxLength={STORY_CAPTION_MAX_LEN}
            style={[
              styles.textInput,
              {
                color: tokens.ink,
                backgroundColor: tokens.inset,
                borderColor: tokens.inputBorder,
              },
            ]}
          />
        </View>
      </HairlineCard>

      <ActionButton
        variant="primary"
        icon={Send}
        label={submitting ? 'Wird geteilt…' : 'Story posten (24h)'}
        loading={submitting}
        disabled={submitting || !isConfigured}
        onPress={() => void handlePublish()}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: SCREEN_MARGIN,
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  previewFrame: {
    minHeight: 360,
    borderRadius: radii.lg,
    borderWidth: 1,
    overflow: 'hidden',
    padding: spacing.md,
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  previewImage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  previewTopBadgeRow: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
  },
  badgePill: {
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xxs,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  badgeText: {
    ...typography.monoCaption,
    letterSpacing: 0.6,
  },
  previewCenter: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyPreviewCopy: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
  },
  emptyPreviewTitle: {
    ...typography.headingMd,
    textAlign: 'center',
  },
  emptyPreviewSub: {
    ...typography.bodySm,
    textAlign: 'center',
  },
  textStoryQuote: {
    ...typography.headingLg,
    textAlign: 'center',
    paddingHorizontal: spacing.sm,
  },
  captionOverlayBox: {
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  captionOverlayText: {
    ...typography.bodySm,
    textAlign: 'center',
  },
  cardSection: {
    gap: spacing.sm,
  },
  sectionLabel: {
    ...typography.monoCaption,
    letterSpacing: 0.6,
  },
  photoBtnRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  flexOne: {
    flex: 1,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  chipBtn: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.full,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chipLabel: {
    ...typography.caption,
  },
  helperText: {
    ...typography.bodySm,
  },
  captionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  monoCaption: {
    ...typography.monoCaption,
  },
  textInput: {
    ...typography.body,
    minHeight: 88,
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    textAlignVertical: 'top',
  },
});
