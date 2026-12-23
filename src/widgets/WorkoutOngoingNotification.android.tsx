import { Column, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import {
  background,
  cornerRadius,
  fillMaxWidth,
  height,
  openURL,
  paddingAll,
} from '@expo/ui/jetpack-compose/modifiers';
import {
  createCustomNotification,
  type CustomNotificationEnvironment,
} from 'expo-widgets';

import type { WorkoutLiveActivityProps } from '@/domain/widgets/widgetSnapshots';

const WorkoutOngoingNotificationLayout = (
  props: WorkoutLiveActivityProps,
  environment: CustomNotificationEnvironment,
) => {
  'widget';

  const isDark = environment.colorScheme === 'dark';
  const surface = isDark ? '#141414' : '#FFFFFF';
  const accent = isDark ? props.accentDarkHex : props.accentLightHex;
  const ink = isDark ? '#EDEDED' : '#171717';
  const muted = isDark ? '#A1A1A1' : '#4D4D4D';

  const sideSuffix =
    props.sideStatusLabel !== 'Beidseitig'
      ? ` · ${props.sideStatusLabel}`
      : '';

  const subtitleText =
    props.lastTimeLabel !== 'Letztes Mal: —'
      ? `${props.lastTimeLabel}${sideSuffix}`
      : `${props.targetLabel}${sideSuffix}`;

  const elapsedSec = Math.max(0, Math.floor((Date.now() - props.workoutStartedAtMs) / 1000));
  const elapsedLabel = `${Math.floor(elapsedSec / 60)}:${String(elapsedSec % 60).padStart(2, '0')}`;

  const timerText =
    props.timerKind !== 'none' && props.timerEndsAtMs !== null
      ? (() => {
          const d = new Date(props.timerEndsAtMs);
          const hh = String(d.getHours()).padStart(2, '0');
          const mm = String(d.getMinutes()).padStart(2, '0');
          const ss = String(d.getSeconds()).padStart(2, '0');
          return `${props.timerLabel} bis ${hh}:${mm}:${ss}`;
        })()
      : `Gesamt ${elapsedLabel}`;

  return {
    collapsed: (
      <Row
        horizontalArrangement="spaceBetween"
        verticalAlignment="center"
        modifiers={[
          fillMaxWidth(),
          background(surface),
          cornerRadius(12),
          paddingAll(10),
          openURL('fitpingi://workout/active'),
        ]}
      >
        <Column>
          <Text
            color={ink}
            maxLines={1}
            overflow="ellipsis"
            style={{ fontSize: 14, fontWeight: '700' }}
          >
            {props.exerciseName}
          </Text>
          <Text
            color={muted}
            maxLines={1}
            overflow="ellipsis"
            style={{ fontSize: 12 }}
          >
            {props.setProgressLabel} · {subtitleText}
          </Text>
        </Column>
        <Text
          color={accent}
          style={{ fontSize: 12, fontWeight: '600' }}
        >
          {timerText}
        </Text>
      </Row>
    ),
    expanded: (
      <Column
        modifiers={[
          fillMaxWidth(),
          background(surface),
          cornerRadius(14),
          paddingAll(12),
          openURL('fitpingi://workout/active'),
        ]}
      >
        <Row
          horizontalArrangement="spaceBetween"
          verticalAlignment="center"
          modifiers={[fillMaxWidth()]}
        >
          <Text color={accent} style={{ fontSize: 11, fontWeight: '600' }}>
            {props.workoutTitle.toUpperCase()}
          </Text>
          <Text
            color={muted}
            style={{ fontSize: 11 }}
          >
            {props.setProgressLabel}
            {sideSuffix}
          </Text>
        </Row>

        <Spacer modifiers={[height(4)]} />

        <Text
          color={ink}
          maxLines={1}
          overflow="ellipsis"
          style={{ fontSize: 16, fontWeight: '700' }}
        >
          {props.exerciseName}
        </Text>

        <Text
          color={muted}
          style={{ fontSize: 13 }}
        >
          {subtitleText} · Gesamt {elapsedLabel}
        </Text>

        <Spacer modifiers={[height(6)]} />

        <Text
          color={accent}
          style={{ fontSize: 13, fontWeight: '600' }}
        >
          {timerText}
        </Text>
      </Column>
    ),
  };
};

const WorkoutOngoingNotification =
  createCustomNotification<WorkoutLiveActivityProps>(
    'WorkoutOngoingNotification',
    WorkoutOngoingNotificationLayout,
  );

export default WorkoutOngoingNotification;
