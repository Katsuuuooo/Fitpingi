import * as Haptics from 'expo-haptics';
import { Check, Clock } from 'lucide-react-native';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
} from 'react-native-reanimated';

import { BOUNCY_SPRING } from '@/theme/motion';

import type { LoadMode, SetType } from '@/db/schema';
import type { SplitEditableField } from '@/domain/workouts/couplingState';
import { formatRestDuration, type DetectedPr } from '@/domain/workouts/prAndVolume';
import {
  formatPriorCompact,
  type PriorSetMatch,
} from '@/domain/workouts/priorMatching';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

import { SetTypeBadge } from './Badges';

export interface BilateralSetRowProps {
  setId: string;
  setNumber: number;
  setType: SetType;
  loadMode: LoadMode;
  weightKg: number | null;
  reps: number | null;
  isCompleted: boolean;
  prior: PriorSetMatch | null;
  prs?: DetectedPr[];
  resolvedRestSeconds: number;
  hideSetNumber?: boolean;
  onCycleSetType: () => void;
  onPressRestChip: () => void;
  onCopyPrior: (prior: PriorSetMatch) => void;
  onChangeField: (field: SplitEditableField, value: number | null) => void;
  onToggleComplete: (nextCompleted: boolean) => void;
  onFocusField?: (ctx: {
    setId: string;
    side: 'both';
    field: SplitEditableField;
    prior: PriorSetMatch | null;
  }) => void;
}

function getWeightColumnLabel(loadMode: LoadMode): string {
  switch (loadMode) {
    case 'bodyweight':
      return 'BW';
    case 'weighted_bodyweight':
      return '+kg';
    case 'assisted_bodyweight':
      return '-kg';
    case 'external_weight':
      return 'kg';
  }
}

function formatInputNumber(val: number | null): string {
  if (val === null || !Number.isFinite(val)) {
    return '';
  }
  return String(Math.round(val * 100) / 100).replace('.', ',');
}

function parseDecimalInput(raw: string, field: SplitEditableField): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (cleaned === '') {
    return null;
  }
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) {
    return null;
  }
  return field === 'weightKg'
    ? Math.round(num * 100) / 100
    : Math.round(num);
}

/**
 * Column header row sharing the exact column geometry of `BilateralSetRow`
 * so every cell aligns vertically beneath its header label.
 */
export function BilateralSetTableHeader({
  loadMode,
  hideSetNumber = false,
}: {
  loadMode: LoadMode;
  hideSetNumber?: boolean;
}) {
  const { tokens } = useTheme();
  return (
    <View
      accessibilityRole="header"
      style={[
        styles.headerRow,
        { borderBottomColor: tokens.hairlineStrong },
      ]}
    >
      <View style={styles.colSet}>
        <Text style={[styles.headerText, { color: tokens.inkMuted }]} numberOfLines={1}>
          {hideSetNumber ? 'Typ' : 'Satz'}
        </Text>
      </View>
      <View style={styles.colPrior}>
        <Text style={[styles.headerText, { color: tokens.inkMuted }]} numberOfLines={1}>
          Vorher
        </Text>
      </View>
      <View style={styles.colWeight}>
        <Text style={[styles.headerText, { color: tokens.inkMuted }]} numberOfLines={1}>
          {getWeightColumnLabel(loadMode)}
        </Text>
      </View>
      <View style={styles.colReps}>
        <Text style={[styles.headerText, { color: tokens.inkMuted }]} numberOfLines={1}>
          Wdh.
        </Text>
      </View>
      <View style={styles.colDone}>
        <Text style={[styles.headerText, { color: tokens.inkMuted }]} numberOfLines={1}>
          Fertig
        </Text>
      </View>
    </View>
  );
}

