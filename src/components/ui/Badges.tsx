import { Trophy } from 'lucide-react-native';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { LoadMode, SetType } from '@/db/schema';
import {
  formatPrBadgeLabel,
  type DetectedPr,
} from '@/domain/workouts/prAndVolume';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

export const LOAD_MODE_LABELS: Readonly<
  Record<LoadMode, { short: string; label: string }>
> = {
  external_weight: { short: 'kg', label: 'Zusatzgewicht' },
  weighted_bodyweight: { short: '+kg', label: 'Körpergewicht + Zusatzgewicht' },
  bodyweight: { short: 'Körpergewicht', label: 'Einfaches Körpergewicht' },
  assisted_bodyweight: { short: '-kg', label: 'Entlastung' },
};

export const SET_TYPE_META: Readonly<
  Record<SetType, { code: string; label: string }>
> = {
  warmup: { code: 'W', label: 'Aufwärmen' },
  working: { code: 'S', label: 'Arbeitssatz' },
  dropset: { code: 'D', label: 'Dropset' },
  failure: { code: 'F', label: 'Versagen' },
};

export function PrBadge({ pr }: { pr: DetectedPr }) {
  const { tokens } = useTheme();
  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: tokens.accent.accentSubtleBg,
          borderColor: tokens.accent.accentBorder,
        },
      ]}
    >
      <Trophy size={12} strokeWidth={2} color={tokens.accent.accentText} />
      <Text
        style={[styles.badgeMono, { color: tokens.accent.accentText }]}
        numberOfLines={1}
      >
        {formatPrBadgeLabel(pr)}
      </Text>
    </View>
  );
}

export function LoadModeBadge({ loadMode }: { loadMode: LoadMode }) {
  const { tokens } = useTheme();
  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: tokens.inset,
          borderColor: tokens.hairlineStrong,
        },
      ]}
    >
      <Text
        style={[styles.badgeMono, { color: tokens.inkSecondary }]}
        numberOfLines={1}
      >
        {LOAD_MODE_LABELS[loadMode].short}
      </Text>
    </View>
  );
}

export function SetTypeBadge({
  setType,
  setNumber,
  showNumber = true,
  onPress,
}: {
  setType: SetType;
  setNumber: number;
  showNumber?: boolean;
  onPress?: () => void;
}) {
  const { tokens } = useTheme();
  const isWarmup = setType === 'warmup';
  const label = showNumber
    ? setType === 'working'
      ? `S${setNumber}`
      : `${SET_TYPE_META[setType].code}${setNumber}`
    : setType === 'working'
      ? '•'
      : SET_TYPE_META[setType].code;

  const content = (
    <View
      style={[
        styles.setTypePill,
        {
          backgroundColor: isWarmup
            ? tokens.inset
            : setType === 'failure'
              ? tokens.semantic.warning.subtleBg
              : tokens.inset,
          borderColor:
            setType === 'failure'
              ? tokens.semantic.warning.border
              : tokens.hairlineStrong,
        },
      ]}
    >
      <Text
        style={[
          styles.badgeMono,
          {
            color:
              setType === 'failure'
                ? tokens.semantic.warning.fg
                : !showNumber && setType === 'working'
                  ? tokens.inkMuted
                  : tokens.ink,
          },
        ]}
      >
        {label}
      </Text>
    </View>
  );

  if (!onPress) {
    return content;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Satztyp ${SET_TYPE_META[setType].label} wechseln`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.setTypeTouch,
        { opacity: pressed ? 0.8 : 1 },
      ]}
    >
      {content}
    </Pressable>
  );
}

export function MuscleChip({
  label,
  selected = false,
  onPress,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
}) {
  const { tokens } = useTheme();

  if (!onPress) {
    return (
      <View
        style={[
          styles.chipStatic,
          {
            backgroundColor: selected
              ? tokens.accent.accentSubtleBg
              : tokens.inset,
            borderColor: selected
              ? tokens.accent.accentBorder
              : tokens.hairlineStrong,
          },
        ]}
      >
        <Text
          style={[
            styles.chipText,
            {
              color: selected
                ? tokens.accent.accentText
                : tokens.inkSecondary,
            },
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chipTouch,
        {
          backgroundColor: selected
            ? tokens.accent.accentSubtleBg
            : tokens.card,
          borderColor: selected
            ? tokens.accent.accentBorder
            : tokens.hairlineStrong,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <Text
        style={[
          styles.chipText,
          {
            color: selected ? tokens.accent.accentText : tokens.ink,
          },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.xs,
    borderWidth: StyleSheet.hairlineWidth,
  },
  badgeMono: {
    ...typography.monoCaption,
  },
  setTypeTouch: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  setTypePill: {
    minWidth: 34,
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: radii.xs,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
  },
  chipStatic: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 3,
    borderRadius: radii.xs,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipTouch: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: {
    ...typography.caption,
  },
});
