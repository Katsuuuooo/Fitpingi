import { BottomSheetModal } from '@gorhom/bottom-sheet';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Info, Plus, Search, X } from 'lucide-react-native';
import React, { useCallback, useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  ActionButton,
  BottomSheetShell,
  ExerciseMediaStage,
  LoadModeBadge,
  MuscleChip,
} from '@/components/ui';
import {
  MUSCLE_GROUPS_15,
  MUSCLE_LABELS_DE,
  type MuscleGroup15,
} from '@/domain/muscles';
import { useAuth } from '@/features/auth/AuthProvider';
import { deliverPickedExercise } from '@/features/workouts/exercisePickerBridge';
import {
  getExerciseDetails,
  searchExercises,
  type ExerciseDetails,
  type ExerciseListItem,
} from '@/features/workouts/exerciseRepo';
import { MIN_TOUCH_TARGET, radii, SCREEN_MARGIN, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

export default function ExercisePickerScreen() {
  const { tokens } = useTheme();
  const { userId } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string; contextKey?: string }>();
  const isSelectMode = params.mode === 'select';

  const infoSheetRef = useRef<BottomSheetModal>(null);
  const [query, setQuery] = useState('');
  const [muscleFilter, setMuscleFilter] = useState<MuscleGroup15 | null>(null);
  const [results, setResults] = useState<ExerciseListItem[]>([]);
  const [detailItem, setDetailItem] = useState<ExerciseDetails | null>(null);

  const loadResults = useCallback(async () => {
    if (!userId) return;
    try {
      const items = await searchExercises(userId, query, muscleFilter, 80);
      setResults(items);
    } catch {
      // Keep prior results on transient read failure.
    }
  }, [muscleFilter, query, userId]);

  useFocusEffect(
    useCallback(() => {
      void loadResults();
    }, [loadResults]),
  );

  const openInfoSheet = async (item: ExerciseListItem) => {
    if (!userId) return;
    try {
      const details = await getExerciseDetails(userId, item.source, item.id);
      if (details) {
        setDetailItem(details);
        infoSheetRef.current?.present();
      }
    } catch {
      // Ignore transient failure.
    }
  };

  const handleSelect = (item: ExerciseListItem) => {
    if (!isSelectMode) {
      void openInfoSheet(item);
      return;
    }
    deliverPickedExercise(
      {
        source: item.source,
        id: item.id,
        nameDe: item.nameDe,
        nameEn: item.nameEn,
        defaultLoadMode: item.defaultLoadMode,
        defaultSideMode: item.defaultSideMode,
        defaultCouplingMode: item.defaultCouplingMode,
      },
      params.contextKey,
    );
    router.back();
  };

  return (
    <View style={[styles.screen, { backgroundColor: tokens.canvas }]}>
      {/* Search + Custom Create Header */}
      <View
        style={[
          styles.topBar,
          { borderBottomColor: tokens.hairline },
        ]}
      >
        <View
          style={[
            styles.searchBox,
            {
              backgroundColor: tokens.card,
              borderColor: tokens.inputBorder,
            },
          ]}
        >
          <Search size={16} strokeWidth={1.75} color={tokens.inkMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Suche (DE, EN, z. B. Schrägbank, KH, Row)..."
            placeholderTextColor={tokens.inkMuted}
            returnKeyType="search"
            autoCorrect={false}
            style={[styles.searchInput, { color: tokens.ink }]}
          />
          {query.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Suche leeren"
              onPress={() => setQuery('')}
              style={styles.clearBtn}
            >
              <X size={16} strokeWidth={1.75} color={tokens.inkMuted} />
            </Pressable>
          ) : null}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          <MuscleChip
            label="Alle"
            selected={muscleFilter === null}
            onPress={() => setMuscleFilter(null)}
          />
          {MUSCLE_GROUPS_15.map((m) => (
            <MuscleChip
              key={m}
              label={MUSCLE_LABELS_DE[m]}
              selected={muscleFilter === m}
              onPress={() =>
                setMuscleFilter((prev) => (prev === m ? null : m))
              }
            />
          ))}
        </ScrollView>

        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/exercises/create')}
          style={({ pressed }) => [
            styles.createBtn,
            {
              backgroundColor: tokens.card,
              borderColor: tokens.hairlineStrong,
              opacity: pressed ? 0.8 : 1,
            },
          ]}
        >
          <Plus size={16} strokeWidth={2} color={tokens.accent.accentText} />
          <Text style={[styles.createBtnText, { color: tokens.accent.accentText }]}>
            Eigene Übung anlegen
          </Text>
        </Pressable>
      </View>

      {/* Unboxed hairline-separated result list */}
      <FlatList
        data={results}
        keyExtractor={(item) => item.key}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <Text style={[styles.emptyText, { color: tokens.inkMuted }]}>
            Keine Übungen gefunden. Passe den Filter an oder lege eine eigene
            Übung an.
          </Text>
        }
        renderItem={({ item }) => (
          <View
            style={[
              styles.itemRow,
              { borderBottomColor: tokens.hairline },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                isSelectMode
                  ? `${item.nameDe} auswählen`
                  : `Details zu ${item.nameDe} anzeigen`
              }
              onPress={() => handleSelect(item)}
              style={({ pressed }) => [
                styles.itemMain,
                { opacity: pressed ? 0.75 : 1 },
              ]}
            >
              <View style={styles.itemTitleRow}>
                <Text
                  style={[styles.itemName, { color: tokens.ink }]}
                  numberOfLines={1}
                >
                  {item.nameDe}
                </Text>
                {item.source === 'custom' ? (
                  <View
                    style={[
                      styles.customTag,
                      {
                        backgroundColor: tokens.accent.accentSubtleBg,
                        borderColor: tokens.accent.accentBorder,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.customTagText,
                        { color: tokens.accent.accentText },
                      ]}
                    >
                      Eigen
                    </Text>
                  </View>
                ) : null}
              </View>
              <Text
                style={[styles.itemMeta, { color: tokens.inkMuted }]}
                numberOfLines={1}
              >
                {item.primaryMuscles
                  .map((m) => MUSCLE_LABELS_DE[m])
                  .join(' · ') || 'Allgemein'}{' '}
                · {item.equipment}
                {item.nameEn ? ` · ${item.nameEn}` : ''}
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Info zu ${item.nameDe}`}
              onPress={() => void openInfoSheet(item)}
              style={({ pressed }) => [
                styles.infoBtn,
                { opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Info size={18} strokeWidth={1.75} color={tokens.inkSecondary} />
            </Pressable>
          </View>
        )}
      />

      <BottomSheetShell
        ref={infoSheetRef}
        title={detailItem?.nameDe ?? 'Übungsdetails'}
      >
        {detailItem ? (
          <View style={styles.sheetBody}>
            <View style={styles.sheetTags}>
              <LoadModeBadge loadMode={detailItem.defaultLoadMode} />
              {detailItem.primaryMuscles.map((m) => (
                <MuscleChip key={m} label={MUSCLE_LABELS_DE[m]} selected />
              ))}
              {detailItem.secondaryMuscles.map((m) => (
                <MuscleChip key={m} label={MUSCLE_LABELS_DE[m]} />
              ))}
            </View>

            {detailItem.nameEn ? (
              <Text style={[styles.itemMeta, { color: tokens.inkMuted }]}>
                Originalname: {detailItem.nameEn}
              </Text>
            ) : null}

            <ExerciseMediaStage
              exerciseId={detailItem.id}
              gifUrl={detailItem.gifUrl}
              equipment={detailItem.equipment}
              instructions={
                detailItem.instructionsDe.length > 0
                  ? detailItem.instructionsDe
                  : detailItem.instructionsEn
              }
            />

            {isSelectMode ? (
              <ActionButton
                variant="primary"
                label="Übung übernehmen"
                onPress={() => {
                  infoSheetRef.current?.dismiss();
                  handleSelect(detailItem);
                }}
              />
            ) : null}
          </View>
        ) : null}
      </BottomSheetShell>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  topBar: {
    paddingHorizontal: SCREEN_MARGIN,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
    gap: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchBox: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.sm,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  searchInput: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    ...typography.bodySm,
  },
  clearBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -spacing.xs,
  },
  filterRow: {
    gap: 6,
    paddingVertical: 2,
  },
  createBtn: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  createBtnText: {
    ...typography.label,
  },
  listContent: {
    paddingHorizontal: SCREEN_MARGIN,
    paddingBottom: spacing.xl,
  },
  itemRow: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: spacing.xs,
  },
  itemMain: {
    flex: 1,
    paddingVertical: spacing.xs,
    gap: 2,
    justifyContent: 'center',
  },
  itemTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  itemName: {
    ...typography.label,
    flexShrink: 1,
  },
  customTag: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radii.xs,
    borderWidth: StyleSheet.hairlineWidth,
  },
  customTagText: {
    ...typography.badge,
  },
  itemMeta: {
    ...typography.caption,
  },
  infoBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    ...typography.bodySm,
    paddingVertical: spacing.lg,
    textAlign: 'center',
  },
  sheetBody: {
    gap: spacing.sm,
  },
  sheetTags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
});
