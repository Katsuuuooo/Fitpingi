import * as Haptics from 'expo-haptics';
import { Check, Clock } from 'lucide-react-native';
import React, { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import type { CouplingMode, LoadMode, SetType } from '@/db/schema';
import type { SplitEditableField, SplitSide } from '@/domain/workouts/couplingState';
import { formatRestDuration, type DetectedPr } from '@/domain/workouts/prAndVolume';
import {
  computePositivePriorDelta,
  formatPriorCompact,
  type PriorSetMatch,
} from '@/domain/workouts/priorMatching';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

import { LoadModeBadge, PrBadge, SetTypeBadge } from './Badges';
import { CouplerButton } from './CouplerButton';

export interface SplitSideData {
  id: string;
  weightKg: number | null;
  reps: number | null;
  isCompleted: boolean;
  prior: PriorSetMatch | null;
  prs: DetectedPr[];
}

export interface SplitSetRowProps {
  setNumber: number;
  setType: SetType;
  loadMode: LoadMode;
  couplingMode: CouplingMode;
  resolvedRestSeconds: number;
  left: SplitSideData;
  right: SplitSideData;
  onCycleSetType: () => void;
  onCycleCoupling: () => void;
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

interface SubBlockProps {
  side: SplitSide;
  data: SplitSideData;
  loadMode: LoadMode;
  otherSideAlreadyDone: boolean;
  onCopyPrior: (side: SplitSide, prior: PriorSetMatch) => void;
  onChangeField: (
    setId: string,
    field: SplitEditableField,
    value: number | null,
  ) => void;
  onToggleSide: (side: SplitSide, setId: string, nextCompleted: boolean) => void;
  onFocusField?: SplitSetRowProps['onFocusField'];
}

function SplitSubBlock({
  side,
  data,
  loadMode,
  otherSideAlreadyDone,
  onCopyPrior,
  onChangeField,
  onToggleSide,
  onFocusField,
}: SubBlockProps) {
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
  const delta = data.prior
    ? computePositivePriorDelta(
        { weightKg: data.weightKg, reps: data.reps },
        data.prior,
        loadMode,
      )
    : null;

  const handleToggle = () => {
    const next = !data.isCompleted;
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

  const priorCell = (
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
        styles.priorPressable,
        {
          backgroundColor: tokens.inset,
          borderColor: tokens.hairlineStrong,
          opacity: data.prior && pressed ? 0.8 : 1,
        },
      ]}
    >
      <View style={styles.priorLine1}>
        <Text
          style={[styles.sideMicroTag, { color: tokens.inkSecondary }]}
          numberOfLines={1}
          maxFontSizeMultiplier={1.2}
        >
          [{sideTag}]
        </Text>
        {delta ? (
          <Text
            style={[styles.deltaText, { color: tokens.semantic.success.fg }]}
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
          >
            {delta}
          </Text>
        ) : null}
      </View>
      <Text
        style={[styles.priorValueText, { color: tokens.inkMuted }]}
        numberOfLines={1}
        maxFontSizeMultiplier={1.2}
      >
        {priorCompact}
      </Text>
    </Pressable>
  );

  const checkBtn = (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: data.isCompleted }}
      accessibilityLabel={`Seite ${sideTag} abhaken`}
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
        size={16}
        strokeWidth={2.25}
        color={data.isCompleted ? tokens.accent.onAccentText : tokens.inkMuted}
      />
      <Text
        style={[
          styles.checkSideText,
          {
            color: data.isCompleted
              ? tokens.accent.onAccentText
              : tokens.inkSecondary,
          },
        ]}
        maxFontSizeMultiplier={1.2}
      >
        {sideTag}
      </Text>
    </Pressable>
  );

  return (
    <View
      style={[
        styles.subBlock,
        {
          backgroundColor: data.isCompleted
            ? tokens.accent.accentSubtleBg
            : tokens.canvas,
          borderColor: data.isCompleted
            ? tokens.accent.accentBorder
            : tokens.hairlineStrong,
        },
      ]}
    >
      {/* Row 1: Prior 1-tap cell + check button */}
      <View style={styles.subRow}>
        {side === 'left' ? (
          <>
            {priorCell}
            {checkBtn}
          </>
        ) : (
          <>
            {checkBtn}
            {priorCell}
          </>
        )}
      </View>

      {/* Row 2: ALWAYS left-to-right `kg | Wdh` even on `R` (DESIGN.md §6.1) */}
      <View style={styles.subRow}>
        <TextInput
          value={weightText}
          keyboardType="decimal-pad"
          placeholder={loadMode === 'bodyweight' ? 'BW' : 'kg'}
          placeholderTextColor={tokens.inkMuted}
          maxFontSizeMultiplier={1.2}
          accessibilityLabel={`Gewicht ${sideTag} in kg`}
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
              backgroundColor: tokens.card,
              borderColor: isWeightFocused
                ? tokens.accent.accentBorder
                : tokens.inputBorder,
              color: tokens.ink,
            },
          ]}
        />
        <TextInput
          value={repsText}
          keyboardType="number-pad"
          placeholder="Wdh"
          placeholderTextColor={tokens.inkMuted}
          maxFontSizeMultiplier={1.2}
          accessibilityLabel={`Wiederholungen ${sideTag}`}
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
              backgroundColor: tokens.card,
              borderColor: isRepsFocused
                ? tokens.accent.accentBorder
                : tokens.inputBorder,
              color: tokens.ink,
            },
          ]}
        />
      </View>
    </View>
  );
}

