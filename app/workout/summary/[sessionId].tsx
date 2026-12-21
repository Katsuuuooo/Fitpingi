import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { Calendar, Clock, Share2, Sparkles, Trophy } from 'lucide-react-native';
import React, { useCallback, useRef, useState } from 'react';
import { ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import ViewShot, { type ViewShotRef } from 'react-native-view-shot';

import {
  ActionButton,
  PrBadge,
  StatusBanner,
  WorkoutShareCard,
} from '@/components/ui';
import { formatWorkoutShareText } from '@/domain/streaks/streaks';
import { formatRestDuration } from '@/domain/workouts/prAndVolume';
import { useAuth } from '@/features/auth/AuthProvider';
import { getStreakSnapshot } from '@/features/streaks/streakRepo';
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

  const shareCardRef = useRef<ViewShotRef | null>(null);
  const [summary, setSummary] = useState<SessionSummaryDetail | null>(null);
  const [trainingStreakDays, setTrainingStreakDays] = useState(0);
  const [isSharing, setIsSharing] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!userId || !sessionId) return;
      let active = true;
      void Promise.all([
        getSessionSummary(userId, sessionId),
        getStreakSnapshot(userId).catch(() => null),
      ]).then(([loadedSummary, streak]) => {
        if (!active) return;
        setSummary(loadedSummary);
        setTrainingStreakDays(streak?.training.currentStreakDays ?? 0);
      });
      return () => {
        active = false;
      };
    }, [sessionId, userId]),
  );

  const handleShareWorkout = useCallback(async () => {
    if (!summary) return;
    setIsSharing(true);
    setShareError(null);
    const fallbackText = formatWorkoutShareText({
      title: summary.title,
      logicalDate: summary.logicalDate,
      durationSec: summary.durationSec,
      totalVolumeKg: summary.totalVolumeKg,
      exerciseCount: summary.exerciseCount,
      totalPrCount: summary.totalPrCount,
      trainingStreakDays,
    });

    try {
      const canShareFile = await Sharing.isAvailableAsync();
      if (canShareFile && shareCardRef.current) {
        const uri = await shareCardRef.current.capture();
        await Sharing.shareAsync(uri, {
          mimeType: 'image/png',
          dialogTitle: 'Fitpingi Training teilen',
        });
        return;
      }
      await Share.share({ message: fallbackText });
    } catch {
      try {
        await Share.share({ message: fallbackText });
      } catch {
        setShareError('Zusammenfassung konnte nicht geteilt werden.');
      }
    } finally {
      setIsSharing(false);
    }
  }, [summary, trainingStreakDays]);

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

      {shareError ? (
        <StatusBanner
          variant="error"
          label="Teilen fehlgeschlagen"
          description={shareError}
        />
      ) : null}

      <ViewShot
        ref={shareCardRef}
        options={{ format: 'png', quality: 1, result: 'tmpfile' }}
      >
        <WorkoutShareCard
          summary={summary}
          trainingStreakDays={trainingStreakDays}
        />
      </ViewShot>

      <ActionButton
        variant="secondary"
        icon={Share2}
        label={isSharing ? 'Erstelle Grafik…' : 'Training teilen'}
        loading={isSharing}
        disabled={isSharing}
        onPress={() => void handleShareWorkout()}
      />

      <ActionButton
        variant="secondary"
        icon={Sparkles}
        label="Als Story teilen (24h)"
        onPress={() =>
          router.push({
            pathname: '/social/story-create',
            params: { sessionId: summary.id },
          })
        }
      />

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
  bodySm: {
    ...typography.bodySm,
  },
});
