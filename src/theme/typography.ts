import type { TextStyle } from 'react-native';

export const FONT_FAMILY = {
  geistRegular: 'Geist_400Regular',
  geistMedium: 'Geist_500Medium',
  geistSemiBold: 'Geist_600SemiBold',
  geistBold: 'Geist_700Bold',
  monoRegular: 'GeistMono_400Regular',
  monoMedium: 'GeistMono_500Medium',
  monoSemiBold: 'GeistMono_600SemiBold',
} as const;

/**
 * 13 typography tokens matching DESIGN.md §4.2.
 * Static font faces are registered explicitly via `useFonts` without `fontWeight`
 * to prevent Android weight-collision synthesis. All numeric tokens use `GeistMono_*`
 * with `tabular-nums`, `includeFontPadding: false`, and `textAlignVertical: 'center'`.
 */
export const typography = {
  displayHero: {
    fontFamily: FONT_FAMILY.geistSemiBold,
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: -1.28,
  },
  headingLg: {
    fontFamily: FONT_FAMILY.geistSemiBold,
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.72,
  },
  headingMd: {
    fontFamily: FONT_FAMILY.geistSemiBold,
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.4,
  },
  titleSm: {
    fontFamily: FONT_FAMILY.geistSemiBold,
    fontSize: 16,
    lineHeight: 22,
    letterSpacing: -0.32,
  },
  body: {
    fontFamily: FONT_FAMILY.geistRegular,
    fontSize: 16,
    lineHeight: 24,
    letterSpacing: 0,
  },
  bodySm: {
    fontFamily: FONT_FAMILY.geistRegular,
    fontSize: 14,
    lineHeight: 20,
    letterSpacing: 0,
  },
  label: {
    fontFamily: FONT_FAMILY.geistMedium,
    fontSize: 14,
    lineHeight: 20,
    letterSpacing: 0,
  },
  caption: {
    fontFamily: FONT_FAMILY.geistRegular,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0,
  },
  badge: {
    fontFamily: FONT_FAMILY.geistMedium,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.2,
  },
  monoHero: {
    fontFamily: FONT_FAMILY.monoSemiBold,
    fontSize: 28,
    lineHeight: 32,
    letterSpacing: -0.56,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  monoInput: {
    fontFamily: FONT_FAMILY.monoMedium,
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: 0,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  monoData: {
    fontFamily: FONT_FAMILY.monoMedium,
    fontSize: 14,
    lineHeight: 20,
    letterSpacing: 0,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  monoCaption: {
    fontFamily: FONT_FAMILY.monoRegular,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 0,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
} as const satisfies Record<string, TextStyle>;

export type TypographyToken = keyof typeof typography;
