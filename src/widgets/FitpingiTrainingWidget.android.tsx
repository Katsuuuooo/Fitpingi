import { Column, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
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
import React from 'react';

import {
  createEmptyTrainingWidgetProps,
  type TrainingWidgetProps,
} from '@/domain/widgets/widgetSnapshots';

const FitpingiTrainingWidgetLayout = (
  props: TrainingWidgetProps,
  environment: WidgetEnvironment,
) => {
  'widget';

  const isDark = environment.colorScheme === 'dark';
  const surface = isDark ? '#141414' : '#FFFFFF';
  const accent = isDark ? props.accentDarkHex : props.accentLightHex;
  const ink = isDark ? '#EDEDED' : '#171717';
  const muted = isDark ? '#A1A1A1' : '#4D4D4D';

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
        <Text color={accent} style={{ fontSize: 11, fontWeight: '600' }}>
          TRAINING · {props.dateLabel}
        </Text>
        {props.trainingStreakDays > 0 ? (
          <Text
            color={ink}
            style={{ fontSize: 11, fontWeight: '600', fontFamily: 'monospace' }}
          >
            Streak {props.trainingStreakDays}T
          </Text>
        ) : null}
      </Row>

      <Spacer modifiers={[height(6)]} />

      <Text
        color={ink}
        maxLines={1}
        overflow="ellipsis"
        style={{ fontSize: 17, fontWeight: '700' }}
      >
        {props.title}
      </Text>

      <Text
        color={muted}
        maxLines={1}
        overflow="ellipsis"
        style={{ fontSize: 12 }}
      >
        {props.targetMusclesLabel ?? props.subtitle}
      </Text>

      <Spacer modifiers={[height(8)]} />

      <Row
        horizontalArrangement="spaceBetween"
        verticalAlignment="center"
        modifiers={[fillMaxWidth()]}
      >
        <Text
          color={muted}
          style={{ fontSize: 11, fontFamily: 'monospace' }}
        >
          {props.statusLabel}
        </Text>
        <Text color={accent} style={{ fontSize: 12, fontWeight: '600' }}>
          {props.ctaLabel} →
        </Text>
      </Row>
    </Column>
  );
};

const FitpingiTrainingWidget = createWidget<TrainingWidgetProps>(
  'FitpingiTrainingWidget',
  FitpingiTrainingWidgetLayout,
  createEmptyTrainingWidgetProps(),
);

export default FitpingiTrainingWidget;
