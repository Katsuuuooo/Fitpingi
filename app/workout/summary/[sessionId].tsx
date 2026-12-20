import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Calendar, Clock, Trophy } from 'lucide-react-native';
import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  ActionButton,
  HairlineCard,
  PrBadge,
  StatusBanner,
} from '@/components/ui';
import { formatRestDuration } from '@/domain/workouts/prAndVolume';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  getSessionSummary,
  type SessionSummaryDetail,
} from '@/features/workouts/workoutRepo';
import { SCREEN_MARGIN, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

export default function WorkoutSummaryScreen() {
  const { tokens } = useTheme();
  const { userId } = useAuth();
  const router = useRouter();
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();

  const [summary, setSummary] = useState<SessionSummaryDetail | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!userId || !sessionId) return;
      void getSessionSummary(userId, sessionId).then(setSummary);
    }, [sessionId, userId]),
  );

  if (!summary) {
    return (
      <View style={[styles.centered, { backgroundColor: tokens.canvas }]}>
        <Text style={[styles.bodySm, { color: tokens.inkMuted }]}>
          Zusammenfassung wird geladen...
        </Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={{ backgroundColor: tokens.canvas }}
      contentContainerStyle={styles.content}
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: tokens.inkBlack }]}>
          {summary.title}
        </Text>
        <View style={styles.metaRow}>
          <Calendar size={14} strokeWidth={1.75} color={tokens.inkMuted} />
          <Text style={[styles.monoMeta, { color: tokens.inkMuted }]}>
            {summary.logicalDate}
          </Text>
          <Clock size={14} strokeWidth={1.75} color={tokens.inkMuted} />
          <Text style={[styles.monoMeta, { color: tokens.inkMuted }]}>
            {formatRestDuration(summary.durationSec)}
          </Text>
        </View>
      </View>

      {summary.totalPrCount > 0 ? (
        <StatusBanner
          variant="accent"
          icon={Trophy}
          label={`${summary.totalPrCount} neue persönliche Bestleistung(en)`}
          description="Warmup-Sätze ausgeschlossen · bei L | R zählt die beste Einzelseite."
        />
      ) : null}

      <HairlineCard>
        <View style={styles.statsGrid}>
          <View style={styles.statCell}>
            <Text style={[styles.statValue, { color: tokens.inkBlack }]}>
              {String(summary.totalVolumeKg).replace('.', ',')}
            </Text>
            <Text style={[styles.caption, { color: tokens.inkMuted }]}>
              Volumen (kg)
            </Text>
          </View>
          <View style={styles.statCell}>
            <Text style={[styles.statValue, { color: tokens.inkBlack }]}>
              {summary.exerciseCount}
            </Text>
            <Text style={[styles.caption, { color: tokens.inkMuted }]}>
              Übungen
            </Text>
          </View>
          <View style={styles.statCell}>
            <Text style={[styles.statValue, { color: tokens.accent.accentText }]}>
              {summary.totalPrCount}
            </Text>
            <Text style={[styles.caption, { color: tokens.inkMuted }]}>
              PRs
            </Text>
          </View>
        </View>
      </HairlineCard>

      <View
        style={[styles.exerciseList, { borderTopColor: tokens.hairline }]}
      >
        {summary.exercises.map((ex) => (
          <View
            key={ex.id}
            style={[
              styles.exerciseRow,
              { borderBottomColor: tokens.hairline },
            ]}
          >
            <View style={styles.exTop}>
              <Text style={[styles.exName, { color: tokens.ink }]}>
                {ex.name}
              </Text>
              <Text style={[styles.monoData, { color: tokens.inkSecondary }]}>
                {ex.completedBlocks}/{ex.totalBlocks} Sätze
              </Text>
            </View>
            <View style={styles.exBottom}>
              <Text style={[styles.monoMeta, { color: tokens.inkMuted }]}>
                {ex.sideMode === 'unilateral_split' ? 'L | R getrennt' : 'Beidseitig'}
                {ex.volumeKg !== null
                  ? ` · ${String(ex.volumeKg).replace('.', ',')} kg`
                  : ''}
              </Text>
              {ex.prs.length > 0 ? (
                <View style={styles.prRow}>
                  {ex.prs.slice(0, 3).map((pr, idx) => (
                    <PrBadge key={`${pr.metric}-${idx}`} pr={pr} />
                  ))}
                </View>
              ) : null}
            </View>
          </View>
        ))}
      </View>

      <ActionButton
        variant="primary"
        label="Fertig"
        onPress={() => router.replace('/(tabs)/workout')}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.md,
  },
  content: {
    padding: SCREEN_MARGIN,
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  header: {
    gap: spacing.xxs,
  },
  title: {
    ...typography.headingLg,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statsGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  statCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  statValue: {
    ...typography.monoHero,
  },
  exerciseList: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  exerciseRow: {
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  exTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.xs,
  },
  exName: {
    ...typography.label,
    flex: 1,
  },
  exBottom: {
    gap: 6,
  },
  prRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  monoMeta: {
    ...typography.monoCaption,
  },
  monoData: {
    ...typography.monoData,
  },
  caption: {
    ...typography.caption,
  },
  bodySm: {
    ...typography.bodySm,
  },
});
