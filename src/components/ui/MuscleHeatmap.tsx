import * as Haptics from 'expo-haptics';
import { X } from 'lucide-react-native';
import React, { useCallback } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { G, Path } from 'react-native-svg';

import { MUSCLE_LABELS_DE, type MuscleGroup15 } from '@/domain/muscles';
import { radii, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

import { MuscleChip } from './Badges';

export type MuscleGroup = MuscleGroup15;
export type MuscleHeatmapSize = 'sm' | 'md' | 'lg';

const SILHOUETTE_PRESET_DIMENSIONS: Readonly<
  Record<MuscleHeatmapSize, { width: number; height: number }>
> = {
  sm: { width: 152, height: 126 },
  md: { width: 224, height: 186 },
  lg: { width: 264, height: 220 },
};

/**
 * Mirrors an SVG path string containing absolute M/L/C/Q/Z commands across `axisX`.
 * Keeps bilateral anatomy 100% symmetric without relying on platform SVG transforms.
 */
function mirrorPathX(path: string, axisX: number): string {
  const tokens = path.match(/[MLCQZmlcqz]|-?\d*\.?\d+/g);
  if (!tokens) return path;

  const out: string[] = [];
  let cmd = '';
  let coordIdx = 0;

  for (const token of tokens) {
    if (/^[MLCQZmlcqz]$/.test(token)) {
      cmd = token;
      coordIdx = 0;
      out.push(token);
      continue;
    }
    const num = Number(token);
    if (cmd === 'M' || cmd === 'L' || cmd === 'C' || cmd === 'Q') {
      const isX = coordIdx % 2 === 0;
      const val = isX ? Math.round((2 * axisX - num) * 10) / 10 : num;
      out.push(String(val));
      coordIdx += 1;
    } else {
      out.push(token);
    }
  }
  return out.join(' ');
}

/**
 * Translates all X coordinates of an absolute M/L/C/Q/Z path by `dx`.
 */
function shiftPathX(path: string, dx: number): string {
  const tokens = path.match(/[MLCQZmlcqz]|-?\d*\.?\d+/g);
  if (!tokens) return path;

  const out: string[] = [];
  let cmd = '';
  let coordIdx = 0;

  for (const token of tokens) {
    if (/^[MLCQZmlcqz]$/.test(token)) {
      cmd = token;
      coordIdx = 0;
      out.push(token);
      continue;
    }
    const num = Number(token);
    if (cmd === 'M' || cmd === 'L' || cmd === 'C' || cmd === 'Q') {
      const isX = coordIdx % 2 === 0;
      const val = isX ? Math.round((num + dx) * 10) / 10 : num;
      out.push(String(val));
      coordIdx += 1;
    } else {
      out.push(token);
    }
  }
  return out.join(' ');
}

const FRONT_CX = 55;
const BACK_CX = 165;
const BACK_DX = BACK_CX - FRONT_CX;

// Clean athletic human silhouette (head + continuous body contour) inspired by MoveKit.
const FRONT_HEAD_PATH =
  'M55 7 C60 7 63.5 11.2 63.2 17 C63 22 59.8 26.2 55 26.8 C50.2 26.2 47 22 46.8 17 C46.5 11.2 50 7 55 7 Z';
const BACK_HEAD_PATH = shiftPathX(FRONT_HEAD_PATH, BACK_DX);

const FRONT_BODY_SHELL_PATH =
  'M50.5 26.5 L50.5 31.2 C47 33.2 42 34.8 36.5 36.2 C31 37.8 28.4 42.5 28.6 49.5 C26.6 55.5 26 62 26.8 69.5 C24.6 76 23 83.8 22.5 92.2 C20.8 95 19.6 99 20.4 103.5 C21.2 106.2 23.5 106.5 24.8 104 C25.6 101 26.6 97.5 27.5 93.8 C30.4 86.2 32.8 78.2 34.4 70.5 C36.2 64.5 37.5 58 38.4 53.2 C39.4 61 40.6 69.5 41.4 77.2 C40.4 81.8 39 85.2 38.4 89.2 C36 98.5 35.8 111.5 38.8 125.2 C39.4 128.8 39.2 132 38.5 135.5 C36.4 143.5 37 154 40.2 166.5 C38.8 170 37.8 173.8 38.8 176.2 C40.2 178 44.8 178 46.5 175.8 C47.6 173.8 47.4 169.8 46.8 166.5 C48.8 155 49.6 144.8 48.2 135.5 C47.6 132 47.6 128.8 48.8 125.5 C51.2 116 52.8 104 54.4 94.5 L55.6 94.5 C57.2 104 58.8 116 61.2 125.5 C62.4 128.8 62.4 132 61.8 135.5 C60.4 144.8 61.2 155 63.2 166.5 C62.6 169.8 62.4 173.8 63.5 175.8 C65.2 178 69.8 178 71.2 176.2 C72.2 173.8 71.2 170 69.8 166.5 C73 154 73.6 143.5 71.5 135.5 C70.8 132 70.6 128.8 71.2 125.2 C74.2 111.5 74 98.5 71.6 89.2 C71 85.2 69.6 81.8 68.6 77.2 C69.4 69.5 70.6 61 71.6 53.2 C72.5 58 73.8 64.5 75.6 70.5 C77.2 78.2 79.6 86.2 82.5 93.8 C83.4 97.5 84.4 101 85.2 104 C86.5 106.5 88.8 106.2 89.6 103.5 C90.4 99 89.2 95 87.5 92.2 C87 83.8 85.4 76 83.2 69.5 C84 62 83.4 55.5 81.4 49.5 C81.6 42.5 79 37.8 73.5 36.2 C68 34.8 63 33.2 59.5 31.2 L59.5 26.5 Z';
const BACK_BODY_SHELL_PATH = shiftPathX(FRONT_BODY_SHELL_PATH, BACK_DX);

// Front anatomical muscle regions (left side defined, right side mirrored across FRONT_CX = 55)
const FRONT_TRAP_L = 'M50.5 31.4 C47 33.4 43 35.1 39 36.4 L43.4 38.4 C47.2 37.3 50.2 35.4 52.2 33.2 Z';
const FRONT_SIDE_DELT_L = 'M36.8 36.6 C31.6 38.2 29.2 42.6 29.6 49.4 L33.6 49.6 C34 45 35.6 41.2 38.8 38.8 Z';
const FRONT_FRONT_DELT_L = 'M39.2 38.8 C36 41.2 34.4 45 34 49.6 L38.6 51.2 C40 46.8 41.4 42.2 43 38.8 Z';
const FRONT_CHEST_L = 'M43.4 38.8 C47 38.2 51.4 39.2 54.3 41.2 L54.3 54.4 C49.4 55.8 43 54.8 39.4 51.4 C40.4 46.8 41.6 42.2 43.4 38.8 Z';
const FRONT_BICEPS_L = 'M29.8 50.8 C27.8 55.5 27.2 61.5 28 68.5 L34.2 68.5 C35.6 62.6 36.4 56.8 37.2 52.2 Z';
const FRONT_FOREARM_L = 'M27.8 70.2 C25.4 76.2 23.8 83.6 23.4 91.6 L27.8 92 C30.2 85 32.6 77.6 34 70.2 Z';
const FRONT_ABS_L_TOP = 'M48 56.6 C50.2 56.8 52.4 56.8 54.3 56.5 L54.3 63.4 C52.2 63.8 50 63.8 48 63.2 Z';
const FRONT_ABS_L_MID = 'M48.2 64.8 C50.2 65.2 52.4 65.2 54.3 64.9 L54.3 72 C52.2 72.4 50.2 72.4 48.5 71.8 Z';
const FRONT_ABS_L_LOW = 'M48.8 73.4 C50.5 73.8 52.5 73.8 54.3 73.5 L54.3 83.8 C52 83 50 81.4 49.2 79 Z';
const FRONT_OBLIQUE_L = 'M41.4 56 C43.2 56.6 45.2 57 46.8 57.2 L47.2 79.4 C45.2 78.4 43.2 76.6 42.4 74 C41.8 68.2 41.2 62 41.4 56 Z';
const FRONT_QUAD_L = 'M39.8 87.2 C36.8 96.4 36.4 109.6 39.4 123.8 C41.6 126.6 46 126.8 48.4 124.2 C50.8 115 52.4 103 53.5 92.6 C49.4 89.8 44.6 87.8 39.8 87.2 Z';
const FRONT_CALF_L = 'M39.4 135.4 C37.2 143.2 37.8 153.2 41 164.6 L46 164.6 C48 154.2 48.8 144.4 47.4 135.4 C44.8 134.2 41.8 134.2 39.4 135.4 Z';

// Subtle non-interactive anatomical detail accents (collarbone + knees)
const FRONT_DETAIL_PATHS = [
  'M45.5 37.4 Q50.2 38.6 54 39.4',
  'M64.5 37.4 Q59.8 38.6 56 39.4',
  'M41.5 129.2 Q44.2 131 46.8 129.2',
  'M68.5 129.2 Q65.8 131 63.2 129.2',
];

// Back anatomical muscle regions (left side defined, right side mirrored across BACK_CX = 165)
const BACK_UPPER_BACK =
  'M160.2 31.4 L169.8 31.4 C173.6 34 178.2 36.4 181.2 38.6 C178.4 44.4 174 50.6 165 56.8 C156 50.6 151.6 44.4 148.8 38.6 C151.8 36.4 156.4 34 160.2 31.4 Z';
const BACK_REAR_DELT_L = 'M147.2 38.2 C141.4 39.8 139.2 44.2 139.6 50.6 L146.4 50.2 C148 45.8 149 41.8 147.2 38.2 Z';
const BACK_LATS_L = 'M148.2 51.6 C147.6 58.6 149.4 66.8 153 73.2 L158.8 70 C159.2 63.8 158 58.2 154.6 52.8 Z';
const BACK_LOWER_BACK_L = 'M159.6 58.8 L164.3 58.8 L164.3 79.6 C160.6 79 156.4 77.6 154.2 74.6 C156.8 70.6 158.6 64.6 159.6 58.8 Z';
const BACK_TRICEPS_L = 'M139.8 52 C137.8 57 137.2 63 138 69.2 L144.4 69.2 C145.6 63.2 146.2 57.6 146.6 52 Z';
const BACK_FOREARM_L = 'M137.8 70.8 C135.4 76.8 133.8 84 133.4 91.6 L137.8 92 C140.2 85 142.6 77.8 144 70.8 Z';
const BACK_GLUTES_L = 'M151 81.4 C147.8 85.4 147.4 93 150.6 98.2 C154.6 100.2 161 99.2 164.3 95 L164.3 82.4 C160 81.6 155.2 81 151 81.4 Z';
const BACK_HAMSTRING_L = 'M149.8 100.2 C147.4 107.6 147.8 117.4 150.2 126.4 C153 128 157 128 159.4 126 C161.6 117.2 162.8 108.2 163.2 99.4 C158.8 101.4 154 101.6 149.8 100.2 Z';
const BACK_CALF_L = 'M149.6 134.8 C147 141.8 147.4 150.2 151 164.6 L156 164.6 C159 151.2 159.8 142.4 157.8 134.8 C155.4 133.4 152 133.4 149.6 134.8 Z';

const BACK_DETAIL_PATHS = [
  'M165 36 L165 78',
  'M151.8 130 Q154.2 131.5 156.8 130',
  'M178.2 130 Q175.8 131.5 173.2 130',
];

const FRONT_MUSCLE_PATHS: readonly {
  muscle: MuscleGroup15;
  paths: readonly string[];
}[] = [
  {
    muscle: 'upper_back',
    paths: [FRONT_TRAP_L, mirrorPathX(FRONT_TRAP_L, FRONT_CX)],
  },
  {
    muscle: 'side_delts',
    paths: [FRONT_SIDE_DELT_L, mirrorPathX(FRONT_SIDE_DELT_L, FRONT_CX)],
  },
  {
    muscle: 'front_delts',
    paths: [FRONT_FRONT_DELT_L, mirrorPathX(FRONT_FRONT_DELT_L, FRONT_CX)],
  },
  {
    muscle: 'chest',
    paths: [FRONT_CHEST_L, mirrorPathX(FRONT_CHEST_L, FRONT_CX)],
  },
  {
    muscle: 'biceps',
    paths: [FRONT_BICEPS_L, mirrorPathX(FRONT_BICEPS_L, FRONT_CX)],
  },
  {
    muscle: 'forearms',
    paths: [FRONT_FOREARM_L, mirrorPathX(FRONT_FOREARM_L, FRONT_CX)],
  },
  {
    muscle: 'abs',
    paths: [
      FRONT_ABS_L_TOP,
      mirrorPathX(FRONT_ABS_L_TOP, FRONT_CX),
      FRONT_ABS_L_MID,
      mirrorPathX(FRONT_ABS_L_MID, FRONT_CX),
      FRONT_ABS_L_LOW,
      mirrorPathX(FRONT_ABS_L_LOW, FRONT_CX),
      FRONT_OBLIQUE_L,
      mirrorPathX(FRONT_OBLIQUE_L, FRONT_CX),
    ],
  },
  {
    muscle: 'quads',
    paths: [FRONT_QUAD_L, mirrorPathX(FRONT_QUAD_L, FRONT_CX)],
  },
  {
    muscle: 'calves',
    paths: [FRONT_CALF_L, mirrorPathX(FRONT_CALF_L, FRONT_CX)],
  },
];

const BACK_MUSCLE_PATHS: readonly {
  muscle: MuscleGroup15;
  paths: readonly string[];
}[] = [
  {
    muscle: 'upper_back',
    paths: [BACK_UPPER_BACK],
  },
  {
    muscle: 'rear_delts',
    paths: [BACK_REAR_DELT_L, mirrorPathX(BACK_REAR_DELT_L, BACK_CX)],
  },
  {
    muscle: 'lats',
    paths: [BACK_LATS_L, mirrorPathX(BACK_LATS_L, BACK_CX)],
  },
  {
    muscle: 'lower_back',
    paths: [BACK_LOWER_BACK_L, mirrorPathX(BACK_LOWER_BACK_L, BACK_CX)],
  },
  {
    muscle: 'triceps',
    paths: [BACK_TRICEPS_L, mirrorPathX(BACK_TRICEPS_L, BACK_CX)],
  },
  {
    muscle: 'forearms',
    paths: [BACK_FOREARM_L, mirrorPathX(BACK_FOREARM_L, BACK_CX)],
  },
  {
    muscle: 'glutes',
    paths: [BACK_GLUTES_L, mirrorPathX(BACK_GLUTES_L, BACK_CX)],
  },
  {
    muscle: 'hamstrings',
    paths: [BACK_HAMSTRING_L, mirrorPathX(BACK_HAMSTRING_L, BACK_CX)],
  },
  {
    muscle: 'calves',
    paths: [BACK_CALF_L, mirrorPathX(BACK_CALF_L, BACK_CX)],
  },
];

export interface MuscleSilhouetteProps {
  primarySet: ReadonlySet<MuscleGroup15>;
  secondarySet: ReadonlySet<MuscleGroup15>;
  /** Optional normalized load intensity map `(0, 1]` to scale saturation per muscle. */
  muscleIntensities?: Readonly<Partial<Record<MuscleGroup15, number>>>;
  baseFill: string;
  primaryFill: string;
  secondaryFill: string;
  secondaryOpacity?: number;
  secondaryStroke?: string;
  outlineStroke: string;
  width?: number;
  height?: number;
  /** Optional exclusive selected muscle (for interactive filter mode). */
  selectedMuscle?: MuscleGroup15 | null;
  /** Optional tap handler for interactive muscle selection. */
  onSelectMuscle?: (muscle: MuscleGroup15 | null) => void;
  /** Optional explicit fill color for the selected muscle (defaults to `primaryFill`). */
  selectedFill?: string;
  /** Optional explicit stroke color for the selected muscle. */
  selectedStroke?: string;
}

/**
 * Refined front & back anatomical SVG muscle silhouette covering all 15
 * `MuscleGroup15` zones in a clean MoveKit-inspired aesthetic.
 * Reused by `MuscleHeatmap`, `ExerciseDetailSheet`, `StoryStickers`,
 * exercise picker filter, and workout template cards.
 */
export function MuscleSilhouette({
  primarySet,
  secondarySet,
  muscleIntensities,
  baseFill,
  primaryFill,
  secondaryFill,
  secondaryOpacity = 0.36,
  secondaryStroke,
  outlineStroke,
  width = 224,
  height = 186,
  selectedMuscle = null,
  onSelectMuscle,
  selectedFill,
  selectedStroke,
}: MuscleSilhouetteProps) {
  const isInteractive = Boolean(onSelectMuscle);

  const handlePressMuscle = useCallback(
    (muscle: MuscleGroup15) => {
      if (!onSelectMuscle) return;
      void Haptics.selectionAsync().catch(() => undefined);
      onSelectMuscle(selectedMuscle === muscle ? null : muscle);
    },
    [onSelectMuscle, selectedMuscle],
  );

  const styleFor = (m: MuscleGroup15) => {
    const isSelected = selectedMuscle === m;
    if (isSelected) {
      return {
        fill: selectedFill ?? primaryFill,
        fillOpacity: 1,
        stroke: selectedStroke ?? outlineStroke,
        strokeWidth: 1.15,
      };
    }
    if (muscleIntensities) {
      const rawIntensity = muscleIntensities[m];
      if (typeof rawIntensity === 'number' && rawIntensity > 0) {
        const clamped = Math.min(1, Math.max(0.05, rawIntensity));
        const fillOpacity = 0.16 + 0.84 * Math.pow(clamped, 0.85);
        return {
          fill: primaryFill,
          fillOpacity: selectedMuscle ? fillOpacity * 0.55 : fillOpacity,
          stroke: outlineStroke,
          strokeWidth: 0.5,
          strokeOpacity: 0.38 + 0.32 * clamped,
        };
      }
      return {
        fill: baseFill,
        fillOpacity: selectedMuscle ? 0.65 : 0.92,
        stroke: outlineStroke,
        strokeWidth: 0.55,
        strokeOpacity: 0.55,
      };
    }
    if (primarySet.has(m)) {
      return {
        fill: primaryFill,
        fillOpacity: selectedMuscle ? 0.55 : 0.96,
        stroke: outlineStroke,
        strokeWidth: 0.45,
        strokeOpacity: 0.35,
      };
    }
    if (secondarySet.has(m)) {
      return {
        fill: secondaryFill,
        fillOpacity: selectedMuscle ? secondaryOpacity * 0.6 : secondaryOpacity,
        stroke: secondaryStroke ?? outlineStroke,
        strokeWidth: 0.65,
        strokeOpacity: 0.75,
      };
    }
    return {
      fill: baseFill,
      fillOpacity: selectedMuscle ? 0.65 : 0.92,
      stroke: outlineStroke,
      strokeWidth: 0.55,
      strokeOpacity: 0.55,
    };
  };

  const renderZones = (
    zones: readonly { muscle: MuscleGroup15; paths: readonly string[] }[],
    keyPrefix: string,
  ) =>
    zones.map(({ muscle, paths }) => {
      const visual = styleFor(muscle);
      return (
        <G
          key={`${keyPrefix}-${muscle}`}
          onPress={isInteractive ? () => handlePressMuscle(muscle) : undefined}
        >
          {paths.map((d, idx) => (
            <Path
              key={`${keyPrefix}-${muscle}-${idx}`}
              d={d}
              strokeLinejoin="round"
              strokeLinecap="round"
              {...visual}
            />
          ))}
          {/* Subtle enlarged invisible hit area in interactive mode for small muscles */}
          {isInteractive
            ? paths.map((d, idx) => (
                <Path
                  key={`${keyPrefix}-${muscle}-hit-${idx}`}
                  d={d}
                  fill="transparent"
                  stroke="transparent"
                  strokeWidth={6}
                />
              ))
            : null}
        </G>
      );
    });

  return (
    <Svg width={width} height={height} viewBox="0 0 220 184">
      {/* FRONT FIGURE */}
      <G>
        <Path
          d={FRONT_HEAD_PATH}
          fill={baseFill}
          stroke={outlineStroke}
          strokeWidth={1.05}
        />
        <Path
          d={FRONT_BODY_SHELL_PATH}
          fill={baseFill}
          fillOpacity={0.55}
          stroke={outlineStroke}
          strokeWidth={1.05}
          strokeLinejoin="round"
        />
        {renderZones(FRONT_MUSCLE_PATHS, 'front')}
        {FRONT_DETAIL_PATHS.map((d, idx) => (
          <Path
            key={`front-detail-${idx}`}
            d={d}
            fill="none"
            stroke={outlineStroke}
            strokeWidth={0.65}
            strokeOpacity={0.4}
            strokeLinecap="round"
          />
        ))}
      </G>

      {/* BACK FIGURE */}
      <G>
        <Path
          d={BACK_HEAD_PATH}
          fill={baseFill}
          stroke={outlineStroke}
          strokeWidth={1.05}
        />
        <Path
          d={BACK_BODY_SHELL_PATH}
          fill={baseFill}
          fillOpacity={0.55}
          stroke={outlineStroke}
          strokeWidth={1.05}
          strokeLinejoin="round"
        />
        {renderZones(BACK_MUSCLE_PATHS, 'back')}
        {BACK_DETAIL_PATHS.map((d, idx) => (
          <Path
            key={`back-detail-${idx}`}
            d={d}
            fill="none"
            stroke={outlineStroke}
            strokeWidth={0.65}
            strokeOpacity={0.35}
            strokeLinecap="round"
          />
        ))}
      </G>
    </Svg>
  );
}

export interface MuscleHeatmapProps {
  primaryMuscles?: readonly MuscleGroup15[];
  secondaryMuscles?: readonly MuscleGroup15[];
  /** Optional normalized load intensity map `(0, 1]` to scale saturation per muscle. */
  muscleIntensities?: Readonly<Partial<Record<MuscleGroup15, number>>>;
  /** Compact mode for template cards & tight headers (hides chip lists & legend by default). */
  compact?: boolean;
  /** Size preset for the front/back silhouette ('sm' | 'md' | 'lg'). Defaults to 'sm' when compact, 'md' otherwise. */
  size?: MuscleHeatmapSize;
  /** Show "Vorderseite / Rückseite" labels under the figures. Defaults to !compact. */
  showSideLabels?: boolean;
  /** Show Primär/Sekundär legend. Defaults to !compact && !interactive. */
  showLegend?: boolean;
  /** Show a compact intensity gradient bar ("Wenig → Viel") when `muscleIntensities` is provided. */
  showIntensityScale?: boolean;
  /** Show Primäre / Sekundäre Muskeln chip lists below the card. Defaults to !compact && !interactive. */
  showLists?: boolean;
  /** Enable exclusive tap-to-filter mode on muscle zones. Auto-enabled when `onSelectMuscle` is provided unless explicitly false. */
  interactive?: boolean;
  /** Currently selected muscle in exclusive filter mode. */
  selectedMuscle?: MuscleGroup15 | null;
  /** Called when a muscle is tapped. Tapping the already-selected muscle calls `onSelectMuscle(null)`. */
  onSelectMuscle?: (muscle: MuscleGroup15 | null) => void;
  /** Optional custom SVG width override. */
  width?: number;
  /** Optional custom SVG height override. */
  height?: number;
}

const EMPTY_MUSCLES: readonly MuscleGroup15[] = [];
const INTENSITY_SWATCH_OPACITIES = [0.22, 0.42, 0.62, 0.82, 1.0] as const;

/**
 * Front/back anatomical muscle heatmap supporting:
 * - Full detail view (ExerciseDetailSheet) with legend & labeled German muscle lists
 * - Compact card preview (template cards & summaries)
 * - Volume-weighted saturation mode via `muscleIntensities`
 * - Interactive exclusive muscle filter mode (Exercise Picker)
 */
export function MuscleHeatmap({
  primaryMuscles = EMPTY_MUSCLES,
  secondaryMuscles = EMPTY_MUSCLES,
  muscleIntensities,
  compact = false,
  size,
  showSideLabels,
  showLegend,
  showIntensityScale = false,
  showLists,
  interactive,
  selectedMuscle = null,
  onSelectMuscle,
  width,
  height,
}: MuscleHeatmapProps) {
  const { tokens } = useTheme();

  const isInteractive = interactive ?? Boolean(onSelectMuscle);
  const resolvedSize: MuscleHeatmapSize = size ?? (compact ? 'sm' : 'md');
  const dims = SILHOUETTE_PRESET_DIMENSIONS[resolvedSize];
  const svgWidth = width ?? dims.width;
  const svgHeight = height ?? dims.height;

  const shouldShowSideLabels = showSideLabels ?? !compact;
  const shouldShowLegend = showLegend ?? (!compact && !isInteractive);
  const shouldShowLists = showLists ?? (!compact && !isInteractive);

  const primarySet = new Set<MuscleGroup15>(primaryMuscles);
  const secondarySet = new Set<MuscleGroup15>(
    secondaryMuscles.filter((m) => !primarySet.has(m)),
  );
  const uniqueSecondary = Array.from(secondarySet);

  const handleSelect = useCallback(
    (next: MuscleGroup15 | null) => {
      if (!isInteractive || !onSelectMuscle) return;
      onSelectMuscle(next);
    },
    [isInteractive, onSelectMuscle],
  );

  const handleClearSelection = useCallback(() => {
    if (!isInteractive || !onSelectMuscle || !selectedMuscle) return;
    void Haptics.selectionAsync().catch(() => undefined);
    onSelectMuscle(null);
  }, [isInteractive, onSelectMuscle, selectedMuscle]);

  if (compact && !shouldShowLegend && !shouldShowLists && !isInteractive) {
    return (
      <View style={styles.compactWrap}>
        <MuscleSilhouette
          primarySet={primarySet}
          secondarySet={secondarySet}
          muscleIntensities={muscleIntensities}
          baseFill={tokens.inset}
          primaryFill={tokens.accent.accentFill}
          secondaryFill={tokens.accent.accentFill}
          secondaryOpacity={0.34}
          secondaryStroke={tokens.accent.accentBorder}
          outlineStroke={tokens.hairlineStrong}
          width={svgWidth}
          height={svgHeight}
          selectedMuscle={selectedMuscle}
          selectedFill={tokens.accent.accentFill}
          selectedStroke={tokens.accent.accentBorder}
        />
        {shouldShowSideLabels ? (
          <View style={[styles.sideLabels, { width: svgWidth }]}>
            <Text style={[styles.sideLabel, { color: tokens.inkMuted }]}>
              Vorne
            </Text>
            <Text style={[styles.sideLabel, { color: tokens.inkMuted }]}>
              Hinten
            </Text>
          </View>
        ) : null}
        {showIntensityScale && muscleIntensities ? (
          <View style={styles.intensityScaleRow}>
            <Text style={[styles.intensityLabel, { color: tokens.inkMuted }]}>
              Wenig
            </Text>
            <View style={styles.intensitySwatches}>
              {INTENSITY_SWATCH_OPACITIES.map((op) => (
                <View
                  key={op}
                  style={[
                    styles.intensitySwatch,
                    { backgroundColor: tokens.accent.accentFill, opacity: op },
                  ]}
                />
              ))}
            </View>
            <Text style={[styles.intensityLabel, { color: tokens.inkMuted }]}>
              Viel
            </Text>
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.heatmapCard,
          compact && styles.heatmapCardCompact,
          {
            backgroundColor: tokens.inset,
            borderColor: tokens.hairline,
          },
        ]}
      >
        <View style={styles.svgWrap}>
          <MuscleSilhouette
            primarySet={primarySet}
            secondarySet={secondarySet}
            muscleIntensities={muscleIntensities}
            baseFill={tokens.card}
            primaryFill={tokens.accent.accentFill}
            secondaryFill={tokens.accent.accentFill}
            secondaryOpacity={0.36}
            secondaryStroke={tokens.accent.accentBorder}
            outlineStroke={tokens.hairlineStrong}
            width={svgWidth}
            height={svgHeight}
            selectedMuscle={selectedMuscle}
            onSelectMuscle={isInteractive ? handleSelect : undefined}
            selectedFill={tokens.accent.accentFill}
            selectedStroke={tokens.accent.accentBorder}
          />
          {shouldShowSideLabels ? (
            <View style={[styles.sideLabels, { width: svgWidth }]}>
              <Text style={[styles.sideLabel, { color: tokens.inkSecondary }]}>
                Vorderseite
              </Text>
              <Text style={[styles.sideLabel, { color: tokens.inkSecondary }]}>
                Rückseite
              </Text>
            </View>
          ) : null}
        </View>

        {isInteractive ? (
          <View style={styles.interactiveFooter}>
            {selectedMuscle ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Filter ${MUSCLE_LABELS_DE[selectedMuscle]} zurücksetzen`}
                onPress={handleClearSelection}
                style={({ pressed }) => [
                  styles.selectedPill,
                  {
                    backgroundColor: tokens.accent.accentSubtleBg,
                    borderColor: tokens.accent.accentBorder,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.selectedPillText,
                    { color: tokens.accent.accentText },
                  ]}
                >
                  {MUSCLE_LABELS_DE[selectedMuscle]}
                </Text>
                <X size={13} strokeWidth={2} color={tokens.accent.accentText} />
              </Pressable>
            ) : (
              <Text style={[styles.filterHint, { color: tokens.inkMuted }]}>
                Muskel antippen zum Filtern
              </Text>
            )}
          </View>
        ) : null}

        {shouldShowLegend ? (
          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View
                style={[
                  styles.legendDot,
                  { backgroundColor: tokens.accent.accentFill },
                ]}
              />
              <Text style={[styles.legendText, { color: tokens.ink }]}>
                Primär
              </Text>
            </View>
            <View style={styles.legendItem}>
              <View
                style={[
                  styles.legendDot,
                  {
                    backgroundColor: tokens.accent.accentSubtleBg,
                    borderColor: tokens.accent.accentBorder,
                    borderWidth: 1,
                  },
                ]}
              />
              <Text style={[styles.legendText, { color: tokens.ink }]}>
                Sekundär
              </Text>
            </View>
          </View>
        ) : null}
      </View>

      {shouldShowLists ? (
        <>
          <View style={styles.listSection}>
            <Text style={[styles.sectionLabel, { color: tokens.ink }]}>
              Primäre Muskeln
            </Text>
            {primaryMuscles.length > 0 ? (
              <View style={styles.chipWrap}>
                {primaryMuscles.map((m) => (
                  <MuscleChip key={m} label={MUSCLE_LABELS_DE[m]} selected />
                ))}
              </View>
            ) : (
              <Text style={[styles.emptyText, { color: tokens.inkMuted }]}>
                Keine angegeben
              </Text>
            )}
          </View>

          <View style={styles.listSection}>
            <Text style={[styles.sectionLabel, { color: tokens.ink }]}>
              Sekundäre Muskeln
            </Text>
            {uniqueSecondary.length > 0 ? (
              <View style={styles.chipWrap}>
                {uniqueSecondary.map((m) => (
                  <MuscleChip key={m} label={MUSCLE_LABELS_DE[m]} />
                ))}
              </View>
            ) : (
              <Text style={[styles.emptyText, { color: tokens.inkMuted }]}>
                Keine
              </Text>
            )}
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.sm,
  },
  compactWrap: {
    alignItems: 'center',
    gap: 2,
  },
  heatmapCard: {
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    alignItems: 'center',
    gap: spacing.xs,
  },
  heatmapCardCompact: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  svgWrap: {
    alignItems: 'center',
    gap: 4,
  },
  sideLabels: {
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  sideLabel: {
    ...typography.caption,
  },
  interactiveFooter: {
    minHeight: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  selectedPillText: {
    ...typography.caption,
  },
  filterHint: {
    ...typography.caption,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    paddingTop: 2,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: radii.full,
  },
  legendText: {
    ...typography.caption,
  },
  listSection: {
    gap: 6,
  },
  sectionLabel: {
    ...typography.label,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  emptyText: {
    ...typography.caption,
  },
  intensityScaleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 6,
  },
  intensitySwatches: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  intensitySwatch: {
    width: 14,
    height: 6,
    borderRadius: 2,
  },
  intensityLabel: {
    ...typography.badge,
  },
});
