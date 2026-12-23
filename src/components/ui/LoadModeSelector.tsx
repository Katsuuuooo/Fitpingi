import * as Haptics from 'expo-haptics';
import { Check } from 'lucide-react-native';
import React, { useEffect, useRef } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import type { LoadMode } from '@/db/schema';
import { MIN_TOUCH_TARGET, radii, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { FONT_FAMILY, typography } from '@/theme/typography';

import { SegmentedSwitch, type SegmentedOption } from './SegmentedSwitch';

export type LoadModeCategory = 'external' | 'bodyweight';

export type BodyweightLoadSubMode =
  | 'bodyweight'
  | 'weighted_bodyweight'
  | 'assisted_bodyweight';

export interface LoadModeSelectorProps {
  value: LoadMode;
  onChange: (nextMode: LoadMode) => void;
  label?: string;
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

const TOP_LEVEL_OPTIONS: readonly SegmentedOption<LoadModeCategory>[] = [
  {
    value: 'external',
    label: 'Zusatzgewicht',
    accessibilityLabel: 'Zusatzgewicht',
  },
  {
    value: 'bodyweight',
    label: 'Körpergewicht',
    accessibilityLabel: 'Körpergewicht',
  },
];

const BODYWEIGHT_SUB_OPTIONS: readonly {
  value: BodyweightLoadSubMode;
  label: string;
  hint: string;
}[] = [
  {
    value: 'bodyweight',
    label: 'Einfaches Körpergewicht',
    hint: 'Nur eigenes Körpergewicht',
  },
  {
    value: 'weighted_bodyweight',
    label: 'Körpergewicht + Zusatzgewicht',
    hint: 'Mit Zusatzlast, z. B. Dipgürtel oder Weste (+kg)',
  },
  {
    value: 'assisted_bodyweight',
    label: 'Entlastung',
    hint: 'Mit Gegengewicht oder Widerstandsband (-kg)',
  },
];

export function isBodyweightLoadMode(mode: LoadMode): mode is BodyweightLoadSubMode {
  return mode !== 'external_weight';
}

export function getLoadModeCategory(mode: LoadMode): LoadModeCategory {
  return isBodyweightLoadMode(mode) ? 'bodyweight' : 'external';
}

export function LoadModeSelector({
  value,
  onChange,
  label,
  disabled = false,
  accessibilityLabel = 'Lastmodus auswählen',
  style,
}: LoadModeSelectorProps) {
  const { tokens } = useTheme();
  const category = getLoadModeCategory(value);
  const lastBodyweightModeRef = useRef<BodyweightLoadSubMode>(
    isBodyweightLoadMode(value) ? value : 'bodyweight',
  );

  useEffect(() => {
    if (isBodyweightLoadMode(value)) {
      lastBodyweightModeRef.current = value;
    }
  }, [value]);

  const handleCategoryChange = (nextCategory: LoadModeCategory) => {
    if (disabled) return;
    if (nextCategory === 'external') {
      if (value !== 'external_weight') {
        onChange('external_weight');
      }
      return;
    }
    const targetSubMode = lastBodyweightModeRef.current;
    if (value !== targetSubMode) {
      onChange(targetSubMode);
    }
  };

  const handleSubModeSelect = (nextMode: BodyweightLoadSubMode) => {
    if (disabled || nextMode === value) return;
    lastBodyweightModeRef.current = nextMode;
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => undefined);
    }
    onChange(nextMode);
  };

  return (
    <View style={[styles.container, style]}>
      {label ? (
        <Text style={[styles.label, { color: tokens.inkMuted }]}>{label}</Text>
      ) : null}

      <SegmentedSwitch
        options={TOP_LEVEL_OPTIONS}
        value={category}
        onChange={handleCategoryChange}
        disabled={disabled}
        accessibilityLabel={accessibilityLabel}
      />

      {category === 'bodyweight' ? (
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel="Körpergewicht-Variante"
          style={[
            styles.subContainer,
            {
              backgroundColor: tokens.inset,
              borderColor: tokens.hairlineStrong,
            },
          ]}
        >
          <Text style={[styles.subHeader, { color: tokens.inkSecondary }]}>
            Körpergewicht-Variante
          </Text>
          {BODYWEIGHT_SUB_OPTIONS.map((option) => {
            const selected = value === option.value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected, disabled }}
                accessibilityLabel={option.label}
                disabled={disabled}
                onPress={() => handleSubModeSelect(option.value)}
                style={({ pressed }) => [
                  styles.subOption,
                  {
                    backgroundColor: selected
                      ? tokens.accent.accentSubtleBg
                      : tokens.card,
                    borderColor: selected
                      ? tokens.accent.accentBorder
                      : tokens.hairline,
                    opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
                  },
                ]}
              >
                <View
                  style={[
                    styles.radioIndicator,
                    {
                      backgroundColor: selected
                        ? tokens.accent.accentFill
                        : 'transparent',
                      borderColor: selected
                        ? tokens.accent.accentBorder
                        : tokens.inputBorder,
                    },
                  ]}
                >
                  {selected ? (
                    <Check
                      size={12}
                      strokeWidth={2.5}
                      color={tokens.accent.onAccentText}
                    />
                  ) : null}
                </View>
                <View style={styles.subOptionTextCol}>
                  <Text
                    style={[
                      styles.subOptionTitle,
                      selected ? styles.subOptionTitleActive : null,
                      {
                        color: selected ? tokens.inkBlack : tokens.ink,
                      },
                    ]}
                  >
                    {option.label}
                  </Text>
                  <Text
                    style={[
                      styles.subOptionHint,
                      {
                        color: selected ? tokens.ink : tokens.inkMuted,
                      },
                    ]}
                  >
                    {option.hint}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.xs,
  },
  label: {
    ...typography.caption,
  },
  subContainer: {
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.xs,
    gap: 6,
  },
  subHeader: {
    ...typography.caption,
    paddingHorizontal: 2,
  },
  subOption: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  radioIndicator: {
    width: 20,
    height: 20,
    borderRadius: radii.full,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subOptionTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  subOptionTitle: {
    ...typography.label,
  },
  subOptionTitleActive: {
    fontFamily: FONT_FAMILY.geistSemiBold,
  },
  subOptionHint: {
    ...typography.caption,
  },
});
