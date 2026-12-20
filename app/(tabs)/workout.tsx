import { Dumbbell } from 'lucide-react-native';
import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { HairlineCard, StatusBanner } from '@/components/ui';
import { SCREEN_MARGIN, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

export default function WorkoutPlaceholderScreen() {
  const { tokens } = useTheme();

  return (
    <ScrollView
      style={{ backgroundColor: tokens.canvas }}
      contentContainerStyle={styles.content}
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: tokens.inkBlack }]}>Training</Text>
        <Text style={[styles.subtitle, { color: tokens.inkSecondary }]}>
          Minimaler Platzhalter für Schritt C.1.
        </Text>
      </View>

      <HairlineCard>
        <View style={styles.row}>
          <Dumbbell size={20} strokeWidth={1.75} color={tokens.inkSecondary} />
          <View style={styles.copy}>
            <Text style={[styles.cardTitle, { color: tokens.ink }]}>
              Workout-Logger folgt in C.2
            </Text>
            <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
              Übungskatalog (FTS5), eigene Übungen, Vorlagen, fortsetzbare
              Sessions, unilaterale L | R-Split-Blöcke, PRs und Pausentimer
              werden im nächsten Unterkapitel umgesetzt.
            </Text>
          </View>
        </View>
      </HairlineCard>

      <StatusBanner
        variant="info"
        label="C.1-Umfang eingehalten"
        description="Noch keine Trainingsdaten oder Übungslisten in diesem Schritt aktiv."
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
