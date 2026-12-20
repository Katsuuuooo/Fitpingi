import React, { type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import {
  CARD_PADDING,
  CARD_PADDING_COMPACT,
  NO_SHADOW,
  radii,
} from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';

export type HairlineCardPadding = 'default' | 'compact' | 'none';

export interface HairlineCardProps {
  children: ReactNode;
  padding?: HairlineCardPadding;
  borderColor?: string;
  borderWidth?: number;
  style?: StyleProp<ViewStyle>;
}

const PADDING_MAP: Readonly<Record<HairlineCardPadding, number>> = {
  default: CARD_PADDING,
  compact: CARD_PADDING_COMPACT,
  none: 0,
};

export function HairlineCard({
  children,
  padding = 'default',
  borderColor,
  borderWidth = StyleSheet.hairlineWidth,
  style,
}: HairlineCardProps) {
  const { tokens } = useTheme();

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: tokens.card,
          borderColor: borderColor ?? tokens.hairline,
          borderWidth,
          padding: PADDING_MAP[padding],
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.lg,
    ...NO_SHADOW,
  },
});
