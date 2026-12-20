import { useFocusEffect, useRouter } from 'expo-router';
import {
  AlertTriangle,
  Calendar,
  ChevronRight,
  Dumbbell,
  Target,
} from 'lucide-react-native';
import React, { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { HairlineCard, StatusBanner } from '@/components/ui';
import { getCurrentLogicalDate } from '@/domain/date/logicalDate';
import { useAuth } from '@/features/auth/AuthProvider';
import { getProfile, type ProfileRecord } from '@/features/profile/profileRepo';
import {
  getActiveSession,
  type ActiveSessionDetail,
} from '@/features/workouts/workoutRepo';
import {
  MIN_TOUCH_TARGET,
  radii,
  SCREEN_MARGIN,
  spacing,
} from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

export default function TodayScreen() {
  const { tokens } = useTheme();
  const { userId, pendingOutboxCount, refreshPendingOutboxCount } = useAuth();
  const router = useRouter();

  const [logicalDate, setLogicalDate] = useState(() => getCurrentLogicalDate());
  const [profile, setProfile] = useState<ProfileRecord | null>(null);
  const [activeSession, setActiveSession] =
    useState<ActiveSessionDetail | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setLogicalDate(getCurrentLogicalDate());
      void refreshPendingOutboxCount(userId);
      if (userId) {
        void Promise.all([getProfile(userId), getActiveSession(userId)])
          .then(([record, session]) => {
            if (active) {
              setProfile(record);
              setActiveSession(session);
            }
          })
          .catch(() => {
            // Keep prior view state if local read fails transiently.
          });
      }
      return () => {
        active = false;
      };
    }, [refreshPendingOutboxCount, userId]),
  );

  const hasTargets =
    profile?.calorieTargetKcal !== null &&
    profile?.calorieTargetKcal !== undefined;

  return (
    <ScrollView
      style={{ backgroundColor: tokens.canvas }}
      contentContainerStyle={styles.content}
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: tokens.inkBlack }]}>Heute</Text>
        <View style={styles.dateRow}>
          <Calendar size={16} strokeWidth={1.75} color={tokens.accent.accentText} />
          <Text style={[styles.dateText, { color: tokens.ink }]}>
            {logicalDate}
          </Text>
          <Text style={[styles.cutoffHint, { color: tokens.inkMuted }]}>
            Tagesgrenze 04:00 Uhr
          </Text>
        </View>
      </View>

      {pendingOutboxCount > 0 ? (
        <StatusBanner
          variant="warning"
          icon={AlertTriangle}
          label="Ungesynct"
          description={`${pendingOutboxCount} lokale Änderung(en) warten auf Synchronisierung.`}
        />
      ) : null}

      {activeSession ? (
        <HairlineCard>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Training ${activeSession.title} fortsetzen`}
            onPress={() => router.push('/workout/active')}
            style={({ pressed }) => [
              {
                opacity: pressed ? 0.8 : 1,
                minHeight: MIN_TOUCH_TARGET,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: spacing.sm,
              },
            ]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1 }}>
              <Dumbbell size={18} strokeWidth={1.75} color={tokens.accent.accentText} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.cardTitle, { color: tokens.accent.accentText }]}>
                  Training fortsetzen
                </Text>
                <Text style={[styles.bodySm, { color: tokens.ink }]} numberOfLines={1}>
                  {activeSession.title}
                </Text>
              </View>
            </View>
            <ChevronRight size={18} strokeWidth={1.75} color={tokens.accent.accentText} />
          </Pressable>
        </HairlineCard>
      ) : null}

      <HairlineCard>
        <View style={styles.cardHeader}>
          <View style={styles.cardTitleRow}>
            <Target size={18} strokeWidth={1.75} color={tokens.accent.accentText} />
            <Text style={[styles.cardTitle, { color: tokens.ink }]}>
              Profil & Ziele
            </Text>
          </View>
          {hasTargets ? (
            <View style={styles.targetsGrid}>
              <View style={styles.metricBlock}>
                <Text style={[styles.metricValue, { color: tokens.inkBlack }]}>
                  {profile.calorieTargetKcal}
                </Text>
                <Text style={[styles.metricLabel, { color: tokens.inkMuted }]}>
                  kcal / Tag
                </Text>
              </View>
              <View style={styles.macroRow}>
                <Text style={[styles.macroItem, { color: tokens.inkSecondary }]}>
                  P {profile.proteinG ?? '—'} g
                </Text>
                <Text style={[styles.macroItem, { color: tokens.inkSecondary }]}>
                  K {profile.carbsG ?? '—'} g
                </Text>
                <Text style={[styles.macroItem, { color: tokens.inkSecondary }]}>
                  F {profile.fatG ?? '—'} g
                </Text>
              </View>
            </View>
          ) : (
            <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
              Kalorien- und Makroziele wurden noch nicht festgelegt.
            </Text>
          )}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Profil und Ziele öffnen"
          onPress={() => router.push('/profile/goals')}
          style={({ pressed }) => [
            styles.linkRow,
            {
              backgroundColor: tokens.inset,
              borderColor: tokens.hairlineStrong,
              opacity: pressed ? 0.85 : 1,
            },
          ]}
        >
          <Text style={[styles.linkText, { color: tokens.ink }]}>
            {hasTargets ? 'Profil & Ziele bearbeiten' : 'Profil & Ziele einrichten'}
          </Text>
          <ChevronRight size={18} strokeWidth={1.75} color={tokens.inkSecondary} />
        </Pressable>
      </HairlineCard>

      <StatusBanner
        variant="info"
        label="Dynamischer Trainingsplan folgt in C.3"
        description="In Schritt C.1 stehen Anmeldung, Offline-Basis, Profil und die Kalorien-/Makro-Zielberechnung bereit."
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: SCREEN_MARGIN,
    gap: spacing.md,
  },
  header: {
    gap: spacing.xs,
  },
  title: {
    ...typography.headingLg,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  dateText: {
    ...typography.monoData,
  },
  cutoffHint: {
    ...typography.monoCaption,
  },
  cardHeader: {
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  cardTitle: {
    ...typography.titleSm,
  },
  targetsGrid: {
    gap: spacing.xxs,
  },
  metricBlock: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.xs,
  },
  metricValue: {
    ...typography.monoHero,
  },
  metricLabel: {
    ...typography.monoCaption,
  },
  macroRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  macroItem: {
    ...typography.monoData,
  },
  bodySm: {
    ...typography.bodySm,
  },
  linkRow: {
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  linkText: {
    ...typography.label,
  },
});
