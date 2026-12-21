import { useRouter } from 'expo-router';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bell,
  CalendarDays,
  CheckCircle2,
  Flame,
  Scale,
  Target,
} from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  ActionButton,
  HairlineCard,
  SegmentedSwitch,
  StatusBanner,
  type SegmentedOption,
} from '@/components/ui';
import { computeAgeYears, getCurrentLogicalDate } from '@/domain/date/logicalDate';
import {
  computeBmrMifflinStJeor,
  computeEstimatedCalories,
  createInitialGoalState,
  getActivityFactorForLevel,
  recalculateMacrosForCalorieChange,
  type ActivityLevel,
  type GoalType,
  type MifflinVariant,
} from '@/domain/nutrition/calorieMacros';
import { useAuth } from '@/features/auth/AuthProvider';
import { saveProfileGoals } from '@/features/profile/profileRepo';
import { markOnboardingFinished } from '@/storage/mmkv';
import { triggerBackgroundSync } from '@/sync/syncEngine';
import {
  MIN_TOUCH_TARGET,
  radii,
  SCREEN_MARGIN,
  spacing,
} from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

const MIFFLIN_OPTIONS: readonly SegmentedOption<MifflinVariant>[] = [
  { value: 'male', label: 'Männlich' },
  { value: 'female', label: 'Weiblich' },
  { value: 'unspecified', label: 'Offen' },
];

const GOAL_OPTIONS: readonly SegmentedOption<GoalType>[] = [
  { value: 'lose', label: 'Abnehmen' },
  { value: 'maintain', label: 'Halten' },
  { value: 'gain', label: 'Zunehmen' },
];

const ACTIVITY_OPTIONS: readonly {
  value: ActivityLevel;
  label: string;
  hint: string;
}[] = [
  { value: 'sedentary', label: 'Sitzend', hint: '1,2' },
  { value: 'light', label: 'Leicht', hint: '1,375' },
  { value: 'moderate', label: 'Moderat', hint: '1,55' },
  { value: 'active', label: 'Aktiv', hint: '1,725' },
  { value: 'very_active', label: 'Sehr aktiv', hint: '1,9' },
];

