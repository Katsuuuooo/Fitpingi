import { describe, expect, it } from 'vitest';
import {
  DEFAULT_HUE_ANGLE,
  HUE_PRESETS,
  computeAccentContrasts,
  deriveAccentTokens,
  normalizeHueAngle,
  relativeLuminance,
  type ColorMode,
} from '@/theme/hueEngine';

const HEX_COLOR_RE = /^#[0-9A-F]{6}$/;

interface PresetFixture {
  label: string;
  hueAngle: number;
  mode: ColorMode;
  accentFill: string;
  onAccentText: '#FFFFFF' | '#000000';
  accentText: string;
  accentBorder: string;
  accentSubtleBg: string;
}

// All 12 preset rows from DESIGN.md §3.3 + extreme 55° edge case
const PRESET_FIXTURES: readonly PresetFixture[] = [
  {
    label: 'Kobaltblau Light',
    hueAngle: 215,
    mode: 'light',
    accentFill: '#1263D3',
    onAccentText: '#FFFFFF',
    accentText: '#1260CE',
    accentBorder: '#1A66D1',
    accentSubtleBg: '#E6EEFA',
  },
  {
    label: 'Kobaltblau Dark',
    hueAngle: 215,
    mode: 'dark',
    accentFill: '#1469E1',
    onAccentText: '#FFFFFF',
    accentText: '#5496F2',
    accentBorder: '#4186E8',
    accentSubtleBg: '#14253E',
  },
  {
    label: 'Smaragdgrün Light',
    hueAngle: 152,
    mode: 'light',
    accentFill: '#12D379',
    onAccentText: '#000000',
    accentText: '#0B7C47',
    accentBorder: '#107D4A',
    accentSubtleBg: '#E6FAF0',
  },
  {
    label: 'Smaragdgrün Dark',
    hueAngle: 152,
    mode: 'dark',
    accentFill: '#14E181',
    onAccentText: '#000000',
    accentText: '#54F2A8',
    accentBorder: '#37E695',
    accentSubtleBg: '#143E2A',
  },
  {
    label: 'Tiefcyan / Petrol Light',
    hueAngle: 185,
    mode: 'light',
    accentFill: '#12C3D3',
    onAccentText: '#000000',
    accentText: '#0B7781',
    accentBorder: '#107882',
    accentSubtleBg: '#E6F8FA',
  },
  {
    label: 'Tiefcyan / Petrol Dark',
    hueAngle: 185,
    mode: 'dark',
    accentFill: '#14D0E1',
    onAccentText: '#000000',
    accentText: '#54E5F2',
    accentBorder: '#37D8E6',
    accentSubtleBg: '#143A3E',
  },
  {
    label: 'Bernstein / Gold Light',
    hueAngle: 35,
    mode: 'light',
    accentFill: '#D38312',
    onAccentText: '#000000',
    accentText: '#995E0D',
    accentBorder: '#996113',
    accentSubtleBg: '#FAF1E6',
  },
  {
    label: 'Bernstein / Gold Dark',
    hueAngle: 35,
    mode: 'dark',
    accentFill: '#E18C14',
    onAccentText: '#000000',
    accentText: '#F2B054',
    accentBorder: '#E69D37',
    accentSubtleBg: '#3E2C14',
  },
  {
    label: 'Signal-Koralle Light',
    hueAngle: 12,
    mode: 'light',
    accentFill: '#D33912',
    onAccentText: '#FFFFFF',
    accentText: '#C33411',
    accentBorder: '#C73B19',
    accentSubtleBg: '#FAEAE6',
  },
  {
    label: 'Signal-Koralle Dark',
    hueAngle: 12,
    mode: 'dark',
    accentFill: '#E13D14',
    onAccentText: '#000000',
    accentText: '#F27454',
    accentBorder: '#E65A37',
    accentSubtleBg: '#3E1C14',
  },
  {
    label: 'Karmin / Rubin Light',
    hueAngle: 338,
    mode: 'light',
    accentFill: '#D31259',
    onAccentText: '#FFFFFF',
    accentText: '#CA1255',
    accentBorder: '#D11A5D',
    accentSubtleBg: '#FAE6ED',
  },
  {
    label: 'Karmin / Rubin Dark',
    hueAngle: 338,
    mode: 'dark',
    accentFill: '#E1145F',
    onAccentText: '#FFFFFF',
    accentText: '#F2548E',
    accentBorder: '#E94B85',
    accentSubtleBg: '#3E1423',
  },
  {
    label: 'Extreme 55° Light',
    hueAngle: 55,
    mode: 'light',
    accentFill: '#D3C312',
    onAccentText: '#000000',
    accentText: '#776D0A',
    accentBorder: '#776F0F',
    accentSubtleBg: '#FAF8E6',
  },
  {
    label: 'Extreme 55° Dark',
    hueAngle: 55,
    mode: 'dark',
    accentFill: '#E1D014',
    onAccentText: '#000000',
    accentText: '#F2E554',
    accentBorder: '#E6D837',
    accentSubtleBg: '#3E3A14',
  },
] as const;

