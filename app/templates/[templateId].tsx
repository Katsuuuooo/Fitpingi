import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Minus,
  Plus,
  Trash2,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ActionButton,
  CouplerButton,
  ExerciseDetailSheet,
  ExerciseThumbnail,
  HairlineCard,
  MuscleHeatmap,
  RulerPicker,
  SegmentedSwitch,
  SetTypeBadge,
  type BottomSheetModalHandle as BottomSheetModal,
  type ExerciseDetailSheetData,
} from '@/components/ui';
import { LoadModeSelector } from '@/components/ui/LoadModeSelector';
import type { SetType, SideMode } from '@/db/schema';
import { MUSCLE_LABELS_DE } from '@/domain/muscles';
import { nextCouplingMode } from '@/domain/workouts/couplingState';
import { formatRestDuration } from '@/domain/workouts/prAndVolume';
import { useAuth } from '@/features/auth/AuthProvider';
import { registerExercisePickerCallback } from '@/features/workouts/exercisePickerBridge';
import { getExerciseDetails } from '@/features/workouts/exerciseRepo';
import {
  addExerciseToTemplate,
  addTemplateSet,
  deleteTemplate,
  getTemplateWithDetails,
  removeTemplateExercise,
  removeTemplateSetBlock,
  reorderTemplateExercises,
  updateTemplateExerciseConfig,
  updateTemplateMetadata,
  updateTemplateSetBlock,
  type TemplateExerciseDetail,
  type TemplateWithDetails,
} from '@/features/workouts/templateRepo';
import { startSessionFromTemplate } from '@/features/workouts/workoutRepo';
import { MIN_TOUCH_TARGET, radii, SCREEN_MARGIN, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

const SIDE_OPTIONS: { value: SideMode; label: string }[] = [
  { value: 'bilateral', label: 'Beidseitig' },
  { value: 'unilateral_split', label: 'Links & Rechts' },
];

const SET_TYPE_CYCLE: Record<SetType, SetType> = {
  working: 'warmup',
  warmup: 'dropset',
  dropset: 'failure',
  failure: 'working',
};

function groupSetsByNumber(ex: TemplateExerciseDetail) {
  const map = new Map<
    number,
    {
      setNumber: number;
      setType: SetType;
      targetWeightKg: number | null;
      targetReps: number | null;
    }
  >();
  for (const s of ex.sets) {
    if (!map.has(s.setNumber)) {
      map.set(s.setNumber, {
        setNumber: s.setNumber,
        setType: s.setType,
        targetWeightKg: s.targetWeightKg,
        targetReps: s.targetReps,
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => a.setNumber - b.setNumber);
}

export default function TemplateEditorScreen() {
  const { tokens } = useTheme();
  const { userId } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { templateId } = useLocalSearchParams<{ templateId: string }>();

  const detailSheetRef = useRef<BottomSheetModal>(null);
  const restSaveTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );
  const [detailExercise, setDetailExercise] =
    useState<ExerciseDetailSheetData | null>(null);
  const [tpl, setTpl] = useState<TemplateWithDetails | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [openExerciseId, setOpenExerciseId] = useState<string | null>(null);

  useEffect(() => {
    const timers = restSaveTimersRef.current;
    return () => {
      for (const t of timers.values()) {
        clearTimeout(t);
      }
      timers.clear();
    };
  }, []);

  const scheduleRestUpdate = useCallback(
    (
      exerciseId: string,
      field: 'restSeconds' | 'sideSwitchRestSeconds',
      value: number,
    ) => {
      if (!userId) return;
      setTpl((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          exercises: prev.exercises.map((e) =>
            e.id === exerciseId ? { ...e, [field]: value } : e,
          ),
        };
      });
      const key = `${exerciseId}:${field}`;
      const existing = restSaveTimersRef.current.get(key);
      if (existing) {
        clearTimeout(existing);
      }
      const timer = setTimeout(() => {
        restSaveTimersRef.current.delete(key);
        void updateTemplateExerciseConfig(userId, exerciseId, {
          [field]: value,
        });
      }, 200);
      restSaveTimersRef.current.set(key, timer);
    },
    [userId],
  );

  const reload = useCallback(async () => {
    if (!userId || !templateId) return;
    try {
      const data = await getTemplateWithDetails(userId, templateId);
      setTpl(data);
      if (data) {
        setTitleDraft(data.name);
      }
    } catch {
      // Ignore transient error.
    }
  }, [templateId, userId]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  const openExerciseDetail = async (ex: TemplateExerciseDetail) => {
    if (!userId) return;
    const targetId =
      ex.exerciseSource === 'catalog'
        ? ex.catalogExerciseId
        : ex.customExerciseId;
    try {
      const details = targetId
        ? await getExerciseDetails(userId, ex.exerciseSource, targetId)
        : null;
      if (details) {
        setDetailExercise({
          id: details.id,
          catalogExerciseId: details.source === 'catalog' ? details.id : null,
          nameDe: details.nameDe,
          nameEn: details.nameEn,
          equipment: details.equipment,
          defaultLoadMode: details.defaultLoadMode,
          primaryMuscles: details.primaryMuscles,
          secondaryMuscles: details.secondaryMuscles,
          gifUrl: details.gifUrl,
          instructions:
            details.instructionsDe.length > 0
              ? details.instructionsDe
              : details.instructionsEn,
        });
      } else {
        setDetailExercise({
          id: ex.catalogExerciseId ?? ex.customExerciseId ?? ex.id,
          catalogExerciseId:
            ex.exerciseSource === 'catalog' ? ex.catalogExerciseId : null,
          nameDe: ex.exerciseName,
          equipment: 'Allgemein',
          defaultLoadMode: ex.defaultLoadMode,
          primaryMuscles: ex.primaryMuscles,
          secondaryMuscles: ex.secondaryMuscles,
          gifUrl: ex.gifUrl,
          instructions: [],
        });
      }
      detailSheetRef.current?.present();
    } catch {
      // Ignore transient read error.
    }
  };

  const handleSaveTitle = async () => {
    if (!userId || !tpl) return;
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === tpl.name) return;
    await updateTemplateMetadata(userId, tpl.id, { name: trimmed });
    await reload();
  };

  const handleAddExercise = () => {
    if (!userId || !tpl) return;
    registerExercisePickerCallback(async (picked) => {
      await addExerciseToTemplate(userId, tpl.id, picked, 3);
      await reload();
    });
    router.push('/exercises/picker?mode=select');
  };

  const handleMove = async (index: number, delta: -1 | 1) => {
    if (!userId || !tpl) return;
    const target = index + delta;
    if (target < 0 || target >= tpl.exercises.length) return;
    const ids = tpl.exercises.map((e) => e.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(target, 0, moved);
    await reorderTemplateExercises(userId, tpl.id, ids);
    await reload();
  };

  const handleStartWorkout = async () => {
    if (!userId || !tpl || busy) return;
    setBusy(true);
    try {
      await startSessionFromTemplate(userId, tpl.id);
      router.replace('/workout/active');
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

  const handleDeleteTemplate = () => {
    if (!userId || !tpl) return;
    Alert.alert(
      'Vorlage löschen?',
      `„${tpl.name}“ wird dauerhaft entfernt.`,
      [
        { text: 'Abbrechen', style: 'cancel' },
        {
          text: 'Löschen',
          style: 'destructive',
          onPress: () => {
            void deleteTemplate(userId, tpl.id).then(() => router.back());
          },
        },
      ],
    );
  };

  if (!tpl) {
    return (
      <View style={[styles.centered, { backgroundColor: tokens.canvas }]}>
        <Text style={[styles.bodySm, { color: tokens.inkMuted }]}>
          Vorlage wird geladen...
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: tokens.canvas }]}>
      <ScrollView
        style={{ backgroundColor: tokens.canvas }}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, spacing.sm) + 72 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
      <HairlineCard>
        <View style={styles.headerBlock}>
          <Text style={[styles.caption, { color: tokens.inkMuted }]}>
            Vorlagen-Name
          </Text>
          <TextInput
            value={titleDraft}
            onChangeText={setTitleDraft}
            onBlur={() => void handleSaveTitle()}
            placeholder="Vorlagen-Name"
            placeholderTextColor={tokens.inkMuted}
            style={[
              styles.titleInput,
              {
                backgroundColor: tokens.canvas,
                borderColor: tokens.inputBorder,
                color: tokens.inkBlack,
              },
            ]}
          />
          <ActionButton
            variant="primary"
            label="Training aus Vorlage starten"
            loading={busy}
            onPress={() => void handleStartWorkout()}
          />
          {tpl.primaryMuscles.length > 0 || tpl.secondaryMuscles.length > 0 ? (
            <MuscleHeatmap
              primaryMuscles={tpl.primaryMuscles}
              secondaryMuscles={tpl.secondaryMuscles}
            />
          ) : null}
        </View>
      </HairlineCard>

      {tpl.exercises.map((ex, idx) => {
        const blocks = groupSetsByNumber(ex);
        const isExpanded = openExerciseId === ex.id;
        return (
          <HairlineCard key={ex.id} padding="compact">
            <View style={styles.exBlock}>
              <View style={styles.exHeader}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Details und Muskelkarte für ${ex.exerciseName} anzeigen`}
                  onPress={() => void openExerciseDetail(ex)}
                  style={({ pressed }) => [
                    styles.exHeaderTrigger,
                    { opacity: pressed ? 0.78 : 1 },
                  ]}
                >
                  <ExerciseThumbnail
                    catalogExerciseId={
                      ex.exerciseSource === 'catalog'
                        ? ex.catalogExerciseId
                        : null
                    }
                    fallbackGifUrl={ex.gifUrl}
                    size={44}
                  />
                  <View style={styles.exTitleCol}>
                    <Text style={[styles.exName, { color: tokens.inkBlack }]}>
                      {ex.exerciseName}
                    </Text>
                    <Text style={[styles.caption, { color: tokens.inkMuted }]}>
                      {ex.primaryMuscles
                        .map((m) => MUSCLE_LABELS_DE[m])
                        .join(' · ') || 'Allgemein'}
                    </Text>
                  </View>
                </Pressable>

                <View style={styles.exActions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={isExpanded ? 'Einklappen' : 'Ausklappen'}
                    onPress={() =>
                      setOpenExerciseId((prev) => (prev === ex.id ? null : ex.id))
                    }
                    style={styles.iconBtn}
                  >
                    {isExpanded ? (
                      <ChevronUp size={16} strokeWidth={1.75} color={tokens.ink} />
                    ) : (
                      <ChevronDown size={16} strokeWidth={1.75} color={tokens.ink} />
                    )}
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Nach oben"
                    disabled={idx === 0}
                    onPress={() => void handleMove(idx, -1)}
                    style={[styles.iconBtn, { opacity: idx === 0 ? 0.35 : 1 }]}
                  >
                    <ArrowUp size={16} strokeWidth={1.75} color={tokens.ink} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Nach unten"
                    disabled={idx === tpl.exercises.length - 1}
                    onPress={() => void handleMove(idx, 1)}
                    style={[
                      styles.iconBtn,
                      { opacity: idx === tpl.exercises.length - 1 ? 0.35 : 1 },
                    ]}
                  >
                    <ArrowDown size={16} strokeWidth={1.75} color={tokens.ink} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Übung entfernen"
                    onPress={() =>
                      void removeTemplateExercise(userId!, ex.id).then(reload)
                    }
                    style={styles.iconBtn}
                  >
                    <Trash2
                      size={16}
                      strokeWidth={1.75}
                      color={tokens.semantic.error.fg}
                    />
                  </Pressable>
                </View>
              </View>

              {isExpanded ? (
              <>

              {ex.defaultSideMode === 'unilateral_split' ? (
                <View style={styles.couplingHeaderRow}>
                  <Text style={[styles.caption, { color: tokens.inkMuted }]}>
                    Kopplung
                  </Text>
                  <CouplerButton
                    mode={ex.defaultCouplingMode}
                    onPress={() =>
                      void updateTemplateExerciseConfig(userId!, ex.id, {
                        defaultCouplingMode: nextCouplingMode(
                          ex.defaultCouplingMode,
                        ),
                      }).then(reload)
                    }
                  />
                </View>
              ) : null}

              <SegmentedSwitch
                options={SIDE_OPTIONS}
                value={ex.defaultSideMode}
                onChange={(mode) =>
                  void updateTemplateExerciseConfig(userId!, ex.id, {
                    defaultSideMode: mode,
                  }).then(reload)
                }
              />

              <LoadModeSelector
                label="Lastmodus"
                value={ex.defaultLoadMode}
                onChange={(mode) =>
                  void updateTemplateExerciseConfig(userId!, ex.id, {
                    defaultLoadMode: mode,
                  }).then(reload)
                }
              />

              {ex.defaultSideMode === 'unilateral_split' ? (
                <View style={styles.sliderSection}>
                  <RulerPicker
                    label="Seitenwechsel-Pause"
                    value={ex.sideSwitchRestSeconds}
                    min={0}
                    max={300}
                    step={5}
                    compact
                    majorTickEvery={6}
                    formatValue={(v) => formatRestDuration(v)}
                    formatTickLabel={(v) => formatRestDuration(v)}
                    onChange={(sec) =>
                      scheduleRestUpdate(ex.id, 'sideSwitchRestSeconds', sec)
                    }
                  />
                </View>
              ) : null}

              {/* Rest time ruler picker */}
              <View style={styles.sliderSection}>
                <RulerPicker
                  label="Satzpause"
                  value={ex.restSeconds ?? 120}
                  min={0}
                  max={300}
                  step={5}
                  compact
                  majorTickEvery={6}
                  formatValue={(v) => formatRestDuration(v)}
                  formatTickLabel={(v) => formatRestDuration(v)}
                  onChange={(sec) =>
                    scheduleRestUpdate(ex.id, 'restSeconds', sec)
                  }
                />
              </View>

              {/* Target sets */}
              <View
                style={[styles.setsList, { borderTopColor: tokens.hairline }]}
              >
                {blocks.map((b) => (
                  <View
                    key={b.setNumber}
                    style={[
                      styles.setRow,
                      { borderBottomColor: tokens.hairline },
                    ]}
                  >
                    <SetTypeBadge
                      setType={b.setType}
                      setNumber={b.setNumber}
                      onPress={() =>
                        void updateTemplateSetBlock(
                          userId!,
                          ex.id,
                          b.setNumber,
                          { setType: SET_TYPE_CYCLE[b.setType] },
                        ).then(reload)
                      }
                    />
                    <Text style={[styles.monoMeta, { color: tokens.inkMuted }]}>
                      {ex.defaultSideMode === 'unilateral_split' ? 'Links & Rechts' : 'Beidseitig'}
                    </Text>
                    <View style={styles.stepperRow}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() =>
                          void updateTemplateSetBlock(
                            userId!,
                            ex.id,
                            b.setNumber,
                            {
                              targetReps: Math.max(
                                1,
                                (b.targetReps ?? 8) - 1,
                              ),
                            },
                          ).then(reload)
                        }
                        style={[
                          styles.stepBtn,
                          {
                            backgroundColor: tokens.inset,
                            borderColor: tokens.hairlineStrong,
                          },
                        ]}
                      >
                        <Minus size={14} color={tokens.ink} />
                      </Pressable>
                      <Text style={[styles.monoVal, { color: tokens.ink }]}>
                        {b.targetReps ?? '—'} Wdh.
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() =>
                          void updateTemplateSetBlock(
                            userId!,
                            ex.id,
                            b.setNumber,
                            { targetReps: (b.targetReps ?? 8) + 1 },
                          ).then(reload)
                        }
                        style={[
                          styles.stepBtn,
                          {
                            backgroundColor: tokens.inset,
                            borderColor: tokens.hairlineStrong,
                          },
                        ]}
                      >
                        <Plus size={14} color={tokens.ink} />
                      </Pressable>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Satz ${b.setNumber} entfernen`}
                      onPress={() =>
                        void removeTemplateSetBlock(
                          userId!,
                          ex.id,
                          b.setNumber,
                        ).then(reload)
                      }
                      style={styles.iconBtn}
                    >
                      <Trash2
                        size={15}
                        strokeWidth={1.75}
                        color={tokens.inkMuted}
                      />
                    </Pressable>
                  </View>
                ))}
              </View>

              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  void addTemplateSet(userId!, ex.id, ex.defaultSideMode).then(
                    reload,
                  )
                }
                style={({ pressed }) => [
                  styles.addSetBtn,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <Plus size={15} strokeWidth={2} color={tokens.ink} />
                <Text style={[styles.addSetText, { color: tokens.ink }]}>
                  Satz hinzufügen
                </Text>
              </Pressable>
              </>
              ) : null}
            </View>
          </HairlineCard>
        );
      })}

      <Pressable
        accessibilityRole="button"
        onPress={handleDeleteTemplate}
        style={({ pressed }) => [
          styles.deleteBtn,
          {
            borderColor: tokens.semantic.error.border,
            backgroundColor: tokens.semantic.error.subtleBg,
            opacity: pressed ? 0.8 : 1,
          },
        ]}
      >
        <Trash2 size={16} strokeWidth={1.75} color={tokens.semantic.error.fg} />
        <Text
          style={[styles.deleteText, { color: tokens.semantic.error.fg }]}
        >
          Vorlage löschen
        </Text>
      </Pressable>

        <ExerciseDetailSheet
          ref={detailSheetRef}
          exercise={detailExercise}
        />
      </ScrollView>

      <View
        style={[
          styles.pinnedFooter,
          {
            backgroundColor: tokens.canvas,
            borderTopColor: tokens.hairline,
            paddingBottom: Math.max(insets.bottom, spacing.xs),
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Übung hinzufügen"
          onPress={handleAddExercise}
          style={({ pressed }) => [
            styles.pinnedAddBtn,
            {
              backgroundColor: tokens.card,
              borderColor: tokens.hairlineStrong,
              opacity: pressed ? 0.8 : 1,
            },
          ]}
        >
          <Plus size={16} strokeWidth={2} color={tokens.ink} />
          <Text style={[styles.pinnedAddText, { color: tokens.ink }]}>
            Übung hinzufügen
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  pinnedFooter: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SCREEN_MARGIN,
    paddingTop: spacing.xs,
    alignItems: 'center',
  },
  pinnedAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: spacing.md,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  pinnedAddText: {
    ...typography.label,
  },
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
  headerBlock: {
    gap: spacing.xs,
  },
  titleInput: {
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.sm,
    ...typography.titleSm,
  },
  exBlock: {
    gap: spacing.xs,
  },
  exHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  exHeaderTrigger: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  exTitleCol: {
    flex: 1,
    gap: 2,
  },
  exName: {
    ...typography.titleSm,
  },
  exActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  couplingHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  sliderSection: {
    paddingVertical: 2,
  },
  restRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: radii.xs,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monoVal: {
    ...typography.monoData,
    minWidth: 52,
    textAlign: 'center',
  },
  monoMeta: {
    ...typography.monoCaption,
  },
  setsList: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  setRow: {
    minHeight: MIN_TOUCH_TARGET + 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  addSetBtn: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  addSetText: {
    ...typography.label,
  },
  caption: {
    ...typography.caption,
  },
  bodySm: {
    ...typography.bodySm,
  },
  deleteBtn: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  deleteText: {
    ...typography.label,
  },
});