/**
 * Unilateral `L | R` split set block (`DESIGN.md` §6.1).
 * 3-column grid (`flex: 1` | `52pt` coupler | `flex: 1`) on `>= 322pt` viewports;
 * automatically stacks vertically below `322pt` so every touch target stays `>= 44×44pt`.
 */
export function SplitSetRow({
  setNumber,
  setType,
  loadMode,
  couplingMode,
  resolvedRestSeconds,
  left,
  right,
  onCycleSetType,
  onCycleCoupling,
  onPressRestChip,
  onCopyPrior,
  onChangeField,
  onToggleSide,
  onFocusField,
}: SplitSetRowProps) {
  const { tokens } = useTheme();
  const { width } = useWindowDimensions();
  const useVerticalStack = width < 322;
  const allPrs = [...left.prs, ...right.prs];

  return (
    <View
      style={[
        styles.wrapper,
        {
          borderTopColor: tokens.hairline,
        },
      ]}
    >
      {/* Top strip: Set type + Load mode left, Rest chip right */}
      <View style={styles.topStrip}>
        <View style={styles.topLeft}>
          <SetTypeBadge
            setType={setType}
            setNumber={setNumber}
            onPress={onCycleSetType}
          />
          <LoadModeBadge loadMode={loadMode} />
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Satzpause anpassen, aktuell ${formatRestDuration(resolvedRestSeconds)}`}
          onPress={onPressRestChip}
          style={({ pressed }) => [
            styles.restChip,
            {
              backgroundColor: tokens.inset,
              borderColor: tokens.hairlineStrong,
              opacity: pressed ? 0.8 : 1,
            },
          ]}
        >
          <Clock size={12} strokeWidth={1.75} color={tokens.inkSecondary} />
          <Text style={[styles.restChipText, { color: tokens.inkSecondary }]}>
            {formatRestDuration(resolvedRestSeconds)}
          </Text>
        </Pressable>
      </View>

      {/* Main L | Coupler | R geometry */}
      {useVerticalStack ? (
        <View style={styles.stackedGrid}>
          <SplitSubBlock
            side="left"
            data={left}
            loadMode={loadMode}
            otherSideAlreadyDone={right.isCompleted}
            onCopyPrior={onCopyPrior}
            onChangeField={onChangeField}
            onToggleSide={onToggleSide}
            onFocusField={onFocusField}
          />
          <CouplerButton
            mode={couplingMode}
            onPress={onCycleCoupling}
            stacked
          />
          <SplitSubBlock
            side="right"
            data={right}
            loadMode={loadMode}
            otherSideAlreadyDone={left.isCompleted}
            onCopyPrior={onCopyPrior}
            onChangeField={onChangeField}
            onToggleSide={onToggleSide}
            onFocusField={onFocusField}
          />
        </View>
      ) : (
        <View style={styles.threeColGrid}>
          <SplitSubBlock
            side="left"
            data={left}
            loadMode={loadMode}
            otherSideAlreadyDone={right.isCompleted}
            onCopyPrior={onCopyPrior}
            onChangeField={onChangeField}
            onToggleSide={onToggleSide}
            onFocusField={onFocusField}
          />
          <CouplerButton mode={couplingMode} onPress={onCycleCoupling} />
          <SplitSubBlock
            side="right"
            data={right}
            loadMode={loadMode}
            otherSideAlreadyDone={left.isCompleted}
            onCopyPrior={onCopyPrior}
            onChangeField={onChangeField}
            onToggleSide={onToggleSide}
            onFocusField={onFocusField}
          />
        </View>
      )}

      {allPrs.length > 0 ? (
        <View style={styles.prRow}>
          {allPrs.slice(0, 3).map((pr, idx) => (
            <PrBadge key={`${pr.metric}-${idx}`} pr={pr} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xs,
    gap: 6,
  },
  topStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  topLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  restChip: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.xs,
    borderRadius: radii.sm,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  restChipText: {
    ...typography.monoCaption,
  },
  threeColGrid: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 4,
  },
  stackedGrid: {
    gap: 6,
  },
  subBlock: {
    flex: 1,
    padding: 4,
    borderRadius: radii.sm,
    borderWidth: 1,
    gap: 4,
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  priorPressable: {
    flex: 1,
    minWidth: 44,
    height: MIN_TOUCH_TARGET,
    paddingHorizontal: 4,
    borderRadius: radii.xs,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
  priorLine1: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 2,
  },
  sideMicroTag: {
    ...typography.monoCaption,
  },
  deltaText: {
    ...typography.monoCaption,
  },
  priorValueText: {
    ...typography.monoCaption,
  },
  checkBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: radii.xs,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  checkSideText: {
    ...typography.badge,
  },
  input: {
    flex: 1,
    minWidth: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    paddingHorizontal: 2,
    borderRadius: radii.xs,
    borderWidth: 1,
    textAlign: 'center',
    ...typography.monoInput,
  },
  prRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
});
