import * as Haptics from 'expo-haptics';
import { Link2, Repeat, Scale, Unlink2 } from 'lucide-react-native';
import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import {
  COUPLING_UI_META,
  type CouplingMode,
} from '@/domain/workouts/couplingState';
import { MIN_TOUCH_TARGET, radii } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

export interface CouplerButtonProps {
  mode: CouplingMode;
  onPress: () => void;
  stacked?: boolean;
}

function renderCouplerIcon(mode: CouplingMode, color: string) {
  switch (mode) {
    case 'both':
      return <Link2 size={15} strokeWidth={1.75} color={color} />;
    case 'weight_only':
      return <Scale size={15} strokeWidth={1.75} color={color} />;
    case 'reps_only':
      return <Repeat size={15} strokeWidth={1.75} color={color} />;
    case 'none':
      return <Unlink2 size={15} strokeWidth={1.75} color={color} />;
  }
}

/**
 * Central 4-state coupler control between unilateral `L` and `R` sub-blocks.
 * Always displays BOTH icon and German short label (never color alone).
 */
export function CouplerButton({
  mode,
  onPress,
  stacked = false,
}: CouplerButtonProps) {
  const { tokens } = useTheme();
  const meta = COUPLING_UI_META[mode];

  const bg = meta.isCoupled ? tokens.accent.accentSubtleBg : tokens.inset;
  const border = meta.isCoupled
    ? tokens.accent.accentBorder
    : tokens.hairlineStrong;
  const fg = meta.isCoupled ? tokens.accent.accentText : tokens.inkSecondary;

  const handlePress = () => {
    void Haptics.selectionAsync().catch(() => undefined);
    onPress();
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={meta.accessibilityLabel}
      onPress={handlePress}
      style={({ pressed }) => [
        stacked ? styles.stacked : styles.vertical,
        {
          backgroundColor: bg,
          borderColor: border,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      {renderCouplerIcon(mode, fg)}
      <Text
        style={[styles.label, { color: fg }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={1.2}
      >
        {meta.label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  vertical: {
    width: 52,
    minHeight: 88,
    paddingHorizontal: 2,
    paddingVertical: 6,
    borderRadius: radii.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  stacked: {
    width: '100%',
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    paddingHorizontal: 10,
    borderRadius: radii.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  label: {
    ...typography.badge,
    textAlign: 'center',
  },
});
