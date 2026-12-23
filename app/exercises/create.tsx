import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  ActionButton,
  HairlineCard,
  MuscleChip,
  SegmentedSwitch,
  StatusBanner,
} from '@/components/ui';
import { LoadModeSelector } from '@/components/ui/LoadModeSelector';
import type { CouplingMode, LoadMode, SideMode } from '@/db/schema';
import {
  MUSCLE_GROUPS_15,
  MUSCLE_LABELS_DE,
  type MuscleGroup15,
} from '@/domain/muscles';
import { useAuth } from '@/features/auth/AuthProvider';
import { createCustomExercise } from '@/features/workouts/exerciseRepo';
import { MIN_TOUCH_TARGET, radii, SCREEN_MARGIN, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

const SIDE_OPTIONS: { value: SideMode; label: string }[] = [
  { value: 'bilateral', label: 'Beidseitig' },
  { value: 'unilateral_split', label: 'Links & Rechts' },
];

const COUPLING_OPTIONS: { value: CouplingMode; label: string }[] = [
  { value: 'both', label: 'Beides gekoppelt' },
  { value: 'weight_only', label: 'Nur Gewicht' },
  { value: 'reps_only', label: 'Nur Wiederholungen' },
  { value: 'none', label: 'Getrennt' },
];

export default function CreateExerciseScreen() {
  const { tokens } = useTheme();
  const { userId } = useAuth();
  const router = useRouter();

  const [name, setName] = useState('');
  const [aliases, setAliases] = useState('');
  const [equipment, setEquipment] = useState('');
  const [notes, setNotes] = useState('');
  const [primaryMuscles, setPrimaryMuscles] = useState<MuscleGroup15[]>([]);
  const [secondaryMuscles, setSecondaryMuscles] = useState<MuscleGroup15[]>([]);
  const [loadMode, setLoadMode] = useState<LoadMode>('external_weight');
  const [sideMode, setSideMode] = useState<SideMode>('bilateral');
  const [couplingMode, setCouplingMode] = useState<CouplingMode>('both');
  const [shareWithCommunity, setShareWithCommunity] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const togglePrimary = (m: MuscleGroup15) => {
    setPrimaryMuscles((prev) =>
      prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m],
    );
    setSecondaryMuscles((prev) => prev.filter((x) => x !== m));
  };

  const toggleSecondary = (m: MuscleGroup15) => {
    if (primaryMuscles.includes(m)) return;
    setSecondaryMuscles((prev) =>
      prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m],
    );
  };

  const handleSave = async () => {
    if (!userId || saving) return;
    setError(null);
    if (name.trim().length === 0) {
      setError('Bitte gib einen Übungsnamen ein.');
      return;
    }
    if (primaryMuscles.length === 0) {
      setError('Wähle mindestens eine primäre Muskelgruppe.');
      return;
    }
    setSaving(true);
    try {
      await createCustomExercise(userId, {
        name,
        aliases,
        equipment: equipment || null,
        primaryMuscles,
        secondaryMuscles,
        defaultLoadMode: loadMode,
        defaultSideMode: sideMode,
        defaultCouplingMode: couplingMode,
        notes: notes || null,
        shareWithCommunity,
      });
      router.back();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Speichern fehlgeschlagen.';
      setError(msg);
      Alert.alert('Fehler', msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: tokens.canvas }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {error ? <StatusBanner variant="error" label={error} /> : null}

        <HairlineCard>
          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: tokens.ink }]}>Name *</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="z. B. Chest-Supported T-Bar Row"
              placeholderTextColor={tokens.inkMuted}
              style={[
                styles.input,
                {
                  backgroundColor: tokens.canvas,
                  borderColor: tokens.inputBorder,
                  color: tokens.ink,
                },
              ]}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: tokens.ink }]}>
              Such-Aliase (optional)
            </Text>
            <TextInput
              value={aliases}
              onChangeText={setAliases}
              placeholder="z. B. Rudern Brustgestützt Maschine"
              placeholderTextColor={tokens.inkMuted}
              style={[
                styles.input,
                {
                  backgroundColor: tokens.canvas,
                  borderColor: tokens.inputBorder,
                  color: tokens.ink,
                },
              ]}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: tokens.ink }]}>
              Gerät (optional)
            </Text>
            <TextInput
              value={equipment}
              onChangeText={setEquipment}
              placeholder="z. B. Kurzhantel, Kabelzug, Maschine"
              placeholderTextColor={tokens.inkMuted}
              style={[
                styles.input,
                {
                  backgroundColor: tokens.canvas,
                  borderColor: tokens.inputBorder,
                  color: tokens.ink,
                },
              ]}
            />
          </View>
        </HairlineCard>

        <HairlineCard>
          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: tokens.ink }]}>
              Primäre Muskelgruppen *
            </Text>
            <View style={styles.chipWrap}>
              {MUSCLE_GROUPS_15.map((m) => (
                <MuscleChip
                  key={`p-${m}`}
                  label={MUSCLE_LABELS_DE[m]}
                  selected={primaryMuscles.includes(m)}
                  onPress={() => togglePrimary(m)}
                />
              ))}
            </View>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: tokens.ink }]}>
              Sekundäre Muskelgruppen
            </Text>
            <View style={styles.chipWrap}>
              {MUSCLE_GROUPS_15.filter((m) => !primaryMuscles.includes(m)).map(
                (m) => (
                  <MuscleChip
                    key={`s-${m}`}
                    label={MUSCLE_LABELS_DE[m]}
                    selected={secondaryMuscles.includes(m)}
                    onPress={() => toggleSecondary(m)}
                  />
                ),
              )}
            </View>
          </View>
        </HairlineCard>

        <HairlineCard>
          <View style={styles.fieldGroup}>
            <LoadModeSelector
              label="Standard-Lastmodus"
              value={loadMode}
              onChange={setLoadMode}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: tokens.ink }]}>
              Seitenmodus
            </Text>
            <SegmentedSwitch
              options={SIDE_OPTIONS}
              value={sideMode}
              onChange={setSideMode}
            />
          </View>

          {sideMode === 'unilateral_split' ? (
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: tokens.ink }]}>
                Standard-Kopplung (Links & Rechts)
              </Text>
              <SegmentedSwitch
                options={COUPLING_OPTIONS}
                value={couplingMode}
                onChange={setCouplingMode}
              />
            </View>
          ) : null}

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: tokens.ink }]}>
              Notizen (optional)
            </Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Sitzhöhe, Griffbreite, Technik-Cues..."
              placeholderTextColor={tokens.inkMuted}
              multiline
              style={[
                styles.input,
                styles.multiline,
                {
                  backgroundColor: tokens.canvas,
                  borderColor: tokens.inputBorder,
                  color: tokens.ink,
                },
              ]}
            />
          </View>
        </HairlineCard>

        <HairlineCard>
          <View style={styles.shareRow}>
            <View style={styles.shareTextCol}>
              <Text style={[styles.label, { color: tokens.ink }]}>
                Mit allen teilen
              </Text>
              <Text style={[styles.shareHint, { color: tokens.inkSecondary }]}>
                Andere Fitpingi-Nutzer können diese Übung ebenfalls finden und
                nutzen.
              </Text>
            </View>
            <Switch
              value={shareWithCommunity}
              onValueChange={setShareWithCommunity}
              accessibilityLabel="Übung mit allen Nutzern teilen"
              trackColor={{
                false: tokens.hairlineStrong,
                true: tokens.accent.accentFill,
              }}
            />
          </View>
        </HairlineCard>

        <ActionButton
          variant="primary"
          label="Eigene Übung speichern"
          loading={saving}
          onPress={() => void handleSave()}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: SCREEN_MARGIN,
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  fieldGroup: {
    gap: 6,
    marginBottom: spacing.sm,
  },
  label: {
    ...typography.label,
  },
  input: {
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.sm,
    ...typography.bodySm,
  },
  multiline: {
    minHeight: 80,
    paddingVertical: spacing.xs,
    textAlignVertical: 'top',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  shareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  shareTextCol: {
    flex: 1,
    gap: 2,
  },
  shareHint: {
    ...typography.caption,
  },
});
