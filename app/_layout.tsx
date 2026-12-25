import {
  Geist_400Regular,
  Geist_500Medium,
  Geist_600SemiBold,
  Geist_700Bold,
} from '@expo-google-fonts/geist';
import { useFonts } from 'expo-font';
import * as Notifications from 'expo-notifications';
import { Stack, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import {
  SafeAreaInsetsContext,
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import { ActionButton, GlobalActiveWorkoutBar, StatusBanner } from '@/components/ui';
import { initializeDatabase } from '@/db/client';
import { seedExercisesIfNeeded } from '@/db/seed/seedExercises';
import { AuthProvider, useAuth } from '@/features/auth/AuthProvider';
import { getProfile } from '@/features/profile/profileRepo';
import {
  configureReminderNotifications,
  handleNotificationResponse,
} from '@/features/reminders/reminderService';
import { subscribeLiveActivityActions } from '@/features/widgets/liveWorkoutBridge';
import { resolveIdleAutoFinishState } from '@/domain/workouts/idleAutoFinish';
import { completeSession, getActiveSession } from '@/features/workouts/workoutRepo';
import { cancelRestTimerNotification } from '@/features/workouts/restTimerService';
import {
  hasFinishedOnboarding,
  initAuthStorage,
  markOnboardingFinished,
} from '@/storage/mmkv';
import { spacing } from '@/theme/tokens';
import { ThemeProvider, useTheme } from '@/theme/ThemeProvider';
import { FONT_FAMILY, typography } from '@/theme/typography';

void SplashScreen.preventAutoHideAsync();

function BootErrorScreen({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  const { tokens } = useTheme();

  return (
    <View style={[styles.centered, { backgroundColor: tokens.canvas }]}>
      <View style={styles.errorWrap}>
        <Text style={[styles.errorTitle, { color: tokens.inkBlack }]}>
          Start fehlgeschlagen
        </Text>
        <StatusBanner
          variant="error"
          label="Speicher konnte nicht gestartet werden"
          description={message}
        />
        <ActionButton
          variant="primary"
          label="Erneut versuchen"
          onPress={onRetry}
        />
      </View>
    </View>
  );
}

function BootLoadingScreen() {
  const { tokens } = useTheme();

  return (
    <View style={[styles.centered, { backgroundColor: tokens.canvas }]}>
      <ActivityIndicator size="large" color={tokens.accent.accentText} />
    </View>
  );
}

function RootNavigator() {
  const { isAuthenticated, isLoading, userId } = useAuth();
  const { tokens } = useTheme();
  const segments = useSegments();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [workoutBarVisible, setWorkoutBarVisible] = useState(false);

  useEffect(() => {
    if (isLoading) {
      return;
    }

    const inAuthGroup = segments[0] === '(auth)';
    const inOnboarding = segments[0] === 'onboarding';
    if (!isAuthenticated && !inAuthGroup) {
      router.replace('/(auth)/login');
      return;
    }

    if (isAuthenticated && inAuthGroup) {
      if (userId && !hasFinishedOnboarding(userId)) {
        void getProfile(userId)
          .then((profile) => {
            if (profile?.calorieTargetKcal && profile.calorieTargetKcal > 0) {
              markOnboardingFinished(userId);
              router.replace('/(tabs)');
            } else {
              router.replace('/onboarding');
            }
          })
          .catch(() => {
            router.replace('/onboarding');
          });
      } else {
        router.replace('/(tabs)');
      }
      return;
    }

    if (isAuthenticated && inOnboarding && userId && hasFinishedOnboarding(userId)) {
      router.replace('/(tabs)');
    }
  }, [isAuthenticated, isLoading, router, segments, userId]);

  useEffect(() => {
    if (!isAuthenticated || !userId) {
      return;
    }
    return subscribeLiveActivityActions(() => {
      void (async () => {
        const active = await getActiveSession(userId);
        if (!active) return;
        const idle = resolveIdleAutoFinishState(
          active.startedAt,
          active.exercises,
          Date.now(),
        );
        await cancelRestTimerNotification();
        await completeSession(userId, active.id, {
          saveChangesToTemplate: false,
          completedAtOverrideMs: idle.isWarningActive || idle.shouldAutoFinish
            ? idle.finishCompletedAtMs
            : undefined,
        });
      })();
    });
  }, [isAuthenticated, userId]);

  if (isLoading) {
    return <BootLoadingScreen />;
  }

  return (
    <View style={styles.root}>
      <GlobalActiveWorkoutBar onVisibilityChange={setWorkoutBarVisible} />
      <SafeAreaInsetsContext.Provider
        value={workoutBarVisible ? { ...insets, top: 0 } : insets}
      >
      <Stack
        screenOptions={{
        headerStyle: { backgroundColor: tokens.canvas },
        headerTintColor: tokens.ink,
        headerTitleStyle: {
          fontFamily: FONT_FAMILY.geistSemiBold,
          fontSize: 16,
          color: tokens.ink,
        },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: tokens.canvas },
      }}
    >
      <Stack.Screen name="(auth)/login" options={{ headerShown: false }} />
      <Stack.Screen name="onboarding" options={{ headerShown: false }} />
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen
        name="profile/goals"
        options={{
          title: 'Profil & Ziele',
          headerBackTitle: 'Zurück',
        }}
      />
      <Stack.Screen
        name="exercises/picker"
        options={{
          title: 'Übungen',
          headerBackTitle: 'Zurück',
        }}
      />
      <Stack.Screen
        name="exercises/create"
        options={{
          title: 'Eigene Übung',
          headerBackTitle: 'Zurück',
        }}
      />
      <Stack.Screen
        name="templates/[templateId]"
        options={{
          title: 'Vorlage bearbeiten',
          headerBackTitle: 'Zurück',
        }}
      />
      <Stack.Screen
        name="workout/active"
        options={{
          title: 'Aktives Training',
          headerBackTitle: 'Zurück',
        }}
      />
      <Stack.Screen
        name="workout/summary/[sessionId]"
        options={{
          title: 'Zusammenfassung',
          headerBackTitle: 'Fertig',
        }}
      />
      <Stack.Screen
        name="plan/editor"
        options={{
          title: 'Trainingsplan',
          headerBackTitle: 'Zurück',
        }}
      />
      <Stack.Screen
        name="nutrition/search"
        options={{
          title: 'Lebensmittel suchen',
          headerBackTitle: 'Zurück',
        }}
      />
      <Stack.Screen
        name="nutrition/scanner"
        options={{
          title: 'Barcode scannen',
          headerBackTitle: 'Zurück',
        }}
      />
      <Stack.Screen
        name="nutrition/ai-parse"
        options={{
          title: 'KI-Freitext',
          headerBackTitle: 'Zurück',
        }}
      />
      <Stack.Screen
        name="reminders/index"
        options={{
          title: 'Erinnerungen',
          headerBackTitle: 'Zurück',
        }}
      />
      <Stack.Screen
        name="social/story-create"
        options={{
          title: 'Story erstellen',
          headerBackTitle: 'Zurück',
        }}
      />
      <Stack.Screen
        name="social/story-viewer"
        options={{
          headerShown: false,
          presentation: 'fullScreenModal',
        }}
      />
      </Stack>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Geist_400Regular,
    Geist_500Medium,
    Geist_600SemiBold,
    Geist_700Bold,
  });

  const [initAttempt, setInitAttempt] = useState(0);
  const [infraReady, setInfraReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const bootstrapInfra = async () => {
      setInitError(null);
      setInfraReady(false);
      try {
        await Promise.all([
          initializeDatabase().then(() => seedExercisesIfNeeded()),
          initAuthStorage(),
        ]);
        void configureReminderNotifications();
        if (!cancelled) {
          setInfraReady(true);
        }
      } catch (error: unknown) {
        if (!cancelled) {
          setInitError(
            error instanceof Error
              ? error.message
              : 'Unbekannter Fehler beim Start der App.',
          );
        }
      }
    };

    void bootstrapInfra();

    return () => {
      cancelled = true;
    };
  }, [initAttempt]);

  useEffect(() => {
    if (!infraReady) {
      return;
    }

    void Notifications.getLastNotificationResponseAsync()
      .then((res) => {
        if (res) {
          handleNotificationResponse(res);
        }
      })
      .catch(() => undefined);

    let sub: Notifications.EventSubscription | null = null;
    try {
      sub = Notifications.addNotificationResponseReceivedListener((res) => {
        handleNotificationResponse(res);
      });
    } catch {
      // Unsupported runtime (e.g. web).
    }

    return () => {
      sub?.remove();
    };
  }, [infraReady]);

  const handleRetry = useCallback(() => {
    setInitAttempt((prev) => prev + 1);
  }, []);

  const fontsReady = fontsLoaded || fontError !== null;
  const splashCanHide = fontsReady && (infraReady || initError !== null);

  useEffect(() => {
    if (splashCanHide) {
      void SplashScreen.hideAsync().catch(() => {
        // Ignore duplicate hide calls.
      });
    }
  }, [splashCanHide]);

  return (
    <SafeAreaProvider>
      <GestureHandlerRootView style={styles.root}>
        <KeyboardProvider>
          <ThemeProvider>
            {initError !== null ? (
              <BootErrorScreen message={initError} onRetry={handleRetry} />
            ) : !fontsReady || !infraReady ? (
              <BootLoadingScreen />
            ) : (
              <AuthProvider>
                <RootNavigator />
              </AuthProvider>
            )}
          </ThemeProvider>
        </KeyboardProvider>
      </GestureHandlerRootView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.md,
  },
  errorWrap: {
    width: '100%',
    maxWidth: 420,
    gap: spacing.md,
  },
  errorTitle: {
    ...typography.headingLg,
  },
});
