import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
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
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { radii, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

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
}

const DEFAULT_SLIDE_DISTANCE = Math.min(
  Math.round(Dimensions.get('window').height * 0.65),
  520,
);
const BACKDROP_OPEN_MS = 180;
const BACKDROP_CLOSE_MS = 160;
const SHEET_OPEN_MS = 230;
const SHEET_CLOSE_MS = 190;

/**
 * Drop-in React Native `TextInput` replacement for `BottomSheetTextInput`.
 * Avoids `@gorhom/bottom-sheet` internal context crashes on RN 0.88 / Fabric.
 */
export const BottomSheetTextInput = TextInput;

/**
 * Crash-proof native `Modal`-backed bottom sheet in Swiss Monochrome Studio style.
 * Implements the same imperative `present()` / `dismiss()` ref API as
 * `@gorhom/bottom-sheet` without Reanimated/GestureHandler worklet crashes.
 *
 * Uses `animationType="none"` with independent `Animated` opacity for the backdrop
 * scrim and translateY for the sheet body so the scrim fades cleanly without
 * sliding across the screen.
 */
export const BottomSheetShell = forwardRef<
  BottomSheetModalHandle,
  BottomSheetShellProps
>(function BottomSheetShell({ title, children, onDismiss }, ref) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();

  const [mounted, setMounted] = useState(false);
  const isOpenRef = useRef(false);
  const isUnmountedRef = useRef(false);
  const slideDistanceRef = useRef(DEFAULT_SLIDE_DISTANCE);
  const activeAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const onDismissRef = useRef(onDismiss);
  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const sheetTranslateY = useRef(
    new Animated.Value(DEFAULT_SLIDE_DISTANCE),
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

  const handleOpen = useCallback(() => {
    isOpenRef.current = true;
    if (mounted) {
      runOpenAnimation();
      return;
    }
    backdropOpacity.setValue(0);
    sheetTranslateY.setValue(slideDistanceRef.current);
    setMounted(true);
  }, [backdropOpacity, mounted, runOpenAnimation, sheetTranslateY]);

  const handleClose = useCallback(() => {
    if (!isOpenRef.current && !mounted) {
      return;
    }
    const wasOpen = isOpenRef.current;
    isOpenRef.current = false;
    if (!mounted) {
      if (wasOpen) {
        onDismissRef.current?.();
      }
      return;
    }

    stopActiveAnimation();
    const targetY = Math.max(slideDistanceRef.current, 240);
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
  }, [backdropOpacity, mounted, sheetTranslateY, stopActiveAnimation]);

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
        style={styles.root}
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
          style={[
            styles.sheet,
            {
              backgroundColor: tokens.card,
              borderColor: tokens.hairline,
              transform: [{ translateY: sheetTranslateY }],
            },
          ]}
        >
          <View style={styles.handleWrap}>
            <View
              style={[
                styles.handle,
                { backgroundColor: tokens.hairlineStrong },
              ]}
            />
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[
              styles.content,
              { paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.sm },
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
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
});

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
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
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  handleWrap: {
    alignItems: 'center',
    paddingTop: spacing.xs,
    paddingBottom: spacing.xxs,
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
