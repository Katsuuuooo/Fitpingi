import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  DISMISS_OVERSCROLL_PX,
  DISMISS_VELOCITY_MIN_OVERSCROLL_PX,
  DISMISS_VELOCITY_THRESHOLD,
  shouldDismissOnEdgeOverscroll,
  type SheetAnchorSide,
} from '@/domain/ui/sheetDismiss';
import { radii, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

export { shouldDismissOnEdgeOverscroll, type SheetAnchorSide };

export interface BottomSheetModalHandle {
  present: () => void;
  dismiss: () => void;
  close: () => void;
  expand: () => void;
  collapse: () => void;
  snapToIndex: (index: number) => void;
}

export interface BottomSheetShellProps {
  title?: string;
  children: ReactNode;
  onDismiss?: () => void;
  /** Which viewport edge the sheet is anchored to. Defaults to `'bottom'`. */
  side?: SheetAnchorSide;
}

const DEFAULT_SLIDE_DISTANCE = Math.min(
  Math.round(Dimensions.get('window').height * 0.65),
  520,
);
const BACKDROP_OPEN_MS = 180;
const BACKDROP_CLOSE_MS = 160;
const SHEET_OPEN_MS = 230;
const SHEET_CLOSE_MS = 190;
const EDGE_EPSILON_PX = 2;

/**
 * Drop-in React Native `TextInput` replacement for `BottomSheetTextInput`.
 * Avoids `@gorhom/bottom-sheet` internal context crashes on RN 0.88 / Fabric.
 */
export const BottomSheetTextInput = TextInput;

/**
 * Crash-proof native `Modal`-backed sheet in Swiss Monochrome Studio style.
 * Implements the same imperative `present()` / `dismiss()` ref API as
 * `@gorhom/bottom-sheet` without Reanimated/GestureHandler worklet crashes.
 *
 * Supports edge overscroll-to-dismiss:
 * - Bottom-anchored sheets (`side="bottom"`): pull down further when at the
 *   very top of the scroll view (or drag the handle down) to close.
 * - Top-anchored sheets (`side="top"`): pull up further when at the very
 *   bottom of the scroll view (or drag the handle up) to close.
 */
export const BottomSheetShell = forwardRef<
  BottomSheetModalHandle,
  BottomSheetShellProps
>(function BottomSheetShell(
  { title, children, onDismiss, side = 'bottom' },
  ref,
) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const isTop = side === 'top';
  const sign = isTop ? -1 : 1;

  const [mounted, setMounted] = useState(false);
  const isOpenRef = useRef(false);
  const isUnmountedRef = useRef(false);
  const slideDistanceRef = useRef(DEFAULT_SLIDE_DISTANCE);
  const activeAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const onDismissRef = useRef(onDismiss);
  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  // Scroll & edge-dismiss tracking
  const scrollOffsetYRef = useRef(0);
  const scrollViewportHRef = useRef(0);
  const scrollContentHRef = useRef(0);
  const isScrollDraggingRef = useRef(false);
  const dragStartedAtEdgeRef = useRef(false);
  const maxOverscrollDuringDragRef = useRef(0);
  const dismissingFromGestureRef = useRef(false);

  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const sheetTranslateY = useRef(
    new Animated.Value(sign * DEFAULT_SLIDE_DISTANCE),
  ).current;

  const stopActiveAnimation = useCallback(() => {
    if (activeAnimRef.current) {
      activeAnimRef.current.stop();
      activeAnimRef.current = null;
    }
  }, []);

  const runOpenAnimation = useCallback(() => {
    stopActiveAnimation();
    const anim = Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 1,
        duration: BACKDROP_OPEN_MS,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(sheetTranslateY, {
        toValue: 0,
        duration: SHEET_OPEN_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    activeAnimRef.current = anim;
    anim.start(({ finished }) => {
      if (finished && activeAnimRef.current === anim) {
        activeAnimRef.current = null;
      }
    });
  }, [backdropOpacity, sheetTranslateY, stopActiveAnimation]);

  const snapSheetBack = useCallback(() => {
    stopActiveAnimation();
    const anim = Animated.parallel([
      Animated.spring(sheetTranslateY, {
        toValue: 0,
        damping: 22,
        stiffness: 280,
        mass: 0.7,
        useNativeDriver: true,
      }),
      Animated.timing(backdropOpacity, {
        toValue: 1,
        duration: 140,
        useNativeDriver: true,
      }),
    ]);
    activeAnimRef.current = anim;
    anim.start(({ finished }) => {
      if (finished && activeAnimRef.current === anim) {
        activeAnimRef.current = null;
      }
    });
  }, [backdropOpacity, sheetTranslateY, stopActiveAnimation]);

  const handleOpen = useCallback(() => {
    isOpenRef.current = true;
    dismissingFromGestureRef.current = false;
    scrollOffsetYRef.current = 0;
    isScrollDraggingRef.current = false;
    dragStartedAtEdgeRef.current = false;
    maxOverscrollDuringDragRef.current = 0;
    if (mounted) {
      runOpenAnimation();
      return;
    }
    backdropOpacity.setValue(0);
    sheetTranslateY.setValue(sign * slideDistanceRef.current);
    setMounted(true);
  }, [backdropOpacity, mounted, runOpenAnimation, sheetTranslateY, sign]);

  const handleClose = useCallback(() => {
    if (!isOpenRef.current) {
      return;
    }
    isOpenRef.current = false;
    if (!mounted) {
      onDismissRef.current?.();
      return;
    }

    stopActiveAnimation();
    const targetY = sign * Math.max(slideDistanceRef.current, 240);
    const anim = Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: BACKDROP_CLOSE_MS,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(sheetTranslateY, {
        toValue: targetY,
        duration: SHEET_CLOSE_MS,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    activeAnimRef.current = anim;
    anim.start(() => {
      if (activeAnimRef.current === anim) {
        activeAnimRef.current = null;
      }
      if (!isOpenRef.current && !isUnmountedRef.current) {
        setMounted(false);
        onDismissRef.current?.();
      }
    });
  }, [backdropOpacity, mounted, sheetTranslateY, sign, stopActiveAnimation]);

  useEffect(() => {
    if (mounted && isOpenRef.current) {
      runOpenAnimation();
    }
  }, [mounted, runOpenAnimation]);

  useEffect(() => {
    isUnmountedRef.current = false;
    return () => {
      isUnmountedRef.current = true;
      stopActiveAnimation();
    };
  }, [stopActiveAnimation]);

  const handleSheetLayout = useCallback((event: LayoutChangeEvent) => {
    const measuredHeight = event.nativeEvent.layout.height;
    if (measuredHeight > 0) {
      slideDistanceRef.current = Math.max(measuredHeight + 32, 240);
    }
  }, []);

  const isAtDismissEdge = useCallback(
    (offsetY: number) => {
      if (!isTop) {
        return offsetY <= EDGE_EPSILON_PX;
      }
      const maxScroll = Math.max(
        0,
        scrollContentHRef.current - scrollViewportHRef.current,
      );
      return offsetY >= maxScroll - EDGE_EPSILON_PX;
    },
    [isTop],
  );

  const computeOverscrollPx = useCallback(
    (offsetY: number) => {
      if (!isTop) {
        return Math.min(0, offsetY);
      }
      const maxScroll = Math.max(
        0,
        scrollContentHRef.current - scrollViewportHRef.current,
      );
      return Math.max(0, offsetY - maxScroll);
    },
    [isTop],
  );

  const handleScrollBeginDrag = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = event.nativeEvent.contentOffset.y;
      scrollOffsetYRef.current = y;
      isScrollDraggingRef.current = true;
      dragStartedAtEdgeRef.current = isAtDismissEdge(y);
      maxOverscrollDuringDragRef.current = 0;
    },
    [isAtDismissEdge],
  );

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = event.nativeEvent.contentOffset.y;
      scrollOffsetYRef.current = y;
      if (!isScrollDraggingRef.current || !dragStartedAtEdgeRef.current) {
        return;
      }
      const overscroll = computeOverscrollPx(y);
      if (isTop) {
        if (overscroll > maxOverscrollDuringDragRef.current) {
          maxOverscrollDuringDragRef.current = overscroll;
        }
      } else {
        if (overscroll < maxOverscrollDuringDragRef.current) {
          maxOverscrollDuringDragRef.current = overscroll;
        }
      }
    },
    [computeOverscrollPx, isTop],
  );

  const handleScrollEndDrag = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = event.nativeEvent.contentOffset.y;
      const vy = event.nativeEvent.velocity?.y ?? 0;
      const startedAtEdge = dragStartedAtEdgeRef.current;
      const overscroll = computeOverscrollPx(y);
      isScrollDraggingRef.current = false;
      dragStartedAtEdgeRef.current = false;
      maxOverscrollDuringDragRef.current = 0;

      if (
        dismissingFromGestureRef.current ||
        !isOpenRef.current
      ) {
        return;
      }
      if (
        shouldDismissOnEdgeOverscroll({
          side,
          startedAtEdge,
          overscrollPx: overscroll,
          velocityY: vy,
        })
      ) {
        dismissingFromGestureRef.current = true;
        handleClose();
      }
    },
    [computeOverscrollPx, handleClose, side],
  );

  // Drag handle PanResponder (works on both iOS and Android)
  const handlePanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_evt, g) =>
          Math.abs(g.dy) > 4 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderMove: (_evt, g) => {
          if (!isOpenRef.current) return;
          const clampedDy = isTop ? Math.min(0, g.dy) : Math.max(0, g.dy);
          sheetTranslateY.setValue(clampedDy);
          const progress = Math.min(
            1,
            Math.abs(clampedDy) / Math.max(slideDistanceRef.current * 0.75, 160),
          );
          backdropOpacity.setValue(1 - progress * 0.7);
        },
        onPanResponderRelease: (_evt, g) => {
          if (!isOpenRef.current) return;
          const towardClose = isTop ? -g.dy : g.dy;
          const velTowardClose = isTop ? -g.vy : g.vy;
          if (
            towardClose >= DISMISS_OVERSCROLL_PX ||
            (towardClose >= DISMISS_VELOCITY_MIN_OVERSCROLL_PX &&
              velTowardClose >= DISMISS_VELOCITY_THRESHOLD)
          ) {
            dismissingFromGestureRef.current = true;
            handleClose();
          } else {
            snapSheetBack();
          }
        },
        onPanResponderTerminate: () => {
          if (isOpenRef.current) {
            snapSheetBack();
          }
        },
      }),
    [backdropOpacity, handleClose, isTop, sheetTranslateY, snapSheetBack],
  );

  // Android fallback: ScrollView does not report negative contentOffset on overscroll.
  // Capture vertical drags toward the dismiss direction when already at the edge.
  const androidEdgePanResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_evt, g) => {
          if (Platform.OS !== 'android') return false;
          if (!isOpenRef.current) return false;
          if (Math.abs(g.dy) < 8 || Math.abs(g.dy) <= Math.abs(g.dx) * 1.2) {
            return false;
          }
          const pullingToClose = isTop ? g.dy < 0 : g.dy > 0;
          return pullingToClose && isAtDismissEdge(scrollOffsetYRef.current);
        },
        onPanResponderMove: (_evt, g) => {
          if (!isOpenRef.current) return;
          const clampedDy = isTop ? Math.min(0, g.dy) : Math.max(0, g.dy);
          sheetTranslateY.setValue(clampedDy);
          const progress = Math.min(
            1,
            Math.abs(clampedDy) / Math.max(slideDistanceRef.current * 0.75, 160),
          );
          backdropOpacity.setValue(1 - progress * 0.7);
        },
        onPanResponderRelease: (_evt, g) => {
          if (!isOpenRef.current) return;
          const towardClose = isTop ? -g.dy : g.dy;
          const velTowardClose = isTop ? -g.vy : g.vy;
          if (
            towardClose >= DISMISS_OVERSCROLL_PX ||
            (towardClose >= DISMISS_VELOCITY_MIN_OVERSCROLL_PX &&
              velTowardClose >= DISMISS_VELOCITY_THRESHOLD)
          ) {
            dismissingFromGestureRef.current = true;
            handleClose();
          } else {
            snapSheetBack();
          }
        },
        onPanResponderTerminate: () => {
          if (isOpenRef.current) {
            snapSheetBack();
          }
        },
      }),
    [
      backdropOpacity,
      handleClose,
      isAtDismissEdge,
      isTop,
      sheetTranslateY,
      snapSheetBack,
    ],
  );

  useImperativeHandle(
    ref,
    () => ({
      present: handleOpen,
      dismiss: handleClose,
      close: handleClose,
      expand: handleOpen,
      collapse: handleClose,
      snapToIndex: (index: number) => {
        if (index < 0) {
          handleClose();
        } else {
          handleOpen();
        }
      },
    }),
    [handleClose, handleOpen],
  );

  const handleBar = (
    <View style={styles.handleWrap} {...handlePanResponder.panHandlers}>
      <View
        style={[
          styles.handle,
          { backgroundColor: tokens.hairlineStrong },
        ]}
      />
    </View>
  );

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={handleClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[styles.root, isTop ? styles.rootTop : styles.rootBottom]}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            styles.backdrop,
            {
              backgroundColor: tokens.scrim,
              opacity: backdropOpacity,
            },
          ]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Schließen"
          style={styles.backdropHitArea}
          onPress={handleClose}
        />

        <Animated.View
          onLayout={handleSheetLayout}
          {...(Platform.OS === 'android'
            ? androidEdgePanResponder.panHandlers
            : undefined)}
          style={[
            styles.sheet,
            isTop ? styles.sheetTop : styles.sheetBottom,
            {
              backgroundColor: tokens.card,
              borderColor: tokens.hairline,
              transform: [{ translateY: sheetTranslateY }],
            },
          ]}
        >
          {!isTop ? handleBar : null}

          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            bounces
            alwaysBounceVertical
            scrollEventThrottle={16}
            onLayout={(e) => {
              scrollViewportHRef.current = e.nativeEvent.layout.height;
            }}
            onContentSizeChange={(_w, h) => {
              scrollContentHRef.current = h;
            }}
            onScrollBeginDrag={handleScrollBeginDrag}
            onScroll={handleScroll}
            onScrollEndDrag={handleScrollEndDrag}
            contentContainerStyle={[
              styles.content,
              isTop
                ? {
                    paddingTop: Math.max(insets.top, spacing.md) + spacing.xs,
                    paddingBottom: spacing.sm,
                  }
                : {
                    paddingBottom:
                      Math.max(insets.bottom, spacing.md) + spacing.sm,
                  },
            ]}
          >
            {title ? (
              <View
                style={[
                  styles.header,
                  { borderBottomColor: tokens.hairline },
                ]}
              >
                <Text style={[styles.title, { color: tokens.inkBlack }]}>
                  {title}
                </Text>
              </View>
            ) : null}
            {children}
          </ScrollView>

          {isTop ? handleBar : null}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
});

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  rootBottom: {
    justifyContent: 'flex-end',
  },
  rootTop: {
    justifyContent: 'flex-start',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  backdropHitArea: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  sheet: {
    maxHeight: '88%',
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  sheetBottom: {
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sheetTop: {
    borderBottomLeftRadius: radii.xl,
    borderBottomRightRadius: radii.xl,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  handleWrap: {
    alignItems: 'center',
    paddingVertical: spacing.xs,
    minHeight: 24,
    justifyContent: 'center',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: radii.full,
  },
  content: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
    gap: spacing.md,
  },
  header: {
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: {
    ...typography.titleSm,
  },
});
