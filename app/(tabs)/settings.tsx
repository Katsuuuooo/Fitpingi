import { useFocusEffect, useRouter } from 'expo-router';
import {
  AlertTriangle,
  Check,
  ChevronRight,
  LogOut,
  RefreshCw,
  RotateCcw,
  Target,
} from 'lucide-react-native';
import React, { useCallback, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  ActionButton,
  HairlineCard,
  SegmentedSwitch,
  StatusBanner,
  type SegmentedOption,
} from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import type { ThemePreference } from '@/storage/keys';
import {
  DEFAULT_HUE_ANGLE,
  deriveAccentTokens,
  HUE_PRESETS,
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

function confirmPendingOutboxLogout(pendingCount: number): Promise<boolean> {
  const title = 'Ungesyncte Daten';
  const message =
    `Es befinden sich noch ${pendingCount} ungesyncte Änderung(en) auf diesem Gerät. ` +
    'Beim Abmelden werden lokale Nutzerdaten gelöscht. Trotzdem abmelden?';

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
          text: 'Trotzdem abmelden',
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

export default function SettingsScreen() {
  const {
    colorMode,
    themePreference,
    hueAngle,
    tokens,
    setHueAngle,
    resetHueAngle,
    setThemePreference,
  } = useTheme();
  const {
    userId,
    isConfigured,
    isSyncing,
    lastSyncError,
    pendingOutboxCount,
    logout,
    syncNow,
    refreshPendingOutboxCount,
  } = useAuth();
  const router = useRouter();

  const [isLoggingOut, setIsLoggingOut] = useState(false);

  useFocusEffect(
    useCallback(() => {
      void refreshPendingOutboxCount(userId);
    }, [refreshPendingOutboxCount, userId]),
  );

  const handleLogoutPress = async () => {
    setIsLoggingOut(true);
    try {
      await logout({
        onPendingOutbox: (count) => confirmPendingOutboxLogout(count),
      });
    } finally {
      setIsLoggingOut(false);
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
                Körperdaten, Kalorien & Makroziele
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
            <Text style={[styles.monoBadge, { color: tokens.accent.accentText }]}>
              {hueAngle}°
            </Text>
          </View>

          <View style={styles.swatchList}>
            {HUE_PRESETS.map((preset) => {
              const isSelected = hueAngle === preset.hueAngle;
              const swatch = deriveAccentTokens(preset.hueAngle, colorMode);

              return (
                <Pressable
                  key={preset.hueAngle}
                  accessibilityRole="radio"
                  accessibilityLabel={`${preset.labelDe} (${preset.hueAngle} Grad)`}
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => setHueAngle(preset.hueAngle)}
                  style={({ pressed }) => [
                    styles.swatchItem,
                    {
                      // Dark-Mode subtleBg rule: text on accentSubtleBg uses `ink` or `accentText` only.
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
                      {preset.hueAngle}°
                      {preset.isDefault ? ' · Standard' : ''}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>

          <ActionButton
            variant="secondary"
            icon={RotateCcw}
            label="Auf Kobaltblau (215°) zurücksetzen"
            disabled={hueAngle === DEFAULT_HUE_ANGLE}
            onPress={resetHueAngle}
          />
        </View>
      </HairlineCard>

      <HairlineCard>
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, { color: tokens.ink }]}>
              Synchronisierung
            </Text>
            <Text style={[styles.monoBadge, { color: tokens.inkSecondary }]}>
              Outbox: {pendingOutboxCount}
            </Text>
          </View>

          {pendingOutboxCount > 0 ? (
            <StatusBanner
              variant="warning"
              icon={AlertTriangle}
              label="Ungesynct"
              description={`${pendingOutboxCount} ausstehende Änderung(en) in der lokalen Warteschlange.`}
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
              description="Keine offenen Änderungen in der lokalen Outbox."
            />
          ) : (
            <StatusBanner
              variant="info"
              label="Supabase nicht konfiguriert"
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
          <Text style={[styles.sectionTitle, { color: tokens.ink }]}>Konto</Text>
          <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
            Beim Abmelden werden lokale Nutzerdaten und die Sitzung entfernt.
            Deine Design-Einstellungen bleiben erhalten.
          </Text>
          <ActionButton
            variant="secondary"
            icon={LogOut}
            label={isLoggingOut ? 'Wird abgemeldet…' : 'Abmelden'}
            loading={isLoggingOut}
            disabled={isLoggingOut}
            onPress={() => {
              void handleLogoutPress();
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
  sectionTitle: {
    ...typography.titleSm,
  },
  monoBadge: {
    ...typography.monoData,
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
  bodySm: {
    ...typography.bodySm,
  },
});
