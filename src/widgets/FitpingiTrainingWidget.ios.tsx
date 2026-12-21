import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  containerBackground,
  font,
  foregroundStyle,
  monospacedDigit,
  padding,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import { PlatformColor } from 'react-native';

import type { TrainingWidgetProps } from '@/domain/widgets/widgetSnapshots';

const FitpingiTrainingWidgetLayout = (
  props: TrainingWidgetProps,
  environment: WidgetEnvironment,
) => {
  'widget';

  const isDark = environment.colorScheme === 'dark';
  const accent = isDark ? props.accentDarkHex : props.accentLightHex;
  const ink = isDark ? '#EDEDED' : '#171717';
  const muted = isDark ? '#A1A1A1' : '#4D4D4D';
  const bg = PlatformColor('systemBackground');

  const symbolName =
    props.status === 'rest'
      ? 'moon.fill'
      : props.status === 'workout_completed'
        ? 'checkmark.circle.fill'
        : 'dumbbell.fill';

  if (environment.widgetFamily === 'systemSmall') {
    return (
      <VStack
        alignment="leading"
        spacing={6}
        modifiers={[
          padding({ all: 2 }),
          containerBackground(bg, 'widget'),
          widgetURL(props.deepLinkUrl),
        ]}
      >
        <HStack spacing={4}>
          <Image systemName={symbolName} size={12} color={accent} />
          <Text
            modifiers={[
              font({ size: 10, weight: 'semibold' }),
              foregroundStyle(accent),
            ]}
          >
            {props.statusLabel.toUpperCase()}
          </Text>
        </HStack>

        <Text
          modifiers={[
            font({ size: 16, weight: 'bold' }),
            foregroundStyle(ink),
          ]}
        >
          {props.title}
        </Text>

        <Text modifiers={[font({ size: 11 }), foregroundStyle(muted)]}>
          {props.targetMusclesLabel ?? props.subtitle}
        </Text>

        <Spacer />

        <HStack>
          <Text
            modifiers={[
              font({ size: 11, weight: 'semibold' }),
              foregroundStyle(accent),
            ]}
          >
            {props.ctaLabel} →
          </Text>
          <Spacer />
          {props.trainingStreakDays > 0 ? (
            <HStack spacing={2}>
              <Image systemName="flame.fill" size={11} color={accent} />
              <Text
                modifiers={[
                  font({ size: 11, weight: 'semibold', design: 'monospaced' }),
                  monospacedDigit(),
                  foregroundStyle(ink),
                ]}
              >
                {props.trainingStreakDays}
              </Text>
            </HStack>
          ) : null}
        </HStack>
      </VStack>
    );
  }

  return (
    <VStack
      alignment="leading"
      spacing={6}
      modifiers={[
        padding({ all: 4 }),
        containerBackground(bg, 'widget'),
        widgetURL(props.deepLinkUrl),
      ]}
    >
      <HStack>
        <HStack spacing={5}>
          <Image systemName={symbolName} size={13} color={accent} />
          <Text
            modifiers={[
              font({ size: 11, weight: 'semibold' }),
              foregroundStyle(accent),
            ]}
          >
            TRAINING · {props.dateLabel.toUpperCase()}
          </Text>
        </HStack>
        <Spacer />
        {props.trainingStreakDays > 0 ? (
          <HStack spacing={3}>
            <Image systemName="flame.fill" size={12} color={accent} />
            <Text
              modifiers={[
                font({ size: 11, weight: 'semibold', design: 'monospaced' }),
                monospacedDigit(),
                foregroundStyle(ink),
              ]}
            >
              {props.trainingStreakDays} T
            </Text>
          </HStack>
        ) : null}
      </HStack>

      <Text
        modifiers={[
          font({ size: 20, weight: 'bold' }),
          foregroundStyle(ink),
        ]}
      >
        {props.title}
      </Text>

      <Text modifiers={[font({ size: 12 }), foregroundStyle(muted)]}>
        {props.targetMusclesLabel ?? props.subtitle}
      </Text>

      <Spacer />

      <HStack>
        <Text
          modifiers={[
            font({ size: 11, design: 'monospaced' }),
            monospacedDigit(),
            foregroundStyle(muted),
          ]}
        >
          {props.statusLabel}
        </Text>
        <Spacer />
        <Text
          modifiers={[
            font({ size: 12, weight: 'semibold' }),
            foregroundStyle(accent),
          ]}
        >
          {props.ctaLabel} →
        </Text>
      </HStack>
    </VStack>
  );
};

const INITIAL_TRAINING_WIDGET_PROPS: TrainingWidgetProps = {
  logicalDate: '',
  dateLabel: 'Fitpingi',
  status: 'signed_out',
  statusLabel: 'Anmelden',
  title: 'Fitpingi öffnen',
  subtitle: 'Melde dich an, um deinen Trainingsplan zu sehen.',
  plannedTimeLocal: null,
  targetMusclesLabel: null,
  trainingStreakDays: 0,
  ctaLabel: 'Öffnen',
  deepLinkUrl: 'fitpingi://(tabs)',
  accentLightHex: '#1260CE',
  accentDarkHex: '#5496F2',
};

const FitpingiTrainingWidget = createWidget<TrainingWidgetProps>(
  'FitpingiTrainingWidget',
  FitpingiTrainingWidgetLayout,
  INITIAL_TRAINING_WIDGET_PROPS,
);

export default FitpingiTrainingWidget;
