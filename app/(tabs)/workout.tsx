import { useFocusEffect, useRouter } from 'expo-router';
import {
  Clock,
  Dumbbell,
  Play,
  Plus,
} from 'lucide-react-native';
import React, { useCallback, useRef, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import {
  ActionButton,
  BottomSheetShell,
  BottomSheetTextInput,
  HairlineCard,
  MuscleHeatmap,
  StatusBanner,
  type BottomSheetModalHandle as BottomSheetModal,
} from '@/components/ui';
import { formatRestDuration } from '@/domain/workouts/prAndVolume';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  createTemplate,
  listTemplates,
  type TemplateSummaryItem,
} from '@/features/workouts/templateRepo';
import { promptFinishActiveWorkout } from '@/features/workouts/finishWorkoutFlow';
import {
  getActiveSession,
  listRecentCompletedSessions,
  startFreeSession,
  startSessionFromTemplate,
  type ActiveSessionDetail,
  type RecentSessionSummary,
} from '@/features/workouts/workoutRepo';
import { isSessionPendingStart } from '@/storage/mmkv';
import { MIN_TOUCH_TARGET, radii, SCREEN_MARGIN, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

function formatExerciseCount(count: number): string {
  return count === 1 ? '1 Übung' : `${count} Übungen`;
}

function formatTimelineDate(logicalDate: string): string {
  const parts = logicalDate.split('-');
  if (parts.length !== 3) return logicalDate;
  const [, month, day] = parts;
  return `${day}.${month}.`;
}

export default function WorkoutTabScreen() {
  const { tokens } = useTheme();
  const { userId } = useAuth();
  const router = useRouter();
  const createSheetRef = useRef<BottomSheetModal>(null);

  const [activeSession, setActiveSession] =
    useState<ActiveSessionDetail | null>(null);
  const [templates, setTemplates] = useState<TemplateSummaryItem[]>([]);
  const [recentSessions, setRecentSessions] = useState<RecentSessionSummary[]>(
    [],
  );
  const [newTplName, setNewTplName] = useState('');
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    if (!userId) return;
    try {
      const [active, tpls, recent] = await Promise.all([
        getActiveSession(userId),
        listTemplates(userId),
        listRecentCompletedSessions(userId, 20),
      ]);
      setActiveSession(active);
      setTemplates(tpls);
      setRecentSessions(recent);
    } catch {
      // Keep prior state on transient read failure.
    }
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  const handleStartFree = async () => {
    if (!userId || busy) return;
    setBusy(true);
    try {
      await startFreeSession(userId, 'Freies Training');
      router.push('/workout/active');
    } catch (error) {
      Alert.alert(
        'Fehler',
        error instanceof Error
          ? error.message
          : 'Training konnte nicht gestartet werden.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleStartTemplate = async (templateId: string) => {
    if (!userId || busy) return;
    if (activeSession) {
      router.push('/workout/active');
      return;
    }
    setBusy(true);
    try {
      await startSessionFromTemplate(userId, templateId);
      router.push('/workout/active');
    } catch (error) {
      Alert.alert(
        'Fehler',
        error instanceof Error
          ? error.message
          : 'Vorlage konnte nicht gestartet werden.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTemplate = async () => {
    if (!userId || busy) return;
    const trimmed = newTplName.trim();
    if (trimmed.length === 0) {
      Alert.alert('Name fehlt', 'Bitte gib einen Namen für die Vorlage ein.');
      return;
    }
    setBusy(true);
    try {
      const id = await createTemplate(userId, trimmed);
      setNewTplName('');
      createSheetRef.current?.dismiss();
      router.push(`/templates/${id}`);
    } catch (error) {
      Alert.alert(
        'Fehler',
        error instanceof Error
          ? error.message
          : 'Vorlage konnte nicht angelegt werden.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ScrollView
        style={{ backgroundColor: tokens.canvas }}
        contentContainerStyle={styles.content}
      >
        {activeSession ? (
          <HairlineCard>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Training ${activeSession.title} fortsetzen. Gedrückt halten zum Beenden.`}
              delayLongPress={650}
              onPress={() => router.push('/workout/active')}
              onLongPress={() => {
                if (!userId || isSessionPendingStart(activeSession.id)) return;
                void promptFinishActiveWorkout({
                  userId,
                  session: activeSession,
                  requireSimpleConfirm: true,
                  onFinished: (sessionId, showSummary) => {
                    if (showSummary) {
                      router.replace(`/workout/summary/${sessionId}`);
                    }
                  },
                });
              }}
              style={({ pressed }) => [
                styles.activeCard,
                { opacity: pressed ? 0.85 : 1 },
              ]}
            >
              <StatusBanner
                variant="accent"
                icon={Dumbbell}
                label={
                  isSessionPendingStart(activeSession.id)
                    ? 'Training bereit'
                    : 'Aktive Session läuft'
                }
                description={
                  isSessionPendingStart(activeSession.id)
                    ? `${activeSession.title} · Tippen zum Starten`
                    : `${activeSession.title} · ${formatExerciseCount(activeSession.exercises.length)} · Halten zum Beenden`
                }
              />
              <ActionButton
                variant="primary"
                label={
                  isSessionPendingStart(activeSession.id)
                    ? 'Training öffnen & starten'
                    : 'Training fortsetzen'
                }
                onPress={() => router.push('/workout/active')}
              />
            </Pressable>
          </HairlineCard>
        ) : (
          <ActionButton
            variant="primary"
            label="Freies Training starten"
            loading={busy}
            onPress={() => void handleStartFree()}
          />
        )}

        {/* Templates section */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: tokens.inkBlack }]}>
              Vorlagen
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Neue Vorlage erstellen"
              onPress={() => createSheetRef.current?.present()}
              style={({ pressed }) => [
                styles.smallAddBtn,
                {
                  backgroundColor: tokens.card,
                  borderColor: tokens.hairlineStrong,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Plus size={16} strokeWidth={2} color={tokens.ink} />
              <Text style={[styles.smallAddText, { color: tokens.ink }]}>
                Neue Vorlage
              </Text>
            </Pressable>
          </View>

          {templates.length === 0 ? (
            <HairlineCard>
              <Text style={[styles.emptyText, { color: tokens.inkSecondary }]}>
                Noch keine Trainingsvorlagen angelegt. Erstelle deine erste
                Vorlage oder starte ein freies Training.
              </Text>
            </HairlineCard>
          ) : (
            <View style={styles.listGap}>
              {templates.map((tpl, idx) => {
                const hasMuscles =
                  tpl.primaryMuscles.length > 0 ||
                  tpl.secondaryMuscles.length > 0;
                return (
                  <Animated.View
                    key={tpl.id}
                    entering={FadeInDown.delay(Math.min(idx * 45, 220))
                      .springify()
                      .damping(15)
                      .stiffness(240)
                      .mass(0.75)}
                  >
                  <HairlineCard padding="compact">
                    <View style={styles.tplCard}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Vorlage ${tpl.name} bearbeiten`}
                        onPress={() => router.push(`/templates/${tpl.id}`)}
                        style={({ pressed }) => [
                          styles.tplMain,
                          { opacity: pressed ? 0.75 : 1 },
                        ]}
                      >
                        <Text style={[styles.rowTitle, { color: tokens.ink }]}>
                          {tpl.name}
                        </Text>
                        <Text style={[styles.monoMeta, { color: tokens.inkMuted }]}>
                          {formatExerciseCount(tpl.exerciseCount)}
                        </Text>
                      </Pressable>

                      {hasMuscles ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Muskelkarte für ${tpl.name}`}
                          onPress={() => router.push(`/templates/${tpl.id}`)}
                          style={styles.tplHeatmap}
                        >
                          <MuscleHeatmap
                            compact
                            size="sm"
                            showSideLabels={false}
                            primaryMuscles={tpl.primaryMuscles}
                            secondaryMuscles={tpl.secondaryMuscles}
                            width={84}
                            height={62}
                          />
                        </Pressable>
                      ) : null}

                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${tpl.name} starten`}
                        onPress={() => void handleStartTemplate(tpl.id)}
                        style={({ pressed }) => [
                          styles.playBtn,
                          {
                            backgroundColor: tokens.accent.accentFill,
                            borderColor: tokens.accent.accentBorder,
                            opacity: pressed ? 0.85 : 1,
                          },
                        ]}
                      >
                        <Play
                          size={16}
                          strokeWidth={2}
                          color={tokens.accent.onAccentText}
                        />
                      </Pressable>
                    </View>
                  </HairlineCard>
                  </Animated.View>
                );
              })}
            </View>
          )}
        </View>

        {/* Recent completed sessions — horizontal scrollable timeline */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: tokens.inkBlack }]}>
            Letzte Trainings
          </Text>
          {recentSessions.length === 0 ? (
            <Text style={[styles.emptyText, { color: tokens.inkMuted }]}>
              Noch keine abgeschlossenen Einheiten.
            </Text>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.timelineScroll}
              contentContainerStyle={styles.timelineContent}
            >
              {recentSessions.map((s, idx) => {
                const isFirst = idx === 0;
                const isLast = idx === recentSessions.length - 1;
                return (
                  <Pressable
                    key={s.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${s.title} vom ${s.logicalDate} öffnen`}
                    onPress={() => router.push(`/workout/summary/${s.id}`)}
                    style={({ pressed }) => [
                      styles.timelineItem,
                      { opacity: pressed ? 0.78 : 1 },
                    ]}
                  >
                    <View style={styles.timelineAxisRow}>
                      <View
                        style={[
                          styles.timelineLine,
                          {
                            backgroundColor: isFirst
                              ? 'transparent'
                              : tokens.hairlineStrong,
                          },
                        ]}
                      />
                      <View
                        style={[
                          styles.timelineDot,
                          {
                            backgroundColor: isFirst
                              ? tokens.accent.accentFill
                              : tokens.card,
                            borderColor: isFirst
                              ? tokens.accent.accentBorder
                              : tokens.hairlineStrong,
                          },
                        ]}
                      />
                      <View
                        style={[
                          styles.timelineLine,
                          {
                            backgroundColor: isLast
                              ? 'transparent'
                              : tokens.hairlineStrong,
                          },
                        ]}
                      />
                    </View>

                    <Text
                      style={[
                        styles.timelineDate,
                        {
                          color: isFirst
                            ? tokens.accent.accentText
                            : tokens.inkMuted,
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {formatTimelineDate(s.logicalDate)}
                    </Text>

                    <View
                      style={[
                        styles.timelineCard,
                        {
                          backgroundColor: tokens.card,
                          borderColor: isFirst
                            ? tokens.accent.accentBorder
                            : tokens.hairline,
                        },
                      ]}
                    >
                      <View style={styles.historyTitleRow}>
                        <Text
                          style={[styles.rowTitle, { color: tokens.ink }]}
                          numberOfLines={1}
                        >
                          {s.title}
                        </Text>
                        {s.autoFinished ? (
                          <View
                            style={[
                              styles.autoBadge,
                              {
                                backgroundColor:
                                  tokens.semantic.warning.subtleBg,
                                borderColor: tokens.semantic.warning.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.autoBadgeText,
                                { color: tokens.semantic.warning.fg },
                              ]}
                            >
                              Auto-Ende
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <Text
                        style={[styles.monoVol, { color: tokens.inkBlack }]}
                        numberOfLines={1}
                      >
                        {String(s.totalVolumeKg).replace('.', ',')} kg
                      </Text>
                      <View style={styles.historyMeta}>
                        <Clock
                          size={12}
                          strokeWidth={1.75}
                          color={tokens.inkMuted}
                        />
                        <Text
                          style={[styles.monoMeta, { color: tokens.inkMuted }]}
                        >
                          {formatRestDuration(s.durationSec)}
                        </Text>
                        <Text
                          style={[styles.monoMeta, { color: tokens.inkMuted }]}
                          numberOfLines={1}
                        >
                          · {formatExerciseCount(s.exerciseCount)}
                        </Text>
                      </View>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
        </View>
      </ScrollView>

      <BottomSheetShell ref={createSheetRef} title="Neue Vorlage">
        <View style={styles.sheetBody}>
          <Text style={[styles.caption, { color: tokens.inkSecondary }]}>
            Name der Trainingsvorlage (z. B. Oberkörper A, Pull, Beine)
          </Text>
          <BottomSheetTextInput
            value={newTplName}
            onChangeText={setNewTplName}
            placeholder="Vorlagen-Name"
            placeholderTextColor={tokens.inkMuted}
            returnKeyType="done"
            onSubmitEditing={() => void handleCreateTemplate()}
            style={[
              styles.sheetInput,
              {
                backgroundColor: tokens.canvas,
                borderColor: tokens.inputBorder,
                color: tokens.ink,
              },
            ]}
          />
          <ActionButton
            variant="primary"
            label="Vorlage anlegen"
            loading={busy}
            onPress={() => void handleCreateTemplate()}
          />
        </View>
      </BottomSheetShell>
    </>
  );
}

const styles = StyleSheet.create({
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
  activeCard: {
    gap: spacing.sm,
  },
  section: {
    gap: spacing.xs,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  sectionTitle: {
    ...typography.titleSm,
  },
  smallAddBtn: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  smallAddText: {
    ...typography.label,
  },
  listGap: {
    gap: spacing.xs,
  },
  tplCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  tplHeatmap: {
    flexShrink: 0,
  },
  tplMain: {
    flex: 1,
    gap: 4,
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
  },
  playBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: radii.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: {
    ...typography.label,
  },
  caption: {
    ...typography.caption,
  },
  monoMeta: {
    ...typography.monoCaption,
  },
  monoVol: {
    ...typography.monoData,
  },
  emptyText: {
    ...typography.bodySm,
  },
  timelineScroll: {
    marginHorizontal: -SCREEN_MARGIN,
  },
  timelineContent: {
    paddingHorizontal: SCREEN_MARGIN,
    paddingTop: spacing.xxs,
    paddingBottom: spacing.xs,
  },
  timelineItem: {
    width: 196,
    alignItems: 'stretch',
    paddingRight: spacing.xs,
  },
  timelineAxisRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 16,
    marginHorizontal: -spacing.xs / 2,
  },
  timelineLine: {
    flex: 1,
    height: 1.5,
  },
  timelineDot: {
    width: 10,
    height: 10,
    borderRadius: radii.full,
    borderWidth: 2,
    marginHorizontal: 2,
  },
  timelineDate: {
    ...typography.monoCaption,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: spacing.xs,
  },
  timelineCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
    padding: spacing.sm,
    gap: 6,
  },
  historyTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  autoBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radii.xs,
    borderWidth: StyleSheet.hairlineWidth,
  },
  autoBadgeText: {
    ...typography.badge,
  },
  historyMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sheetBody: {
    gap: spacing.sm,
  },
  sheetInput: {
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.sm,
    ...typography.body,
  },
});
