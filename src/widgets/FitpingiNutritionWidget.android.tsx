import {
  Column,
  LinearProgressIndicator,
  Row,
  Spacer,
  Text,
} from '@expo/ui/jetpack-compose';
import {
  background,
  cornerRadius,
  fillMaxSize,
  fillMaxWidth,
  height,
  openURL,
  paddingAll,
} from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { NutritionWidgetProps } from '@/domain/widgets/widgetSnapshots';

const FitpingiNutritionWidgetLayout = (
  props: NutritionWidgetProps,
  environment: WidgetEnvironment,
) => {
  'widget';

  const isDark = environment.colorScheme === 'dark';
  const surface = isDark ? '#141414' : '#FFFFFF';
  const track = isDark ? '#262626' : '#EBEBEB';
  const accent = isDark ? props.accentDarkHex : props.accentLightHex;
  const ink = isDark ? '#EDEDED' : '#171717';
  const muted = isDark ? '#A1A1A1' : '#4D4D4D';

  if (!props.isSignedIn) {
    return (
      <Column
        modifiers={[
          fillMaxSize(),
          background(surface),
          cornerRadius(16),
          paddingAll(14),
          openURL(props.deepLinkUrl),
        ]}
      >
        <Text
          color={accent}
          style={{ fontSize: 11, fontWeight: '600' }}
        >
          FITPINGI · ERNÄHRUNG
        </Text>
        <Spacer modifiers={[height(8)]} />
        <Text
          color={ink}
          style={{ fontSize: 16, fontWeight: '600' }}
        >
          Fitpingi öffnen
        </Text>
        <Text
          color={muted}
          style={{ fontSize: 12 }}
        >
          Verbleibende Kalorien & Makros
        </Text>
      </Column>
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

  return (
    <Column
      modifiers={[
        fillMaxSize(),
        background(surface),
        cornerRadius(16),
        paddingAll(12),
        openURL(props.deepLinkUrl),
      ]}
    >
      <Row
        horizontalArrangement="spaceBetween"
        verticalAlignment="center"
        modifiers={[fillMaxWidth()]}
      >
        <Text
          color={accent}
          style={{ fontSize: 11, fontWeight: '600' }}
        >
          ERNÄHRUNG
        </Text>
        <Text
          color={muted}
          style={{ fontSize: 11, fontFamily: 'monospace' }}
        >
          {props.hasTargets
            ? `${props.consumedKcal}/${props.targetKcal} kcal`
            : `${props.consumedKcal} kcal`}
        </Text>
      </Row>

      <Spacer modifiers={[height(4)]} />

      <Row verticalAlignment="bottom">
        <Text
          color={ink}
          style={{ fontSize: 22, fontWeight: '700', fontFamily: 'monospace' }}
        >
          {headlineValue}
        </Text>
        <Text
          color={muted}
          style={{ fontSize: 12 }}
        >
          {' '}
          {headlineUnit}
        </Text>
      </Row>

      <Spacer modifiers={[height(6)]} />

      <Row
        horizontalArrangement="spaceBetween"
        modifiers={[fillMaxWidth()]}
      >
        <Text color={ink} style={{ fontSize: 11 }}>
          P {props.proteinConsumedG}
          {props.proteinTargetG > 0 ? `/${props.proteinTargetG}g` : 'g'}
        </Text>
        <Text color={ink} style={{ fontSize: 11 }}>
          K {props.carbsConsumedG}
          {props.carbsTargetG > 0 ? `/${props.carbsTargetG}g` : 'g'}
        </Text>
        <Text color={ink} style={{ fontSize: 11 }}>
          F {props.fatConsumedG}
          {props.fatTargetG > 0 ? `/${props.fatTargetG}g` : 'g'}
        </Text>
      </Row>

      <Spacer modifiers={[height(4)]} />

      <LinearProgressIndicator
        progress={props.proteinProgress}
        color={accent}
        trackColor={track}
        modifiers={[fillMaxWidth(), height(5)]}
      />
      <Spacer modifiers={[height(3)]} />
      <LinearProgressIndicator
        progress={props.carbsProgress}
        color={ink}
        trackColor={track}
        modifiers={[fillMaxWidth(), height(4)]}
      />
      <Spacer modifiers={[height(3)]} />
      <LinearProgressIndicator
        progress={props.fatProgress}
        color={muted}
        trackColor={track}
        modifiers={[fillMaxWidth(), height(4)]}
      />
    </Column>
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
