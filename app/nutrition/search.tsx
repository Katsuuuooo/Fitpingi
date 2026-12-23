import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  AlertTriangle,
  Barcode,
  Database,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react-native';
import React, { useCallback, useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  ActionButton,
  BottomSheetShell,
  BottomSheetTextInput,
  RulerPicker,
  SegmentedSwitch,
  StatusBanner,
  type BottomSheetModalHandle as BottomSheetModal,
  type SegmentedOption,
} from '@/components/ui';
import { seedFoodsForUser } from '@/db/seed/seedFoods';
import {
  getCurrentLogicalDate,
  isValidIsoDate,
} from '@/domain/date/logicalDate';
import {
  calculateEntryNutrients,
  formatDecimalDe,
  formatLocalTimeHHMM,
  parseLocaleNumber,
  resolveLoggedAtForLogicalDate,
  type FoodUnitBase,
  type NutritionAmountUnit,
} from '@/domain/nutrition/nutritionMath';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  logEntryFromFoodItem,
  searchFoodItems,
  upsertFoodItem,
  type FoodItemRecord,
} from '@/features/nutrition/nutritionRepo';
import {
  MIN_TOUCH_TARGET,
  radii,
  SCREEN_MARGIN,
  spacing,
} from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

const UNIT_BASE_OPTIONS: readonly SegmentedOption<FoodUnitBase>[] = [
  { value: '100g', label: '100 g' },
  { value: '100ml', label: '100 ml' },
];

