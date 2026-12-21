import React, {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useState,
  type ReactNode,
} from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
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

/**
 * Drop-in React Native `TextInput` replacement for `BottomSheetTextInput`.
 * Avoids `@gorhom/bottom-sheet` internal context crashes on RN 0.88 / Fabric.
 */
export const BottomSheetTextInput = TextInput;

/**
 * Crash-proof native `Modal`-backed bottom sheet in Swiss Monochrome Studio style.
 * Implements the same imperative `present()` / `dismiss()` ref API as
 * `@gorhom/bottom-sheet` without Reanimated/GestureHandler worklet crashes.
 */
export const BottomSheetShell = forwardRef<
  BottomSheetModalHandle,
  BottomSheetShellProps
>(function BottomSheetShell({ title, children, onDismiss }, ref) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(false);

  const handleClose = useCallback(() => {
    setVisible(false);
    onDismiss?.();
  }, [onDismiss]);

  useImperativeHandle(
    ref,
    () => ({
      present: () => setVisible(true),
      dismiss: () => handleClose(),
      close: () => handleClose(),
      expand: () => setVisible(true),
      collapse: () => handleClose(),
      snapToIndex: (index: number) => {
        if (index < 0) {
          handleClose();
        } else {
          setVisible(true);
        }
      },
    }),
    [handleClose],
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={handleClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.root}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Schließen"
          style={[styles.backdrop, { backgroundColor: tokens.scrim }]}
          onPress={handleClose}
        />

        <View
          style={[
            styles.sheet,
            {
              backgroundColor: tokens.card,
              borderColor: tokens.hairline,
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
        </View>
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
