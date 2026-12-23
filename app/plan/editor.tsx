import { useFocusEffect, useRouter } from 'expo-router';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  CalendarPlus,
  CheckCircle2,
  Moon,
  Plus,
  Save,
  Trash2,
} from 'lucide-react-native';
import React, { useCallback, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  ActionButton,
  BottomSheetShell,
  HairlineCard,
  StatusBanner,
  type BottomSheetModalHandle as BottomSheetModal,
} from '@/components/ui';
import {
  getCurrentLogicalDate,
  isValidIsoDate,
} from '@/domain/date/logicalDate';
import {
  addIsoDays,
  formatWeekdayShortDe,
  isValidPlannedTimeLocal,
  resolveScheduleRange,
  type ResolvedScheduleDay,
} from '@/domain/planner/scheduler';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  createOneOffSwapOverride,
  getActivePlanContext,
  savePlanRevision,
  type ActivePlanData,
  type PlanSlotDraft,
} from '@/features/planner/planRepo';
import {
  listTemplates,
  type TemplateSummaryItem,
} from '@/features/workouts/templateRepo';
import {
  MIN_TOUCH_TARGET,
  radii,
  SCREEN_MARGIN,
  spacing,
} from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

interface EditorSlot extends PlanSlotDraft {
  key: string;
}

function formatShortDateDe(iso: string): string {
  if (iso.length !== 10) {
    return iso;
  }
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
}

