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
import type { SplitEditableField, SplitSide } from '@/domain/workouts/couplingState';
import { formatRestDuration, type DetectedPr } from '@/domain/workouts/prAndVolume';
import {
  formatPriorCompact,
  type PriorSetMatch,
} from '@/domain/workouts/priorMatching';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

import { SetTypeBadge } from './Badges';

export interface SplitSideData {
  id: string;
  weightKg: number | null;
  reps: number | null;
  isCompleted: boolean;
  prior: PriorSetMatch | null;
  prs?: DetectedPr[];
}

export interface SplitSetRowProps {
  setNumber: number;
  setType: SetType;
  loadMode: LoadMode;
  resolvedRestSeconds: number;
  hideSetNumber?: boolean;
  left: SplitSideData;
  right: SplitSideData;
  onCycleSetType: () => void;
  onPressRestChip: () => void;
  onCopyPrior: (side: SplitSide, prior: PriorSetMatch) => void;
  onChangeField: (
    setId: string,
    field: SplitEditableField,
    value: number | null,
  ) => void;
  onToggleSide: (side: SplitSide, setId: string, nextCompleted: boolean) => void;
  onFocusField?: (ctx: {
    setId: string;
    side: SplitSide;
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
 * Column header row sharing the exact 6-column geometry of `SplitSetRow`
 * (`Satz` | `L/R` | `Vorher` | `kg` | `Wdh.` | `Fertig`).
 */
export function SplitSetTableHeader({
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
      <View style={styles.colSide}>
        <Text style={[styles.headerText, { color: tokens.inkMuted }]} numberOfLines={1}>
          L/R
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

interface SubRowProps {
  side: SplitSide;
  setNumber: number;
  setType: SetType;
  hideSetNumber?: boolean;
  data: SplitSideData;
  loadMode: LoadMode;
  otherSideAlreadyDone: boolean;
  onCycleSetType: () => void;
  onCopyPrior: (side: SplitSide, prior: PriorSetMatch) => void;
  onChangeField: (
    setId: string,
    field: SplitEditableField,
    value: number | null,
  ) => void;
  onToggleSide: (side: SplitSide, setId: string, nextCompleted: boolean) => void;
  onFocusField?: SplitSetRowProps['onFocusField'];
}

function SplitSideSubRow({
  side,
  setNumber,
  setType,
  hideSetNumber = false,
  data,
  loadMode,
  otherSideAlreadyDone,
  onCycleSetType,
  onCopyPrior,
  onChangeField,
  onToggleSide,
  onFocusField,
}: SubRowProps) {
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
    weightDraft !== null && weightDraft.base === data.weightKg
      ? weightDraft.text
      : formatInputNumber(data.weightKg);
  const repsText =
    repsDraft !== null && repsDraft.base === data.reps
      ? repsDraft.text
      : formatInputNumber(data.reps);

  const sideTag = side === 'left' ? 'L' : 'R';
  const priorCompact = data.prior ? formatPriorCompact(data.prior, loadMode) : '—';
  const checkPopScale = useSharedValue(1);
  const checkPopStyle = useAnimatedStyle(() => ({
    transform: [{ scale: checkPopScale.get() }],
  }));

  const handleToggle = () => {
    const next = !data.isCompleted;
    if (next) {
      checkPopScale.set(
        withSequence(
          withSpring(1.24, { damping: 9, stiffness: 420, mass: 0.6 }),
          withSpring(1, BOUNCY_SPRING),
        ),
      );
    } else {
      checkPopScale.set(
        withSequence(
          withSpring(0.86, { damping: 14, stiffness: 400 }),
          withSpring(1, BOUNCY_SPRING),
        ),
      );
    }
    if (next && otherSideAlreadyDone) {
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      ).catch(() => undefined);
    } else {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
        () => undefined,
      );
    }
    onToggleSide(side, data.id, next);
  };

  return (
    <View
      style={[
        styles.subRow,
        {
          backgroundColor: data.isCompleted
            ? tokens.accent.accentSubtleBg
            : tokens.card,
        },
      ]}
    >
      {/* Satz column */}
      <View style={styles.colSet}>
        {side === 'left' ? (
          <SetTypeBadge
            setType={setType}
            setNumber={setNumber}
            showNumber={!hideSetNumber}
            onPress={onCycleSetType}
          />
        ) : (
          <View
            style={[
              styles.setConnector,
              { backgroundColor: tokens.hairlineStrong },
            ]}
          />
        )}
      </View>

      {/* L/R column */}
      <View style={styles.colSide}>
        <View
          style={[
            styles.sidePill,
            {
              backgroundColor: data.isCompleted
                ? tokens.accent.accentFill
                : tokens.inset,
              borderColor: data.isCompleted
                ? tokens.accent.accentBorder
                : tokens.hairlineStrong,
            },
          ]}
        >
          <Text
            style={[
              styles.sideText,
              {
                color: data.isCompleted
                  ? tokens.accent.onAccentText
                  : tokens.ink,
              },
            ]}
            numberOfLines={1}
          >
            {sideTag}
          </Text>
        </View>
      </View>

      {/* Vorher column */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          data.prior
            ? `Vorwert ${sideTag} übernehmen: ${priorCompact}`
            : `Kein Vorwert für ${sideTag}`
        }
        disabled={!data.prior}
        onPress={() => {
          if (data.prior) {
            void Haptics.selectionAsync().catch(() => undefined);
            onCopyPrior(side, data.prior);
          }
        }}
        style={({ pressed }) => [
          styles.colPrior,
          styles.priorCell,
          { opacity: data.prior && pressed ? 0.75 : 1 },
        ]}
      >
        <Text
          style={[
            styles.priorText,
            {
              color: data.isCompleted ? tokens.ink : tokens.inkSecondary,
            },
          ]}
          numberOfLines={1}
          maxFontSizeMultiplier={1.2}
        >
          {priorCompact}
        </Text>
      </Pressable>

      {/* kg column */}
      <View style={styles.colWeight}>
        <TextInput
          value={weightText}
          keyboardType="decimal-pad"
          placeholder={getWeightColumnLabel(loadMode)}
          placeholderTextColor={tokens.inkMuted}
          maxFontSizeMultiplier={1.2}
          accessibilityLabel={`Satz ${setNumber} Gewicht ${sideTag} in kg`}
          onFocus={() => {
            setIsWeightFocused(true);
            setWeightDraft({
              text: formatInputNumber(data.weightKg),
              base: data.weightKg,
            });
            onFocusField?.({
              setId: data.id,
              side,
              field: 'weightKg',
              prior: data.prior,
            });
          }}
          onBlur={() => {
            setIsWeightFocused(false);
            setWeightDraft(null);
          }}
          onChangeText={(txt) => {
            if (txt.trim() === '') {
              setWeightDraft({ text: txt, base: null });
              onChangeField(data.id, 'weightKg', null);
              return;
            }
            const parsed = parseDecimalInput(txt, 'weightKg');
            setWeightDraft({
              text: txt,
              base: parsed !== null ? parsed : data.weightKg,
            });
            if (parsed !== null) {
              onChangeField(data.id, 'weightKg', parsed);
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

      {/* Wdh. column */}
      <View style={styles.colReps}>
        <TextInput
          value={repsText}
          keyboardType="number-pad"
          placeholder="Wdh."
          placeholderTextColor={tokens.inkMuted}
          maxFontSizeMultiplier={1.2}
          accessibilityLabel={`Satz ${setNumber} Wiederholungen ${sideTag}`}
          onFocus={() => {
            setIsRepsFocused(true);
            setRepsDraft({
              text: formatInputNumber(data.reps),
              base: data.reps,
            });
            onFocusField?.({
              setId: data.id,
              side,
              field: 'reps',
              prior: data.prior,
            });
          }}
          onBlur={() => {
            setIsRepsFocused(false);
            setRepsDraft(null);
          }}
          onChangeText={(txt) => {
            if (txt.trim() === '') {
              setRepsDraft({ text: txt, base: null });
              onChangeField(data.id, 'reps', null);
              return;
            }
            const parsed = parseDecimalInput(txt, 'reps');
            setRepsDraft({
              text: txt,
              base: parsed !== null ? parsed : data.reps,
            });
            if (parsed !== null) {
              onChangeField(data.id, 'reps', parsed);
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

      {/* Fertig column */}
      <Animated.View style={[styles.colDone, checkPopStyle]}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: data.isCompleted }}
          accessibilityLabel={`Satz ${setNumber} Seite ${sideTag} abhaken`}
          onPress={handleToggle}
          style={({ pressed }) => [
            styles.checkBtn,
            {
              backgroundColor: data.isCompleted
                ? tokens.accent.accentFill
                : tokens.card,
              borderColor: data.isCompleted
                ? tokens.accent.accentBorder
                : tokens.inputBorder,
              opacity: pressed ? 0.85 : 1,
            },
          ]}
        >
          <Check
            size={18}
            strokeWidth={2.25}
            color={data.isCompleted ? tokens.accent.onAccentText : tokens.inkMuted}
          />
        </Pressable>
      </Animated.View>
    </View>
  );
}

/**
 * Unilateral `Links | Rechts` split set block rendered as two strictly
 * column-aligned sub-rows (`L` and `R`) beneath `SplitSetTableHeader`.
 */
export function SplitSetRow({
  setNumber,
  setType,
  loadMode,
  resolvedRestSeconds,
  hideSetNumber = false,
  left,
  right,
  onCycleSetType,
  onPressRestChip,
  onCopyPrior,
  onChangeField,
  onToggleSide,
  onFocusField,
}: SplitSetRowProps) {
  const { tokens } = useTheme();
  const bothDone = left.isCompleted && right.isCompleted;

  return (
    <View
      style={[
        styles.wrapper,
        {
          borderTopColor: tokens.hairline,
        },
      ]}
    >
      <SplitSideSubRow
        side="left"
        setNumber={setNumber}
        setType={setType}
        hideSetNumber={hideSetNumber}
        data={left}
        loadMode={loadMode}
        otherSideAlreadyDone={right.isCompleted}
        onCycleSetType={onCycleSetType}
        onCopyPrior={onCopyPrior}
        onChangeField={onChangeField}
        onToggleSide={onToggleSide}
        onFocusField={onFocusField}
      />

      <SplitSideSubRow
        side="right"
        setNumber={setNumber}
        setType={setType}
        hideSetNumber={hideSetNumber}
        data={right}
        loadMode={loadMode}
        otherSideAlreadyDone={left.isCompleted}
        onCycleSetType={onCycleSetType}
        onCopyPrior={onCopyPrior}
        onChangeField={onChangeField}
        onToggleSide={onToggleSide}
        onFocusField={onFocusField}
      />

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
            color={bothDone ? tokens.ink : tokens.inkMuted}
          />
          <Text
            style={[
              styles.restText,
              { color: bothDone ? tokens.ink : tokens.inkMuted },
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
    gap: 4,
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
    gap: 4,
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: radii.xs,
  },
  colSet: {
    width: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colSide: {
    width: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colPrior: {
    flex: 1,
    minWidth: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colWeight: {
    width: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colReps: {
    width: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colDone: {
    width: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  setConnector: {
    width: 1.5,
    height: 18,
    borderRadius: 1,
  },
  sidePill: {
    width: 22,
    height: 22,
    borderRadius: radii.xs,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sideText: {
    ...typography.badge,
    textAlign: 'center',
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
    paddingHorizontal: 2,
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
    gap: spacing.xs,
    paddingLeft: 8,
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
