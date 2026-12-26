import * as Haptics from 'expo-haptics';
import React, { useEffect, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { BOUNCY_SPRING } from '@/theme/motion';
import {
  MIN_TOUCH_TARGET,
  NO_SHADOW,
  radii,
  spacing,
} from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { FONT_FAMILY, typography } from '@/theme/typography';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  accessibilityLabel?: string;
}

export interface SegmentedSwitchProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (nextValue: T) => void;
  shape?: 'pill' | 'rounded';
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

export function SegmentedSwitch<T extends string>({
  options,
  value,
  onChange,
  shape = 'pill',
  disabled = false,
  accessibilityLabel,
  style,
}: SegmentedSwitchProps<T>) {
  const { tokens } = useTheme();
  const trackRadius = shape === 'pill' ? radii.full : radii.md;
  const itemRadius = shape === 'pill' ? radii.full : radii.sm;
  const segmentHorizontalPadding =
    options.length >= 3 ? spacing.xxs : spacing.xs;
  const [trackWidth, setTrackWidth] = useState(0);
  const activeIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const indicatorOffset = useSharedValue(0);

  const trackInnerPadding = spacing.xxs;
  const trackGap = spacing.xxs;
  const count = Math.max(1, options.length);
  const segmentWidth =
    trackWidth > 0
      ? Math.max(
          0,
          (trackWidth - trackInnerPadding * 2 - trackGap * (count - 1)) / count,
        )
      : 0;

  useEffect(() => {
    if (segmentWidth <= 0) return;
    indicatorOffset.set(
      withSpring(activeIndex * (segmentWidth + trackGap), BOUNCY_SPRING),
    );
  }, [activeIndex, indicatorOffset, segmentWidth, trackGap]);

  const indicatorAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicatorOffset.get() }],
  }));

  const handleTrackLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0 && Math.abs(w - trackWidth) >= 0.5) {
      setTrackWidth(w);
    }
  };

  const handleSelect = (nextValue: T) => {
    if (disabled || nextValue === value) {
      return;
    }
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => {
        // Ignore devices without haptic engines.
      });
    }
    onChange(nextValue);
  };

  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      onLayout={handleTrackLayout}
      style={[
        styles.track,
        {
          backgroundColor: tokens.inset,
          borderColor: tokens.hairline,
          borderRadius: trackRadius,
        },
        style,
      ]}
    >
      {segmentWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.slidingIndicator,
            {
              width: segmentWidth,
              borderRadius: itemRadius,
              backgroundColor: tokens.card,
              borderColor: tokens.hairlineStrong,
            },
            indicatorAnimatedStyle,
          ]}
        />
      ) : null}
      {options.map((option) => {
        const isActive = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            accessibilityState={{ selected: isActive, disabled }}
            disabled={disabled}
            onPress={() => handleSelect(option.value)}
            style={({ pressed }) => [
              styles.segment,
              {
                borderRadius: itemRadius,
                paddingHorizontal: segmentHorizontalPadding,
                backgroundColor:
                  isActive && segmentWidth <= 0 ? tokens.card : 'transparent',
                borderColor:
                  isActive && segmentWidth <= 0
                    ? tokens.hairlineStrong
                    : 'transparent',
                opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.82}
              maxFontSizeMultiplier={1.2}
              style={[
                styles.label,
                isActive ? styles.labelActive : styles.labelInactive,
                {
                  color: isActive ? tokens.ink : tokens.inkSecondary,
                },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'stretch',
    borderWidth: 1,
    padding: spacing.xxs,
    gap: spacing.xxs,
    ...NO_SHADOW,
  },
  slidingIndicator: {
    position: 'absolute',
    top: spacing.xxs,
    bottom: spacing.xxs,
    left: spacing.xxs,
    borderWidth: 1,
    ...NO_SHADOW,
  },
  segment: {
    flex: 1,
    minWidth: 0,
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    ...NO_SHADOW,
  },
  label: {
    ...typography.label,
    textAlign: 'center',
  },
  labelActive: {
    fontFamily: FONT_FAMILY.geistSemiBold,
  },
  labelInactive: {
    fontFamily: FONT_FAMILY.geistMedium,
  },
});
