import { useFocusEffect, useRouter } from 'expo-router';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  ChevronRight,
  Download,
  FileArchive,
  FileJson,
  LogOut,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';

import {
  ActionButton,
  HairlineCard,
  SegmentedSwitch,
  StatusBanner,
  type SegmentedOption,
} from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  exportUserDataAsCsvZip,
  exportUserDataAsJson,
} from '@/features/settings/exportService';
import { useExerciseMediaSource } from '@/providers/exercise/useExerciseMediaSource';
import type { ExerciseMediaSource, ThemePreference } from '@/storage/keys';
import {
  getAiConsent,
  getShowWorkoutSummaryAfterFinish,
  revokeAiConsent,
  setShowWorkoutSummaryAfterFinish,
  type AiConsentState,
} from '@/storage/mmkv';
import {
  DEFAULT_HUE_ANGLE,
  deriveAccentTokens,
  HUE_PRESETS,
  normalizeHueAngle,
} from '@/theme/hueEngine';
import {
  MIN_TOUCH_TARGET,
  radii,
  SCREEN_MARGIN,
  spacing,
} from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

const THEME_OPTIONS: readonly SegmentedOption<ThemePreference>[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Hell' },
  { value: 'dark', label: 'Dunkel' },
];

const MEDIA_SOURCE_OPTIONS: readonly SegmentedOption<ExerciseMediaSource>[] = [
  { value: 'repdb', label: 'RepDB (Standard)' },
  { value: 'movekit', label: 'MoveKit Preview' },
];

function confirmAction(
  title: string,
  message: string,
  confirmLabel: string,
): Promise<boolean> {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
      return Promise.resolve(window.confirm(`${title}\n\n${message}`));
    }
    return Promise.resolve(false);
  }

  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        {
          text: 'Abbrechen',
          style: 'cancel',
          onPress: () => resolve(false),
        },
        {
          text: confirmLabel,
          style: 'destructive',
          onPress: () => resolve(true),
        },
      ],
      {
        cancelable: true,
        onDismiss: () => resolve(false),
      },
    );
  });
}

function formatConsentDateDe(tsMs: number): string {
  const d = new Date(tsMs);
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
}

