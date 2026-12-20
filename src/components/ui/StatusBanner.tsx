import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  type LucideIcon,
} from 'lucide-react-native';
import React, { type ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { NO_SHADOW, radii, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

export type StatusBannerVariant =
  | 'info'
  | 'accent'
  | 'success'
  | 'warning'
  | 'error';

export interface StatusBannerProps {
  variant: StatusBannerVariant;
  label: string;
  description?: string;
  icon?: LucideIcon;
  compact?: boolean;
  action?: ReactNode;
  style?: StyleProp<ViewStyle>;
}

const DEFAULT_ICONS: Readonly<Record<StatusBannerVariant, LucideIcon>> = {
  info: Info,
  accent: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
};

export function StatusBanner({
  variant,
  label,
  description,
  icon,
  compact = false,
  action,
  style,
}: StatusBannerProps) {
  const { tokens } = useTheme();
  const Icon = icon ?? DEFAULT_ICONS[variant];

  // Dark-Mode subtleBg rule (DESIGN.md §2.2): NEVER use inkMuted or inkSecondary
  // on subtleBg surfaces. Secondary copy on subtleBg always uses `tokens.ink`.
  const palette = (() => {
    switch (variant) {
      case 'accent':
        return {
          bg: tokens.accent.accentSubtleBg,
          border: tokens.accent.accentBorder,
          fg: tokens.accent.accentText,
          descColor: tokens.ink,
        };
      case 'success':
        return {
          bg: tokens.semantic.success.subtleBg,
          border: tokens.semantic.success.border,
          fg: tokens.semantic.success.fg,
          descColor: tokens.ink,
        };
      case 'warning':
        return {
          bg: tokens.semantic.warning.subtleBg,
          border: tokens.semantic.warning.border,
          fg: tokens.semantic.warning.fg,
          descColor: tokens.ink,
        };
      case 'error':
        return {
          bg: tokens.semantic.error.subtleBg,
          border: tokens.semantic.error.border,
          fg: tokens.semantic.error.fg,
          descColor: tokens.ink,
        };
      case 'info':
      default:
        return {
          bg: tokens.inset,
          border: tokens.hairlineStrong,
          fg: tokens.ink,
          descColor: tokens.inkSecondary,
        };
    }
  })();

  if (compact) {
    return (
      <View
        accessibilityRole="text"
        style={[
          styles.pill,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
          },
          style,
        ]}
      >
        <Icon size={14} strokeWidth={1.75} color={palette.fg} />
        <Text
          numberOfLines={1}
          style={[styles.pillLabel, { color: palette.fg }]}
        >
          {label}
        </Text>
      </View>
    );
  }

  return (
    <View
      accessibilityRole={variant === 'error' ? 'alert' : 'text'}
      accessibilityLiveRegion={variant === 'error' ? 'polite' : 'none'}
      style={[
        styles.banner,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
        },
        style,
      ]}
    >
      <View style={styles.row}>
        <View style={styles.iconSlot}>
          <Icon size={18} strokeWidth={1.75} color={palette.fg} />
        </View>
        <View style={styles.textWrap}>
          <Text style={[styles.label, { color: palette.fg }]}>{label}</Text>
          {description ? (
            <Text style={[styles.description, { color: palette.descColor }]}>
              {description}
            </Text>
          ) : null}
        </View>
      </View>
      {action ? <View style={styles.action}>{action}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
    ...NO_SHADOW,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
  },
  iconSlot: {
    paddingTop: 1,
  },
  textWrap: {
    flex: 1,
    gap: 2,
  },
  label: {
    ...typography.label,
  },
  description: {
    ...typography.bodySm,
  },
  action: {
    marginTop: spacing.xxs,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xxs,
    borderWidth: 1,
    borderRadius: radii.full,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xxs,
    ...NO_SHADOW,
  },
  pillLabel: {
    ...typography.badge,
  },
});
