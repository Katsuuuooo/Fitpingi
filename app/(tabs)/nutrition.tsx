import { useFocusEffect, useRouter } from 'expo-router';
import {
  AlertTriangle,
  Barcode,
  ChevronLeft,
  ChevronRight,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react-native';
import React, { useCallback, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  ActionButton,
  BottomSheetShell,
  BottomSheetTextInput,
  HairlineCard,
  RulerPicker,
  StatusBanner,
  type BottomSheetModalHandle as BottomSheetModal,
} from '@/components/ui';
import { seedFoodsForUser } from '@/db/seed/seedFoods';
import { getCurrentLogicalDate } from '@/domain/date/logicalDate';
import {
  formatAmountLabelDe,
  formatDecimalDe,
  formatLocalTimeHHMM,
  parseLocaleNumber,
  resolveLoggedAtForLogicalDate,
  summarizeNutritionDay,
} from '@/domain/nutrition/nutritionMath';
import {
  addIsoDays,
  formatWeekdayShortDe,
} from '@/domain/planner/scheduler';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  deleteNutritionEntry,
  listEntriesForLogicalDate,
  updateNutritionEntry,
  type NutritionEntryRecord,
} from '@/features/nutrition/nutritionRepo';
import { getProfile, type ProfileRecord } from '@/features/profile/profileRepo';
import {
  MIN_TOUCH_TARGET,
  radii,
  SCREEN_MARGIN,
  spacing,
} from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

function formatShortDateDe(iso: string): string {
  if (iso.length !== 10) return iso;
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
}

function isAiEstimate(entry: NutritionEntryRecord): boolean {
  return entry.source === 'ai' || entry.verificationStatus === 'unverified_estimate';
}