function parsePositiveDecimal(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function parsePositiveInt(raw: string): number | null {
  const cleaned = raw.trim();
  if (!/^\d+$/.test(cleaned)) return null;
  const num = Number.parseInt(cleaned, 10);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

export default function OnboardingScreen() {
  const { tokens } = useTheme();
  const { userId } = useAuth();
  const router = useRouter();

  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: body metrics
  const [birthYearText, setBirthYearText] = useState('');
  const [heightText, setHeightText] = useState('');
  const [weightText, setWeightText] = useState('');
  const [mifflinVariant, setMifflinVariant] =
    useState<MifflinVariant>('unspecified');
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>('moderate');

  // Step 2: goal & editable calorie override
  const [goalType, setGoalType] = useState<GoalType>('maintain');
  const [customKcalText, setCustomKcalText] = useState('');

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedSummary, setSavedSummary] = useState<{
    kcal: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
  } | null>(null);

  const todayIso = useMemo(() => getCurrentLogicalDate(), []);
  const birthYearNum = parsePositiveInt(birthYearText);
  const birthDateIso =
    birthYearNum !== null && birthYearNum >= 1900 && birthYearNum <= 2026
      ? `${birthYearNum}-01-01`
      : null;
  const heightCm = parsePositiveDecimal(heightText);
  const weightKg = parsePositiveDecimal(weightText);
  const activityFactor = getActivityFactorForLevel(activityLevel) ?? 1.55;

  const estimatedGoal = useMemo(() => {
    const ageYears = birthDateIso
      ? computeAgeYears(birthDateIso, 'year', todayIso)
      : null;
    if (
      ageYears === null ||
      heightCm === null ||
      weightKg === null ||
      ageYears < 10 ||
      ageYears > 110
    ) {
      return null;
    }
    const bmr = computeBmrMifflinStJeor({
      weightKg,
      heightCm,
      ageYears,
      mifflinVariant,
    });
    if (bmr === null) return null;
    const goalOffsetKcal =
      goalType === 'lose' ? -400 : goalType === 'gain' ? 300 : 0;
    const estimate = computeEstimatedCalories({
      bmr,
      activityFactor,
      goalOffsetKcal,
    });
    if (!estimate || estimate.estimatedKcal <= 0) return null;
    return {
      estimatedKcal: estimate.estimatedKcal,
      goalOffsetKcal,
    };
  }, [
    activityFactor,
    birthDateIso,
    goalType,
    heightCm,
    mifflinVariant,
    todayIso,
    weightKg,
  ]);

  const manualKcal = parsePositiveInt(customKcalText);
  const effectiveKcal = manualKcal ?? estimatedGoal?.estimatedKcal ?? null;

  const effectiveMacros = useMemo(() => {
    if (!effectiveKcal) return null;
    const base = createInitialGoalState();
    const res = recalculateMacrosForCalorieChange({
      calorieTargetKcal: effectiveKcal,
      weightKg: weightKg ?? 75,
      current: {
        protein_g: base.protein_g ?? 0,
        carbs_g: base.carbs_g ?? 0,
        fat_g: base.fat_g ?? 0,
      },
      pins: {
        is_protein_fixed: false,
        is_carbs_fixed: false,
        is_fat_fixed: false,
      },
      isCalorieManualOverride: manualKcal !== null,
    });
    return res.macros;
  }, [effectiveKcal, manualKcal, weightKg]);

  const handleSkip = () => {
    if (userId) {
      markOnboardingFinished(userId);
    }
    router.replace('/(tabs)');
  };

  const handleSaveAndFinish = async () => {
    if (!userId) return;
    setErrorMsg(null);

    if (!effectiveKcal || effectiveKcal < 800 || effectiveKcal > 8000) {
      setErrorMsg(
        'Bitte gib ein gültiges Kalorienziel zwischen 800 und 8.000 kcal ein — oder tippe oben auf „Überspringen“.',
      );
      return;
    }

    const base = createInitialGoalState();
    const calc = recalculateMacrosForCalorieChange({
      calorieTargetKcal: effectiveKcal,
      weightKg: weightKg ?? 75,
      current: {
        protein_g: base.protein_g ?? 0,
        carbs_g: base.carbs_g ?? 0,
        fat_g: base.fat_g ?? 0,
      },
      pins: {
        is_protein_fixed: false,
        is_carbs_fixed: false,
        is_fat_fixed: false,
      },
      isCalorieManualOverride: manualKcal !== null,
    });

    setSaving(true);
    try {
      await saveProfileGoals(userId, {
        ...base,
        height_cm: heightCm,
        weight_kg: weightKg,
        birth_date: birthDateIso,
        birth_date_precision: birthDateIso ? 'year' : 'full',
        mifflin_variant: mifflinVariant,
        activity_level: activityLevel,
        activity_factor: activityFactor,
        goal_type: goalType,
        goal_offset_kcal: estimatedGoal?.goalOffsetKcal ?? 0,
        calorie_target_kcal: effectiveKcal,
        is_calorie_manual_override: manualKcal !== null,
        protein_g: calc.macros.protein_g,
        carbs_g: calc.macros.carbs_g,
        fat_g: calc.macros.fat_g,
        is_protein_fixed: false,
        is_carbs_fixed: false,
        is_fat_fixed: false,
      });
      markOnboardingFinished(userId);
      triggerBackgroundSync(userId);
      setSavedSummary({
        kcal: effectiveKcal,
        proteinG: calc.macros.protein_g,
        carbsG: calc.macros.carbs_g,
        fatG: calc.macros.fat_g,
      });
      setStep(3);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Ziele konnten nicht gespeichert werden.',
      );
    } finally {
      setSaving(false);
    }
  };

  const navigateAfterFinish = (target: '/(tabs)' | '/plan/editor' | '/reminders') => {
    if (userId) {
      markOnboardingFinished(userId);
    }
    router.replace(target);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: tokens.canvas }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.flex}
      >
        {/* Top bar: progress + always-visible Skip */}
        <View
          style={[
            styles.topBar,
            { borderBottomColor: tokens.hairline },
          ]}
        >
          <View style={styles.progressPills}>
            {([1, 2, 3] as const).map((idx) => (
              <View
                key={idx}
                style={[
                  styles.pill,
                  {
                    backgroundColor:
                      idx <= step
                        ? tokens.accent.accentFill
                        : tokens.hairlineStrong,
                  },
                ]}
              />
            ))}
            <Text style={[styles.stepCounter, { color: tokens.inkSecondary }]}>
              Schritt {step}/3
            </Text>
          </View>

          {step < 3 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Einrichtung überspringen"
              onPress={handleSkip}
              style={({ pressed }) => [
                styles.skipBtn,
                { opacity: pressed ? 0.65 : 1 },
              ]}
            >
              <Text style={[styles.skipText, { color: tokens.accent.accentText }]}>
                Überspringen
              </Text>
            </Pressable>
          ) : null}
        </View>

        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {errorMsg ? (
            <StatusBanner
              variant="error"
              icon={AlertCircle}
              label="Eingabe prüfen"
              description={errorMsg}
            />
          ) : null}

          {step === 1 ? (
            <>
              <View style={styles.headerBlock}>
                <Text style={[styles.title, { color: tokens.inkBlack }]}>
                  Willkommen bei Fitpingi
                </Text>
                <Text style={[styles.subtitle, { color: tokens.inkSecondary }]}>
                  Lass uns in 30 Sekunden dein Kalorien- und Makroziel
                  berechnen. Du kannst diesen Schritt jederzeit überspringen und
                  später unter Profil & Ziele ändern.
                </Text>
              </View>

              <HairlineCard>
                <View style={styles.cardBody}>
                  <View style={styles.rowTitle}>
                    <Scale
                      size={18}
                      strokeWidth={1.75}
                      color={tokens.accent.accentText}
                    />
                    <Text style={[styles.sectionTitle, { color: tokens.inkBlack }]}>
                      Körperdaten
                    </Text>
                  </View>

                  <View style={styles.fieldRow}>
                    <View style={styles.fieldHalf}>
                      <Text style={[styles.label, { color: tokens.ink }]}>
                        Geburtsjahr
                      </Text>
                      <TextInput
                        value={birthYearText}
                        onChangeText={setBirthYearText}
                        placeholder="z. B. 1998"
                        placeholderTextColor={tokens.inkMuted}
                        keyboardType="number-pad"
                        maxLength={4}
                        style={[
                          styles.monoInput,
                          {
                            color: tokens.ink,
                            backgroundColor: tokens.inset,
                            borderColor: tokens.inputBorder,
                          },
                        ]}
                      />
                    </View>

                    <View style={styles.fieldHalf}>
                      <Text style={[styles.label, { color: tokens.ink }]}>
                        Größe (cm)
                      </Text>
                      <TextInput
                        value={heightText}
                        onChangeText={setHeightText}
                        placeholder="z. B. 180"
                        placeholderTextColor={tokens.inkMuted}
                        keyboardType="decimal-pad"
                        style={[
                          styles.monoInput,
                          {
                            color: tokens.ink,
                            backgroundColor: tokens.inset,
                            borderColor: tokens.inputBorder,
                          },
                        ]}
                      />
                    </View>
                  </View>

                  <View style={styles.fieldGroup}>
                    <Text style={[styles.label, { color: tokens.ink }]}>
                      Aktuelles Gewicht (kg)
                    </Text>
                    <TextInput
                      value={weightText}
                      onChangeText={setWeightText}
                      placeholder="z. B. 78,5"
                      placeholderTextColor={tokens.inkMuted}
                      keyboardType="decimal-pad"
                      style={[
                        styles.monoInput,
                        {
                          color: tokens.ink,
                          backgroundColor: tokens.inset,
                          borderColor: tokens.inputBorder,
                        },
                      ]}
                    />
                  </View>

                  <View style={styles.fieldGroup}>
                    <Text style={[styles.label, { color: tokens.ink }]}>
                      Formel-Variante (Mifflin-St-Jeor)
                    </Text>
                    <SegmentedSwitch
                      options={MIFFLIN_OPTIONS}
                      value={mifflinVariant}
                      onChange={setMifflinVariant}
                      accessibilityLabel="Formel-Variante wählen"
                    />
                  </View>

                  <View style={styles.fieldGroup}>
                    <Text style={[styles.label, { color: tokens.ink }]}>
                      Aktivität im Alltag
                    </Text>
                    <View style={styles.chipRow}>
                      {ACTIVITY_OPTIONS.map((opt) => {
                        const active = activityLevel === opt.value;
                        return (
                          <Pressable
                            key={opt.value}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}
                            onPress={() => setActivityLevel(opt.value)}
                            style={({ pressed }) => [
                              styles.activityChip,
                              {
                                backgroundColor: active
                                  ? tokens.accent.accentSubtleBg
                                  : tokens.inset,
                                borderColor: active
                                  ? tokens.accent.accentBorder
                                  : tokens.hairlineStrong,
                                opacity: pressed ? 0.75 : 1,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.activityChipLabel,
                                {
                                  color: active
                                    ? tokens.accent.accentText
                                    : tokens.ink,
                                },
                              ]}
                            >
                              {opt.label}
                            </Text>
                            <Text
                              style={[
                                styles.activityChipHint,
                                {
                                  color: active
                                    ? tokens.accent.accentText
                                    : tokens.inkSecondary,
                                },
                              ]}
                            >
                              {opt.hint}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                </View>
              </HairlineCard>

              <ActionButton
                variant="primary"
                icon={ArrowRight}
                label="Weiter zum Kalorienziel"
                onPress={() => {
                  setErrorMsg(null);
                  setStep(2);
                }}
              />
            </>
          ) : step === 2 ? (
            <>
              <View style={styles.headerBlock}>
                <Text style={[styles.title, { color: tokens.inkBlack }]}>
                  Dein Kalorien- & Makroziel
                </Text>
                <Text style={[styles.subtitle, { color: tokens.inkSecondary }]}>
                  Wähle dein Ziel oder trage direkt deine gewünschte
                  Tageskalorienmenge ein.
                </Text>
              </View>

              <HairlineCard>
                <View style={styles.cardBody}>
                  <View style={styles.rowTitle}>
                    <Target
                      size={18}
                      strokeWidth={1.75}
                      color={tokens.accent.accentText}
                    />
                    <Text style={[styles.sectionTitle, { color: tokens.inkBlack }]}>
                      Ziel
                    </Text>
                  </View>

                  <SegmentedSwitch
                    options={GOAL_OPTIONS}
                    value={goalType}
                    onChange={(next) => {
                      setGoalType(next);
                      setCustomKcalText('');
                    }}
                    accessibilityLabel="Ziel wählen"
                  />

                  <View style={styles.fieldGroup}>
                    <Text style={[styles.label, { color: tokens.ink }]}>
                      Tagesziel (kcal)
                    </Text>
                    <TextInput
                      value={customKcalText}
                      onChangeText={setCustomKcalText}
                      placeholder={
                        estimatedGoal
                          ? `Empfohlen: ${estimatedGoal.estimatedKcal}`
                          : 'z. B. 2400'
                      }
                      placeholderTextColor={tokens.inkMuted}
                      keyboardType="number-pad"
                      style={[
                        styles.monoInput,
                        {
                          color: tokens.ink,
                          backgroundColor: tokens.inset,
                          borderColor: tokens.inputBorder,
                        },
                      ]}
                    />
                    {estimatedGoal ? (
                      <Text style={[styles.helperText, { color: tokens.inkSecondary }]}>
                        Berechnet nach Mifflin-St-Jeor ({estimatedGoal.estimatedKcal}{' '}
                        kcal). Leer lassen, um den Vorschlag zu übernehmen.
                      </Text>
                    ) : (
                      <Text style={[styles.helperText, { color: tokens.inkSecondary }]}>
                        Tipp: Ohne vollständige Körperdaten aus Schritt 1 kannst
                        du hier direkt dein Kalorienziel eintragen.
                      </Text>
                    )}
                  </View>

                  {effectiveKcal && effectiveMacros ? (
                    <View
                      style={[
                        styles.previewBox,
                        {
                          backgroundColor: tokens.accent.accentSubtleBg,
                          borderColor: tokens.accent.accentBorder,
                        },
                      ]}
                    >
                      <View style={styles.previewHeader}>
                        <Flame
                          size={16}
                          strokeWidth={1.75}
                          color={tokens.accent.accentText}
                        />
                        <Text
                          style={[
                            styles.previewHeadline,
                            { color: tokens.inkBlack },
                          ]}
                        >
                          {effectiveKcal} kcal / Tag
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.previewMacros,
                          { color: tokens.accent.accentText },
                        ]}
                      >
                        P {effectiveMacros.protein_g} g · K{' '}
                        {effectiveMacros.carbs_g} g · F{' '}
                        {effectiveMacros.fat_g} g
                      </Text>
                    </View>
                  ) : null}
                </View>
              </HairlineCard>

              <View style={styles.navBtnRow}>
                <View style={styles.flex}>
                  <ActionButton
                    variant="secondary"
                    icon={ArrowLeft}
                    label="Zurück"
                    onPress={() => {
                      setErrorMsg(null);
                      setStep(1);
                    }}
                  />
                </View>
                <View style={styles.flex}>
                  <ActionButton
                    variant="primary"
                    icon={CheckCircle2}
                    label={saving ? 'Speichert…' : 'Speichern'}
                    loading={saving}
                    disabled={saving}
                    onPress={() => void handleSaveAndFinish()}
                  />
                </View>
              </View>
            </>
          ) : (
            <>
              <View style={styles.headerBlock}>
                <Text style={[styles.title, { color: tokens.inkBlack }]}>
                  Alles startklar
                </Text>
                <Text style={[styles.subtitle, { color: tokens.inkSecondary }]}>
                  Deine Ziele sind lokal gespeichert und werden im Hintergrund
                  synchronisiert. Du kannst jetzt loslegen oder noch deinen
                  Trainingsplan einrichten.
                </Text>
              </View>

              {savedSummary ? (
                <StatusBanner
                  variant="success"
                  icon={CheckCircle2}
                  label={`${savedSummary.kcal} kcal / Tag gespeichert`}
                  description={`Protein ${savedSummary.proteinG} g · Kohlenhydrate ${savedSummary.carbsG} g · Fett ${savedSummary.fatG} g`}
                />
              ) : null}

              <HairlineCard>
                <View style={styles.cardBody}>
                  <Text style={[styles.sectionTitle, { color: tokens.inkBlack }]}>
                    Optional als Nächstes
                  </Text>
                  <ActionButton
                    variant="secondary"
                    icon={CalendarDays}
                    label="Trainingsplan einrichten"
                    onPress={() => navigateAfterFinish('/plan/editor')}
                  />
                  <ActionButton
                    variant="secondary"
                    icon={Bell}
                    label="Erinnerungen einstellen"
                    onPress={() => navigateAfterFinish('/reminders')}
                  />
                </View>
              </HairlineCard>

              <ActionButton
                variant="primary"
                icon={ArrowRight}
                label="Zur App"
                onPress={() => navigateAfterFinish('/(tabs)')}
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  topBar: {
    minHeight: MIN_TOUCH_TARGET + 8,
    paddingHorizontal: SCREEN_MARGIN,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  progressPills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pill: {
    width: 22,
    height: 4,
    borderRadius: radii.full,
  },
  stepCounter: {
    ...typography.monoCaption,
    marginLeft: 6,
  },
  skipBtn: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.xs,
    justifyContent: 'center',
  },
  skipText: {
    ...typography.label,
  },
  content: {
    padding: SCREEN_MARGIN,
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  headerBlock: {
    gap: spacing.xs,
  },
  title: {
    ...typography.displayHero,
  },
  subtitle: {
    ...typography.body,
  },
  cardBody: {
    gap: spacing.sm,
  },
  rowTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  sectionTitle: {
    ...typography.titleSm,
  },
  fieldRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  fieldHalf: {
    flex: 1,
    gap: 6,
  },
  fieldGroup: {
    gap: 6,
  },
  label: {
    ...typography.label,
  },
  monoInput: {
    ...typography.monoInput,
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  activityChip: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderWidth: 1,
    borderRadius: radii.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  activityChipLabel: {
    ...typography.label,
  },
  activityChipHint: {
    ...typography.monoCaption,
  },
  helperText: {
    ...typography.bodySm,
  },
  previewBox: {
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.sm,
    gap: 4,
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  previewHeadline: {
    ...typography.headingMd,
    fontVariant: ['tabular-nums'],
  },
  previewMacros: {
    ...typography.monoData,
    fontVariant: ['tabular-nums'],
  },
  navBtnRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
});