describe('hueEngine', () => {
  it('satisfies WCAG contrast thresholds across all 720 states (0..359° × light/dark)', () => {
    const modes: readonly ColorMode[] = ['light', 'dark'];
    let checked = 0;

    for (const mode of modes) {
      for (let hue = 0; hue < 360; hue += 1) {
        const tokens = deriveAccentTokens(hue, mode);
        expect(tokens.hueAngle).toBe(hue);
        expect(tokens.accentFill).toMatch(HEX_COLOR_RE);
        expect(tokens.accentText).toMatch(HEX_COLOR_RE);
        expect(tokens.accentBorder).toMatch(HEX_COLOR_RE);
        expect(tokens.accentSubtleBg).toMatch(HEX_COLOR_RE);

        const contrasts = computeAccentContrasts(tokens, mode);
        expect(contrasts.onAccentTextContrast).toBeGreaterThanOrEqual(4.58);
        expect(contrasts.accentTextMinContrast).toBeGreaterThanOrEqual(4.7);
        expect(contrasts.accentBorderMinContrast).toBeGreaterThanOrEqual(4.6);
        expect(contrasts.inkOnSubtleBgContrast).toBeGreaterThanOrEqual(9.42);
        checked += 1;
      }
    }

    expect(checked).toBe(720);
  });

  it('matches all 12 DESIGN.md §3.3 preset rows and extreme 55° edge case exactly', () => {
    for (const fixture of PRESET_FIXTURES) {
      const tokens = deriveAccentTokens(fixture.hueAngle, fixture.mode);
      expect(tokens, fixture.label).toEqual({
        hueAngle: fixture.hueAngle,
        accentFill: fixture.accentFill,
        onAccentText: fixture.onAccentText,
        accentText: fixture.accentText,
        accentBorder: fixture.accentBorder,
        accentSubtleBg: fixture.accentSubtleBg,
      });
    }
  });

  it('excludes violet/indigo range (245°–285°) from curated presets and defaults to 215°', () => {
    expect(DEFAULT_HUE_ANGLE).toBe(215);
    expect(HUE_PRESETS).toHaveLength(6);
    const defaultPreset = HUE_PRESETS.find((preset) => preset.isDefault);
    expect(defaultPreset?.hueAngle).toBe(215);

    for (const preset of HUE_PRESETS) {
      expect(preset.hueAngle < 245 || preset.hueAngle > 285).toBe(true);
    }
  });

  it('normalizes invalid, negative, overflow, and fractional hue angles safely', () => {
    expect(normalizeHueAngle(Number.NaN)).toBe(215);
    expect(normalizeHueAngle(Number.POSITIVE_INFINITY)).toBe(215);
    expect(normalizeHueAngle(Number.NEGATIVE_INFINITY)).toBe(215);
    expect(normalizeHueAngle(undefined)).toBe(215);
    expect(normalizeHueAngle(null)).toBe(215);
    expect(normalizeHueAngle('215')).toBe(215);

    expect(normalizeHueAngle(-1)).toBe(359);
    expect(normalizeHueAngle(-15)).toBe(345);
    expect(normalizeHueAngle(360)).toBe(0);
    expect(normalizeHueAngle(725)).toBe(5);
    expect(normalizeHueAngle(215.4)).toBe(215);
    expect(normalizeHueAngle(215.6)).toBe(216);
    expect(Object.is(normalizeHueAngle(-0), 0)).toBe(true);
  });

  it('throws RangeError on invalid hex input in relativeLuminance', () => {
    expect(() => relativeLuminance('#FFF')).toThrow(RangeError);
    expect(() => relativeLuminance('#ZZZZZZ')).toThrow(RangeError);
  });
});
