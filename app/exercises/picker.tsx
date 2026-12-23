import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronDown, ChevronUp, Info, Plus, Search, X } from 'lucide-react-native';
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
  ExerciseDetailSheet,
  ExerciseThumbnail,
  MuscleChip,
  MuscleHeatmap,
  type BottomSheetModalHandle as BottomSheetModal,
} from '@/components/ui';
import {
  MUSCLE_GROUPS_15,
  MUSCLE_LABELS_DE,
  type MuscleGroup15,
} from '@/domain/muscles';
import { useAuth } from '@/features/auth/AuthProvider';
import { syncCommunityExercises } from '@/features/workouts/communityExerciseService';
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
  const [showMuscleMap, setShowMuscleMap] = useState(false);
  const [results, setResults] = useState<ExerciseListItem[]>([]);
  const [detailItem, setDetailItem] = useState<ExerciseDetails | null>(null);

  const handleToggleMuscle = useCallback((m: MuscleGroup15 | null) => {
    setMuscleFilter((prev) => (m === null || prev === m ? null : m));
  }, []);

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
      let active = true;
      void syncCommunityExercises().then((res) => {
        if (active && res.changed) {
          void loadResults();
        }
      });
      return () => {
        active = false;
      };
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
            placeholder="Übung suchen (z. B. Bankdrücken, Rudern)"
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
              onPress={() => handleToggleMuscle(m)}
            />
          ))}
        </ScrollView>

        <View style={styles.actionRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Muskelkarte ein- oder ausblenden"
            accessibilityState={{ expanded: showMuscleMap }}
            onPress={() => setShowMuscleMap((prev) => !prev)}
            style={({ pressed }) => [
              styles.mapToggleBtn,
              {
                backgroundColor: showMuscleMap
                  ? tokens.accent.accentSubtleBg
                  : tokens.card,
                borderColor: showMuscleMap
                  ? tokens.accent.accentBorder
                  : tokens.hairlineStrong,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.mapToggleText,
                {
                  color: showMuscleMap
                    ? tokens.accent.accentText
                    : tokens.ink,
                },
              ]}
            >
              {muscleFilter
                ? `Muskelkarte: ${MUSCLE_LABELS_DE[muscleFilter]}`
                : 'Muskelkarte'}
            </Text>
            {showMuscleMap ? (
              <ChevronUp
                size={15}
                strokeWidth={2}
                color={tokens.accent.accentText}
              />
            ) : (
              <ChevronDown
                size={15}
                strokeWidth={2}
                color={tokens.inkSecondary}
              />
            )}
          </Pressable>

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
            <Text
              style={[styles.createBtnText, { color: tokens.accent.accentText }]}
            >
              Eigene Übung
            </Text>
          </Pressable>
        </View>

        {showMuscleMap ? (
          <View style={styles.heatmapPanel}>
            <MuscleHeatmap
              compact
              interactive
              size="md"
              showSideLabels
              selectedMuscle={muscleFilter}
              onSelectMuscle={handleToggleMuscle}
            />
          </View>
        ) : null}
      </View>

      {/* Unboxed hairline-separated result list */}
      <FlatList
        data={results}
        keyExtractor={(item) => item.key}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={14}
        maxToRenderPerBatch={10}
        windowSize={7}
        removeClippedSubviews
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
              <ExerciseThumbnail
                catalogExerciseId={
                  item.source === 'catalog' ? item.id : null
                }
                fallbackGifUrl={item.gifUrl}
                size={44}
              />
              <View style={styles.itemTextCol}>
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
                  ) : item.isCommunity ? (
                    <View
                      style={[
                        styles.customTag,
                        {
                          backgroundColor: tokens.inset,
                          borderColor: tokens.hairlineStrong,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.customTagText,
                          { color: tokens.inkSecondary },
                        ]}
                      >
                        Community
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
              </View>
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

      <ExerciseDetailSheet
        ref={infoSheetRef}
        exercise={
          detailItem
            ? {
                id: detailItem.id,
                catalogExerciseId:
                  detailItem.source === 'catalog' ? detailItem.id : null,
                nameDe: detailItem.nameDe,
                nameEn: detailItem.nameEn,
                equipment: detailItem.equipment,
                defaultLoadMode: detailItem.defaultLoadMode,
                primaryMuscles: detailItem.primaryMuscles,
                secondaryMuscles: detailItem.secondaryMuscles,
                gifUrl: detailItem.gifUrl,
                instructions:
                  detailItem.instructionsDe.length > 0
                    ? detailItem.instructionsDe
                    : detailItem.instructionsEn,
              }
            : null
        }
        footer={
          isSelectMode && detailItem ? (
            <ActionButton
              variant="primary"
              label="Übung übernehmen"
              onPress={() => {
                infoSheetRef.current?.dismiss();
                handleSelect(detailItem);
              }}
            />
          ) : undefined
        }
      />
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
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  mapToggleBtn: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.sm,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  mapToggleText: {
    ...typography.label,
    flexShrink: 1,
  },
  heatmapPanel: {
    paddingTop: spacing.xs,
  },
  createBtn: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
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
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: spacing.xs,
  },
  itemMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.xs,
    gap: spacing.sm,
  },
  itemTextCol: {
    flex: 1,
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
