import { HStack, Image, ProgressView, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  font,
  foregroundStyle,
  monospacedDigit,
  padding,
  progressViewStyle,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import {
  createLiveActivity,
  type LiveActivityEnvironment,
} from 'expo-widgets';
import React from 'react';

import type { WorkoutLiveActivityProps } from '@/domain/widgets/widgetSnapshots';

const WorkoutLiveActivityLayout = (
  props: WorkoutLiveActivityProps,
  environment: LiveActivityEnvironment,
) => {
  'widget';

  const accent = environment.isLuminanceReduced
    ? '#FFFFFF'
    : props.accentDarkHex;
  const ink = '#EDEDED';
  const muted = '#A1A1A1';

  const hasTimer =
    props.timerKind !== 'none' &&
    props.timerStartedAtMs !== null &&
    props.timerEndsAtMs !== null &&
    props.timerEndsAtMs > props.timerStartedAtMs;

  const timerRange = hasTimer
    ? {
        lower: new Date(props.timerStartedAtMs as number),
        upper: new Date(props.timerEndsAtMs as number),
      }
    : undefined;

  const sideSuffix =
    props.sideStatusLabel !== 'Beidseitig'
      ? ` · ${props.sideStatusLabel}`
      : '';

  return {
    banner: (
      <VStack alignment="leading" spacing={6} modifiers={[padding({ all: 14 })]}>
        <HStack>
          <HStack spacing={6}>
            <Image systemName="dumbbell.fill" size={13} color={accent} />
            <Text
              modifiers={[
                font({ size: 11, weight: 'semibold' }),
                foregroundStyle(accent),
              ]}
            >
              {props.workoutTitle.toUpperCase()}
            </Text>
          </HStack>
          <Spacer />
          <Text
            modifiers={[
              font({ size: 11, weight: 'medium', design: 'monospaced' }),
              monospacedDigit(),
              foregroundStyle(muted),
            ]}
          >
            {props.setProgressLabel}
            {sideSuffix}
          </Text>
        </HStack>

        <HStack alignment="center" spacing={10}>
          <VStack alignment="leading" spacing={2}>
            <Text
              modifiers={[
                font({ size: 16, weight: 'bold' }),
                foregroundStyle(ink),
              ]}
            >
              {props.exerciseName}
            </Text>
            <Text
              modifiers={[
                font({ size: 13, design: 'monospaced' }),
                monospacedDigit(),
                foregroundStyle(muted),
              ]}
            >
              {props.targetLabel}
            </Text>
          </VStack>

          <Spacer />

          {timerRange ? (
            <VStack alignment="trailing" spacing={2}>
              <Text
                modifiers={[
                  font({ size: 10, weight: 'semibold' }),
                  foregroundStyle(accent),
                ]}
              >
                {props.timerLabel.toUpperCase()}
              </Text>
              <Text
                timerInterval={timerRange}
                countsDown={true}
                modifiers={[
                  font({ size: 22, weight: 'bold', design: 'monospaced' }),
                  monospacedDigit(),
                  foregroundStyle(accent),
                ]}
              />
            </VStack>
          ) : (
            <Text
              modifiers={[
                font({ size: 12, weight: 'semibold', design: 'monospaced' }),
                monospacedDigit(),
                foregroundStyle(accent),
              ]}
            >
              {props.completedSetsTotal}/{props.totalSetsTotal} Sätze
            </Text>
          )}
        </HStack>

        {timerRange ? (
          <ProgressView
            timerInterval={timerRange}
            countsDown={true}
            modifiers={[progressViewStyle('linear'), tint(accent)]}
          />
        ) : null}
      </VStack>
    ),

    compactLeading: (
      <Image systemName="dumbbell.fill" size={14} color={accent} />
    ),

    compactTrailing: timerRange ? (
      <Text
        timerInterval={timerRange}
        countsDown={true}
        modifiers={[
          font({ size: 12, weight: 'semibold', design: 'monospaced' }),
          monospacedDigit(),
          foregroundStyle(accent),
        ]}
      />
    ) : (
      <Text
        modifiers={[
          font({ size: 12, weight: 'semibold', design: 'monospaced' }),
          monospacedDigit(),
          foregroundStyle(ink),
        ]}
      >
        {props.setProgressLabel}
      </Text>
    ),

    minimal: <Image systemName="dumbbell.fill" size={13} color={accent} />,

    expandedLeading: (
      <VStack alignment="leading" spacing={2} modifiers={[padding({ all: 4 })]}>
        <Text
          modifiers={[
            font({ size: 10, weight: 'semibold' }),
            foregroundStyle(accent),
          ]}
        >
          {props.timerLabel.toUpperCase()}
        </Text>
        <Text
          modifiers={[
            font({ size: 13, weight: 'semibold', design: 'monospaced' }),
            monospacedDigit(),
            foregroundStyle(ink),
          ]}
        >
          {props.setProgressLabel}
        </Text>
      </VStack>
    ),

    expandedTrailing: (
      <VStack alignment="trailing" spacing={2} modifiers={[padding({ all: 4 })]}>
        {timerRange ? (
          <Text
            timerInterval={timerRange}
            countsDown={true}
            modifiers={[
              font({ size: 18, weight: 'bold', design: 'monospaced' }),
              monospacedDigit(),
              foregroundStyle(accent),
            ]}
          />
        ) : (
          <Text
            modifiers={[
              font({ size: 14, weight: 'bold', design: 'monospaced' }),
              monospacedDigit(),
              foregroundStyle(accent),
            ]}
          >
            {props.completedSetsTotal}/{props.totalSetsTotal}
          </Text>
        )}
      </VStack>
    ),

    expandedBottom: (
      <VStack alignment="leading" spacing={4} modifiers={[padding({ horizontal: 4, bottom: 4 })]}>
        <Text
          modifiers={[
            font({ size: 14, weight: 'bold' }),
            foregroundStyle(ink),
          ]}
        >
          {props.exerciseName}
        </Text>
        <Text
          modifiers={[
            font({ size: 12, design: 'monospaced' }),
            monospacedDigit(),
            foregroundStyle(muted),
          ]}
        >
          {props.targetLabel}
          {sideSuffix}
        </Text>
        {timerRange ? (
          <ProgressView
            timerInterval={timerRange}
            countsDown={true}
            modifiers={[progressViewStyle('linear'), tint(accent)]}
          />
        ) : null}
      </VStack>
    ),
  };
};

const WorkoutLiveActivity = createLiveActivity<WorkoutLiveActivityProps>(
  'WorkoutLiveActivity',
  WorkoutLiveActivityLayout,
);

export default WorkoutLiveActivity;