export default function NutritionSearchScreen() {
  const { tokens } = useTheme();
  const { userId } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ date?: string }>();

  const defaultDate =
    typeof params.date === 'string' && isValidIsoDate(params.date)
      ? params.date
      : getCurrentLogicalDate();

  const logSheetRef = useRef<BottomSheetModal>(null);
  const createSheetRef = useRef<BottomSheetModal>(null);

  const [query, setQuery] = useState('');
  const [items, setItems] = useState<FoodItemRecord[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [selectedFood, setSelectedFood] = useState<FoodItemRecord | null>(null);
  const [logMode, setLogMode] = useState<'base' | 'serving'>('base');
  const [amountText, setAmountText] = useState('100');
  const [logDateText, setLogDateText] = useState(defaultDate);
  const [logTimeText, setLogTimeText] = useState(() =>
    formatLocalTimeHHMM(Date.now()),
  );
  const [logError, setLogError] = useState<string | null>(null);
  const [logging, setLogging] = useState(false);

  // Create custom food state.
  const [newName, setNewName] = useState('');
  const [newBrand, setNewBrand] = useState('');
  const [newUnitBase, setNewUnitBase] = useState<FoodUnitBase>('100g');
  const [newKcal, setNewKcal] = useState('');
  const [newProtein, setNewProtein] = useState('');
  const [newCarbs, setNewCarbs] = useState('');
  const [newFat, setNewFat] = useState('');
  const [newServingName, setNewServingName] = useState('');
  const [newServingSize, setNewServingSize] = useState('');
  const [newBarcode, setNewBarcode] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const runSearch = useCallback(
    async (text: string) => {
      if (!userId) return;
      try {
        const result = await searchFoodItems(userId, text, 50);
        setItems(result);
        setErrorMessage(null);
      } catch {
        setErrorMessage('Suche konnte nicht ausgeführt werden.');
      }
    },
    [userId],
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (userId) {
        void seedFoodsForUser(userId)
          .catch(() => {
            // Non-blocking.
          })
          .then(() => searchFoodItems(userId, query, 50))
          .then((result) => {
            if (active) {
              setItems(result);
            }
          })
          .catch(() => {
            if (active) {
              setErrorMessage('Lebensmittel konnten nicht geladen werden.');
            }
          });
      }
      return () => {
        active = false;
      };
    }, [query, userId]),
  );

  const handleQueryChange = (text: string) => {
    setQuery(text);
    void runSearch(text);
  };

  const openLogSheet = useCallback((food: FoodItemRecord) => {
    setSelectedFood(food);
    const hasServing =
      food.servingSizeBaseUnits !== null && food.servingSizeBaseUnits > 0;
    setLogMode(hasServing ? 'serving' : 'base');
    setAmountText(hasServing ? '1' : '100');
    setLogDateText(defaultDate);
    setLogTimeText(formatLocalTimeHHMM(Date.now()));
    setLogError(null);
    logSheetRef.current?.present();
  }, [defaultDate]);

  const previewNutrients = (() => {
    if (!selectedFood) return null;
    const parsed = parseLocaleNumber(amountText);
    if (parsed === null || parsed <= 0) return null;
    const unit: NutritionAmountUnit =
      logMode === 'serving'
        ? 'serving'
        : selectedFood.unitBase === '100ml'
          ? 'ml'
          : 'g';
    try {
      return calculateEntryNutrients(selectedFood, parsed, unit);
    } catch {
      return null;
    }
  })();

  const handleConfirmLog = async () => {
    if (!userId || !selectedFood) return;
    setLogError(null);
    const parsed = parseLocaleNumber(amountText);
    if (parsed === null || parsed <= 0) {
      setLogError('Bitte gib eine Menge größer als 0 ein.');
      return;
    }
    let loggedAt: number;
    try {
      loggedAt = resolveLoggedAtForLogicalDate(
        logDateText.trim(),
        logTimeText.trim(),
      );
    } catch (err: unknown) {
      setLogError(
        err instanceof Error ? err.message : 'Ungültiges Datum oder Uhrzeit.',
      );
      return;
    }

    const amountUnit: NutritionAmountUnit =
      logMode === 'serving'
        ? 'serving'
        : selectedFood.unitBase === '100ml'
          ? 'ml'
          : 'g';

    setLogging(true);
    try {
      await logEntryFromFoodItem(userId, {
        foodItemId: selectedFood.id,
        amountValue: parsed,
        amountUnit,
        loggedAt,
      });
      logSheetRef.current?.dismiss();
      router.back();
    } catch (err: unknown) {
      setLogError(
        err instanceof Error ? err.message : 'Konnte nicht gespeichert werden.',
      );
    } finally {
      setLogging(false);
    }
  };

  const handleCreateCustomFood = async () => {
    if (!userId) return;
    setCreateError(null);
    const kcal = parseLocaleNumber(newKcal);
    const protein = parseLocaleNumber(newProtein);
    const carbs = parseLocaleNumber(newCarbs);
    const fat = parseLocaleNumber(newFat);
    const servingSize = newServingSize.trim()
      ? parseLocaleNumber(newServingSize)
      : null;

    if (
      kcal === null ||
      protein === null ||
      carbs === null ||
      fat === null
    ) {
      setCreateError('Bitte gib gültige Werte für kcal, Protein, Kohlenhydrate und Fett ein.');
      return;
    }
    if (newServingSize.trim() && (servingSize === null || servingSize <= 0)) {
      setCreateError('Die Portionsgröße muss größer als 0 sein.');
      return;
    }

    setCreating(true);
    try {
      const saved = await upsertFoodItem(userId, {
        name: newName,
        brand: newBrand.trim() || null,
        unitBase: newUnitBase,
        kcalPer100: kcal,
        proteinPer100: protein,
        carbsPer100: carbs,
        fatPer100: fat,
        servingName: servingSize ? newServingName.trim() || 'Portion' : null,
        servingSizeBaseUnits: servingSize,
        barcode: newBarcode.trim() || null,
        source: 'manual',
        verificationStatus: 'verified',
      });
      createSheetRef.current?.dismiss();
      setNewName('');
      setNewBrand('');
      setNewKcal('');
      setNewProtein('');
      setNewCarbs('');
      setNewFat('');
      setNewServingName('');
      setNewServingSize('');
      setNewBarcode('');
      await runSearch(query);
      openLogSheet(saved);
    } catch (err: unknown) {
      setCreateError(
        err instanceof Error ? err.message : 'Speichern fehlgeschlagen.',
      );
    } finally {
      setCreating(false);
    }
  };

  const logModeOptions: readonly SegmentedOption<'base' | 'serving'>[] =
    selectedFood
      ? [
          {
            value: 'base',
            label: selectedFood.unitBase === '100ml' ? 'ml' : 'g',
          },
          {
            value: 'serving',
            label: selectedFood.servingName || 'Portion',
          },
        ]
      : [];

  return (
    <View style={[styles.container, { backgroundColor: tokens.canvas }]}>
      <View style={[styles.searchBarWrap, { borderBottomColor: tokens.hairline }]}>
        <View
          style={[
            styles.searchBox,
            {
              backgroundColor: tokens.inset,
              borderColor: tokens.hairlineStrong,
            },
          ]}
        >
          <Search size={18} strokeWidth={1.75} color={tokens.inkMuted} />
          <TextInput
            value={query}
            onChangeText={handleQueryChange}
            placeholder="Lebensmittel suchen…"
            placeholderTextColor={tokens.inkMuted}
            autoCapitalize="none"
            autoCorrect={false}
            style={[styles.searchInput, { color: tokens.inkBlack }]}
          />
          {query.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Suche leeren"
              onPress={() => handleQueryChange('')}
              style={styles.clearBtn}
            >
              <X size={16} strokeWidth={1.75} color={tokens.ink} />
            </Pressable>
          ) : null}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Eigenes Lebensmittel anlegen"
          onPress={() => {
            setCreateError(null);
            createSheetRef.current?.present();
          }}
          style={({ pressed }) => [
            styles.newFoodBtn,
            {
              backgroundColor: tokens.card,
              borderColor: tokens.hairlineStrong,
              opacity: pressed ? 0.8 : 1,
            },
          ]}
        >
          <Plus size={16} strokeWidth={1.75} color={tokens.accent.accentText} />
          <Text style={[styles.newFoodLabel, { color: tokens.ink }]}>Eigenes</Text>
        </Pressable>
      </View>

      {errorMessage ? (
        <View style={styles.bannerWrap}>
          <StatusBanner
            variant="error"
            icon={AlertTriangle}
            label="Fehler"
            description={errorMessage}
          />
        </View>
      ) : null}

      <View style={styles.listHeader}>
        <Text style={[styles.listHeaderLabel, { color: tokens.inkSecondary }]}>
          {query.trim().length === 0 ? 'Zuletzt verwendet' : 'Suchergebnisse'}
        </Text>
        <Text style={[styles.monoCaption, { color: tokens.inkMuted }]}>
          {items.length}
        </Text>
      </View>

      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
              Keine Treffer gefunden. Lege ein eigenes Lebensmittel an.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const Icon =
            item.source === 'manual'
              ? ShieldCheck
              : item.source === 'open_food_facts'
                ? Barcode
                : item.source === 'ai'
                  ? Sparkles
                  : Database;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${item.name} auswählen`}
              onPress={() => openLogSheet(item)}
              style={({ pressed }) => [
                styles.row,
                {
                  borderBottomColor: tokens.hairline,
                  backgroundColor: pressed ? tokens.inset : tokens.canvas,
                },
              ]}
            >
              <View style={styles.rowLeft}>
                <Text
                  style={[styles.rowTitle, { color: tokens.inkBlack }]}
                  numberOfLines={1}
                >
                  {item.name}
                </Text>
                <View style={styles.rowMeta}>
                  <Icon size={12} strokeWidth={1.75} color={tokens.inkMuted} />
                  <Text style={[styles.rowSub, { color: tokens.inkSecondary }]}>
                    {item.brand ? `${item.brand} · ` : ''}
                    {item.unitBase}
                    {item.servingSizeBaseUnits
                      ? ` · 1 ${item.servingName ?? 'Portion'} = ${formatDecimalDe(item.servingSizeBaseUnits, 0)} ${item.unitBase === '100ml' ? 'ml' : 'g'}`
                      : ''}
                  </Text>
                </View>
                <Text style={[styles.rowMacros, { color: tokens.inkMuted }]}>
                  {formatDecimalDe(item.proteinPer100, 0)} g Protein ·{' '}
                  {formatDecimalDe(item.carbsPer100, 0)} g Kohlenhydrate ·{' '}
                  {formatDecimalDe(item.fatPer100, 0)} g Fett
                </Text>
              </View>
              <View style={styles.rowRight}>
                <Text style={[styles.monoData, { color: tokens.inkBlack }]}>
                  {Math.round(item.kcalPer100)}
                </Text>
                <Text style={[styles.monoCaption, { color: tokens.inkMuted }]}>
                  kcal
                </Text>
              </View>
            </Pressable>
          );
        }}
      />

      <BottomSheetShell
        ref={logSheetRef}
        title={selectedFood?.name ?? 'Menge loggen'}
      >
        <View style={styles.sheetBody}>
          {logError ? (
            <StatusBanner
              variant="error"
              icon={AlertTriangle}
              label="Eingabe prüfen"
              description={logError}
            />
          ) : null}

          {selectedFood?.servingSizeBaseUnits ? (
            <SegmentedSwitch
              options={logModeOptions}
              value={logMode}
              onChange={(next) => {
                setLogMode(next);
                setAmountText(next === 'serving' ? '1' : '100');
              }}
              shape="rounded"
            />
          ) : null}

          <View style={styles.fieldGroup}>
            <Text style={[styles.fieldLabel, { color: tokens.ink }]}>
              Menge (
              {logMode === 'serving'
                ? selectedFood?.servingName || 'Portion'
                : selectedFood?.unitBase === '100ml'
                  ? 'ml'
                  : 'g'}
              )
            </Text>
            <BottomSheetTextInput
              value={amountText}
              onChangeText={setAmountText}
              keyboardType="decimal-pad"
              placeholderTextColor={tokens.inkMuted}
              style={[
                styles.sheetInput,
                {
                  backgroundColor: tokens.inset,
                  borderColor: tokens.hairlineStrong,
                  color: tokens.inkBlack,
                },
              ]}
            />
            <RulerPicker
              value={(() => {
                const parsed = parseLocaleNumber(amountText);
                const fallback = logMode === 'serving' ? 1 : 100;
                const val = parsed !== null && parsed > 0 ? parsed : fallback;
                return logMode === 'serving'
                  ? Math.max(0.5, Math.min(10, val))
                  : Math.max(5, Math.min(1000, val));
              })()}
              min={logMode === 'serving' ? 0.5 : 5}
              max={logMode === 'serving' ? 10 : 1000}
              step={logMode === 'serving' ? 0.5 : 5}
              majorTickEvery={logMode === 'serving' ? 2 : 10}
              unit={
                logMode === 'serving'
                  ? selectedFood?.servingName || 'Portion'
                  : selectedFood?.unitBase === '100ml'
                    ? 'ml'
                    : 'g'
              }
              formatValue={(v) => {
                const unitLabel =
                  logMode === 'serving'
                    ? selectedFood?.servingName || 'Portion'
                    : selectedFood?.unitBase === '100ml'
                      ? 'ml'
                      : 'g';
                return `${formatDecimalDe(v, logMode === 'serving' ? 1 : 0)} ${unitLabel}`;
              }}
              compact
              onChange={(val) =>
                setAmountText(
                  formatDecimalDe(val, logMode === 'serving' ? 1 : 0),
                )
              }
            />
          </View>

          {previewNutrients ? (
            <View
              style={[
                styles.previewBox,
                {
                  backgroundColor: tokens.inset,
                  borderColor: tokens.hairline,
                },
              ]}
            >
              <Text style={[styles.monoData, { color: tokens.inkBlack }]}>
                {previewNutrients.kcal} kcal
              </Text>
              <Text style={[styles.monoCaption, { color: tokens.inkSecondary }]}>
                {formatDecimalDe(previewNutrients.proteinG, 1)} g Protein ·{' '}
                {formatDecimalDe(previewNutrients.carbsG, 1)} g Kohlenhydrate ·{' '}
                {formatDecimalDe(previewNutrients.fatG, 1)} g Fett
              </Text>
            </View>
          ) : null}

          <View style={styles.twoCol}>
            <View style={[styles.fieldGroup, styles.flexOne]}>
              <Text style={[styles.fieldLabel, { color: tokens.ink }]}>
                Datum
              </Text>
              <BottomSheetTextInput
                value={logDateText}
                onChangeText={setLogDateText}
                autoCapitalize="none"
                placeholderTextColor={tokens.inkMuted}
                style={[
                  styles.sheetInput,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                    color: tokens.inkBlack,
                  },
                ]}
              />
            </View>
            <View style={[styles.fieldGroup, { width: 112 }]}>
              <Text style={[styles.fieldLabel, { color: tokens.ink }]}>
                Uhrzeit
              </Text>
              <BottomSheetTextInput
                value={logTimeText}
                onChangeText={setLogTimeText}
                autoCapitalize="none"
                maxLength={5}
                placeholder="12:30"
                placeholderTextColor={tokens.inkMuted}
                style={[
                  styles.sheetInput,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                    color: tokens.inkBlack,
                  },
                ]}
              />
            </View>
          </View>

          <ActionButton
            variant="primary"
            label="Eintragen"
            loading={logging}
            disabled={logging}
            onPress={() => void handleConfirmLog()}
          />
        </View>
      </BottomSheetShell>

      <BottomSheetShell ref={createSheetRef} title="Eigenes Lebensmittel">
        <View style={styles.sheetBody}>
          {createError ? (
            <StatusBanner
              variant="error"
              icon={AlertTriangle}
              label="Eingabe prüfen"
              description={createError}
            />
          ) : null}

          <View style={styles.fieldGroup}>
            <Text style={[styles.fieldLabel, { color: tokens.ink }]}>Name</Text>
            <BottomSheetTextInput
              value={newName}
              onChangeText={setNewName}
              placeholder="z. B. Skyr Vanille"
              placeholderTextColor={tokens.inkMuted}
              style={[
                styles.sheetTextInput,
                {
                  backgroundColor: tokens.inset,
                  borderColor: tokens.hairlineStrong,
                  color: tokens.inkBlack,
                },
              ]}
            />
          </View>

          <View style={styles.twoCol}>
            <View style={[styles.fieldGroup, styles.flexOne]}>
              <Text style={[styles.fieldLabel, { color: tokens.ink }]}>
                Marke (optional)
              </Text>
              <BottomSheetTextInput
                value={newBrand}
                onChangeText={setNewBrand}
                placeholderTextColor={tokens.inkMuted}
                style={[
                  styles.sheetTextInput,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                    color: tokens.inkBlack,
                  },
                ]}
              />
            </View>
            <View style={[styles.fieldGroup, styles.flexOne]}>
              <Text style={[styles.fieldLabel, { color: tokens.ink }]}>
                Barcode (optional)
              </Text>
              <BottomSheetTextInput
                value={newBarcode}
                onChangeText={setNewBarcode}
                keyboardType="number-pad"
                placeholderTextColor={tokens.inkMuted}
                style={[
                  styles.sheetInput,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                    color: tokens.inkBlack,
                  },
                ]}
              />
            </View>
          </View>

          <SegmentedSwitch
            options={UNIT_BASE_OPTIONS}
            value={newUnitBase}
            onChange={setNewUnitBase}
            shape="rounded"
          />

          <View style={styles.twoCol}>
            <View style={[styles.fieldGroup, styles.flexOne]}>
              <Text style={[styles.fieldLabel, { color: tokens.ink }]}>
                kcal / {newUnitBase}
              </Text>
              <BottomSheetTextInput
                value={newKcal}
                onChangeText={setNewKcal}
                keyboardType="decimal-pad"
                placeholderTextColor={tokens.inkMuted}
                style={[
                  styles.sheetInput,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                    color: tokens.inkBlack,
                  },
                ]}
              />
            </View>
            <View style={[styles.fieldGroup, styles.flexOne]}>
              <Text style={[styles.fieldLabel, { color: tokens.ink }]}>
                Protein (g)
              </Text>
              <BottomSheetTextInput
                value={newProtein}
                onChangeText={setNewProtein}
                keyboardType="decimal-pad"
                placeholderTextColor={tokens.inkMuted}
                style={[
                  styles.sheetInput,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                    color: tokens.inkBlack,
                  },
                ]}
              />
            </View>
          </View>

          <View style={styles.twoCol}>
            <View style={[styles.fieldGroup, styles.flexOne]}>
              <Text style={[styles.fieldLabel, { color: tokens.ink }]}>
                Kohlenhydrate (g)
              </Text>
              <BottomSheetTextInput
                value={newCarbs}
                onChangeText={setNewCarbs}
                keyboardType="decimal-pad"
                placeholderTextColor={tokens.inkMuted}
                style={[
                  styles.sheetInput,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                    color: tokens.inkBlack,
                  },
                ]}
              />
            </View>
            <View style={[styles.fieldGroup, styles.flexOne]}>
              <Text style={[styles.fieldLabel, { color: tokens.ink }]}>
                Fett (g)
              </Text>
              <BottomSheetTextInput
                value={newFat}
                onChangeText={setNewFat}
                keyboardType="decimal-pad"
                placeholderTextColor={tokens.inkMuted}
                style={[
                  styles.sheetInput,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                    color: tokens.inkBlack,
                  },
                ]}
              />
            </View>
          </View>

          <View style={styles.twoCol}>
            <View style={[styles.fieldGroup, styles.flexOne]}>
              <Text style={[styles.fieldLabel, { color: tokens.ink }]}>
                Portionsname (optional)
              </Text>
              <BottomSheetTextInput
                value={newServingName}
                onChangeText={setNewServingName}
                placeholder="z. B. Stück"
                placeholderTextColor={tokens.inkMuted}
                style={[
                  styles.sheetTextInput,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                    color: tokens.inkBlack,
                  },
                ]}
              />
            </View>
            <View style={[styles.fieldGroup, styles.flexOne]}>
              <Text style={[styles.fieldLabel, { color: tokens.ink }]}>
                Größe ({newUnitBase === '100ml' ? 'ml' : 'g'})
              </Text>
              <BottomSheetTextInput
                value={newServingSize}
                onChangeText={setNewServingSize}
                keyboardType="decimal-pad"
                placeholder="z. B. 55"
                placeholderTextColor={tokens.inkMuted}
                style={[
                  styles.sheetInput,
                  {
                    backgroundColor: tokens.inset,
                    borderColor: tokens.hairlineStrong,
                    color: tokens.inkBlack,
                  },
                ]}
              />
            </View>
          </View>

          <ActionButton
            variant="primary"
            label="Speichern & loggen"
            loading={creating}
            disabled={creating}
            onPress={() => void handleCreateCustomFood()}
          />
        </View>
      </BottomSheetShell>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  searchBarWrap: {
    padding: SCREEN_MARGIN,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchBox: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingLeft: spacing.sm,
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
  },
  newFoodBtn: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderRadius: radii.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  newFoodLabel: {
    ...typography.label,
  },
  bannerWrap: {
    paddingHorizontal: SCREEN_MARGIN,
    paddingTop: spacing.sm,
  },
  listHeader: {
    paddingHorizontal: SCREEN_MARGIN,
    paddingVertical: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  listHeaderLabel: {
    ...typography.caption,
  },
  emptyWrap: {
    padding: SCREEN_MARGIN,
  },
  row: {
    minHeight: 56,
    paddingHorizontal: SCREEN_MARGIN,
    paddingVertical: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  rowLeft: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowTitle: {
    ...typography.label,
  },
  rowMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  rowSub: {
    ...typography.caption,
    flex: 1,
  },
  rowMacros: {
    ...typography.caption,
  },
  rowRight: {
    alignItems: 'flex-end',
    gap: 2,
  },
  monoData: {
    ...typography.monoData,
  },
  monoCaption: {
    ...typography.monoCaption,
  },
  bodySm: {
    ...typography.bodySm,
  },
  sheetBody: {
    gap: spacing.sm,
  },
  fieldGroup: {
    gap: spacing.xxs,
  },
  fieldLabel: {
    ...typography.caption,
  },
  sheetInput: {
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    ...typography.monoInput,
  },
  sheetTextInput: {
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    ...typography.bodySm,
  },
  twoCol: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  flexOne: {
    flex: 1,
  },
  quickChipsRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: 4,
  },
  chipBtn: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewBox: {
    padding: spacing.sm,
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 2,
  },
});
