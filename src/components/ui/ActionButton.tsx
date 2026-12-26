import type { LucideIcon } from 'lucide-react-native';
import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { BOUNCY_SPRING, PRESS_SCALE } from '@/theme/motion';
import {
  MIN_TOUCH_TARGET,
  NO_SHADOW,
  radii,
  spacing,
} from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

export type ActionButtonVariant = 'primary' | 'mono' | 'secondary' | 'danger';

export interface ActionButtonProps {
  label: string;
  onPress: () => void;
  variant?: ActionButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  icon?: LucideIcon;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}

export function ActionButton({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  icon: Icon,
  accessibilityLabel,
  accessibilityHint,
  style,
}: ActionButtonProps) {
  const { tokens } = useTheme();
  const isDisabled = disabled || loading;
  const pressScale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pressScale.get() }],
  }));

  const palette = (() => {
    switch (variant) {
      case 'mono':
        return {
          bg: tokens.primaryBtn,
          border: tokens.primaryBtn,
          fg: tokens.onPrimaryBtn,
        };
      case 'secondary':
        return {
          bg: tokens.card,
          border: tokens.hairlineStrong,
          fg: tokens.ink,
        };
      case 'danger':
        return {
          bg: tokens.semantic.error.subtleBg,
          border: tokens.semantic.error.border,
          fg: tokens.semantic.error.fg,
        };
      case 'primary':
      default:
        // Mandatory edge contrast: accentFill always pairs with 1px accentBorder (DESIGN.md §3.2).
        return {
          bg: tokens.accent.accentFill,
          border: tokens.accent.accentBorder,
          fg: tokens.accent.onAccentText,
        };
    }
  })();

  return (
    <Animated.View style={animatedStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ disabled: isDisabled, busy: loading }}
        disabled={isDisabled}
        onPress={onPress}
        onPressIn={() => {
          if (!isDisabled) {
            pressScale.set(withSpring(PRESS_SCALE, BOUNCY_SPRING));
          }
        }}
        onPressOut={() => {
          pressScale.set(withSpring(1, BOUNCY_SPRING));
        }}
        style={({ pressed }) => [
          styles.button,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            opacity: isDisabled ? 0.5 : pressed ? 0.9 : 1,
          },
          style,
        ]}
      >
        <View style={styles.content}>
          {loading ? (
            <ActivityIndicator size="small" color={palette.fg} />
          ) : Icon ? (
            <Icon size={18} strokeWidth={1.75} color={palette.fg} />
          ) : null}
          <Text
            numberOfLines={1}
            style={[styles.label, { color: palette.fg }]}
          >
            {label}
          </Text>
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    ...NO_SHADOW,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  label: {
    ...typography.titleSm,
    textAlign: 'center',
  },
});
