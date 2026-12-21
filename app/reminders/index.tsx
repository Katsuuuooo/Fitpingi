import { BottomSheetTextInput, type BottomSheetModal } from '@gorhom/bottom-sheet';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  Check,
  CheckCircle2,
  Droplets,
  Plus,
  Trash2,
} from 'lucide-react-native';
import React, { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  ActionButton,
  BottomSheetShell,
  HairlineCard,
  SegmentedSwitch,
  StatusBanner,
  type SegmentedOption,
} from '@/components/ui';
import { getCurrentLogicalDate } from '@/domain/date/logicalDate';
import { formatWeekdayShortDe } from '@/domain/planner/scheduler';
import {
  computePreworkoutReminderSchedule,
  parseLocalTimeHHMM,
  type PlannedPreworkoutFire,
  type PreworkoutReminderConfig,
  type SupplementReminder,
} from '@/domain/reminders/reminders';
import { useAuth } from '@/features/auth/AuthProvider';
import { getActivePlanContext } from '@/features/planner/planRepo';
import {
  deleteSupplementReminder,
  getPreworkoutReminderConfig,
  getSupplementTakenToday,
  listSupplementReminders,
  savePreworkoutReminderConfig,
  saveSupplementReminder,
  toggleSupplementReminder,
  toggleSupplementTakenToday,
} from '@/features/reminders/reminderService';
import {
  MIN_TOUCH_TARGET,
  radii,
  SCREEN_MARGIN,
  spacing,
} from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

const PREWORKOUT_TOGGLE_OPTIONS: readonly SegmentedOption<'off' | 'on'>[] = [
  { value: 'off', label: 'Aus', accessibilityLabel: 'Preworkout-Erinnerung aus' },
  { value: 'on', label: 'Ein', accessibilityLabel: 'Preworkout-Erinnerung ein' },
];

const LEAD_TIME_PRESETS = [15, 30, 45, 60] as const;

function formatFireDateTimeDe(fire: PlannedPreworkoutFire): string {
  const d = new Date(fire.fireAtMs);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const dd = fire.logicalDate.slice(8, 10);
  const mo = fire.logicalDate.slice(5, 7);
  return `${formatWeekdayShortDe(fire.logicalDate)}, ${dd}.${mo}. um ${hh}:${mm} Uhr`;
}

