import { Button, HStack, Image, ProgressView, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  aspectRatio,
  background,
  buttonStyle,
  controlSize,
  cornerRadius,
  font,
  foregroundStyle,
  frame,
  monospacedDigit,
  padding,
  progressViewStyle,
  resizable,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import {
  createLiveActivity,
  type LiveActivityEnvironment,
} from 'expo-widgets';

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

  const elapsedDate = new Date(props.workoutStartedAtMs);
  const subtitleText =
    props.lastTimeLabel !== 'Letztes Mal: —'
      ? `${props.lastTimeLabel}${sideSuffix}`
      : `${props.targetLabel}${sideSuffix}`;

  const renderThumbnail = (size: number) =>
    props.exerciseImageUri ? (
      <Image
        uiImage={props.exerciseImageUri}
        modifiers={[
          resizable(),
          aspectRatio({ contentMode: 'fit' }),
          frame({ width: size, height: size }),
          background('#FFFFFF'),
          cornerRadius(8),
        ]}
      />
    ) : (
      <VStack
        alignment="center"
        modifiers={[
          frame({ width: size, height: size }),
          background('#262626'),
          cornerRadius(8),
        ]}
      >
        <Image systemName="dumbbell.fill" size={Math.round(size * 0.45)} color={accent} />
      </VStack>
    );

  return {
    banner: (
      <VStack alignment="leading" spacing={6} modifiers={[padding({ all: 14 })]}>
        <HStack>
          <HStack spacing={6}>
            <Image systemName="dumbbell.fill" size={12} color={accent} />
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
          <HStack spacing={6}>
            <Text
              date={elapsedDate}
              dateStyle="timer"
              modifiers={[
                font({ size: 11, weight: 'semibold' }),
                monospacedDigit(),
                foregroundStyle(ink),
              ]}
            />
            <Text
              modifiers={[
                font({ size: 11, weight: 'medium' }),
                monospacedDigit(),
                foregroundStyle(muted),
              ]}
            >
              · {props.setProgressLabel}
            </Text>
          </HStack>
        </HStack>

        <HStack alignment="center" spacing={10}>
          {renderThumbnail(44)}

          <VStack alignment="leading" spacing={2}>
            <Text
              modifiers={[
                font({ size: 15, weight: 'bold' }),
                foregroundStyle(ink),
              ]}
            >
              {props.exerciseName}
            </Text>
            <Text
              modifiers={[
                font({ size: 12 }),
                monospacedDigit(),
                foregroundStyle(muted),
              ]}
            >
              {subtitleText}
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
                  font({ size: 22, weight: 'bold' }),
                  monospacedDigit(),
                  foregroundStyle(accent),
                ]}
              />
            </VStack>
          ) : (
            <Text
              modifiers={[
                font({ size: 12, weight: 'semibold' }),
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

        {props.timerKind === 'idle_autofinish' ? (
          <HStack alignment="center" spacing={8}>
            <Text
              modifiers={[
                font({ size: 11 }),
                foregroundStyle(muted),
              ]}
            >
              Lange nichts getrackt
            </Text>
            <Spacer />
            <Button
              target="finish-workout"
              label="Beenden"
              systemImage="checkmark.circle.fill"
              modifiers={[buttonStyle('borderedProminent'), controlSize('mini'), tint(accent)]}
            />
          </HStack>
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
          font({ size: 12, weight: 'semibold' }),
          monospacedDigit(),
          foregroundStyle(accent),
        ]}
      />
    ) : (
      <Text
        modifiers={[
          font({ size: 12, weight: 'semibold' }),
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
            font({ size: 13, weight: 'semibold' }),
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
              font({ size: 18, weight: 'bold' }),
              monospacedDigit(),
              foregroundStyle(accent),
            ]}
          />
        ) : (
          <Text
            modifiers={[
              font({ size: 14, weight: 'bold' }),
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
        <HStack alignment="center" spacing={8}>
          {renderThumbnail(34)}
          <VStack alignment="leading" spacing={2}>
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
                font({ size: 12 }),
                monospacedDigit(),
                foregroundStyle(muted),
              ]}
            >
              {subtitleText}
            </Text>
          </VStack>
          <Spacer />
          <Text
            date={elapsedDate}
            dateStyle="timer"
            modifiers={[
              font({ size: 11, weight: 'medium' }),
              monospacedDigit(),
              foregroundStyle(muted),
            ]}
          />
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
  };
};

const WorkoutLiveActivity = createLiveActivity<WorkoutLiveActivityProps>(
  'WorkoutLiveActivity',
  WorkoutLiveActivityLayout,
);

export default WorkoutLiveActivity;
