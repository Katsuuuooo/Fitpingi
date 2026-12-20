import {
  deriveAccentTokens,
  type AccentTokens,
  type ColorMode,
} from './hueEngine';

export interface SemanticStatusTokens {
  fg: string;
  border: string;
  subtleBg: string;
}

export interface NeutralTokens {
  canvas: string;
  card: string;
  inset: string;
  hairline: string;
  hairlineStrong: string;
  inputBorder: string;
  ink: string;
  inkBlack: string;
  inkSecondary: string;
  inkMuted: string;
  primaryBtn: string;
  onPrimaryBtn: string;
  scrim: string;
}

export interface SemanticTokens {
  success: SemanticStatusTokens;
  warning: SemanticStatusTokens;
  error: SemanticStatusTokens;
}

/**
 * Complete theme palette for a resolved `colorMode` + `hueAngle`.
 *
 * Dark-Mode rule (DESIGN.md §2.2): NEVER render `inkMuted` (`#8A8A8A`) or
 * `inkSecondary` (`#A1A1A1`) directly on `accent.accentSubtleBg` or any
 * `semantic.*.subtleBg`. Use only `ink` (`#EDEDED`), `inkBlack` (`#FFFFFF`),
 * `accent.accentText`, or the matching `semantic.*.fg`.
 */
export interface ThemeTokens extends NeutralTokens {
  semantic: SemanticTokens;
  accent: AccentTokens;
}

export const LIGHT_NEUTRALS: Readonly<NeutralTokens> = {
  canvas: '#FAFAFA',
  card: '#FFFFFF',
  inset: '#F2F2F2',
  hairline: '#EBEBEB',
  hairlineStrong: '#E4E4E7',
  inputBorder: '#8A8A8A',
  ink: '#171717',
  inkBlack: '#000000',
  inkSecondary: '#4D4D4D',
  inkMuted: '#666666',
  primaryBtn: '#171717',
  onPrimaryBtn: '#FFFFFF',
  scrim: 'rgba(0,0,0,0.48)',
};

export const DARK_NEUTRALS: Readonly<NeutralTokens> = {
  canvas: '#0A0A0A',
  card: '#141414',
  inset: '#1E1E1E',
  hairline: '#262626',
  hairlineStrong: '#333333',
  inputBorder: '#737373',
  ink: '#EDEDED',
  inkBlack: '#FFFFFF',
  inkSecondary: '#A1A1A1',
  inkMuted: '#8A8A8A',
  primaryBtn: '#EDEDED',
  onPrimaryBtn: '#0A0A0A',
  scrim: 'rgba(0,0,0,0.68)',
};

export const LIGHT_SEMANTIC: Readonly<SemanticTokens> = {
  success: {
    fg: '#0D7A48',
    border: '#0D7A48',
    subtleBg: '#E6F7EE',
  },
  warning: {
    fg: '#9A5B00',
    border: '#9A5B00',
    subtleBg: '#FDF3E2',
  },
  error: {
    fg: '#C42B2B',
    border: '#C42B2B',
    subtleBg: '#FDECEC',
  },
};

export const DARK_SEMANTIC: Readonly<SemanticTokens> = {
  success: {
    fg: '#34D399',
    border: '#34D399',
    subtleBg: '#102C20',
  },
  warning: {
    fg: '#FBBF24',
    border: '#FBBF24',
    subtleBg: '#2E220D',
  },
  error: {
    fg: '#F87171',
    border: '#F87171',
    subtleBg: '#331616',
  },
};

export const spacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 24,
  xl: 32,
} as const;

export const radii = {
  none: 0,
  xs: 4,
  sm: 6,
  md: 8,
  lg: 12,
  xl: 16,
  full: 9999,
} as const;

export const MIN_TOUCH_TARGET = 44;
export const SCREEN_MARGIN = 16;
export const CARD_PADDING = 16;
export const CARD_PADDING_COMPACT = 12;

export const NO_SHADOW = {
  shadowOpacity: 0,
  shadowRadius: 0,
  shadowOffset: { width: 0, height: 0 },
  elevation: 0,
} as const;

export function buildThemeTokens(
  mode: ColorMode,
  hueAngle: number,
): ThemeTokens {
  const neutrals = mode === 'dark' ? DARK_NEUTRALS : LIGHT_NEUTRALS;
  const semantic = mode === 'dark' ? DARK_SEMANTIC : LIGHT_SEMANTIC;
  const accent = deriveAccentTokens(hueAngle, mode);

  return {
    ...neutrals,
    semantic,
    accent,
  };
}
