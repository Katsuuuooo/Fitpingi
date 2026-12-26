import { Tabs } from 'expo-router';
import {
  Calendar,
  Dumbbell,
  Settings,
  Users,
  Utensils,
} from 'lucide-react-native';
import React from 'react';
import { StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MIN_TOUCH_TARGET, NO_SHADOW, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { FONT_FAMILY } from '@/theme/typography';

export default function TabsLayout() {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, spacing.xxs);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        headerStyle: {
          backgroundColor: tokens.canvas,
        },
        headerTintColor: tokens.ink,
        headerTitleStyle: {
          fontFamily: FONT_FAMILY.geistSemiBold,
          fontSize: 16,
          color: tokens.ink,
        },
        headerShadowVisible: false,
        tabBarActiveTintColor: tokens.accent.accentText,
        tabBarInactiveTintColor: tokens.inkSecondary,
        tabBarStyle: {
          backgroundColor: tokens.canvas,
          borderTopColor: tokens.hairline,
          borderTopWidth: StyleSheet.hairlineWidth,
          height: 56 + bottomInset,
          paddingTop: spacing.xxs,
          paddingBottom: bottomInset,
          ...NO_SHADOW,
        },
        tabBarItemStyle: {
          minHeight: MIN_TOUCH_TARGET,
        },
        tabBarLabelStyle: {
          fontFamily: FONT_FAMILY.geistMedium,
          fontSize: 11,
        },
        sceneStyle: {
          backgroundColor: tokens.canvas,
          paddingTop: insets.top,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Heute',
          tabBarLabel: 'Heute',
          tabBarIcon: ({ color, size }) => (
            <Calendar size={size} strokeWidth={1.75} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="workout"
        options={{
          title: 'Training',
          tabBarLabel: 'Training',
          tabBarIcon: ({ color, size }) => (
            <Dumbbell size={size} strokeWidth={1.75} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="nutrition"
        options={{
          title: 'Ernährung',
          tabBarLabel: 'Ernährung',
          tabBarIcon: ({ color, size }) => (
            <Utensils size={size} strokeWidth={1.75} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="social"
        options={{
          title: 'Freunde',
          tabBarLabel: 'Freunde',
          tabBarIcon: ({ color, size }) => (
            <Users size={size} strokeWidth={1.75} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Einstellungen',
          tabBarLabel: 'Einstellungen',
          tabBarIcon: ({ color, size }) => (
            <Settings size={size} strokeWidth={1.75} color={color} />
          ),
        }}
      />
    </Tabs>
  );
}