export function BilateralSetRow({
  setId,
  setNumber,
  setType,
  loadMode,
  weightKg,
  reps,
  isCompleted,
  prior,
  resolvedRestSeconds,
  hideSetNumber = false,
  onCycleSetType,
  onPressRestChip,
  onCopyPrior,
  onChangeField,
  onToggleComplete,
  onFocusField,
}: BilateralSetRowProps) {
  const { tokens } = useTheme();
  const [isWeightFocused, setIsWeightFocused] = useState(false);
  const [isRepsFocused, setIsRepsFocused] = useState(false);
  const [weightDraft, setWeightDraft] = useState<{
    text: string;
    base: number | null;
  } | null>(null);
  const [repsDraft, setRepsDraft] = useState<{
    text: string;
    base: number | null;
  } | null>(null);
  const weightText =
    weightDraft !== null && weightDraft.base === weightKg
      ? weightDraft.text
      : formatInputNumber(weightKg);
  const repsText =
    repsDraft !== null && repsDraft.base === reps
      ? repsDraft.text
      : formatInputNumber(reps);

  const priorCompact = prior ? formatPriorCompact(prior, loadMode) : '—';
  const checkPopScale = useSharedValue(1);
  const checkPopStyle = useAnimatedStyle(() => ({
    transform: [{ scale: checkPopScale.get() }],
  }));

  const handleToggle = () => {
    const next = !isCompleted;
    if (next) {
      checkPopScale.set(
        withSequence(
          withSpring(1.24, { damping: 9, stiffness: 420, mass: 0.6 }),
          withSpring(1, BOUNCY_SPRING),
        ),
      );
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      ).catch(() => undefined);
    } else {
      checkPopScale.set(
        withSequence(
          withSpring(0.86, { damping: 14, stiffness: 400 }),
          withSpring(1, BOUNCY_SPRING),
        ),
      );
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
        () => undefined,
      );
    }
    onToggleComplete(next);
  };

  return (
    <View
      style={[
        styles.wrapper,
        {
          borderTopColor: tokens.hairline,
          backgroundColor: isCompleted
            ? tokens.accent.accentSubtleBg
            : tokens.card,
        },
      ]}
    >
      <View style={styles.row}>
        <View style={styles.colSet}>
          <SetTypeBadge
            setType={setType}
            setNumber={setNumber}
            showNumber={!hideSetNumber}
            onPress={onCycleSetType}
          />
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            prior ? `Vorwert übernehmen: ${priorCompact}` : 'Kein Vorwert'
          }
          disabled={!prior}
          onPress={() => {
            if (prior) {
              void Haptics.selectionAsync().catch(() => undefined);
              onCopyPrior(prior);
            }
          }}
          style={({ pressed }) => [
            styles.colPrior,
            styles.priorCell,
            { opacity: prior && pressed ? 0.75 : 1 },
          ]}
        >
          <Text
            style={[
              styles.priorText,
              {
                color: isCompleted ? tokens.ink : tokens.inkSecondary,
              },
            ]}
            numberOfLines={1}
          >
            {priorCompact}
          </Text>
        </Pressable>

        <View style={styles.colWeight}>
          <TextInput
            value={weightText}
            keyboardType="decimal-pad"
            placeholder={getWeightColumnLabel(loadMode)}
            placeholderTextColor={tokens.inkMuted}
            accessibilityLabel={`Satz ${setNumber} Gewicht in kg`}
            onFocus={() => {
              setIsWeightFocused(true);
              setWeightDraft({
                text: formatInputNumber(weightKg),
                base: weightKg,
              });
              onFocusField?.({ setId, side: 'both', field: 'weightKg', prior });
            }}
            onBlur={() => {
              setIsWeightFocused(false);
              setWeightDraft(null);
            }}
            onChangeText={(txt) => {
              if (txt.trim() === '') {
                setWeightDraft({ text: txt, base: null });
                onChangeField('weightKg', null);
                return;
              }
              const parsed = parseDecimalInput(txt, 'weightKg');
              setWeightDraft({
                text: txt,
                base: parsed !== null ? parsed : weightKg,
              });
              if (parsed !== null) {
                onChangeField('weightKg', parsed);
              }
            }}
            style={[
              styles.input,
              {
                backgroundColor: tokens.canvas,
                borderColor: isWeightFocused
                  ? tokens.accent.accentBorder
                  : tokens.inputBorder,
                color: tokens.ink,
              },
            ]}
          />
        </View>

        <View style={styles.colReps}>
          <TextInput
            value={repsText}
            keyboardType="number-pad"
            placeholder="Wdh."
            placeholderTextColor={tokens.inkMuted}
            accessibilityLabel={`Satz ${setNumber} Wiederholungen`}
            onFocus={() => {
              setIsRepsFocused(true);
              setRepsDraft({ text: formatInputNumber(reps), base: reps });
              onFocusField?.({ setId, side: 'both', field: 'reps', prior });
            }}
            onBlur={() => {
              setIsRepsFocused(false);
              setRepsDraft(null);
            }}
            onChangeText={(txt) => {
              if (txt.trim() === '') {
                setRepsDraft({ text: txt, base: null });
                onChangeField('reps', null);
                return;
              }
              const parsed = parseDecimalInput(txt, 'reps');
              setRepsDraft({
                text: txt,
                base: parsed !== null ? parsed : reps,
              });
              if (parsed !== null) {
                onChangeField('reps', parsed);
              }
            }}
            style={[
              styles.input,
              {
                backgroundColor: tokens.canvas,
                borderColor: isRepsFocused
                  ? tokens.accent.accentBorder
                  : tokens.inputBorder,
                color: tokens.ink,
              },
            ]}
          />
        </View>

        <Animated.View style={[styles.colDone, checkPopStyle]}>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: isCompleted }}
            accessibilityLabel={`Satz ${setNumber} abhaken`}
            onPress={handleToggle}
            style={({ pressed }) => [
              styles.checkBtn,
              {
                backgroundColor: isCompleted
                  ? tokens.accent.accentFill
                  : tokens.card,
                borderColor: isCompleted
                  ? tokens.accent.accentBorder
                  : tokens.inputBorder,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Check
              size={18}
              strokeWidth={2.25}
              color={isCompleted ? tokens.accent.onAccentText : tokens.inkMuted}
            />
          </Pressable>
        </Animated.View>
      </View>

      <View style={styles.metaRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Satzpause ${formatRestDuration(resolvedRestSeconds)} ändern`}
          onPress={onPressRestChip}
          style={({ pressed }) => [
            styles.restInline,
            { opacity: pressed ? 0.75 : 1 },
          ]}
        >
          <Clock
            size={12}
            strokeWidth={1.75}
            color={isCompleted ? tokens.ink : tokens.inkMuted}
          />
          <Text
            style={[
              styles.restText,
              { color: isCompleted ? tokens.ink : tokens.inkMuted },
            ]}
          >
            {formatRestDuration(resolvedRestSeconds)}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 4,
    paddingBottom: 6,
    paddingTop: 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerText: {
    ...typography.badge,
    textAlign: 'center',
  },
  wrapper: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 6,
    paddingHorizontal: 4,
    gap: 2,
    borderRadius: radii.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  colSet: {
    width: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colPrior: {
    flex: 1,
    minWidth: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colWeight: {
    width: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colReps: {
    width: 54,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colDone: {
    width: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  priorCell: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 2,
  },
  priorText: {
    ...typography.monoCaption,
    textAlign: 'center',
  },
  input: {
    width: '100%',
    height: MIN_TOUCH_TARGET,
    paddingHorizontal: 4,
    borderRadius: radii.xs,
    borderWidth: 1,
    textAlign: 'center',
    ...typography.monoInput,
  },
  checkBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: radii.xs,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
    paddingLeft: 4,
  },
  restInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 24,
  },
  restText: {
    ...typography.monoCaption,
  },
});
