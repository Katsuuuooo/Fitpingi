import { ArrowLeftRight, CalendarClock, Dumbbell, Moon } from 'lucide-react-native';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Polygon } from 'react-native-svg';

import type { SchedulePreviewDay } from '@/domain/planner/schedulePreview';
import {
  formatWeekdayShortDe,
  type ResolvedScheduleDay,
} from '@/domain/planner/scheduler';
import { radii, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

export interface ScheduleChangeGraphicProps {
  mode: 'swap' | 'shift';
  previewDays: readonly SchedulePreviewDay[];
  todayDate: string;
  targetDate?: string;
  shiftDays?: number;
}

function shortDateDe(iso: string): string {
  if (iso.length !== 10) return iso;
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
}

function compactSlotLabel(day: ResolvedScheduleDay): string {
  if (day.slotType === 'workout') {
    const raw = (day.templateName ?? 'Training').trim();
    return raw.length > 7 ? `${raw.slice(0, 6)}…` : raw;
  }
  if (day.status === 'manual_rest' || day.status === 'skipped') {
    return 'Spontan';
  }
  return 'Rest';
}

function fullSlotLabel(day: ResolvedScheduleDay): string {
  if (day.slotType === 'workout') {
    return day.templateName ?? 'Training';
  }
  if (day.status === 'manual_rest' || day.status === 'skipped') {
    return 'Spontaner Rest Day';
  }
  return 'Rest Day';
}

function isSpontaneousRest(day: ResolvedScheduleDay): boolean {
  return day.status === 'manual_rest' || day.status === 'skipped';
}

/**
 * Visual preview diagram for swapping two calendar days or rotating the cycle
 * by ±N days without creating a gap (Option A).
 */
export function ScheduleChangeGraphic({
  mode,
  previewDays,
  todayDate,
  targetDate,
  shiftDays = 0,
}: ScheduleChangeGraphicProps) {
  const { tokens } = useTheme();

  if (mode === 'swap' && targetDate) {
    const todayEntry =
      previewDays.find((d) => d.date === todayDate) ?? previewDays[0];
    const targetEntry = previewDays.find((d) => d.date === targetDate);

    if (todayEntry && targetEntry) {
      const renderCard = (
        dateLabel: string,
        day: ResolvedScheduleDay,
        highlight: boolean,
        roleTag?: string,
      ) => {
        const isWorkout = day.slotType === 'workout';
        const spontaneous = isSpontaneousRest(day);
        const bg = highlight
          ? tokens.accent.accentSubtleBg
          : spontaneous
            ? tokens.semantic.warning.subtleBg
            : tokens.inset;
        const border = highlight
          ? tokens.accent.accentBorder
          : spontaneous
            ? tokens.semantic.warning.border
            : tokens.hairlineStrong;
        const iconColor = highlight
          ? tokens.accent.accentText
          : spontaneous
            ? tokens.semantic.warning.fg
            : isWorkout
              ? tokens.ink
              : tokens.inkSecondary;

        return (
          <View
            style={[
              styles.swapCard,
              { backgroundColor: bg, borderColor: border },
            ]}
          >
            <View style={styles.swapCardTop}>
              <Text
                style={[
                  typography.monoCaption,
                  {
                    color: highlight
                      ? tokens.accent.accentText
                      : tokens.inkSecondary,
                  },
                ]}
              >
                {dateLabel}
              </Text>
              {roleTag ? (
                <View
                  style={[
                    styles.miniBadge,
                    {
                      backgroundColor: tokens.card,
                      borderColor: tokens.hairlineStrong,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.miniBadgeText,
                      { color: tokens.inkSecondary },
                    ]}
                  >
                    {roleTag}
                  </Text>
                </View>
              ) : null}
            </View>
            <View style={styles.swapCardBody}>
              {isWorkout ? (
                <Dumbbell size={16} strokeWidth={1.9} color={iconColor} />
              ) : (
                <Moon size={16} strokeWidth={1.9} color={iconColor} />
              )}
              <Text
                style={[
                  styles.swapCardTitle,
                  {
                    color: highlight ? tokens.inkBlack : tokens.ink,
                  },
                ]}
                numberOfLines={2}
              >
                {fullSlotLabel(day)}
              </Text>
            </View>
          </View>
        );
      };

      const targetLabel = `${formatWeekdayShortDe(targetDate)} ${shortDateDe(targetDate)}`;

      return (
        <View style={styles.container}>
          <View style={styles.sectionHeader}>
            <ArrowLeftRight
              size={14}
              strokeWidth={1.9}
              color={tokens.accent.accentText}
            />
            <Text style={[styles.sectionHeaderText, { color: tokens.inkSecondary }]}>
              VORHER
            </Text>
          </View>

          <View style={styles.swapRow}>
            {renderCard('Heute', todayEntry.before, false)}
            {renderCard(targetLabel, targetEntry.before, false)}
          </View>

          {/* Crossing double-swap SVG diagram */}
          <View style={styles.crossingWrap}>
            <Svg width="100%" height={44} viewBox="0 0 280 44">
              {/* Left top -> Right bottom */}
              <Path
                d="M 70 2 C 70 24, 210 20, 210 38"
                stroke={tokens.accent.accentText}
                strokeWidth={2.2}
                strokeLinecap="round"
                fill="none"
              />
              <Polygon
                points="204,33 216,33 210,42"
                fill={tokens.accent.accentText}
              />
              {/* Right top -> Left bottom */}
              <Path
                d="M 210 2 C 210 24, 70 20, 70 38"
                stroke={tokens.inkSecondary}
                strokeWidth={2}
                strokeDasharray="4 3"
                strokeLinecap="round"
                fill="none"
              />
              <Polygon
                points="64,33 76,33 70,42"
                fill={tokens.inkSecondary}
              />
            </Svg>
          </View>

          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionHeaderText, { color: tokens.accent.accentText }]}>
              NACHHER
            </Text>
          </View>

          <View style={styles.swapRow}>
            {renderCard('Heute', todayEntry.after, true, 'Neu')}
            {renderCard(targetLabel, targetEntry.after, true, 'Neu')}
          </View>

          {/* Compact 7-day strip highlighting only the two swapped days */}
          <View style={styles.stripSection}>
            <Text style={[styles.stripCaption, { color: tokens.inkMuted }]}>
              Übrige Tage bleiben unverändert:
            </Text>
            <View style={styles.stripRow}>
              {previewDays.map((item) => {
                const isSwapped =
                  item.date === todayDate || item.date === targetDate;
                const isWorkout = item.after.slotType === 'workout';
                return (
                  <View
                    key={item.date}
                    style={[
                      styles.stripTile,
                      {
                        backgroundColor: isSwapped
                          ? tokens.accent.accentSubtleBg
                          : tokens.inset,
                        borderColor: isSwapped
                          ? tokens.accent.accentBorder
                          : tokens.hairline,
                        opacity: isSwapped ? 1 : 0.72,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.stripWeekday,
                        {
                          color: isSwapped
                            ? tokens.accent.accentText
                            : tokens.inkMuted,
                        },
                      ]}
                    >
                      {formatWeekdayShortDe(item.date)}
                    </Text>
                    {isWorkout ? (
                      <Dumbbell
                        size={12}
                        strokeWidth={1.9}
                        color={isSwapped ? tokens.accent.accentText : tokens.inkSecondary}
                      />
                    ) : (
                      <Moon
                        size={12}
                        strokeWidth={1.9}
                        color={isSwapped ? tokens.accent.accentText : tokens.inkMuted}
                      />
                    )}
                    <Text
                      style={[
                        styles.stripLabel,
                        { color: isSwapped ? tokens.inkBlack : tokens.inkSecondary },
                      ]}
                      numberOfLines={1}
                    >
                      {compactSlotLabel(item.after)}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        </View>
      );
    }
  }

  // Shift mode: visual Vorher -> diagonal shift arrows -> Nachher lane graphic
  const count = previewDays.length;
  const isForward = shiftDays < 0; // -1 moves slots earlier (left)
  const absShift = Math.abs(shiftDays);
  const viewW = Math.max(1, count * 40);
  const isEdgeFilled = (idx: number): boolean => {
    if (absShift === 0) return false;
    if (isForward) {
      return idx >= count - absShift;
    }
    return idx < absShift;
  };

  return (
    <View style={styles.container}>
      <View style={styles.sectionHeader}>
        <CalendarClock
          size={14}
          strokeWidth={1.9}
          color={tokens.accent.accentText}
        />
        <Text style={[styles.sectionHeaderText, { color: tokens.inkSecondary }]}>
          VORHER
        </Text>
      </View>

      <View style={styles.stripRow}>
        {previewDays.map((item) => {
          const isWorkout = item.before.slotType === 'workout';
          const spontaneous = isSpontaneousRest(item.before);
          return (
            <View
              key={`before-${item.date}`}
              style={[
                styles.stripTile,
                {
                  backgroundColor: spontaneous
                    ? tokens.semantic.warning.subtleBg
                    : tokens.inset,
                  borderColor: spontaneous
                    ? tokens.semantic.warning.border
                    : tokens.hairlineStrong,
                },
              ]}
            >
              <Text style={[styles.stripWeekday, { color: tokens.inkMuted }]}>
                {formatWeekdayShortDe(item.date)}
              </Text>
              {isWorkout ? (
                <Dumbbell size={12} strokeWidth={1.85} color={tokens.ink} />
              ) : (
                <Moon
                  size={12}
                  strokeWidth={1.85}
                  color={spontaneous ? tokens.semantic.warning.fg : tokens.inkSecondary}
                />
              )}
              <Text
                style={[styles.stripLabel, { color: tokens.ink }]}
                numberOfLines={1}
              >
                {compactSlotLabel(item.before)}
              </Text>
            </View>
          );
        })}
      </View>

      {/* Diagonal flow lane showing slots moving left (-N) or right (+N) */}
      <View style={styles.shiftLane}>
        <Svg width="100%" height={30} viewBox={`0 0 ${viewW} 30`}>
          {previewDays.map((item, i) => {
            const targetIdx = i + shiftDays;
            if (targetIdx < 0 || targetIdx >= count) {
              return null;
            }
            const x1 = i * 40 + 20;
            const x2 = targetIdx * 40 + 20;
            const arrowDx = isForward ? -3 : 3;
            return (
              <React.Fragment key={`arrow-${item.date}`}>
                <Path
                  d={`M ${x1} 2 L ${x2} 24`}
                  stroke={tokens.accent.accentText}
                  strokeWidth={1.7}
                  strokeLinecap="round"
                  opacity={0.9}
                />
                <Polygon
                  points={`${x2 - 3.5},20 ${x2 + 3.5},20 ${x2 + arrowDx * 0.25},27`}
                  fill={tokens.accent.accentText}
                />
              </React.Fragment>
            );
          })}
        </Svg>
        <Text style={[styles.shiftLaneCaption, { color: tokens.accent.accentText }]}>
          {isForward
            ? `Alle Tage ${absShift} ${absShift === 1 ? 'Tag' : 'Tage'} vor · Ende aus Zyklus ergänzt`
            : `Alle Tage ${absShift} ${absShift === 1 ? 'Tag' : 'Tage'} weiter · Anfang aus Zyklus ergänzt`}
        </Text>
      </View>

      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionHeaderText, { color: tokens.accent.accentText }]}>
          NACHHER
        </Text>
      </View>

      <View style={styles.stripRow}>
        {previewDays.map((item, idx) => {
          const isWorkout = item.after.slotType === 'workout';
          const filled = isEdgeFilled(idx);
          return (
            <View
              key={`after-${item.date}`}
              style={[
                styles.stripTile,
                {
                  backgroundColor: filled
                    ? tokens.accent.accentSubtleBg
                    : tokens.inset,
                  borderColor: filled
                    ? tokens.accent.accentBorder
                    : item.changed
                      ? tokens.accent.accentBorder
                      : tokens.hairlineStrong,
                  borderStyle: filled ? 'dashed' : 'solid',
                },
              ]}
            >
              <Text
                style={[
                  styles.stripWeekday,
                  {
                    color: filled
                      ? tokens.accent.accentText
                      : tokens.inkSecondary,
                  },
                ]}
              >
                {formatWeekdayShortDe(item.date)}
              </Text>
              {isWorkout ? (
                <Dumbbell
                  size={12}
                  strokeWidth={1.9}
                  color={filled ? tokens.accent.accentText : tokens.inkBlack}
                />
              ) : (
                <Moon
                  size={12}
                  strokeWidth={1.9}
                  color={filled ? tokens.accent.accentText : tokens.inkSecondary}
                />
              )}
              <Text
                style={[
                  styles.stripLabel,
                  {
                    color: filled ? tokens.accent.accentText : tokens.inkBlack,
                  },
                ]}
                numberOfLines={1}
              >
                {compactSlotLabel(item.after)}
              </Text>
            </View>
          );
        })}
      </View>

      <View style={styles.legendRow}>
        <View
          style={[
            styles.legendSwatch,
            {
              backgroundColor: tokens.accent.accentSubtleBg,
              borderColor: tokens.accent.accentBorder,
              borderStyle: 'dashed',
            },
          ]}
        />
        <Text style={[styles.stripCaption, { color: tokens.inkSecondary }]}>
          Gestrichelt: automatisch nach Zyklus-Reihenfolge ergänzt
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.xs,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionHeaderText: {
    ...typography.monoCaption,
    letterSpacing: 0.6,
  },
  swapRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  swapCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.sm,
    gap: 6,
    minHeight: 72,
    justifyContent: 'space-between',
  },
  swapCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  swapCardBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  swapCardTitle: {
    ...typography.label,
    flex: 1,
  },
  miniBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: radii.xs,
    borderWidth: StyleSheet.hairlineWidth,
  },
  miniBadgeText: {
    ...typography.monoCaption,
    fontSize: 10,
    lineHeight: 13,
  },
  crossingWrap: {
    marginVertical: -2,
    paddingHorizontal: spacing.xs,
  },
  stripSection: {
    marginTop: spacing.xs,
    gap: 6,
  },
  stripCaption: {
    ...typography.caption,
  },
  stripRow: {
    flexDirection: 'row',
    gap: 4,
  },
  stripTile: {
    flex: 1,
    minWidth: 0,
    borderWidth: 1,
    borderRadius: radii.sm,
    paddingVertical: 6,
    paddingHorizontal: 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  stripWeekday: {
    ...typography.monoCaption,
    fontSize: 10,
    lineHeight: 12,
  },
  stripLabel: {
    ...typography.caption,
    fontSize: 10,
    lineHeight: 12,
    textAlign: 'center',
  },
  shiftLane: {
    gap: 2,
    alignItems: 'center',
  },
  shiftLaneCaption: {
    ...typography.caption,
    textAlign: 'center',
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  legendSwatch: {
    width: 14,
    height: 14,
    borderRadius: 4,
    borderWidth: 1.2,
  },
});