export default function SettingsScreen() {
  const {
    colorMode,
    themePreference,
    hueAngle,
    tokens,
    setHueAngle,
    resetHueAngle,
    setThemePreference,
    reloadFromStorage,
  } = useTheme();
  const {
    userId,
    isConfigured,
    isSyncing,
    lastSyncError,
    pendingOutboxCount,
    logout,
    resetTrackingData,
    deleteAccount,
    syncNow,
    refreshPendingOutboxCount,
  } = useAuth();
  const router = useRouter();

  const sliderWidthSV = useSharedValue(260);
  const hueSV = useSharedValue(hueAngle);
  const isDraggingSV = useSharedValue(false);
  const isDark = colorMode === 'dark';

  useEffect(() => {
    if (!isDraggingSV.value) {
      hueSV.value = hueAngle;
    }
  }, [hueAngle, hueSV, isDraggingSV]);

  const [mediaSource, setMediaSource] = useExerciseMediaSource();
  const [showSummaryAfterFinish, setShowSummaryAfterFinish] = useState(() =>
    getShowWorkoutSummaryAfterFinish(),
  );
  const [aiConsent, setAiConsent] = useState<AiConsentState>(() =>
    getAiConsent(),
  );
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isExportingJson, setIsExportingJson] = useState(false);
  const [isExportingZip, setIsExportingZip] = useState(false);
  const [isResettingData, setIsResettingData] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    variant: 'success' | 'error' | 'info';
    label: string;
    description: string;
  } | null>(null);

  useFocusEffect(
    useCallback(() => {
      void refreshPendingOutboxCount(userId);
      setAiConsent(getAiConsent());
    }, [refreshPendingOutboxCount, userId]),
  );

  const commitHueAngle = useCallback(
    (nextHue: number) => {
      setHueAngle(normalizeHueAngle(Math.round(nextHue)));
    },
    [setHueAngle],
  );

  const sliderGesture = useMemo(() => {
    const pan = Gesture.Pan()
      .activeOffsetX([-2, 2])
      .failOffsetY([-20, 20])
      .onBegin((event) => {
        'worklet';
        isDraggingSV.set(true);
        const w = sliderWidthSV.get();
        if (w <= 0) return;
        const clampedX = Math.max(0, Math.min(w, event.x));
        hueSV.set(Math.round((clampedX / w) * 359));
      })
      .onUpdate((event) => {
        'worklet';
        const w = sliderWidthSV.get();
        if (w <= 0) return;
        const clampedX = Math.max(0, Math.min(w, event.x));
        hueSV.set(Math.round((clampedX / w) * 359));
      })
      .onEnd(() => {
        'worklet';
        isDraggingSV.set(false);
        runOnJS(commitHueAngle)(hueSV.get());
      })
      .onFinalize(() => {
        'worklet';
        isDraggingSV.set(false);
      });

    const tap = Gesture.Tap().onEnd((event) => {
      'worklet';
      const w = sliderWidthSV.get();
      if (w <= 0) return;
      const clampedX = Math.max(0, Math.min(w, event.x));
      const next = Math.round((clampedX / w) * 359);
      hueSV.set(next);
      runOnJS(commitHueAngle)(next);
    });

    return Gesture.Race(pan, tap);
  }, [commitHueAngle, hueSV, isDraggingSV, sliderWidthSV]);

  const handleSliderLayout = useCallback(
    (event: LayoutChangeEvent) => {
      sliderWidthSV.set(event.nativeEvent.layout.width);
    },
    [sliderWidthSV],
  );

  const sliderFillStyle = useAnimatedStyle(() => {
    const frac = Math.max(0, Math.min(1, hueSV.value / 359));
    return {
      width: frac * sliderWidthSV.value,
      backgroundColor: `hsl(${hueSV.value}, 85%, ${isDark ? 60 : 48}%)`,
    };
  }, [isDark]);

  const sliderThumbStyle = useAnimatedStyle(() => {
    const frac = Math.max(0, Math.min(1, hueSV.value / 359));
    return {
      transform: [{ translateX: frac * sliderWidthSV.value - 12 }],
      backgroundColor: `hsl(${hueSV.value}, 85%, ${isDark ? 60 : 48}%)`,
    };
  }, [isDark]);

  const handleRevokeAiConsent = () => {
    revokeAiConsent();
    setAiConsent(getAiConsent());
    setFeedbackBanner({
      variant: 'info',
      label: 'KI-Einwilligung widerrufen',
      description: 'Vor dem nächsten KI-Aufruf wirst du erneut gefragt.',
    });
  };

  const handleExportJson = async () => {
    if (!userId) return;
    setFeedbackBanner(null);
    setIsExportingJson(true);
    try {
      const res = await exportUserDataAsJson(userId);
      setFeedbackBanner({
        variant: 'success',
        label: 'JSON-Export bereit',
        description: res.shared
          ? `${res.filename} wurde zum Teilen geöffnet.`
          : `${res.filename} lokal gespeichert.`,
      });
    } catch (err: unknown) {
      setFeedbackBanner({
        variant: 'error',
        label: 'Export fehlgeschlagen',
        description:
          err instanceof Error
            ? err.message
            : 'JSON-Export konnte nicht erstellt werden.',
      });
    } finally {
      setIsExportingJson(false);
    }
  };

  const handleExportZip = async () => {
    if (!userId) return;
    setFeedbackBanner(null);
    setIsExportingZip(true);
    try {
      const res = await exportUserDataAsCsvZip(userId);
      setFeedbackBanner({
        variant: 'success',
        label: 'CSV-Archiv bereit',
        description: res.shared
          ? `${res.filename} (5 CSV-Dateien) wurde zum Teilen geöffnet.`
          : `${res.filename} lokal gespeichert.`,
      });
    } catch (err: unknown) {
      setFeedbackBanner({
        variant: 'error',
        label: 'Export fehlgeschlagen',
        description:
          err instanceof Error
            ? err.message
            : 'CSV-Export konnte nicht erstellt werden.',
      });
    } finally {
      setIsExportingZip(false);
    }
  };

  const handleLogoutPress = async () => {
    setIsLoggingOut(true);
    try {
      await logout({
        onPendingOutbox: (count) =>
          confirmAction(
            'Nicht synchronisierte Daten',
            `${count} ${count === 1 ? 'Änderung ist' : 'Änderungen sind'} noch nicht synchronisiert. Beim Abmelden werden lokale Daten gelöscht. Trotzdem abmelden?`,
            'Trotzdem abmelden',
          ),
      });
    } finally {
      setIsLoggingOut(false);
    }
  };

  const handleResetTrackingPress = async () => {
    const confirmed = await confirmAction(
      'Trainings- & Ernährungsdaten zurücksetzen',
      'Alle Workouts, Vorlagen, Pläne, Lebensmittel und Ernährungseinträge werden gelöscht. Dein Konto und deine Profilziele bleiben erhalten.',
      'Daten zurücksetzen',
    );
    if (!confirmed) return;

    setFeedbackBanner(null);
    setIsResettingData(true);
    try {
      await resetTrackingData();
      setAiConsent(getAiConsent());
      setFeedbackBanner({
        variant: 'success',
        label: 'Tracking-Daten zurückgesetzt',
        description:
          'Alle Trainings- und Ernährungsdaten wurden gelöscht. Dein Konto und Profil bleiben erhalten.',
      });
    } catch (err: unknown) {
      setFeedbackBanner({
        variant: 'error',
        label: 'Zurücksetzen fehlgeschlagen',
        description:
          err instanceof Error
            ? err.message
            : 'Bitte stelle sicher, dass du online bist, und versuche es erneut.',
      });
    } finally {
      setIsResettingData(false);
    }
  };

  const handleDeleteAccountPress = async () => {
    const first = await confirmAction(
      'Account endgültig löschen?',
      'Dein Konto, dein Profil und alle gespeicherten Trainings- und Ernährungsdaten werden unwiderruflich entfernt.',
      'Weiter',
    );
    if (!first) return;

    const second = await confirmAction(
      'Wirklich endgültig löschen?',
      'Dieser Schritt kann nicht rückgängig gemacht werden. Alle Daten werden vollständig entfernt.',
      'Endgültig löschen',
    );
    if (!second) return;

    setFeedbackBanner(null);
    setIsDeletingAccount(true);
    try {
      await deleteAccount();
      reloadFromStorage();
      router.replace('/(auth)/login');
    } catch (err: unknown) {
      setFeedbackBanner({
        variant: 'error',
        label: 'Löschen fehlgeschlagen',
        description:
          err instanceof Error
            ? err.message
            : 'Account konnte nicht gelöscht werden. Prüfe deine Verbindung.',
      });
    } finally {
      setIsDeletingAccount(false);
    }
  };

  return (
    <ScrollView
      style={{ backgroundColor: tokens.canvas }}
      contentContainerStyle={styles.content}
    >
      <Text style={[styles.title, { color: tokens.inkBlack }]}>
        Einstellungen
      </Text>

      {feedbackBanner ? (
        <StatusBanner
          variant={feedbackBanner.variant}
          icon={
            feedbackBanner.variant === 'error'
              ? AlertTriangle
              : feedbackBanner.variant === 'success'
                ? CheckCircle2
                : ShieldAlert
          }
          label={feedbackBanner.label}
          description={feedbackBanner.description}
        />
      ) : null}

      <HairlineCard padding="none">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Profil und Ziele öffnen"
          onPress={() => router.push('/profile/goals')}
          style={({ pressed }) => [
            styles.navRow,
            { opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <View style={styles.navLeft}>
            <Target size={18} strokeWidth={1.75} color={tokens.accent.accentText} />
            <View style={styles.navTextWrap}>
              <Text style={[styles.navTitle, { color: tokens.ink }]}>
                Profil & Ziele
              </Text>
              <Text style={[styles.navSubtitle, { color: tokens.inkSecondary }]}>
                Körperdaten, Kalorien & Makros
              </Text>
            </View>
          </View>
          <ChevronRight size={18} strokeWidth={1.75} color={tokens.inkSecondary} />
        </Pressable>

        <View
          style={{
            height: StyleSheet.hairlineWidth,
            backgroundColor: tokens.hairline,
          }}
        />

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Erinnerungen öffnen"
          onPress={() => router.push('/reminders')}
          style={({ pressed }) => [
            styles.navRow,
            { opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <View style={styles.navLeft}>
            <Bell size={18} strokeWidth={1.75} color={tokens.accent.accentText} />
            <View style={styles.navTextWrap}>
              <Text style={[styles.navTitle, { color: tokens.ink }]}>
                Erinnerungen
              </Text>
              <Text style={[styles.navSubtitle, { color: tokens.inkSecondary }]}>
                Supplements & Preworkout
              </Text>
            </View>
          </View>
          <ChevronRight size={18} strokeWidth={1.75} color={tokens.inkSecondary} />
        </Pressable>
      </HairlineCard>

      <HairlineCard>
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: tokens.ink }]}>
            Erscheinungsbild
          </Text>
          <SegmentedSwitch
            options={THEME_OPTIONS}
            value={themePreference}
            onChange={setThemePreference}
            accessibilityLabel="Erscheinungsbild wählen"
          />
        </View>
      </HairlineCard>

      <HairlineCard>
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, { color: tokens.ink }]}>
              Akzentfarbe
            </Text>
          </View>

          <View style={styles.sliderControlsRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Farbton verringern"
              onPress={() => setHueAngle(normalizeHueAngle(hueAngle - 5))}
              style={({ pressed }) => [
                styles.stepperBtn,
                {
                  backgroundColor: tokens.inset,
                  borderColor: tokens.hairlineStrong,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
            >
              <Minus size={16} strokeWidth={1.75} color={tokens.ink} />
            </Pressable>

            <GestureDetector gesture={sliderGesture}>
              <View
                accessibilityRole="adjustable"
                accessibilityLabel="Akzentfarbton anpassen"
                onLayout={handleSliderLayout}
                style={styles.sliderHitArea}
              >
                <View
                  style={[
                    styles.sliderTrack,
                    {
                      backgroundColor: tokens.inset,
                      borderColor: tokens.hairlineStrong,
                    },
                  ]}
                >
                  <Animated.View style={[styles.sliderFill, sliderFillStyle]} />
                </View>
                <Animated.View
                  style={[
                    styles.sliderThumb,
                    {
                      borderColor: tokens.canvas,
                    },
                    sliderThumbStyle,
                  ]}
                />
              </View>
            </GestureDetector>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Farbton erhöhen"
              onPress={() => setHueAngle(normalizeHueAngle(hueAngle + 5))}
              style={({ pressed }) => [
                styles.stepperBtn,
                {
                  backgroundColor: tokens.inset,
                  borderColor: tokens.hairlineStrong,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
            >
              <Plus size={16} strokeWidth={1.75} color={tokens.ink} />
            </Pressable>
          </View>

          <View style={styles.swatchList}>
            {HUE_PRESETS.map((preset) => {
              const isSelected = hueAngle === preset.hueAngle;
              const swatch = deriveAccentTokens(preset.hueAngle, colorMode);

              return (
                <Pressable
                  key={preset.hueAngle}
                  accessibilityRole="radio"
                  accessibilityLabel={preset.labelDe}
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => setHueAngle(preset.hueAngle)}
                  style={({ pressed }) => [
                    styles.swatchItem,
                    {
                      backgroundColor: isSelected
                        ? tokens.accent.accentSubtleBg
                        : tokens.inset,
                      borderColor: isSelected
                        ? tokens.accent.accentBorder
                        : tokens.hairlineStrong,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.swatchDot,
                      {
                        backgroundColor: swatch.accentFill,
                        borderColor: swatch.accentBorder,
                      },
                    ]}
                  >
                    {isSelected ? (
                      <Check
                        size={14}
                        strokeWidth={2.25}
                        color={swatch.onAccentText}
                      />
                    ) : null}
                  </View>
                  <View style={styles.swatchCopy}>
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.85}
                      style={[styles.swatchLabel, { color: tokens.ink }]}
                    >
                      {preset.labelDe}
                    </Text>
                    {preset.isDefault ? (
                      <Text
                        style={[
                          styles.swatchAngle,
                          {
                            color: isSelected
                              ? tokens.accent.accentText
                              : tokens.inkMuted,
                          },
                        ]}
                      >
                        Standard
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </View>

          <ActionButton
            variant="secondary"
            icon={RotateCcw}
            label="Auf Kobaltblau zurücksetzen"
            disabled={hueAngle === DEFAULT_HUE_ANGLE}
            onPress={resetHueAngle}
          />
        </View>
      </HairlineCard>

      <HairlineCard>
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: tokens.ink }]}>
            Training
          </Text>
          <SegmentedSwitch
            options={[
              { value: 'on' as const, label: 'Anzeigen' },
              { value: 'off' as const, label: 'Überspringen' },
            ]}
            value={showSummaryAfterFinish ? 'on' : 'off'}
            onChange={(val) => {
              const next = val === 'on';
              setShowSummaryAfterFinish(next);
              setShowWorkoutSummaryAfterFinish(next);
            }}
            accessibilityLabel="Zusammenfassung nach dem Training anzeigen"
          />
          <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
            {showSummaryAfterFinish
              ? 'Nach dem Beenden öffnet sich die Trainingszusammenfassung.'
              : 'Nach dem Beenden geht es direkt zurück ohne Zusammenfassung.'}
          </Text>
        </View>
      </HairlineCard>

      <HairlineCard>
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: tokens.ink }]}>
            Übungsmedien
          </Text>
          <SegmentedSwitch
            options={MEDIA_SOURCE_OPTIONS}
            value={mediaSource}
            onChange={setMediaSource}
            accessibilityLabel="Quelle für Übungsmedien wählen"
          />
          <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
            {mediaSource === 'repdb'
              ? 'Illustrationen im Loop (Standard).'
              : '3D-Video-Vorschau im Loop (mit Wasserzeichen).'}
          </Text>
          <Text style={[styles.monoCaption, { color: tokens.inkMuted }]}>
            Exercise data by RepDB (repdb.co)
          </Text>
        </View>
      </HairlineCard>

      <HairlineCard>
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.titleWithIcon}>
              <Sparkles size={18} strokeWidth={1.75} color={tokens.accent.accentText} />
              <Text style={[styles.sectionTitle, { color: tokens.ink }]}>
                KI-Datenschutz
              </Text>
            </View>
          </View>
          <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
            {aiConsent.granted
              ? `Einwilligung aktiv${aiConsent.timestampMs ? ` (seit ${formatConsentDateDe(aiConsent.timestampMs)})` : ''}. Texte werden nur auf Abruf verarbeitet und nicht gespeichert.`
              : 'Vor der ersten KI-Analyse wirst du um Einwilligung gebeten.'}
          </Text>
          <ActionButton
            variant="secondary"
            icon={ShieldAlert}
            label="KI-Einwilligung widerrufen"
            disabled={!aiConsent.granted}
            onPress={handleRevokeAiConsent}
          />
        </View>
      </HairlineCard>

      <HairlineCard>
        <View style={styles.section}>
          <View style={styles.titleWithIcon}>
            <Download size={18} strokeWidth={1.75} color={tokens.accent.accentText} />
            <Text style={[styles.sectionTitle, { color: tokens.ink }]}>
              Datenexport
            </Text>
          </View>
          <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
            Exportiere deine Daten als JSON oder CSV-Archiv (ZIP).
          </Text>
          <ActionButton
            variant="secondary"
            icon={FileJson}
            label={isExportingJson ? 'Erstelle JSON…' : 'Als JSON exportieren'}
            loading={isExportingJson}
            disabled={!userId || isExportingJson || isExportingZip}
            onPress={() => void handleExportJson()}
          />
          <ActionButton
            variant="secondary"
            icon={FileArchive}
            label={
              isExportingZip
                ? 'Erstelle ZIP-Archiv…'
                : 'Als CSV-Archiv (.zip) exportieren'
            }
            loading={isExportingZip}
            disabled={!userId || isExportingJson || isExportingZip}
            onPress={() => void handleExportZip()}
          />
        </View>
      </HairlineCard>

      <HairlineCard>
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, { color: tokens.ink }]}>
              Synchronisierung
            </Text>
          </View>

          {pendingOutboxCount > 0 ? (
            <StatusBanner
              variant="warning"
              icon={AlertTriangle}
              label="Offen"
              description={`${pendingOutboxCount} ${pendingOutboxCount === 1 ? 'Änderung wartet' : 'Änderungen warten'} auf die Synchronisierung.`}
            />
          ) : lastSyncError ? (
            <StatusBanner
              variant="warning"
              icon={AlertTriangle}
              label="Sync-Hinweis"
              description={lastSyncError}
            />
          ) : isConfigured ? (
            <StatusBanner
              variant="success"
              label="Synchronisiert"
              description="Alle Daten sind auf dem neuesten Stand."
            />
          ) : (
            <StatusBanner
              variant="info"
              label="Offline-Modus"
              description="Änderungen werden lokal gespeichert."
            />
          )}

          {pendingOutboxCount > 0 && lastSyncError ? (
            <StatusBanner
              variant="warning"
              icon={AlertTriangle}
              label="Sync-Hinweis"
              description={lastSyncError}
            />
          ) : null}

          <ActionButton
            variant="secondary"
            icon={RefreshCw}
            label={isSyncing ? 'Synchronisiere…' : 'Jetzt synchronisieren'}
            loading={isSyncing}
            disabled={!isConfigured || isSyncing}
            onPress={() => {
              void syncNow();
            }}
          />
        </View>
      </HairlineCard>

      <HairlineCard>
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: tokens.ink }]}>
            Daten & Konto
          </Text>
          <ActionButton
            variant="secondary"
            icon={LogOut}
            label={isLoggingOut ? 'Wird abgemeldet…' : 'Abmelden'}
            loading={isLoggingOut}
            disabled={isLoggingOut || isResettingData || isDeletingAccount}
            onPress={() => {
              void handleLogoutPress();
            }}
          />

          <View style={[styles.divider, { backgroundColor: tokens.hairline }]} />

          <ActionButton
            variant="danger"
            icon={RotateCcw}
            label={
              isResettingData
                ? 'Setze Daten zurück…'
                : 'Tracking-Daten zurücksetzen'
            }
            loading={isResettingData}
            disabled={isResettingData || isDeletingAccount || !isConfigured}
            onPress={() => {
              void handleResetTrackingPress();
            }}
          />

          <ActionButton
            variant="danger"
            icon={Trash2}
            label={
              isDeletingAccount
                ? 'Lösche Account…'
                : 'Account endgültig löschen'
            }
            loading={isDeletingAccount}
            disabled={isResettingData || isDeletingAccount || !isConfigured}
            onPress={() => {
              void handleDeleteAccountPress();
            }}
          />
        </View>
      </HairlineCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: SCREEN_MARGIN,
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  title: {
    ...typography.headingLg,
  },
  navRow: {
    minHeight: MIN_TOUCH_TARGET + 12,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  navLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  navTextWrap: {
    flex: 1,
    gap: 2,
  },
  navTitle: {
    ...typography.titleSm,
  },
  navSubtitle: {
    ...typography.caption,
  },
  section: {
    gap: spacing.sm,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  titleWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  sectionTitle: {
    ...typography.titleSm,
  },
  monoCaption: {
    ...typography.monoCaption,
  },
  sliderControlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  stepperBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sliderHitArea: {
    flex: 1,
    height: MIN_TOUCH_TARGET,
    justifyContent: 'center',
  },
  sliderTrack: {
    height: 8,
    borderRadius: radii.full,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  sliderFill: {
    height: 8,
    borderRadius: radii.full,
  },
  sliderThumb: {
    position: 'absolute',
    left: 0,
    width: 24,
    height: 24,
    borderRadius: radii.full,
    borderWidth: 2,
  },
  swatchList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  swatchItem: {
    minHeight: MIN_TOUCH_TARGET + 4,
    minWidth: '48%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xs,
  },
  swatchDot: {
    width: 28,
    height: 28,
    borderRadius: radii.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  swatchLabel: {
    ...typography.caption,
  },
  swatchAngle: {
    ...typography.monoCaption,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: spacing.xxs,
  },
  bodySm: {
    ...typography.bodySm,
  },
});