export default function NutritionScreen() {
  const { tokens } = useTheme();
  const { userId } = useAuth();
  const router = useRouter();
  const editSheetRef = useRef<BottomSheetModal>(null);

  const [todayIso, setTodayIso] = useState(() => getCurrentLogicalDate());
  const [selectedDate, setSelectedDate] = useState(() => getCurrentLogicalDate());
  const [profile, setProfile] = useState<ProfileRecord | null>(null);
  const [entries, setEntries] = useState<NutritionEntryRecord[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [editingEntry, setEditingEntry] = useState<NutritionEntryRecord | null>(null);
  const [editAmountText, setEditAmountText] = useState('');
  const [editDateText, setEditDateText] = useState('');
  const [editTimeText, setEditTimeText] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const loadDay = useCallback(
    async (dateIso: string) => {
      if (!userId) return;
      const [record, dayEntries] = await Promise.all([
        getProfile(userId),
        listEntriesForLogicalDate(userId, dateIso),
      ]);
      setProfile(record);
      setEntries(dayEntries);
    },
    [userId],
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const nowToday = getCurrentLogicalDate();
      setTodayIso(nowToday);
      setErrorMessage(null);
      if (userId) {
        void seedFoodsForUser(userId)
          .catch(() => {
            // Non-blocking fallback.
          })
          .then(() => Promise.all([getProfile(userId), listEntriesForLogicalDate(userId, selectedDate)]))
          .then(([record, dayEntries]) => {
            if (active) {
              setProfile(record);
              setEntries(dayEntries);
            }
          })
          .catch(() => {
            if (active) {
              setErrorMessage('Ernährungsdaten konnten nicht geladen werden.');
            }
          });
      }
      return () => {
        active = false;
      };
    }, [selectedDate, userId]),
  );

  const handleShiftDate = (delta: number) => {
    const next = addIsoDays(selectedDate, delta);
    setSelectedDate(next);
    void loadDay(next).catch(() => {
      setErrorMessage('Tag konnte nicht geladen werden.');
    });
  };

  const handleJumpToday = () => {
    const nowToday = getCurrentLogicalDate();
    setTodayIso(nowToday);
    setSelectedDate(nowToday);
    void loadDay(nowToday).catch(() => {
      setErrorMessage('Heute konnte nicht geladen werden.');
    });
  };

  const openEditSheet = (entry: NutritionEntryRecord) => {
    setEditingEntry(entry);
    setEditAmountText(formatDecimalDe(entry.amountValue, 1));
    setEditDateText(entry.logicalDate);
    setEditTimeText(formatLocalTimeHHMM(entry.loggedAt));
    setEditError(null);
    editSheetRef.current?.present();
  };

  const handleSaveEdit = async () => {
    if (!userId || !editingEntry) return;
    setEditError(null);
    const parsedAmount = parseLocaleNumber(editAmountText);
    if (parsedAmount === null || parsedAmount <= 0) {
      setEditError('Bitte gib eine Menge größer als 0 ein.');
      return;
    }

    let nextLoggedAt: number;
    try {
      nextLoggedAt = resolveLoggedAtForLogicalDate(
        editDateText.trim(),
        editTimeText.trim(),
      );
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : 'Ungültiges Datum oder Uhrzeit.');
      return;
    }

    const scale = parsedAmount / Math.max(0.0001, editingEntry.amountValue);
    setSavingEdit(true);
    try {
      await updateNutritionEntry(userId, editingEntry.id, {
        amountValue: parsedAmount,
        amountUnit: editingEntry.amountUnit,
        gramsEquivalent:
          editingEntry.gramsEquivalent !== null
            ? editingEntry.gramsEquivalent * scale
            : null,
        kcal: editingEntry.kcal * scale,
        proteinG: editingEntry.proteinG * scale,
        carbsG: editingEntry.carbsG * scale,
        fatG: editingEntry.fatG * scale,
        loggedAt: nextLoggedAt,
      });
      editSheetRef.current?.dismiss();
      await loadDay(selectedDate);
    } catch (err: unknown) {
      setEditError(
        err instanceof Error ? err.message : 'Eintrag konnte nicht gespeichert werden.',
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteEdit = async () => {
    if (!userId || !editingEntry) return;
    setSavingEdit(true);
    try {
      await deleteNutritionEntry(userId, editingEntry.id);
      editSheetRef.current?.dismiss();
      await loadDay(selectedDate);
    } catch (err: unknown) {
      setEditError(
        err instanceof Error ? err.message : 'Eintrag konnte nicht gelöscht werden.',
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const summary = summarizeNutritionDay(entries, {
    calorieTargetKcal: profile?.calorieTargetKcal ?? null,
    proteinG: profile?.proteinG ?? null,
    carbsG: profile?.carbsG ?? null,
    fatG: profile?.fatG ?? null,
  });

  const hasTargets = profile?.calorieTargetKcal !== null && profile?.calorieTargetKcal !== undefined;
  const sortedEntries = [...entries].sort((a, b) => a.loggedAt - b.loggedAt);

  return (
    <>
      <ScrollView
        style={{ backgroundColor: tokens.canvas }}
        contentContainerStyle={styles.content}
      >
        <View style={styles.header}>
          <Text style={[styles.title, { color: tokens.inkBlack }]}>Ernährung</Text>
          <View style={styles.dateNavRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Vorheriger Tag"
              onPress={() => handleShiftDate(-1)}
              style={({ pressed }) => [
                styles.iconBtn,
                {
                  backgroundColor: tokens.card,
                  borderColor: tokens.hairlineStrong,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
            >
              <ChevronLeft size={18} strokeWidth={1.75} color={tokens.ink} />
            </Pressable>

            <View style={styles.dateCenter}>
              <Text style={[styles.dateLabel, { color: tokens.inkBlack }]}>
                {formatWeekdayShortDe(selectedDate)}, {formatShortDateDe(selectedDate)}
              </Text>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Nächster Tag"
              onPress={() => handleShiftDate(1)}
              style={({ pressed }) => [
                styles.iconBtn,
                {
                  backgroundColor: tokens.card,
                  borderColor: tokens.hairlineStrong,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
            >
              <ChevronRight size={18} strokeWidth={1.75} color={tokens.ink} />
            </Pressable>
          </View>

          {selectedDate !== todayIso ? (
            <Pressable
              accessibilityRole="button"
              onPress={handleJumpToday}
              style={({ pressed }) => [
                styles.todayPill,
                {
                  backgroundColor: tokens.accent.accentSubtleBg,
                  borderColor: tokens.accent.accentBorder,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Text style={[styles.todayPillText, { color: tokens.accent.accentText }]}>
                Zurück zu heute
              </Text>
            </Pressable>
          ) : null}
        </View>

        {errorMessage ? (
          <StatusBanner
            variant="error"
            icon={AlertTriangle}
            label="Fehler"
            description={errorMessage}
          />
        ) : null}

        <HairlineCard style={styles.summaryCard}>
          <View style={styles.summaryWrap}>
            <View style={styles.kcalHeaderRow}>
              <View>
                <Text style={[styles.monoHero, { color: tokens.inkBlack }]}>
                  {hasTargets && summary.remainingKcal !== null
                    ? `${summary.remainingKcal}`
                    : `${summary.kcal}`}
                </Text>
                <Text style={[styles.monoCaption, { color: tokens.inkMuted }]}>
                  {hasTargets
                    ? summary.remainingKcal !== null && summary.remainingKcal < 0
                      ? 'kcal über Ziel'
                      : 'kcal verbleibend'
                    : 'kcal gegessen'}
                </Text>
              </View>
              {hasTargets ? (
                <View style={styles.kcalRight}>
                  <Text style={[styles.monoData, { color: tokens.ink }]}>
                    {summary.kcal} / {profile.calorieTargetKcal}
                  </Text>
                  <Text style={[styles.monoCaption, { color: tokens.inkMuted }]}>
                    kcal heute
                  </Text>
                </View>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push('/profile/goals')}
                  style={({ pressed }) => [
                    styles.goalLinkChip,
                    {
                      backgroundColor: tokens.inset,
                      borderColor: tokens.hairlineStrong,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.goalLinkText, { color: tokens.accent.accentText }]}>
                    Ziele festlegen
                  </Text>
                </Pressable>
              )}
            </View>

            {hasTargets ? (
              <View style={[styles.barTrack, { backgroundColor: tokens.inset }]}>
                <View
                  style={[
                    styles.barFill,
                    {
                      width: `${Math.round(summary.kcalProgress * 100)}%`,
                      backgroundColor: tokens.accent.accentFill,
                    },
                  ]}
                />
              </View>
            ) : null}

            <View style={styles.macrosGrid}>
              {(
                [
                  {
                    label: 'Protein',
                    actual: summary.proteinG,
                    target: profile?.proteinG ?? null,
                    progress: summary.proteinProgress,
                  },
                  {
                    label: 'Kohlenhydrate',
                    actual: summary.carbsG,
                    target: profile?.carbsG ?? null,
                    progress: summary.carbsProgress,
                  },
                  {
                    label: 'Fett',
                    actual: summary.fatG,
                    target: profile?.fatG ?? null,
                    progress: summary.fatProgress,
                  },
                ] as const
              ).map((macro) => (
                <View key={macro.label} style={styles.macroCol}>
                  <Text style={[styles.macroLabel, { color: tokens.inkSecondary }]}>
                    {macro.label}
                  </Text>
                  <Text style={[styles.monoData, { color: tokens.inkBlack }]}>
                    {formatDecimalDe(macro.actual, 1)}
                    {macro.target !== null ? ` / ${macro.target}` : ''} g
                  </Text>
                  <View style={[styles.macroTrack, { backgroundColor: tokens.inset }]}>
                    <View
                      style={[
                        styles.macroFill,
                        {
                          width: `${Math.round(macro.progress * 100)}%`,
                          backgroundColor: tokens.accent.accentFill,
                        },
                      ]}
                    />
                  </View>
                </View>
              ))}
            </View>
          </View>
        </HairlineCard>

        <View style={styles.quickActions}>
          <ActionButton
            variant="primary"
            icon={Plus}
            label="Essen hinzufügen"
            onPress={() =>
              router.push({
                pathname: '/nutrition/search',
                params: { date: selectedDate },
              })
            }
          />
          <View style={styles.quickActionsRow}>
            <ActionButton
              variant="secondary"
              icon={Barcode}
              label="Barcode"
              onPress={() =>
                router.push({
                  pathname: '/nutrition/scanner',
                  params: { date: selectedDate },
                })
              }
              style={styles.flexOne}
            />
            <ActionButton
              variant="secondary"
              icon={Sparkles}
              label="KI-Freitext"
              onPress={() =>
                router.push({
                  pathname: '/nutrition/ai-parse',
                  params: { date: selectedDate },
                })
              }
              style={styles.flexOne}
            />
          </View>
        </View>

        <View style={styles.logHeader}>
          <Text style={[styles.sectionTitle, { color: tokens.ink }]}>
            Tagesverlauf
          </Text>
          <Text style={[styles.monoCaption, { color: tokens.inkMuted }]}>
            {sortedEntries.length} {sortedEntries.length === 1 ? 'Eintrag' : 'Einträge'}
          </Text>
        </View>

        {sortedEntries.length === 0 ? (
          <View
            style={[
              styles.emptyListBox,
              { borderColor: tokens.hairline },
            ]}
          >
            <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
              Noch keine Einträge für diesen Tag.
            </Text>
          </View>
        ) : (
          <View style={styles.timelineList}>
            {sortedEntries.map((entry, index) => {
              const isFirst = index === 0;
              const isLast = index === sortedEntries.length - 1;
              const showAiBadge = isAiEstimate(entry);

              return (
                <Pressable
                  key={entry.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${entry.itemName}, ${Math.round(entry.kcal)} Kilokalorien bearbeiten`}
                  onPress={() => openEditSheet(entry)}
                  style={({ pressed }) => [
                    styles.timelineRow,
                    {
                      backgroundColor: pressed ? tokens.inset : 'transparent',
                    },
                  ]}
                >
                  <View style={styles.timelineGutter}>
                    <View
                      style={[
                        styles.timelineLineTop,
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
                          backgroundColor: tokens.accent.accentFill,
                          borderColor: tokens.canvas,
                        },
                      ]}
                    />
                    <View
                      style={[
                        styles.timelineLineBottom,
                        {
                          backgroundColor: isLast
                            ? 'transparent'
                            : tokens.hairlineStrong,
                        },
                      ]}
                    />
                  </View>

                  <View
                    style={[
                      styles.timelineBody,
                      !isLast && {
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: tokens.hairline,
                      },
                    ]}
                  >
                    <View style={styles.timelineMain}>
                      <View style={styles.timelineTimeRow}>
                        <Text style={[styles.timelineTime, { color: tokens.inkMuted }]}>
                          {formatLocalTimeHHMM(entry.loggedAt)} Uhr
                        </Text>
                        {showAiBadge ? (
                          <View
                            style={[
                              styles.sourceBadge,
                              {
                                backgroundColor: tokens.semantic.warning.subtleBg,
                                borderColor: tokens.semantic.warning.border,
                              },
                            ]}
                          >
                            <Sparkles
                              size={11}
                              strokeWidth={1.75}
                              color={tokens.semantic.warning.fg}
                            />
                            <Text
                              style={[
                                styles.badgeText,
                                { color: tokens.semantic.warning.fg },
                              ]}
                            >
                              KI-Schätzung
                            </Text>
                          </View>
                        ) : null}
                      </View>

                      <Text
                        style={[styles.entryTitle, { color: tokens.inkBlack }]}
                        numberOfLines={2}
                      >
                        {entry.itemName}
                      </Text>

                      <Text style={[styles.entryAmount, { color: tokens.inkSecondary }]}>
                        {formatAmountLabelDe(
                          entry.amountValue,
                          entry.amountUnit,
                          entry.amountUnit === 'serving' ? 'Portion' : null,
                        )}
                      </Text>

                      <Text style={[styles.macroDetailLine, { color: tokens.inkMuted }]}>
                        {formatDecimalDe(entry.proteinG, 0)} g Protein ·{' '}
                        {formatDecimalDe(entry.carbsG, 0)} g Kohlenhydrate ·{' '}
                        {formatDecimalDe(entry.fatG, 0)} g Fett
                      </Text>
                    </View>

                    <View style={styles.timelineRight}>
                      <Text style={[styles.kcalValue, { color: tokens.inkBlack }]}>
                        {Math.round(entry.kcal)} kcal
                      </Text>
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>

      <BottomSheetShell
        ref={editSheetRef}
        title={editingEntry?.itemName ?? 'Eintrag bearbeiten'}
      >
        <View style={styles.sheetBody}>
          {editError ? (
            <StatusBanner
              variant="error"
              icon={AlertTriangle}
              label="Eingabe prüfen"
              description={editError}
            />
          ) : null}

          <View style={styles.fieldGroup}>
            <Text style={[styles.fieldLabel, { color: tokens.ink }]}>
              Menge ({editingEntry?.amountUnit === 'serving' ? 'Portion' : editingEntry?.amountUnit ?? 'g'})
            </Text>
            <BottomSheetTextInput
              value={editAmountText}
              onChangeText={setEditAmountText}
              keyboardType="decimal-pad"
              placeholderTextColor={tokens.inkMuted}
              style={[
                styles.sheetInput,
                {
                  backgroundColor: tokens.inset,
                  borderColor: tokens.hairlineStrong,
                  color: tokens.inkBlack,
                },
              ]}
            />
            {editingEntry ? (
              <RulerPicker
                value={(() => {
                  const isServing = editingEntry.amountUnit === 'serving';
                  const parsed = parseLocaleNumber(editAmountText);
                  const fallback = isServing ? 1 : 100;
                  const val = parsed !== null && parsed > 0 ? parsed : fallback;
                  return isServing
                    ? Math.max(0.5, Math.min(10, val))
                    : Math.max(5, Math.min(1000, val));
                })()}
                min={editingEntry.amountUnit === 'serving' ? 0.5 : 5}
                max={editingEntry.amountUnit === 'serving' ? 10 : 1000}
                step={editingEntry.amountUnit === 'serving' ? 0.5 : 5}
                majorTickEvery={editingEntry.amountUnit === 'serving' ? 2 : 10}
                unit={
                  editingEntry.amountUnit === 'serving'
                    ? 'Portion'
                    : editingEntry.amountUnit
                }
                formatValue={(v) => {
                  const unitLabel =
                    editingEntry.amountUnit === 'serving'
                      ? 'Portion'
                      : editingEntry.amountUnit;
                  return `${formatDecimalDe(v, editingEntry.amountUnit === 'serving' ? 1 : 0)} ${unitLabel}`;
                }}
                compact
                onChange={(val) =>
                  setEditAmountText(
                    formatDecimalDe(
                      val,
                      editingEntry.amountUnit === 'serving' ? 1 : 0,
                    ),
                  )
                }
              />
            ) : null}
          </View>

          <View style={styles.quickActionsRow}>
            <View style={[styles.fieldGroup, styles.flexOne]}>
              <Text style={[styles.fieldLabel, { color: tokens.ink }]}>
                Datum
              </Text>
              <BottomSheetTextInput
                value={editDateText}
                onChangeText={setEditDateText}
                autoCapitalize="none"
                placeholderTextColor={tokens.inkMuted}
                style={[
                  styles.sheetInput,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                    color: tokens.inkBlack,
                  },
                ]}
              />
            </View>
            <View style={[styles.fieldGroup, { width: 112 }]}>
              <Text style={[styles.fieldLabel, { color: tokens.ink }]}>
                Uhrzeit
              </Text>
              <BottomSheetTextInput
                value={editTimeText}
                onChangeText={setEditTimeText}
                autoCapitalize="none"
                maxLength={5}
                placeholder="12:30"
                placeholderTextColor={tokens.inkMuted}
                style={[
                  styles.sheetInput,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                    color: tokens.inkBlack,
                  },
                ]}
              />
            </View>
          </View>

          <ActionButton
            variant="primary"
            label="Änderung speichern"
            loading={savingEdit}
            disabled={savingEdit}
            onPress={() => void handleSaveEdit()}
          />
          <ActionButton
            variant="danger"
            icon={Trash2}
            label="Eintrag löschen"
            disabled={savingEdit}
            onPress={() => void handleDeleteEdit()}
          />
        </View>
      </BottomSheetShell>
    </>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingBottom: spacing.xl,
    gap: spacing.md,
  },
  header: {
    paddingHorizontal: SCREEN_MARGIN,
    paddingTop: SCREEN_MARGIN,
    gap: spacing.xs,
  },
  title: {
    ...typography.headingLg,
  },
  dateNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  iconBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateCenter: {
    flex: 1,
    alignItems: 'center',
    gap: 1,
  },
  dateLabel: {
    ...typography.monoData,
  },
  summaryCard: {
    marginHorizontal: SCREEN_MARGIN,
  },
  todayPill: {
    alignSelf: 'center',
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.md,
    borderRadius: radii.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayPillText: {
    ...typography.label,
  },
  summaryWrap: {
    gap: spacing.sm,
  },
  kcalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  kcalRight: {
    alignItems: 'flex-end',
    gap: 2,
  },
  goalLinkChip: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    justifyContent: 'center',
  },
  goalLinkText: {
    ...typography.label,
  },
  barTrack: {
    height: 4,
    borderRadius: radii.full,
    overflow: 'hidden',
  },
  barFill: {
    height: 4,
    borderRadius: radii.full,
  },
  macrosGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  macroCol: {
    flex: 1,
    gap: 4,
  },
  macroLabel: {
    ...typography.caption,
  },
  macroTrack: {
    height: 4,
    borderRadius: radii.full,
    overflow: 'hidden',
  },
  macroFill: {
    height: 4,
    borderRadius: radii.full,
  },
  quickActions: {
    paddingHorizontal: SCREEN_MARGIN,
    gap: spacing.xs,
  },
  quickActionsRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  flexOne: {
    flex: 1,
  },
  logHeader: {
    paddingHorizontal: SCREEN_MARGIN,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    ...typography.titleSm,
  },
  emptyListBox: {
    marginHorizontal: SCREEN_MARGIN,
    paddingVertical: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  timelineList: {
    paddingTop: spacing.xxs,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingLeft: spacing.sm,
    paddingRight: SCREEN_MARGIN,
  },
  timelineGutter: {
    width: 18,
    alignItems: 'center',
    marginRight: spacing.xs,
  },
  timelineLineTop: {
    width: 2,
    height: 13,
  },
  timelineDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
  },
  timelineLineBottom: {
    width: 2,
    flex: 1,
    minHeight: 16,
  },
  timelineBody: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingTop: 10,
    paddingBottom: spacing.sm,
  },
  timelineMain: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  timelineTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  timelineTime: {
    ...typography.monoCaption,
  },
  entryTitle: {
    ...typography.label,
  },
  entryAmount: {
    ...typography.caption,
  },
  macroDetailLine: {
    ...typography.caption,
    marginTop: 2,
  },
  sourceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radii.xs,
    borderWidth: StyleSheet.hairlineWidth,
  },
  badgeText: {
    ...typography.badge,
  },
  timelineRight: {
    alignItems: 'flex-end',
    paddingTop: 18,
  },
  kcalValue: {
    ...typography.monoData,
  },
  monoHero: {
    ...typography.monoHero,
  },
  monoData: {
    ...typography.monoData,
  },
  monoCaption: {
    ...typography.monoCaption,
  },
  bodySm: {
    ...typography.bodySm,
  },
  sheetBody: {
    gap: spacing.sm,
  },
  fieldGroup: {
    gap: spacing.xxs,
  },
  fieldLabel: {
    ...typography.caption,
  },
  sheetInput: {
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    ...typography.monoInput,
  },
});
