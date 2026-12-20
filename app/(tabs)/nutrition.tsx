import { Utensils } from 'lucide-react-native';
import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { HairlineCard, StatusBanner } from '@/components/ui';
import { SCREEN_MARGIN, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

export default function NutritionPlaceholderScreen() {
  const { tokens } = useTheme();

  return (
    <ScrollView
      style={{ backgroundColor: tokens.canvas }}
      contentContainerStyle={styles.content}
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: tokens.inkBlack }]}>Ernährung</Text>
        <Text style={[styles.subtitle, { color: tokens.inkSecondary }]}>
          Minimaler Platzhalter für Schritt C.1.
        </Text>
      </View>

      <HairlineCard>
        <View style={styles.row}>
          <Utensils size={20} strokeWidth={1.75} color={tokens.inkSecondary} />
          <View style={styles.copy}>
            <Text style={[styles.cardTitle, { color: tokens.ink }]}>
              Ernährungstagebuch folgt in C.4
            </Text>
            <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
              Chronologisches Tagebuch ab 04:00 Uhr, DE-Basis-Lebensmittel
              (FTS5), Barcode-Scan via Open Food Facts und optionale
              KI-Freitexterfassung werden in Unterkapitel C.4 umgesetzt.
            </Text>
          </View>
        </View>
      </HairlineCard>

      <StatusBanner
        variant="info"
        label="C.1-Umfang eingehalten"
        description="Deine Kalorien- und Makroziele kannst du bereits unter Profil & Ziele verwalten."
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: SCREEN_MARGIN,
    gap: spacing.md,
  },
  header: {
    gap: spacing.xxs,
  },
  title: {
    ...typography.headingLg,
  },
  subtitle: {
    ...typography.bodySm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  copy: {
    flex: 1,
    gap: spacing.xxs,
  },
  cardTitle: {
    ...typography.titleSm,
  },
  bodySm: {
    ...typography.bodySm,
  },
});
