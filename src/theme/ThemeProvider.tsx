import * as NavigationBar from 'expo-navigation-bar';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Platform, useColorScheme } from 'react-native';

import {
  getHueAngle,
  getThemePreference,
  MMKV_KEYS,
  setHueAngle as persistHueAngle,
  setThemePreference as persistThemePreference,
  userStateStorage,
  type ThemePreference,
} from '../storage/mmkv';
import { DEFAULT_HUE_ANGLE, type ColorMode } from './hueEngine';
import { buildThemeTokens, type ThemeTokens } from './tokens';

export interface ThemeContextValue {
  colorMode: ColorMode;
  themePreference: ThemePreference;
  hueAngle: number;
  tokens: ThemeTokens;
  setHueAngle: (nextHue: number) => void;
  resetHueAngle: () => void;
  setThemePreference: (nextPreference: ThemePreference) => void;
  reloadFromStorage: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
  children: ReactNode;
}

export function ThemeProvider({ children }: ThemeProviderProps) {
  const systemColorScheme = useColorScheme();
  const [themePreference, setThemePreferenceState] = useState<ThemePreference>(
    () => getThemePreference(),
  );
  const [hueAngle, setHueAngleState] = useState<number>(() => getHueAngle());

  // Fallback to 'light' if RN `useColorScheme()` returns null/undefined.
  const colorMode: ColorMode =
    themePreference === 'system'
      ? systemColorScheme === 'dark'
        ? 'dark'
        : 'light'
      : themePreference;
  const isDark = colorMode === 'dark';

  const tokens = useMemo(
    () => buildThemeTokens(colorMode, hueAngle),
    [colorMode, hueAngle],
  );

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(tokens.canvas).catch(() => {
      // Ignore unsupported environments (e.g. headless test runners).
    });
    if (Platform.OS === 'android') {
      // Verified directly in expo-navigation-bar@58.0.4:
      // NavigationBarModule.kt:131 sets `hasLightBackground = style == "dark"`
      // (`isAppearanceLightNavigationBars = hasLightBackground`), and
      // NavigationBar.android.js:11 maps `auto` to `isLightColorScheme() ? 'dark' : 'light'`.
      // Thus `'light'` yields light icons on dark bg and `'dark'` yields dark icons on light bg
      // (matching `expo-status-bar`), despite stale doc comments in NavigationBar.types.d.ts.
      NavigationBar.setStyle(isDark ? 'light' : 'dark');
    }
  }, [isDark, tokens.canvas]);

  const widgetSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (widgetSyncTimerRef.current !== null) {
        clearTimeout(widgetSyncTimerRef.current);
      }
    };
  }, []);

  const syncWidgetAccent = useCallback(() => {
    if (widgetSyncTimerRef.current !== null) {
      clearTimeout(widgetSyncTimerRef.current);
    }
    widgetSyncTimerRef.current = setTimeout(() => {
      widgetSyncTimerRef.current = null;
      const activeUserId = userStateStorage.getString(
        MMKV_KEYS.userState.activeUserId,
      );
      if (!activeUserId) return;
      void import('@/features/widgets/widgetBridge')
        .then((mod) => mod.syncAllWidgets(activeUserId))
        .catch(() => undefined);
      void import('@/features/widgets/liveWorkoutBridge')
        .then((mod) => mod.syncActiveWorkoutLiveSurfaceForUser(activeUserId))
        .catch(() => undefined);
    }, 400);
  }, []);

  const setHueAngle = useCallback(
    (nextHue: number) => {
      const normalized = persistHueAngle(nextHue);
      setHueAngleState(normalized);
      syncWidgetAccent();
    },
    [syncWidgetAccent],
  );

  const resetHueAngle = useCallback(() => {
    const normalized = persistHueAngle(DEFAULT_HUE_ANGLE);
    setHueAngleState(normalized);
    syncWidgetAccent();
  }, [syncWidgetAccent]);

  const setThemePreference = useCallback((nextPreference: ThemePreference) => {
    persistThemePreference(nextPreference);
    setThemePreferenceState(nextPreference);
  }, []);

  const reloadFromStorage = useCallback(() => {
    setThemePreferenceState(getThemePreference());
    setHueAngleState(getHueAngle());
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      colorMode,
      themePreference,
      hueAngle,
      tokens,
      setHueAngle,
      resetHueAngle,
      setThemePreference,
      reloadFromStorage,
    }),
    [
      colorMode,
      themePreference,
      hueAngle,
      tokens,
      setHueAngle,
      resetHueAngle,
      setThemePreference,
      reloadFromStorage,
    ],
  );

  return (
    <ThemeContext.Provider value={value}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (ctx === null) {
    throw new Error('useTheme() must be used within a <ThemeProvider>.');
  }
  return ctx;
}