export default function RemindersScreen() {
  const { tokens } = useTheme();
  const { userId } = useAuth();
  const router = useRouter();

  const addSheetRef = useRef<BottomSheetModal>(null);

  const [logicalToday, setLogicalToday] = useState(() => getCurrentLogicalDate());
  const [preworkoutConfig, setPreworkoutConfig] =
    useState<PreworkoutReminderConfig>(() => getPreworkoutReminderConfig());
  const [nextPreworkoutFire, setNextPreworkoutFire] =
    useState<PlannedPreworkoutFire | null>(null);
  const [hasPlanWithTime, setHasPlanWithTime] = useState<boolean>(false);
  const [supplements, setSupplements] = useState<SupplementReminder[]>(() =>
    listSupplementReminders(),
  );
  const [takenToday, setTakenToday] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{
    variant: 'success' | 'error' | 'info';
    label: string;
    description: string;
  } | null>(null);

  const [formName, setFormName] = useState('');
  const [formDosage, setFormDosage] = useState('');
  const [formTime, setFormTime] = useState('08:30');
  const [formError, setFormError] = useState<string | null>(null);

  const refreshState = useCallback(async () => {
    const todayIso = getCurrentLogicalDate();
    const nowMs = Date.now();
    const cfg = getPreworkoutReminderConfig();
    setLogicalToday(todayIso);
    setPreworkoutConfig(cfg);
    setSupplements(listSupplementReminders());
    setTakenToday(getSupplementTakenToday(todayIso));

    if (!userId) {
      setNextPreworkoutFire(null);
      setHasPlanWithTime(false);
      return;
    }

    const activePlan = await getActivePlanContext(userId, todayIso);
    const plannedTime = activePlan?.currentRevision?.plannedTimeLocal ?? null;
    setHasPlanWithTime(Boolean(plannedTime));

    const fires = computePreworkoutReminderSchedule({
      plannerContext: activePlan?.context ?? null,
      config: { enabled: true, leadMinutes: cfg.leadMinutes },
      nowMs,
      logicalToday: todayIso,
      horizonDays: 7,
    });
    setNextPreworkoutFire(fires[0] ?? null);
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      void refreshState();
    }, [refreshState]),
  );

  const handleTogglePreworkout = useCallback(
    async (mode: 'off' | 'on') => {
      if (!userId) return;
      const nextConfig: PreworkoutReminderConfig = {
        ...preworkoutConfig,
        enabled: mode === 'on',
      };
      setBusy(true);
      setBanner(null);
      try {
        setPreworkoutConfig(nextConfig);
        const planned = await savePreworkoutReminderConfig(userId, nextConfig);
        setNextPreworkoutFire(planned[0] ?? null);
        await refreshState();
      } catch (err: unknown) {
        setBanner({
          variant: 'error',
          label: 'Speichern fehlgeschlagen',
          description:
            err instanceof Error
              ? err.message
              : 'Preworkout-Einstellung konnte nicht aktualisiert werden.',
        });
      } finally {
        setBusy(false);
      }
    },
    [preworkoutConfig, refreshState, userId],
  );

  const handleSelectLeadMinutes = useCallback(
    async (leadMinutes: number) => {
      if (!userId) return;
      const nextConfig: PreworkoutReminderConfig = {
        ...preworkoutConfig,
        leadMinutes,
      };
      setBusy(true);
      setBanner(null);
      try {
        setPreworkoutConfig(nextConfig);
        await savePreworkoutReminderConfig(userId, nextConfig);
        await refreshState();
      } catch (err: unknown) {
        setBanner({
          variant: 'error',
          label: 'Vorlaufzeit nicht gespeichert',
          description:
            err instanceof Error
              ? err.message
              : 'Bitte versuche es erneut.',
        });
      } finally {
        setBusy(false);
      }
    },
    [preworkoutConfig, refreshState, userId],
  );

  const openAddSheet = useCallback(() => {
    setFormName('');
    setFormDosage('');
    setFormTime('08:30');
    setFormError(null);
    addSheetRef.current?.present();
  }, []);

  const handleSaveSupplement = useCallback(async () => {
    const cleanName = formName.trim();
    const cleanTime = formTime.trim();
    if (!cleanName) {
      setFormError('Bitte gib einen Namen für das Supplement ein.');
      return;
    }
    if (!parseLocalTimeHHMM(cleanTime)) {
      setFormError('Ungültige Uhrzeit. Nutze das Format HH:MM (z. B. 08:30).');
      return;
    }

    setBusy(true);
    setFormError(null);
    setBanner(null);
    try {
      await saveSupplementReminder({
        name: cleanName,
        dosage: formDosage.trim() || null,
        timeLocal: cleanTime,
        enabled: true,
      });
      addSheetRef.current?.dismiss();
      setSupplements(listSupplementReminders());
      setTakenToday(getSupplementTakenToday(logicalToday));
      setBanner({
        variant: 'success',
        label: 'Supplement angelegt',
        description: `${cleanName} erinnert dich täglich um ${cleanTime} Uhr.`,
      });
    } catch (err: unknown) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Supplement konnte nicht gespeichert werden.',
      );
    } finally {
      setBusy(false);
    }
  }, [formDosage, formName, formTime, logicalToday]);

  const handleToggleTaken = useCallback(
    (supplementId: string) => {
      const next = toggleSupplementTakenToday(supplementId, logicalToday);
      setTakenToday((prev) => ({ ...prev, [supplementId]: next }));
    },
    [logicalToday],
  );

  const handleToggleEnabled = useCallback(
    async (supplementId: string) => {
      setBusy(true);
      setBanner(null);
      try {
        await toggleSupplementReminder(supplementId);
        setSupplements(listSupplementReminders());
      } catch (err: unknown) {
        setBanner({
          variant: 'error',
          label: 'Fehler beim Umschalten',
          description:
            err instanceof Error ? err.message : 'Bitte versuche es erneut.',
        });
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  const handleDeleteSupplement = useCallback(
    async (supplementId: string, name: string) => {
      setBusy(true);
      setBanner(null);
      try {
        await deleteSupplementReminder(supplementId);
        setSupplements(listSupplementReminders());
        setTakenToday(getSupplementTakenToday(logicalToday));
        setBanner({
          variant: 'info',
          label: 'Erinnerung entfernt',
          description: `${name} wurde gelöscht.`,
        });
      } catch (err: unknown) {
        setBanner({
          variant: 'error',
          label: 'Löschen fehlgeschlagen',
          description:
            err instanceof Error ? err.message : 'Bitte versuche es erneut.',
        });
      } finally {
        setBusy(false);
      }
    },
    [logicalToday],
  );

  return (
    <>
      <ScrollView
        style={{ backgroundColor: tokens.canvas }}
        contentContainerStyle={styles.content}
      >
        {banner ? (
          <StatusBanner
            variant={banner.variant}
            icon={
              banner.variant === 'error'
                ? AlertTriangle
                : banner.variant === 'success'
                  ? CheckCircle2
                  : Bell
            }
            label={banner.label}
            description={banner.description}
          />
        ) : null}

        <HairlineCard>
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <BellRing
                size={18}
                strokeWidth={1.75}
                color={tokens.accent.accentText}
              />
              <Text style={[styles.sectionTitle, { color: tokens.inkBlack }]}>
                Preworkout-Erinnerung
              </Text>
            </View>
            <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
              Richtet sich automatisch nach deinem Trainingsplan und wird an Rest
              Days, bei Verschiebungen oder erledigten Trainings stummgeschaltet.
            </Text>

            <SegmentedSwitch
              options={PREWORKOUT_TOGGLE_OPTIONS}
              value={preworkoutConfig.enabled ? 'on' : 'off'}
              onChange={(val) => void handleTogglePreworkout(val)}
              accessibilityLabel="Preworkout-Erinnerung umschalten"
            />

            <View style={styles.chipsWrap}>
              <Text style={[styles.caption, { color: tokens.inkSecondary }]}>
                Vorlaufzeit vor Trainingsbeginn
              </Text>
              <View style={styles.chipsRow}>
                {LEAD_TIME_PRESETS.map((minutes) => {
                  const selected = preworkoutConfig.leadMinutes === minutes;
                  return (
                    <Pressable
                      key={minutes}
                      accessibilityRole="radio"
                      accessibilityLabel={`${minutes} Minuten vorher erinnern`}
                      accessibilityState={{ selected }}
                      disabled={busy}
                      onPress={() => void handleSelectLeadMinutes(minutes)}
                      style={({ pressed }) => [
                        styles.leadChip,
                        {
                          backgroundColor: selected
                            ? tokens.accent.accentSubtleBg
                            : tokens.inset,
                          borderColor: selected
                            ? tokens.accent.accentBorder
                            : tokens.hairlineStrong,
                          opacity: pressed || busy ? 0.8 : 1,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.leadChipText,
                          {
                            color: selected
                              ? tokens.accent.accentText
                              : tokens.ink,
                          },
                        ]}
                      >
                        {minutes} Min.
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View
              style={[
                styles.previewBox,
                {
                  backgroundColor: tokens.inset,
                  borderColor: tokens.hairline,
                },
              ]}
            >
              <Text style={[styles.caption, { color: tokens.inkSecondary }]}>
                Nächste geplante Erinnerung
              </Text>
              {!preworkoutConfig.enabled ? (
                <Text style={[styles.bodySm, { color: tokens.ink }]}>
                  Deaktiviert.
                </Text>
              ) : nextPreworkoutFire ? (
                <View style={styles.previewDetails}>
                  <Text style={[styles.monoData, { color: tokens.inkBlack }]}>
                    {formatFireDateTimeDe(nextPreworkoutFire)}
                  </Text>
                  <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                    {nextPreworkoutFire.workoutTitle} (Start{' '}
                    {nextPreworkoutFire.plannedTimeLocal} Uhr)
                  </Text>
                </View>
              ) : !hasPlanWithTime ? (
                <View style={styles.noTimeWrap}>
                  <Text style={[styles.bodySm, { color: tokens.ink }]}>
                    Im aktiven Trainingsplan ist noch keine Trainingszeit hinterlegt.
                  </Text>
                  <ActionButton
                    variant="secondary"
                    label="Im Trainingsplan Zeit festlegen"
                    onPress={() => router.push('/plan/editor')}
                  />
                </View>
              ) : (
                <Text style={[styles.bodySm, { color: tokens.ink }]}>
                  In den nächsten 7 Tagen steht kein offenes geplantes Training aus.
                </Text>
              )}
            </View>
          </View>
        </HairlineCard>

        <HairlineCard>
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Bell
                size={18}
                strokeWidth={1.75}
                color={tokens.accent.accentText}
              />
              <Text style={[styles.sectionTitle, { color: tokens.inkBlack }]}>
                Supplements
              </Text>
            </View>
            <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
              Tägliche lokale Erinnerungen. In der Benachrichtigung kannst du
              direkt auf „Genommen“ tippen, um die Einnahme für heute abzuhaken.
            </Text>

            {supplements.length === 0 ? (
              <View
                style={[
                  styles.emptyBox,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairline,
                  },
                ]}
              >
                <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                  Noch keine Supplement-Erinnerungen angelegt.
                </Text>
              </View>
            ) : (
              <View style={styles.suppList}>
                {supplements.map((item) => {
                  const isTaken = Boolean(takenToday[item.id]);
                  return (
                    <View
                      key={item.id}
                      style={[
                        styles.suppRow,
                        {
                          backgroundColor: tokens.inset,
                          borderColor: item.enabled
                            ? tokens.hairlineStrong
                            : tokens.hairline,
                        },
                      ]}
                    >
                      <View style={styles.suppInfo}>
                        <Text
                          style={[
                            styles.suppName,
                            {
                              color: item.enabled
                                ? tokens.inkBlack
                                : tokens.inkMuted,
                            },
                          ]}
                          numberOfLines={1}
                        >
                          {item.name}
                        </Text>
                        <Text
                          style={[
                            styles.monoCaption,
                            { color: tokens.inkSecondary },
                          ]}
                        >
                          Täglich {item.timeLocal} Uhr
                          {item.dosage ? ` · ${item.dosage}` : ''}
                        </Text>
                      </View>

                      <View style={styles.suppActions}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={
                            isTaken
                              ? `${item.name} heute nicht genommen`
                              : `${item.name} als genommen markieren`
                          }
                          accessibilityState={{ selected: isTaken }}
                          onPress={() => handleToggleTaken(item.id)}
                          style={({ pressed }) => [
                            styles.takenBtn,
                            {
                              backgroundColor: isTaken
                                ? tokens.semantic.success.subtleBg
                                : tokens.card,
                              borderColor: isTaken
                                ? tokens.semantic.success.border
                                : tokens.hairlineStrong,
                              opacity: pressed ? 0.8 : 1,
                            },
                          ]}
                        >
                          <Check
                            size={14}
                            strokeWidth={2}
                            color={
                              isTaken
                                ? tokens.semantic.success.fg
                                : tokens.ink
                            }
                          />
                          <Text
                            style={[
                              styles.takenBtnText,
                              {
                                color: isTaken
                                  ? tokens.semantic.success.fg
                                  : tokens.ink,
                              },
                            ]}
                          >
                            {isTaken ? 'Erledigt' : 'Genommen'}
                          </Text>
                        </Pressable>

                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={
                            item.enabled
                              ? `${item.name} pausieren`
                              : `${item.name} aktivieren`
                          }
                          disabled={busy}
                          onPress={() => void handleToggleEnabled(item.id)}
                          style={({ pressed }) => [
                            styles.iconBtn,
                            {
                              backgroundColor: tokens.card,
                              borderColor: tokens.hairlineStrong,
                              opacity: pressed || busy ? 0.75 : 1,
                            },
                          ]}
                        >
                          {item.enabled ? (
                            <Bell
                              size={16}
                              strokeWidth={1.75}
                              color={tokens.accent.accentText}
                            />
                          ) : (
                            <BellOff
                              size={16}
                              strokeWidth={1.75}
                              color={tokens.inkMuted}
                            />
                          )}
                        </Pressable>

                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`${item.name} löschen`}
                          disabled={busy}
                          onPress={() =>
                            void handleDeleteSupplement(item.id, item.name)
                          }
                          style={({ pressed }) => [
                            styles.iconBtn,
                            {
                              backgroundColor: tokens.card,
                              borderColor: tokens.semantic.error.border,
                              opacity: pressed || busy ? 0.75 : 1,
                            },
                          ]}
                        >
                          <Trash2
                            size={16}
                            strokeWidth={1.75}
                            color={tokens.semantic.error.fg}
                          />
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}

            <ActionButton
              variant="primary"
              icon={Plus}
              label="Supplement hinzufügen"
              disabled={busy}
              onPress={openAddSheet}
            />
          </View>
        </HairlineCard>

        <StatusBanner
          variant="info"
          icon={Droplets}
          label="Trink-Erinnerungen (verschoben)"
          description="Intelligente Trink-Erinnerungen werden aktiviert, sobald optionales Wasser-Tracking in Fitpingi ergänzt wird."
        />
      </ScrollView>

      <BottomSheetShell ref={addSheetRef} title="Supplement hinzufügen">
        <View style={styles.sheetForm}>
          {formError ? (
            <StatusBanner
              variant="error"
              icon={AlertTriangle}
              label="Eingabe prüfen"
              description={formError}
            />
          ) : null}

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: tokens.ink }]}>Name *</Text>
            <BottomSheetTextInput
              value={formName}
              onChangeText={setFormName}
              placeholder="z. B. Kreatin"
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

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: tokens.ink }]}>
              Dosierung (optional)
            </Text>
            <BottomSheetTextInput
              value={formDosage}
              onChangeText={setFormDosage}
              placeholder="z. B. 5 g"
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

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: tokens.ink }]}>
              Uhrzeit (HH:MM) *
            </Text>
            <BottomSheetTextInput
              value={formTime}
              onChangeText={setFormTime}
              placeholder="08:30"
              placeholderTextColor={tokens.inkMuted}
              keyboardType="numbers-and-punctuation"
              autoCapitalize="none"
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

          <ActionButton
            variant="primary"
            icon={Check}
            label={busy ? 'Speichere…' : 'Speichern'}
            loading={busy}
            disabled={busy}
            onPress={() => void handleSaveSupplement()}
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
  section: {
    gap: spacing.sm,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  sectionTitle: {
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
  chipsWrap: {
    gap: spacing.xs,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  leadChip: {
    minHeight: MIN_TOUCH_TARGET,
    minWidth: 72,
    flexGrow: 1,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  leadChipText: {
    ...typography.monoData,
  },
  previewBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
    padding: spacing.sm,
    gap: 4,
  },
  previewDetails: {
    gap: 2,
  },
  noTimeWrap: {
    gap: spacing.xs,
  },
  emptyBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
    padding: spacing.sm,
  },
  suppList: {
    gap: spacing.xs,
  },
  suppRow: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
    padding: spacing.sm,
    gap: spacing.xs,
  },
  suppInfo: {
    gap: 2,
  },
  suppName: {
    ...typography.titleSm,
  },
  suppActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  takenBtn: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  takenBtnText: {
    ...typography.label,
  },
  iconBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetForm: {
    gap: spacing.sm,
  },
  fieldGroup: {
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
});
