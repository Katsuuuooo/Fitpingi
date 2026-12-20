export type ColorMode = 'light' | 'dark';

export interface AccentTokens {
  hueAngle: number;
  accentSubtleBg: string;
  accentFill: string;
  onAccentText: '#FFFFFF' | '#000000';
  accentText: string;
  accentBorder: string;
}

export interface HuePreset {
  hueAngle: number;
  labelDe: string;
  isDefault?: boolean;
}

export interface AccentContrastReport {
  onAccentTextContrast: number;
  accentTextMinContrast: number;
  accentBorderMinContrast: number;
  inkOnSubtleBgContrast: number;
}

export const DEFAULT_HUE_ANGLE = 215;

/**
 * Curated anti-slop presets (violet/indigo range 245°–285° excluded per DESIGN.md §3.3).
 */
export const HUE_PRESETS: readonly HuePreset[] = [
  { hueAngle: 215, labelDe: 'Kobaltblau', isDefault: true },
  { hueAngle: 152, labelDe: 'Smaragdgrün' },
  { hueAngle: 185, labelDe: 'Tiefcyan / Petrol' },
  { hueAngle: 35, labelDe: 'Bernstein / Gold' },
  { hueAngle: 12, labelDe: 'Signal-Koralle' },
  { hueAngle: 338, labelDe: 'Karmin / Rubin' },
] as const;

const LIGHT_TEXT_SURFACES = ['#FAFAFA', '#FFFFFF', '#F2F2F2'] as const;
const DARK_TEXT_SURFACES = ['#0A0A0A', '#141414', '#1E1E1E'] as const;
const LIGHT_INK = '#171717';
const DARK_INK = '#EDEDED';

const MIN_ACCENT_TEXT_CR = 4.7;
const MIN_ACCENT_BORDER_CR = 4.6;
const BINARY_SEARCH_STEPS = 24;

export function normalizeHueAngle(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_HUE_ANGLE;
  }
  return ((Math.round(value) % 360) + 360) % 360;
}

function toHexByte(channel01: number): string {
  const byte = Math.max(0, Math.min(255, Math.round(channel01 * 255)));
  return byte.toString(16).padStart(2, '0').toUpperCase();
}

export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;

  if (hue < 60) {
    r = c;
    g = x;
  } else if (hue < 120) {
    r = x;
    g = c;
  } else if (hue < 180) {
    g = c;
    b = x;
  } else if (hue < 240) {
    g = x;
    b = c;
  } else if (hue < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }

  return `#${toHexByte(r + m)}${toHexByte(g + m)}${toHexByte(b + m)}`;
}

function linearizeChannel(byte: number): number {
  const srgb = byte / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  if (clean.length !== 6) {
    throw new RangeError(`Expected 6-digit hex color, received: ${hex}`);
  }
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    throw new RangeError(`Invalid hex color: ${hex}`);
  }
  return (
    0.2126 * linearizeChannel(r) +
    0.7152 * linearizeChannel(g) +
    0.0722 * linearizeChannel(b)
  );
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function minContrastAgainst(
  hex: string,
  surfaces: readonly string[],
): number {
  let min = Number.POSITIVE_INFINITY;
  for (const surface of surfaces) {
    const cr = contrastRatio(hex, surface);
    if (cr < min) {
      min = cr;
    }
  }
  return min;
}

/**
 * 24-step binary search with mandatory 8-bit `hslToHex` quantization inside every
 * predicate check (including the initial `baseL` test) so rounded hex colors
 * strictly satisfy WCAG thresholds across all 720 states (0..359° × Light/Dark).
 */
function findContrastSafeHex(
  h: number,
  s: number,
  baseL: number,
  minCr: number,
  surfaces: readonly string[],
  mode: ColorMode,
): string {
  const baseHex = hslToHex(h, s, baseL);
  if (minContrastAgainst(baseHex, surfaces) >= minCr) {
    return baseHex;
  }

  if (mode === 'light') {
    let lo = 0.04;
    let hi = baseL;
    for (let i = 0; i < BINARY_SEARCH_STEPS; i += 1) {
      const mid = (lo + hi) / 2;
      const candidate = hslToHex(h, s, mid);
      if (minContrastAgainst(candidate, surfaces) >= minCr) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    return hslToHex(h, s, lo);
  }

  let lo = baseL;
  let hi = 0.96;
  for (let i = 0; i < BINARY_SEARCH_STEPS; i += 1) {
    const mid = (lo + hi) / 2;
    const candidate = hslToHex(h, s, mid);
    if (minContrastAgainst(candidate, surfaces) >= minCr) {
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return hslToHex(h, s, hi);
}

export function deriveAccentTokens(
  rawHueAngle: number,
  mode: ColorMode,
): AccentTokens {
  const h = normalizeHueAngle(rawHueAngle);
  const isDark = mode === 'dark';

  const accentSubtleBg = isDark
    ? hslToHex(h, 0.52, 0.16)
    : hslToHex(h, 0.65, 0.94);
  const accentFill = isDark
    ? hslToHex(h, 0.84, 0.48)
    : hslToHex(h, 0.84, 0.45);
  const onAccentText: '#FFFFFF' | '#000000' =
    contrastRatio(accentFill, '#FFFFFF') >= contrastRatio(accentFill, '#000000')
      ? '#FFFFFF'
      : '#000000';

  const baseSurfaces = isDark ? DARK_TEXT_SURFACES : LIGHT_TEXT_SURFACES;
  const accentTextSurfaces = [...baseSurfaces, accentSubtleBg] as const;

  const accentText = findContrastSafeHex(
    h,
    isDark ? 0.86 : 0.84,
    isDark ? 0.64 : 0.44,
    MIN_ACCENT_TEXT_CR,
    accentTextSurfaces,
    mode,
  );
  const accentBorder = findContrastSafeHex(
    h,
    0.78,
    isDark ? 0.56 : 0.46,
    MIN_ACCENT_BORDER_CR,
    baseSurfaces,
    mode,
  );

  return {
    hueAngle: h,
    accentSubtleBg,
    accentFill,
    onAccentText,
    accentText,
    accentBorder,
  };
}

export function computeAccentContrasts(
  tokens: AccentTokens,
  mode: ColorMode,
): AccentContrastReport {
  const baseSurfaces =
    mode === 'dark' ? DARK_TEXT_SURFACES : LIGHT_TEXT_SURFACES;
  const ink = mode === 'dark' ? DARK_INK : LIGHT_INK;

  return {
    onAccentTextContrast: contrastRatio(tokens.accentFill, tokens.onAccentText),
    accentTextMinContrast: minContrastAgainst(tokens.accentText, [
      ...baseSurfaces,
      tokens.accentSubtleBg,
    ]),
    accentBorderMinContrast: minContrastAgainst(
      tokens.accentBorder,
      baseSurfaces,
    ),
    inkOnSubtleBgContrast: contrastRatio(ink, tokens.accentSubtleBg),
  };
}
