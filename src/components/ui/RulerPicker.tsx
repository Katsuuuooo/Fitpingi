import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

import { radii, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

import {
  clampAndSnap,
  formatRulerNumber,
  getDefaultMajorTickEvery,
  getStepCount,
  getStepPrecision,
  getTickSpacing,
  offsetToStepIndex,
  stepIndexToOffset,
  stepIndexToValue,
  valueToStepIndex,
} from './rulerPickerMath';

export {
  clampAndSnap,
  clampValue,
  formatRulerNumber,
  getDefaultMajorTickEvery,
  getStepCount,
  getStepPrecision,
  getTickSpacing,
  offsetToStepIndex,
  roundToPrecision,
  stepIndexToOffset,
  stepIndexToValue,
  valueToStepIndex,
} from './rulerPickerMath';

export interface RulerPickerProps {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  label?: string;
  unit?: string;
  formatValue?: (value: number) => string;
  formatTickLabel?: (value: number) => string;
  majorTickEvery?: number;
  compact?: boolean;
  disabled?: boolean;
  testID?: string;
}

interface TickItemProps {
  index: number;
  tickSpacing: number;
  isMajor: boolean;
  isHalfMajor: boolean;
  isActive: boolean;
  labelText: string | null;
  compact: boolean;
  disabled: boolean;
  accentFill: string;
  majorColor: string;
  halfColor: string;
  minorColor: string;
  labelColor: string;
  activeLabelColor: string;
  onPressTick: (index: number) => void;
}

const TickItem = React.memo(function TickItem({
  index,
  tickSpacing,
  isMajor,
  isHalfMajor,
  isActive,
  labelText,
  compact,
  disabled,
  accentFill,
  majorColor,
  halfColor,
  minorColor,
  labelColor,
  activeLabelColor,
  onPressTick,
}: TickItemProps) {
  const height = isMajor
    ? compact
      ? 20
      : 24
    : isHalfMajor
      ? compact
        ? 14
        : 17
      : compact
        ? 9
        : 11;
  const width = isActive ? 2 : isMajor ? 1.5 : 1;
  const color = isActive
    ? accentFill
    : isMajor
      ? majorColor
      : isHalfMajor
        ? halfColor
        : minorColor;

  return (
    <Pressable
      disabled={disabled}
      onPress={() => onPressTick(index)}
      style={[
        styles.tickCell,
        {
          width: tickSpacing,
          height: compact ? 52 : 66,
        },
      ]}
      hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
    >
      <View
        style={[
          styles.tickBar,
          {
            height,
            width,
            backgroundColor: color,
          },
        ]}
      />
      {labelText !== null ? (
        <View style={styles.tickLabelWrap} pointerEvents="none">
          <Text
            style={[
              styles.tickLabel,
              {
                color: isActive ? activeLabelColor : labelColor,
              },
            ]}
            numberOfLines={1}
          >
            {labelText}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
});

/**
 * Tactile horizontal ruler scrubber for bounded numeric inputs across Fitpingi.
 * Snaps cleanly to `step`, fires subtle selection haptics on each step tick,
 * and nests cleanly inside vertical ScrollViews and `BottomSheetShell`.
 */
export function RulerPicker({
  value,
  min,
  max,
  step,
  onChange,
  label,
  unit,
  formatValue,
  formatTickLabel,
  majorTickEvery,
  compact = false,
  disabled = false,
  testID,
}: RulerPickerProps) {
  const { tokens } = useTheme();

  const safeStep = step > 0 && Number.isFinite(step) ? step : 1;
  const stepCount = useMemo(
    () => getStepCount(min, max, safeStep),
    [max, min, safeStep],
  );
  const precision = useMemo(
    () => getStepPrecision(safeStep, min),
    [min, safeStep],
  );
  const tickSpacing = useMemo(
    () => getTickSpacing(stepCount, compact),
    [compact, stepCount],
  );
  const effectiveMajorEvery = useMemo(() => {
    if (majorTickEvery && majorTickEvery >= 1) {
      return Math.round(majorTickEvery);
    }
    return getDefaultMajorTickEvery(stepCount);
  }, [majorTickEvery, stepCount]);

  // Prevent adjacent major tick labels from overlapping visually on tight ticks
  const labelStride = useMemo(() => {
    const pxBetweenMajor = effectiveMajorEvery * tickSpacing;
    if (pxBetweenMajor >= 30) return effectiveMajorEvery;
    const mult = Math.ceil(36 / Math.max(1, pxBetweenMajor));
    return effectiveMajorEvery * mult;
  }, [effectiveMajorEvery, tickSpacing]);

  const snappedPropValue = useMemo(
    () => clampAndSnap(value, min, max, safeStep),
    [max, min, safeStep, value],
  );
  const propIndex = useMemo(
    () => valueToStepIndex(snappedPropValue, min, max, safeStep),
    [max, min, safeStep, snappedPropValue],
  );

  const [containerWidth, setContainerWidth] = useState(0);
  const [activeIndex, setActiveIndex] = useState(propIndex);

  const listRef = useRef<FlatList<number>>(null);
  const isUserDraggingRef = useRef(false);
  const isMomentumRef = useRef(false);
  const hasInitializedRef = useRef(false);
  const rangeKeyRef = useRef(`${min}:${max}:${safeStep}`);
  const lastReportedIndexRef = useRef(propIndex);
  const lastEmittedValueRef = useRef(snappedPropValue);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const indices = useMemo(
    () => Array.from({ length: stepCount + 1 }, (_, i) => i),
    [stepCount],
  );

  const sidePadding = useMemo(
    () => Math.max(0, (containerWidth - tickSpacing) / 2),
    [containerWidth, tickSpacing],
  );

  // Sync external `value` or dynamic range (`min`/`max`/`step`) changes
  useEffect(() => {
    const nextRangeKey = `${min}:${max}:${safeStep}`;
    const rangeChanged = nextRangeKey !== rangeKeyRef.current;

    if (rangeChanged) {
      rangeKeyRef.current = nextRangeKey;
      isUserDraggingRef.current = false;
      isMomentumRef.current = false;
      lastReportedIndexRef.current = propIndex;
      lastEmittedValueRef.current = snappedPropValue;
      setActiveIndex(propIndex);
      if (containerWidth > 0) {
        const offset = stepIndexToOffset(propIndex, tickSpacing, stepCount);
        const frame = requestAnimationFrame(() => {
          listRef.current?.scrollToOffset({ offset, animated: false });
          hasInitializedRef.current = true;
        });
        return () => cancelAnimationFrame(frame);
      }
      return;
    }

    if (isUserDraggingRef.current || isMomentumRef.current) {
      return;
    }
    if (propIndex !== lastReportedIndexRef.current) {
      lastReportedIndexRef.current = propIndex;
      lastEmittedValueRef.current = snappedPropValue;
      setActiveIndex(propIndex);
      if (containerWidth > 0 && hasInitializedRef.current) {
        const offset = stepIndexToOffset(propIndex, tickSpacing, stepCount);
        listRef.current?.scrollToOffset({ offset, animated: true });
      }
    }
  }, [
    containerWidth,
    max,
    min,
    propIndex,
    safeStep,
    snappedPropValue,
    stepCount,
    tickSpacing,
  ]);

  // Position ruler cleanly once layout width (or tick spacing) is measured
  useEffect(() => {
    if (containerWidth <= 0) return;
    const offset = stepIndexToOffset(
      lastReportedIndexRef.current,
      tickSpacing,
      stepCount,
    );
    const frame = requestAnimationFrame(() => {
      listRef.current?.scrollToOffset({ offset, animated: false });
      hasInitializedRef.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [containerWidth, stepCount, tickSpacing]);

  const emitIndex = useCallback(
    (nextIndex: number, triggerHaptic: boolean) => {
      const clampedIdx = Math.max(0, Math.min(stepCount, nextIndex));
      if (clampedIdx === lastReportedIndexRef.current) {
        return;
      }
      lastReportedIndexRef.current = clampedIdx;
      setActiveIndex(clampedIdx);

      const nextValue = stepIndexToValue(clampedIdx, min, max, safeStep);
      if (triggerHaptic) {
        void Haptics.selectionAsync().catch(() => undefined);
      }
      if (nextValue !== lastEmittedValueRef.current) {
        lastEmittedValueRef.current = nextValue;
        onChangeRef.current(nextValue);
      }
    },
    [max, min, safeStep, stepCount],
  );

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const nextWidth = Math.round(event.nativeEvent.layout.width);
    if (nextWidth > 0) {
      setContainerWidth((prev) => (prev === nextWidth ? prev : nextWidth));
    }
  }, []);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (
        !hasInitializedRef.current ||
        (!isUserDraggingRef.current && !isMomentumRef.current)
      ) {
        return;
      }
      const offsetX = event.nativeEvent.contentOffset.x;
      const idx = offsetToStepIndex(offsetX, tickSpacing, stepCount);
      emitIndex(idx, true);
    },
    [emitIndex, stepCount, tickSpacing],
  );

  const handleScrollBeginDrag = useCallback(() => {
    isUserDraggingRef.current = true;
    isMomentumRef.current = false;
  }, []);

  const handleMomentumScrollBegin = useCallback(() => {
    isMomentumRef.current = true;
  }, []);

  const handleScrollEndDrag = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const vx = Math.abs(event.nativeEvent.velocity?.x ?? 0);
      if (vx < 0.05 && !isMomentumRef.current) {
        const idx = offsetToStepIndex(
          event.nativeEvent.contentOffset.x,
          tickSpacing,
          stepCount,
        );
        emitIndex(idx, false);
        isUserDraggingRef.current = false;
      }
    },
    [emitIndex, stepCount, tickSpacing],
  );

  const handleMomentumScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const idx = offsetToStepIndex(
        event.nativeEvent.contentOffset.x,
        tickSpacing,
        stepCount,
      );
      emitIndex(idx, false);
      isMomentumRef.current = false;
      isUserDraggingRef.current = false;
    },
    [emitIndex, stepCount, tickSpacing],
  );

  const handlePressTick = useCallback(
    (index: number) => {
      if (disabled) return;
      isUserDraggingRef.current = false;
      isMomentumRef.current = false;
      emitIndex(index, true);
      const offset = stepIndexToOffset(index, tickSpacing, stepCount);
      listRef.current?.scrollToOffset({ offset, animated: true });
    },
    [disabled, emitIndex, stepCount, tickSpacing],
  );

  const handleAccessibilityAction = useCallback(
    (event: AccessibilityActionEvent) => {
      if (disabled) return;
      const delta =
        event.nativeEvent.actionName === 'increment'
          ? 1
          : event.nativeEvent.actionName === 'decrement'
            ? -1
            : 0;
      if (delta === 0) return;
      const nextIdx = Math.max(
        0,
        Math.min(stepCount, lastReportedIndexRef.current + delta),
      );
      handlePressTick(nextIdx);
    },
    [disabled, handlePressTick, stepCount],
  );

  const currentValue = stepIndexToValue(activeIndex, min, max, safeStep);
  const formattedValue = useMemo(() => {
    if (formatValue) {
      return formatValue(currentValue);
    }
    const numStr = formatRulerNumber(currentValue, precision);
    return unit ? `${numStr} ${unit}` : numStr;
  }, [currentValue, formatValue, precision, unit]);

  const getItemLayout = useCallback(
    (_: ArrayLike<number> | null | undefined, index: number) => ({
      length: tickSpacing,
      offset: tickSpacing * index,
      index,
    }),
    [tickSpacing],
  );

  const renderTick = useCallback(
    ({ item: index }: { item: number }) => {
      const isMajor =
        index === 0 ||
        index === stepCount ||
        index % effectiveMajorEvery === 0;
      const isHalfMajor =
        !isMajor &&
        effectiveMajorEvery >= 4 &&
        effectiveMajorEvery % 2 === 0 &&
        index % (effectiveMajorEvery / 2) === 0;
      const showLabel =
        index === 0 ||
        index === stepCount ||
        index % labelStride === 0;
      // Avoid crowding the final tick label right next to the preceding stride label
      const nearEndCollision =
        index !== stepCount &&
        stepCount - index > 0 &&
        (stepCount - index) * tickSpacing < 28;
      const shouldDrawLabel = showLabel && !nearEndCollision;

      let labelText: string | null = null;
      if (shouldDrawLabel) {
        const tickVal = stepIndexToValue(index, min, max, safeStep);
        labelText = formatTickLabel
          ? formatTickLabel(tickVal)
          : formatRulerNumber(tickVal, precision);
      }

      return (
        <TickItem
          index={index}
          tickSpacing={tickSpacing}
          isMajor={isMajor}
          isHalfMajor={isHalfMajor}
          isActive={index === activeIndex}
          labelText={labelText}
          compact={compact}
          disabled={disabled}
          accentFill={tokens.accent.accentFill}
          majorColor={tokens.inkSecondary}
          halfColor={tokens.inkMuted}
          minorColor={tokens.hairlineStrong}
          labelColor={tokens.inkMuted}
          activeLabelColor={tokens.accent.accentText}
          onPressTick={handlePressTick}
        />
      );
    },
    [
      activeIndex,
      compact,
      disabled,
      effectiveMajorEvery,
      formatTickLabel,
      handlePressTick,
      labelStride,
      max,
      min,
      precision,
      safeStep,
      stepCount,
      tickSpacing,
      tokens.accent.accentFill,
      tokens.accent.accentText,
      tokens.hairlineStrong,
      tokens.inkMuted,
      tokens.inkSecondary,
    ],
  );

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label ?? 'Wert auswählen'}
      accessibilityValue={{
        min,
        max,
        now: currentValue,
        text: formattedValue,
      }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={handleAccessibilityAction}
      style={[styles.wrap, disabled && styles.disabled]}
    >
      <View
        style={[
          styles.headerRow,
          !label && styles.headerCentered,
        ]}
      >
        {label ? (
          <Text
            style={[
              compact ? styles.labelCompact : styles.label,
              { color: tokens.inkSecondary },
            ]}
            numberOfLines={1}
          >
            {label}
          </Text>
        ) : null}
        <Text
          style={[
            compact ? styles.valueCompact : styles.value,
            { color: tokens.inkBlack },
          ]}
          numberOfLines={1}
        >
          {formattedValue}
        </Text>
      </View>

      <View
        onLayout={handleLayout}
        style={[
          styles.track,
          {
            height: compact ? 52 : 66,
            backgroundColor: tokens.inset,
            borderColor: tokens.hairline,
          },
        ]}
      >
        {containerWidth > 0 ? (
          <FlatList
            ref={listRef}
            data={indices}
            keyExtractor={(item) => String(item)}
            renderItem={renderTick}
            horizontal
            nestedScrollEnabled
            scrollEnabled={!disabled}
            showsHorizontalScrollIndicator={false}
            bounces={false}
            overScrollMode="never"
            decelerationRate="fast"
            snapToInterval={tickSpacing}
            snapToAlignment="start"
            scrollEventThrottle={16}
            getItemLayout={getItemLayout}
            initialNumToRender={45}
            maxToRenderPerBatch={45}
            windowSize={5}
            removeClippedSubviews={false}
            contentContainerStyle={{ paddingHorizontal: sidePadding }}
            onScroll={handleScroll}
            onScrollBeginDrag={handleScrollBeginDrag}
            onScrollEndDrag={handleScrollEndDrag}
            onMomentumScrollBegin={handleMomentumScrollBegin}
            onMomentumScrollEnd={handleMomentumScrollEnd}
            extraData={activeIndex}
          />
        ) : null}

        {/* Fixed center indicator needle */}
        <View style={styles.needleOverlay} pointerEvents="none">
          <View
            style={[
              styles.needleCap,
              { backgroundColor: tokens.accent.accentFill },
            ]}
          />
          <View
            style={[
              styles.needleLine,
              {
                height: compact ? 24 : 30,
                backgroundColor: tokens.accent.accentFill,
              },
            ]}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 6,
  },
  disabled: {
    opacity: 0.5,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  headerCentered: {
    justifyContent: 'center',
  },
  label: {
    ...typography.label,
    flexShrink: 1,
  },
  labelCompact: {
    ...typography.caption,
    flexShrink: 1,
  },
  value: {
    ...typography.headingMd,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  valueCompact: {
    ...typography.monoData,
  },
  track: {
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    position: 'relative',
  },
  tickCell: {
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 6,
    overflow: 'visible',
  },
  tickBar: {
    borderRadius: 1,
  },
  tickLabelWrap: {
    position: 'absolute',
    bottom: 6,
    left: -26,
    right: -26,
    alignItems: 'center',
  },
  tickLabel: {
    ...typography.monoCaption,
    textAlign: 'center',
  },
  needleOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  needleCap: {
    width: 6,
    height: 4,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  needleLine: {
    width: 2,
    borderRadius: 1,
  },
});
