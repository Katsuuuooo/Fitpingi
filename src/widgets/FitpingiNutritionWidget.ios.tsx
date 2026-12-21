import { HStack, ProgressView, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  containerBackground,
  font,
  foregroundStyle,
  monospacedDigit,
  padding,
  progressViewStyle,
  tint,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import { PlatformColor } from 'react-native';

import type { NutritionWidgetProps } from '@/domain/widgets/widgetSnapshots';

const FitpingiNutritionWidgetLayout = (
  props: NutritionWidgetProps,
  environment: WidgetEnvironment,
) => {
  'widget';

  const isDark = environment.colorScheme === 'dark';
  const accent = isDark ? props.accentDarkHex : props.accentLightHex;
  const ink = isDark ? '#EDEDED' : '#171717';
  const muted = isDark ? '#A1A1A1' : '#4D4D4D';
  const bg = PlatformColor('systemBackground');

  if (!props.isSignedIn) {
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
        <Text
          modifiers={[
            font({ size: 11, weight: 'semibold' }),
            foregroundStyle(accent),
          ]}
        >
          FITPINGI · ERNÄHRUNG
        </Text>
        <Spacer />
        <Text
          modifiers={[
            font({ size: 15, weight: 'semibold' }),
            foregroundStyle(ink),
          ]}
        >
          App öffnen
        </Text>
        <Text modifiers={[font({ size: 12 }), foregroundStyle(muted)]}>
          Kalorien & Makros im Blick
        </Text>
      </VStack>
    );
  }

  const headlineValue = props.hasTargets
    ? `${props.remainingKcal}`
    : `${props.consumedKcal}`;
  const headlineUnit = props.hasTargets
    ? props.isOverTarget
      ? 'kcal drüber'
      : 'kcal offen'
    : 'kcal geloggt';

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
        <Text
          modifiers={[
            font({ size: 10, weight: 'semibold' }),
            foregroundStyle(accent),
          ]}
        >
          ERNÄHRUNG
        </Text>
        <VStack alignment="leading" spacing={1}>
          <Text
            modifiers={[
              font({ size: 26, weight: 'bold', design: 'monospaced' }),
              monospacedDigit(),
              foregroundStyle(ink),
            ]}
          >
            {headlineValue}
          </Text>
          <Text modifiers={[font({ size: 11 }), foregroundStyle(muted)]}>
            {headlineUnit}
          </Text>
        </VStack>
        <Spacer />
        {props.hasTargets ? (
          <ProgressView
            value={props.calorieProgress}
            modifiers={[progressViewStyle('linear'), tint(accent)]}
          />
        ) : null}
        <Text
          modifiers={[
            font({ size: 10, design: 'monospaced' }),
            monospacedDigit(),
            foregroundStyle(muted),
          ]}
        >
          P {props.proteinConsumedG}g · K {props.carbsConsumedG}g · F{' '}
          {props.fatConsumedG}g
        </Text>
      </VStack>
    );
  }

  return (
    <HStack
      alignment="center"
      spacing={14}
      modifiers={[
        padding({ all: 2 }),
        containerBackground(bg, 'widget'),
        widgetURL(props.deepLinkUrl),
      ]}
    >
      <VStack alignment="leading" spacing={4}>
        <Text
          modifiers={[
            font({ size: 10, weight: 'semibold' }),
            foregroundStyle(accent),
          ]}
        >
          ERNÄHRUNG
        </Text>
        <Text
          modifiers={[
            font({ size: 28, weight: 'bold', design: 'monospaced' }),
            monospacedDigit(),
            foregroundStyle(ink),
          ]}
        >
          {headlineValue}
        </Text>
        <Text modifiers={[font({ size: 11 }), foregroundStyle(muted)]}>
          {headlineUnit}
        </Text>
        <Spacer />
        <Text
          modifiers={[
            font({ size: 10, design: 'monospaced' }),
            monospacedDigit(),
            foregroundStyle(muted),
          ]}
        >
          {props.hasTargets
            ? `${props.consumedKcal} / ${props.targetKcal} kcal`
            : 'Ziele offen'}
        </Text>
      </VStack>

      <VStack alignment="leading" spacing={6}>
        <VStack alignment="leading" spacing={2}>
          <HStack>
            <Text modifiers={[font({ size: 11, weight: 'medium' }), foregroundStyle(ink)]}>
              Protein
            </Text>
            <Spacer />
            <Text
              modifiers={[
                font({ size: 11, design: 'monospaced' }),
                monospacedDigit(),
                foregroundStyle(muted),
              ]}
            >
              {props.proteinConsumedG}
              {props.proteinTargetG > 0 ? `/${props.proteinTargetG}g` : 'g'}
            </Text>
          </HStack>
          <ProgressView
            value={props.proteinProgress}
            modifiers={[progressViewStyle('linear'), tint(accent)]}
          />
        </VStack>

        <VStack alignment="leading" spacing={2}>
          <HStack>
            <Text modifiers={[font({ size: 11, weight: 'medium' }), foregroundStyle(ink)]}>
              Kohlenhydrate
            </Text>
            <Spacer />
            <Text
              modifiers={[
                font({ size: 11, design: 'monospaced' }),
                monospacedDigit(),
                foregroundStyle(muted),
              ]}
            >
              {props.carbsConsumedG}
              {props.carbsTargetG > 0 ? `/${props.carbsTargetG}g` : 'g'}
            </Text>
          </HStack>
          <ProgressView
            value={props.carbsProgress}
            modifiers={[progressViewStyle('linear'), tint(ink)]}
          />
        </VStack>

        <VStack alignment="leading" spacing={2}>
          <HStack>
            <Text modifiers={[font({ size: 11, weight: 'medium' }), foregroundStyle(ink)]}>
              Fett
            </Text>
            <Spacer />
            <Text
              modifiers={[
                font({ size: 11, design: 'monospaced' }),
                monospacedDigit(),
                foregroundStyle(muted),
              ]}
            >
              {props.fatConsumedG}
              {props.fatTargetG > 0 ? `/${props.fatTargetG}g` : 'g'}
            </Text>
          </HStack>
          <ProgressView
            value={props.fatProgress}
            modifiers={[progressViewStyle('linear'), tint(muted)]}
          />
        </VStack>
      </VStack>
    </HStack>
  );
};

const INITIAL_NUTRITION_WIDGET_PROPS: NutritionWidgetProps = {
  logicalDate: '',
  isSignedIn: false,
  hasTargets: false,
  consumedKcal: 0,
  targetKcal: 0,
  remainingKcal: 0,
  isOverTarget: false,
  calorieProgress: 0,
  proteinConsumedG: 0,
  proteinTargetG: 0,
  proteinProgress: 0,
  carbsConsumedG: 0,
  carbsTargetG: 0,
  carbsProgress: 0,
  fatConsumedG: 0,
  fatTargetG: 0,
  fatProgress: 0,
  accentLightHex: '#1260CE',
  accentDarkHex: '#5496F2',
  deepLinkUrl: 'fitpingi://(tabs)/nutrition',
};

const FitpingiNutritionWidget = createWidget<NutritionWidgetProps>(
  'FitpingiNutritionWidget',
  FitpingiNutritionWidgetLayout,
  INITIAL_NUTRITION_WIDGET_PROPS,
);

export default FitpingiNutritionWidget;