export default function PlanEditorScreen() {
  const { tokens } = useTheme();
  const { userId } = useAuth();
  const router = useRouter();
  const templateSheetRef = useRef<BottomSheetModal>(null);
  const slotKeyCounter = useRef(1);

  const [logicalToday, setLogicalToday] = useState(() => getCurrentLogicalDate());
  const [hasExistingPlan, setHasExistingPlan] = useState(false);
  const [planName, setPlanName] = useState('Mein Trainingsplan');
  const [cycleStartDate, setCycleStartDate] = useState(() =>
    getCurrentLogicalDate(),
  );
  const [plannedTimeLocal, setPlannedTimeLocal] = useState('');
  const [slots, setSlots] = useState<EditorSlot[]>([]);
  const [templates, setTemplates] = useState<TemplateSummaryItem[]>([]);
  const [activePlanData, setActivePlanData] = useState<ActivePlanData | null>(
    null,
  );
  const [upcomingDays, setUpcomingDays] = useState<ResolvedScheduleDay[]>([]);
  const [swapSelection, setSwapSelection] = useState<string[]>([]);

  const [editorStep, setEditorStep] = useState<'templates' | 'cycle'>('cycle');
  const [saving, setSaving] = useState(false);
  const [swapping, setSwapping] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [initializedFromDb, setInitializedFromDb] = useState(false);

  const nextSlotKey = useCallback(() => {
    const key = `slot-${slotKeyCounter.current}`;
    slotKeyCounter.current += 1;
    return key;
  }, []);

  const loadEditorData = useCallback(
    async (hydrateDraft: boolean) => {
      const todayIso = getCurrentLogicalDate();
      setLogicalToday(todayIso);
      if (!userId) {
        return;
      }

      const [tplList, existing] = await Promise.all([
        listTemplates(userId),
        getActivePlanContext(userId, todayIso),
      ]);

      setTemplates(tplList);
      setActivePlanData(existing);
      setHasExistingPlan(existing !== null);

      if (existing) {
        setUpcomingDays(
          resolveScheduleRange(
            todayIso,
            addIsoDays(todayIso, 6),
            existing.context,
            todayIso,
          ),
        );
      } else {
        setUpcomingDays([]);
      }

      if (hydrateDraft) {
        if (existing) {
          setPlanName(existing.plan.name);
          const rev = existing.currentRevision;
          if (rev) {
            setCycleStartDate(rev.cycleStartDate);
            setPlannedTimeLocal(rev.plannedTimeLocal ?? '');
            setSlots(
              rev.slots.map((s) => ({
                key: nextSlotKey(),
                slotType: s.slotType,
                templateId: s.templateId,
              })),
            );
          }
        } else {
          setCycleStartDate(todayIso);
          setEditorStep('templates');
        }
        setInitializedFromDb(true);
      }
    },
    [nextSlotKey, userId],
  );

  useFocusEffect(
    useCallback(() => {
      void loadEditorData(!initializedFromDb).catch(() => {
        setErrorMessage('Trainingsplan konnte nicht geladen werden.');
      });
    }, [initializedFromDb, loadEditorData]),
  );

  const templateNameById = new Map<string, string>();
  for (const tpl of templates) {
    templateNameById.set(tpl.id, tpl.name);
  }
  if (activePlanData?.context.templateNames) {
    for (const [id, name] of Object.entries(activePlanData.context.templateNames)) {
      if (!templateNameById.has(id)) {
        templateNameById.set(id, name);
      }
    }
  }

  const trimmedTime = plannedTimeLocal.trim();
  const timeInvalid =
    trimmedTime.length > 0 && !isValidPlannedTimeLocal(trimmedTime);
  const startDateInvalid = !isValidIsoDate(cycleStartDate.trim());

  const handleShiftStartDate = (delta: number | 'today') => {
    setErrorMessage(null);
    if (delta === 'today') {
      setCycleStartDate(logicalToday);
      return;
    }
    const base = isValidIsoDate(cycleStartDate.trim())
      ? cycleStartDate.trim()
      : logicalToday;
    setCycleStartDate(addIsoDays(base, delta));
  };

  const handleAddTemplateSlot = (templateId: string) => {
    setSlots((prev) => [
      ...prev,
      { key: nextSlotKey(), slotType: 'workout', templateId },
    ]);
    templateSheetRef.current?.dismiss();
    setErrorMessage(null);
  };

  const handleAddRestSlot = () => {
    setSlots((prev) => [
      ...prev,
      { key: nextSlotKey(), slotType: 'rest', templateId: null },
    ]);
    setErrorMessage(null);
  };

  const handleMoveSlot = (index: number, direction: -1 | 1) => {
    setSlots((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) {
        return prev;
      }
      const next = [...prev];
      const temp = next[index];
      next[index] = next[target];
      next[target] = temp;
      return next;
    });
  };

  const handleRemoveSlot = (index: number) => {
    setSlots((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSave = async () => {
    if (!userId) {
      return;
    }
    setErrorMessage(null);
    setSuccessMessage(null);

    if (timeInvalid) {
      setErrorMessage('Ungültige Uhrzeit (Format: HH:MM, z. B. 18:00).');
      return;
    }
    if (startDateInvalid) {
      setErrorMessage('Ungültiges Startdatum (Format: JJJJ-MM-TT).');
      return;
    }
    if (templates.length === 0) {
      setErrorMessage('Ohne Vorlagen kann kein Trainingsplan erstellt werden.');
      return;
    }
    if (!slots.some((s) => s.slotType === 'workout')) {
      setErrorMessage('Füge mindestens eine Trainingsvorlage zum Zyklus hinzu.');
      return;
    }

    setSaving(true);
    try {
      await savePlanRevision(
        userId,
        {
          name: planName,
          cycleStartDate: cycleStartDate.trim(),
          plannedTimeLocal: trimmedTime.length > 0 ? trimmedTime : null,
          slots: slots.map((s) => ({
            slotType: s.slotType,
            templateId: s.templateId,
          })),
        },
        logicalToday,
      );
      await loadEditorData(false);
      setSuccessMessage(
        hasExistingPlan
          ? 'Neuer Plan ab heute aktiv. Vergangene Wochen bleiben unverändert.'
          : 'Trainingsplan gespeichert.',
      );
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Trainingsplan konnte nicht gespeichert werden.',
      );
    } finally {
      setSaving(false);
    }
  };

  const toggleSwapDate = (iso: string) => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setSwapSelection((prev) => {
      if (prev.includes(iso)) {
        return prev.filter((d) => d !== iso);
      }
      if (prev.length >= 2) {
        return [prev[1], iso];
      }
      return [...prev, iso];
    });
  };

  const handleOneOffSwap = async () => {
    if (!userId || swapSelection.length !== 2) {
      return;
    }
    setSwapping(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      await createOneOffSwapOverride(userId, swapSelection[0], swapSelection[1]);
      await loadEditorData(false);
      setSuccessMessage(
        `${formatShortDateDe(swapSelection[0])} und ${formatShortDateDe(swapSelection[1])} einmalig getauscht.`,
      );
      setSwapSelection([]);
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Tausch konnte nicht gespeichert werden.',
      );
    } finally {
      setSwapping(false);
    }
  };

  return (
    <>
      <ScrollView
        style={{ backgroundColor: tokens.canvas }}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {errorMessage ? (
          <StatusBanner
            variant="error"
            icon={AlertTriangle}
            label="Eingabe prüfen"
            description={errorMessage}
          />
        ) : null}

        {successMessage ? (
          <StatusBanner
            variant="info"
            icon={CheckCircle2}
            label="Gespeichert"
            description={successMessage}
          />
        ) : null}

        {!hasExistingPlan && templates.length === 0 && initializedFromDb ? (
          <HairlineCard>
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: tokens.inkBlack }]}>
                Zuerst Vorlagen erstellen
              </Text>
              <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                Ohne Vorlagen kann kein Trainingsplan erstellt werden. Lege
                zuerst mindestens eine Trainingsvorlage an.
              </Text>
              <ActionButton
                variant="primary"
                icon={CalendarPlus}
                label="Zu den Vorlagen"
                onPress={() => router.replace('/(tabs)/workout')}
              />
            </View>
          </HairlineCard>
        ) : editorStep === 'templates' && !hasExistingPlan ? (
          <HairlineCard>
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: tokens.inkBlack }]}>
                Deine Vorlagen ({templates.length})
              </Text>
              <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                Wähle die Vorlagen aus, die in deinem neuen Trainingsplan
                vorkommen sollen.
              </Text>
              <View style={styles.slotsList}>
                {templates.map((tpl) => {
                  const countInCycle = slots.filter(
                    (s) => s.slotType === 'workout' && s.templateId === tpl.id,
                  ).length;
                  return (
                    <Pressable
                      key={tpl.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Vorlage ${tpl.name} zum Zyklus hinzufügen`}
                      onPress={() =>
                        setSlots((prev) => [
                          ...prev,
                          {
                            key: nextSlotKey(),
                            slotType: 'workout',
                            templateId: tpl.id,
                          },
                        ])
                      }
                      style={({ pressed }) => [
                        styles.slotRow,
                        {
                          backgroundColor:
                            countInCycle > 0
                              ? tokens.accent.accentSubtleBg
                              : tokens.inset,
                          borderColor:
                            countInCycle > 0
                              ? tokens.accent.accentBorder
                              : tokens.hairlineStrong,
                          opacity: pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <View style={styles.slotLabelCol}>
                        <Text
                          style={[styles.slotTitle, { color: tokens.inkBlack }]}
                          numberOfLines={1}
                        >
                          {tpl.name}
                        </Text>
                        <Text
                          style={[
                            styles.slotMeta,
                            { color: tokens.inkSecondary },
                          ]}
                        >
                          {tpl.exerciseCount}{' '}
                          {tpl.exerciseCount === 1 ? 'Übung' : 'Übungen'}
                          {countInCycle > 0
                            ? ` · ${countInCycle}× im Zyklus`
                            : ''}
                        </Text>
                      </View>
                      <Plus
                        size={18}
                        strokeWidth={1.75}
                        color={tokens.accent.accentText}
                      />
                    </Pressable>
                  );
                })}
              </View>
              <ActionButton
                variant="primary"
                label={
                  slots.length > 0
                    ? `Weiter zum Zyklus (${slots.length})`
                    : 'Weiter zum Zyklus'
                }
                disabled={slots.length === 0}
                onPress={() => setEditorStep('cycle')}
              />
              <ActionButton
                variant="secondary"
                icon={CalendarPlus}
                label="Neue Vorlage erstellen"
                onPress={() => router.push('/(tabs)/workout')}
              />
            </View>
          </HairlineCard>
        ) : (
        <>
        {!hasExistingPlan ? (
          <ActionButton
            variant="secondary"
            label={`Alle Vorlagen anzeigen (${templates.length})`}
            onPress={() => setEditorStep('templates')}
          />
        ) : null}

        <HairlineCard>
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: tokens.inkBlack }]}>
              Grundeinstellungen
            </Text>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: tokens.ink }]}>Planname</Text>
              <TextInput
                value={planName}
                onChangeText={setPlanName}
                placeholder="z. B. Push / Pull / Legs"
                placeholderTextColor={tokens.inkMuted}
                style={[
                  styles.input,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                    color: tokens.inkBlack,
                  },
                ]}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: tokens.ink }]}>
                Startdatum des Zyklus (JJJJ-MM-TT)
              </Text>
              <TextInput
                value={cycleStartDate}
                onChangeText={setCycleStartDate}
                placeholder="2026-12-20"
                placeholderTextColor={tokens.inkMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={[
                  styles.monoInput,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: startDateInvalid
                      ? tokens.semantic.error.border
                      : tokens.hairlineStrong,
                    color: tokens.inkBlack,
                  },
                ]}
              />
              <View style={styles.quickDateRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => handleShiftStartDate(-1)}
                  style={({ pressed }) => [
                    styles.quickChip,
                    {
                      backgroundColor: tokens.card,
                      borderColor: tokens.hairlineStrong,
                      opacity: pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.quickChipText, { color: tokens.ink }]}>
                    -1 Tag
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => handleShiftStartDate('today')}
                  style={({ pressed }) => [
                    styles.quickChip,
                    {
                      backgroundColor: tokens.card,
                      borderColor: tokens.hairlineStrong,
                      opacity: pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.quickChipText, { color: tokens.ink }]}>
                    Heute
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => handleShiftStartDate(1)}
                  style={({ pressed }) => [
                    styles.quickChip,
                    {
                      backgroundColor: tokens.card,
                      borderColor: tokens.hairlineStrong,
                      opacity: pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.quickChipText, { color: tokens.ink }]}>
                    +1 Tag
                  </Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: tokens.ink }]}>
                Geplante Uhrzeit (optional, HH:MM)
              </Text>
              <TextInput
                value={plannedTimeLocal}
                onChangeText={setPlannedTimeLocal}
                placeholder="z. B. 18:00"
                placeholderTextColor={tokens.inkMuted}
                keyboardType="numbers-and-punctuation"
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={5}
                style={[
                  styles.monoInput,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: timeInvalid
                      ? tokens.semantic.error.border
                      : tokens.hairlineStrong,
                    color: tokens.inkBlack,
                  },
                ]}
              />
              {timeInvalid ? (
                <Text
                  style={[
                    styles.inlineError,
                    { color: tokens.semantic.error.fg },
                  ]}
                >
                  Bitte 24-Stunden-Format HH:MM eingeben.
                </Text>
              ) : null}
            </View>
          </View>
        </HairlineCard>

        <HairlineCard>
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: tokens.inkBlack }]}>
              Zyklus-Reihenfolge ({slots.length}{' '}
              {slots.length === 1 ? 'Tag' : 'Tage'})
            </Text>

            {slots.length === 0 ? (
              <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                Füge Trainingsvorlagen und Rest Days in der gewünschten Reihenfolge hinzu.
              </Text>
            ) : (
              <View style={styles.slotsList}>
                {slots.map((slot, index) => {
                  const isWorkout = slot.slotType === 'workout';
                  const slotLabel = isWorkout
                    ? (slot.templateId
                        ? templateNameById.get(slot.templateId) ?? 'Vorlage'
                        : 'Vorlage')
                    : 'Rest Day';
                  return (
                    <View
                      key={slot.key}
                      style={[
                        styles.slotRow,
                        {
                          backgroundColor: tokens.inset,
                          borderColor: tokens.hairlineStrong,
                        },
                      ]}
                    >
                      <Text
                        style={[styles.slotIndex, { color: tokens.ink }]}
                      >
                        {index + 1}
                      </Text>
                      <View style={styles.slotLabelCol}>
                        <Text
                          style={[styles.slotTitle, { color: tokens.inkBlack }]}
                          numberOfLines={1}
                        >
                          {slotLabel}
                        </Text>
                        <Text
                          style={[
                            styles.slotMeta,
                            { color: tokens.inkSecondary },
                          ]}
                        >
                          {isWorkout ? 'Trainingstag' : 'Pause'}
                        </Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Tag ${index + 1} nach oben`}
                        disabled={index === 0}
                        onPress={() => handleMoveSlot(index, -1)}
                        style={({ pressed }) => [
                          styles.iconButton,
                          {
                            borderColor: tokens.hairlineStrong,
                            backgroundColor: tokens.card,
                            opacity: index === 0 ? 0.35 : pressed ? 0.7 : 1,
                          },
                        ]}
                      >
                        <ArrowUp size={16} strokeWidth={1.75} color={tokens.ink} />
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Tag ${index + 1} nach unten`}
                        disabled={index === slots.length - 1}
                        onPress={() => handleMoveSlot(index, 1)}
                        style={({ pressed }) => [
                          styles.iconButton,
                          {
                            borderColor: tokens.hairlineStrong,
                            backgroundColor: tokens.card,
                            opacity:
                              index === slots.length - 1
                                ? 0.35
                                : pressed
                                  ? 0.7
                                  : 1,
                          },
                        ]}
                      >
                        <ArrowDown
                          size={16}
                          strokeWidth={1.75}
                          color={tokens.ink}
                        />
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Tag ${index + 1} entfernen`}
                        onPress={() => handleRemoveSlot(index)}
                        style={({ pressed }) => [
                          styles.iconButton,
                          {
                            borderColor: tokens.hairlineStrong,
                            backgroundColor: tokens.card,
                            opacity: pressed ? 0.7 : 1,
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
                  );
                })}
              </View>
            )}

            <View style={styles.addButtonsRow}>
              <ActionButton
                variant="secondary"
                icon={Plus}
                label="Vorlage hinzufügen"
                onPress={() => templateSheetRef.current?.present()}
                style={styles.flexOne}
              />
              <ActionButton
                variant="secondary"
                icon={Moon}
                label="Rest Day hinzufügen"
                onPress={handleAddRestSlot}
                style={styles.flexOne}
              />
            </View>

            <View style={styles.saveBlock}>
              <ActionButton
                variant="primary"
                icon={Save}
                loading={saving}
                label={
                  hasExistingPlan
                    ? 'Dauerhaft ab heute speichern'
                    : 'Plan speichern'
                }
                onPress={() => void handleSave()}
              />
              {hasExistingPlan ? (
                <Text style={[styles.hintText, { color: tokens.inkSecondary }]}>
                  Vergangene Wochen behalten ihren bisherigen Plan.
                </Text>
              ) : null}
            </View>
          </View>
        </HairlineCard>

        {hasExistingPlan && upcomingDays.length >= 2 ? (
          <HairlineCard>
            <View style={styles.section}>
              <View style={styles.sectionHeaderRow}>
                <ArrowLeftRight
                  size={18}
                  strokeWidth={1.75}
                  color={tokens.accent.accentText}
                />
                <Text style={[styles.sectionTitle, { color: tokens.inkBlack }]}>
                  Zwei Tage einmalig tauschen
                </Text>
              </View>
              <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                Wähle zwei Tage der nächsten Woche zum Tauschen aus.
              </Text>
              <View style={styles.swapGrid}>
                {upcomingDays.map((day) => {
                  const selected = swapSelection.includes(day.date);
                  const desc =
                    day.slotType === 'workout'
                      ? (day.templateName ?? 'Training')
                      : 'Rest Day';
                  return (
                    <Pressable
                      key={day.date}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => toggleSwapDate(day.date)}
                      style={({ pressed }) => [
                        styles.swapChip,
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
                          styles.swapChipDate,
                          {
                            color: selected
                              ? tokens.accent.accentText
                              : tokens.ink,
                          },
                        ]}
                      >
                        {formatWeekdayShortDe(day.date)}{' '}
                        {formatShortDateDe(day.date)}
                      </Text>
                      <Text
                        style={[styles.swapChipSub, { color: tokens.ink }]}
                        numberOfLines={1}
                      >
                        {desc}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <ActionButton
                variant="secondary"
                icon={ArrowLeftRight}
                loading={swapping}
                disabled={swapSelection.length !== 2}
                label={
                  swapSelection.length === 2
                    ? `${formatShortDateDe(swapSelection[0])} ↔ ${formatShortDateDe(swapSelection[1])} tauschen`
                    : 'Zwei Tage auswählen'
                }
                onPress={() => void handleOneOffSwap()}
              />
            </View>
          </HairlineCard>
        ) : null}
        </>
        )}
      </ScrollView>

      <BottomSheetShell ref={templateSheetRef} title="Vorlage wählen">
        <View style={styles.sheetList}>
          {templates.length === 0 ? (
            <View style={styles.emptyTemplatesBox}>
              <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                Du hast noch keine Trainingsvorlagen angelegt.
              </Text>
              <ActionButton
                variant="primary"
                icon={CalendarPlus}
                label="Zu den Vorlagen"
                onPress={() => {
                  templateSheetRef.current?.dismiss();
                  router.push('/(tabs)/workout');
                }}
              />
            </View>
          ) : (
            templates.map((tpl) => (
              <Pressable
                key={tpl.id}
                accessibilityRole="button"
                accessibilityLabel={`Vorlage ${tpl.name} hinzufügen`}
                onPress={() => handleAddTemplateSlot(tpl.id)}
                style={({ pressed }) => [
                  styles.sheetRow,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <View style={styles.flexOne}>
                  <Text
                    style={[styles.slotTitle, { color: tokens.inkBlack }]}
                    numberOfLines={1}
                  >
                    {tpl.name}
                  </Text>
                  <Text style={[styles.slotMeta, { color: tokens.inkSecondary }]}>
                    {tpl.exerciseCount}{' '}
                    {tpl.exerciseCount === 1 ? 'Übung' : 'Übungen'}
                  </Text>
                </View>
                <Plus
                  size={18}
                  strokeWidth={1.75}
                  color={tokens.accent.accentText}
                />
              </Pressable>
            ))
          )}
        </View>
      </BottomSheetShell>
    </>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: SCREEN_MARGIN,
    gap: spacing.md,
  },
  flexOne: {
    flex: 1,
  },
  section: {
    gap: spacing.md,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  sectionTitle: {
    ...typography.titleSm,
  },
  fieldGroup: {
    gap: spacing.xs,
  },
  label: {
    ...typography.label,
  },
  input: {
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    ...typography.body,
  },
  monoInput: {
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    ...typography.monoData,
  },
  inlineError: {
    ...typography.caption,
  },
  quickDateRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  quickChip: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickChipText: {
    ...typography.caption,
  },
  slotsList: {
    gap: spacing.xs,
  },
  slotRow: {
    minHeight: 52,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  slotIndex: {
    ...typography.monoData,
    width: 24,
    textAlign: 'center',
  },
  slotLabelCol: {
    flex: 1,
    gap: 1,
  },
  slotTitle: {
    ...typography.label,
  },
  slotMeta: {
    ...typography.caption,
  },
  iconButton: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addButtonsRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  saveBlock: {
    gap: spacing.xs,
  },
  hintText: {
    ...typography.caption,
  },
  bodySm: {
    ...typography.bodySm,
  },
  swapGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  swapChip: {
    width: '48%',
    minHeight: 52,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    justifyContent: 'center',
    gap: 2,
  },
  swapChipDate: {
    ...typography.monoCaption,
  },
  swapChipSub: {
    ...typography.caption,
  },
  sheetList: {
    gap: spacing.xs,
  },
  emptyTemplatesBox: {
    gap: spacing.sm,
  },
  sheetRow: {
    minHeight: 52,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
});
