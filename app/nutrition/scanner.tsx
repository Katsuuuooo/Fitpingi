import {
  CameraView,
  useCameraPermissions,
  type BarcodeScanningResult,
} from 'expo-camera';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  AlertTriangle,
  Barcode,
  Camera,
  CheckCircle2,
  Search,
} from 'lucide-react-native';
import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  ActionButton,
  BottomSheetShell,
  BottomSheetTextInput,
  HairlineCard,
  RulerPicker,
  SegmentedSwitch,
  StatusBanner,
  type BottomSheetModalHandle as BottomSheetModal,
  type SegmentedOption,
} from '@/components/ui';
import {
  getCurrentLogicalDate,
  isValidIsoDate,
} from '@/domain/date/logicalDate';
import {
  formatDecimalDe,
  formatLocalTimeHHMM,
  parseLocaleNumber,
  resolveLoggedAtForLogicalDate,
  type FoodUnitBase,
  type NutritionAmountUnit,
} from '@/domain/nutrition/nutritionMath';
import {
  normalizeBarcode,
  type OffMissingField,
} from '@/domain/nutrition/openFoodFactsParser';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  getFoodItemByBarcode,
  logEntryFromFoodItem,
  upsertFoodItem,
  type FoodItemRecord,
} from '@/features/nutrition/nutritionRepo';
import { lookupOpenFoodFactsBarcode } from '@/providers/nutrition/openFoodFactsClient';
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

const MISSING_FIELD_LABELS: Readonly<Record<OffMissingField, string>> = {
  name: 'Name',
  kcal: 'kcal',
  protein: 'Protein',
  carbs: 'Kohlenhydrate',
  fat: 'Fett',
};

export default function BarcodeScannerScreen() {
  const { tokens } = useTheme();
  const { userId } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ date?: string }>();
  const [permission, requestPermission] = useCameraPermissions();

  const defaultDate =
    typeof params.date === 'string' && isValidIsoDate(params.date)
      ? params.date
      : getCurrentLogicalDate();

  const logSheetRef = useRef<BottomSheetModal>(null);
  const editSheetRef = useRef<BottomSheetModal>(null);
  const lookupInFlightRef = useRef(false);

  const [manualBarcode, setManualBarcode] = useState('');
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [scanPaused, setScanPaused] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Log sheet state.
  const [foundFood, setFoundFood] = useState<FoodItemRecord | null>(null);
  const [logMode, setLogMode] = useState<'base' | 'serving'>('base');
  const [logAmount, setLogAmount] = useState('100');
  const [logDate, setLogDate] = useState(defaultDate);
  const [logTime, setLogTime] = useState(() => formatLocalTimeHHMM(Date.now()));
  const [logError, setLogError] = useState<string | null>(null);
  const [savingLog, setSavingLog] = useState(false);

  // Pre-filled manual fallback sheet state.
  const [draftBarcode, setDraftBarcode] = useState('');
  const [draftName, setDraftName] = useState('');
  const [draftBrand, setDraftBrand] = useState('');
  const [draftUnitBase, setDraftUnitBase] = useState<FoodUnitBase>('100g');
  const [draftKcal, setDraftKcal] = useState('');
  const [draftProtein, setDraftProtein] = useState('');
  const [draftCarbs, setDraftCarbs] = useState('');
  const [draftFat, setDraftFat] = useState('');
  const [draftServingName, setDraftServingName] = useState('');
  const [draftServingSize, setDraftServingSize] = useState('');
  const [draftMissingNotice, setDraftMissingNotice] = useState<string | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);

  const openLogSheetForFood = useCallback(
    (food: FoodItemRecord, notice: string | null) => {
      setFoundFood(food);
      const hasServing =
        food.servingSizeBaseUnits !== null && food.servingSizeBaseUnits > 0;
      setLogMode(hasServing ? 'serving' : 'base');
      setLogAmount(hasServing ? '1' : '100');
      setLogDate(defaultDate);
      setLogTime(formatLocalTimeHHMM(Date.now()));
      setLogError(null);
      setStatusNotice(notice);
      logSheetRef.current?.present();
    },
    [defaultDate],
  );

  const handleBarcodeLookup = useCallback(
    async (rawCode: string) => {
      if (!userId || lookupInFlightRef.current) {
        return;
      }
      const normalized = normalizeBarcode(rawCode);
      if (!normalized) {
        setErrorMessage('Ungültiger Barcode (nur Ziffern erlaubt).');
        return;
      }

      lookupInFlightRef.current = true;
      setScanPaused(true);
      setIsLookingUp(true);
      setErrorMessage(null);
      setStatusNotice(null);

      try {
        // 1. Local SQLite lookup first (0 ms, offline safe, preserves verified manual edits).
        const localHit = await getFoodItemByBarcode(userId, normalized);
        if (localHit) {
          openLogSheetForFood(localHit, `Gefunden: ${normalized}`);
          return;
        }

        // 2. Open Food Facts v2 fallback ONLY for barcodes.
        const offResult = await lookupOpenFoodFactsBarcode(normalized);
        if (offResult.kind === 'complete') {
          const saved = await upsertFoodItem(userId, {
            barcode: offResult.product.barcode,
            name: offResult.product.name,
            brand: offResult.product.brand,
            unitBase: offResult.product.unitBase,
            kcalPer100: offResult.product.kcalPer100,
            proteinPer100: offResult.product.proteinPer100,
            carbsPer100: offResult.product.carbsPer100,
            fatPer100: offResult.product.fatPer100,
            servingName: offResult.product.servingName,
            servingSizeBaseUnits: offResult.product.servingSizeBaseUnits,
            source: 'open_food_facts',
            verificationStatus: 'verified',
          });
          openLogSheetForFood(saved, `Produkt geladen: ${normalized}`);
          return;
        }

        if (offResult.kind === 'incomplete') {
          const p = offResult.partial;
          setDraftBarcode(p.barcode);
          setDraftName(p.name);
          setDraftBrand(p.brand ?? '');
          setDraftUnitBase(p.unitBase);
          setDraftKcal(p.kcalPer100 !== null ? String(p.kcalPer100) : '');
          setDraftProtein(
            p.proteinPer100 !== null ? formatDecimalDe(p.proteinPer100, 1) : '',
          );
          setDraftCarbs(
            p.carbsPer100 !== null ? formatDecimalDe(p.carbsPer100, 1) : '',
          );
          setDraftFat(
            p.fatPer100 !== null ? formatDecimalDe(p.fatPer100, 1) : '',
          );
          setDraftServingName(p.servingName ?? '');
          setDraftServingSize(
            p.servingSizeBaseUnits !== null
              ? formatDecimalDe(p.servingSizeBaseUnits, 1)
              : '',
          );
          setDraftMissingNotice(
            `Fehlende Angaben: ${offResult.missingFields.map((f) => MISSING_FIELD_LABELS[f]).join(', ')}. Bitte ergänzen.`,
          );
          setDraftError(null);
          editSheetRef.current?.present();
          return;
        }

        // Not found / invalid -> open clean manual fallback sheet pre-filled with barcode.
        setDraftBarcode(normalized);
        setDraftName('');
        setDraftBrand('');
        setDraftUnitBase('100g');
        setDraftKcal('');
        setDraftProtein('');
        setDraftCarbs('');
        setDraftFat('');
        setDraftServingName('');
        setDraftServingSize('');
        setDraftMissingNotice(
          `Kein Produkt für ${normalized} gefunden. Bitte manuell eintragen.`,
        );
        setDraftError(null);
        editSheetRef.current?.present();
      } catch (err: unknown) {
        setDraftBarcode(normalized);
        setDraftName('');
        setDraftBrand('');
        setDraftUnitBase('100g');
        setDraftKcal('');
        setDraftProtein('');
        setDraftCarbs('');
        setDraftFat('');
        setDraftServingName('');
        setDraftServingSize('');
        setDraftMissingNotice(
          err instanceof Error
            ? err.message
            : 'Produktdatenbank nicht erreichbar. Bitte manuell eintragen.',
        );
        setDraftError(null);
        editSheetRef.current?.present();
      } finally {
        setIsLookingUp(false);
        lookupInFlightRef.current = false;
      }
    },
    [openLogSheetForFood, userId],
  );

  const handleCameraScan = useCallback(
    (result: BarcodeScanningResult) => {
      if (scanPaused || isLookingUp || !result.data) {
        return;
      }
      setManualBarcode(result.data);
      void handleBarcodeLookup(result.data);
    },
    [handleBarcodeLookup, isLookingUp, scanPaused],
  );

  const handleConfirmLog = async () => {
    if (!userId || !foundFood) return;
    setLogError(null);
    const amount = parseLocaleNumber(logAmount);
    if (amount === null || amount <= 0) {
      setLogError('Bitte gib eine Menge größer als 0 ein.');
      return;
    }
    let loggedAt: number;
    try {
      loggedAt = resolveLoggedAtForLogicalDate(logDate.trim(), logTime.trim());
    } catch (err: unknown) {
      setLogError(
        err instanceof Error ? err.message : 'Ungültiges Datum oder Uhrzeit.',
      );
      return;
    }

    const amountUnit: NutritionAmountUnit =
      logMode === 'serving'
        ? 'serving'
        : foundFood.unitBase === '100ml'
          ? 'ml'
          : 'g';

    setSavingLog(true);
    try {
      await logEntryFromFoodItem(userId, {
        foodItemId: foundFood.id,
        amountValue: amount,
        amountUnit,
        loggedAt,
      });
      logSheetRef.current?.dismiss();
      router.back();
    } catch (err: unknown) {
      setLogError(
        err instanceof Error ? err.message : 'Speichern fehlgeschlagen.',
      );
    } finally {
      setSavingLog(false);
    }
  };

  const handleSaveManualDraft = async () => {
    if (!userId) return;
    setDraftError(null);
    const kcal = parseLocaleNumber(draftKcal);
    const protein = parseLocaleNumber(draftProtein);
    const carbs = parseLocaleNumber(draftCarbs);
    const fat = parseLocaleNumber(draftFat);
    const servingSize = draftServingSize.trim()
      ? parseLocaleNumber(draftServingSize)
      : null;

    if (
      kcal === null ||
      protein === null ||
      carbs === null ||
      fat === null
    ) {
      setDraftError('Bitte gib Werte für kcal, Protein, Kohlenhydrate und Fett ein.');
      return;
    }

    setSavingDraft(true);
    try {
      const saved = await upsertFoodItem(userId, {
        barcode: draftBarcode.trim() || null,
        name: draftName,
        brand: draftBrand.trim() || null,
        unitBase: draftUnitBase,
        kcalPer100: kcal,
        proteinPer100: protein,
        carbsPer100: carbs,
        fatPer100: fat,
        servingName: servingSize ? draftServingName.trim() || 'Portion' : null,
        servingSizeBaseUnits: servingSize,
        source: 'manual',
        verificationStatus: 'verified',
      });
      editSheetRef.current?.dismiss();
      openLogSheetForFood(saved, 'Manuell gespeichert.');
    } catch (err: unknown) {
      setDraftError(
        err instanceof Error ? err.message : 'Speichern fehlgeschlagen.',
      );
    } finally {
      setSavingDraft(false);
    }
  };

  const logModeOptions: readonly SegmentedOption<'base' | 'serving'>[] =
    foundFood
      ? [
          { value: 'base', label: foundFood.unitBase === '100ml' ? 'ml' : 'g' },
          { value: 'serving', label: foundFood.servingName || 'Portion' },
        ]
      : [];

  return (
    <>
      <ScrollView
        style={{ backgroundColor: tokens.canvas }}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {errorMessage ? (
          <StatusBanner
            variant="error"
            icon={AlertTriangle}
            label="Fehler"
            description={errorMessage}
          />
        ) : null}

        {statusNotice ? (
          <StatusBanner
            variant="success"
            icon={CheckCircle2}
            label="Produkt gefunden"
            description={statusNotice}
          />
        ) : null}

        <HairlineCard padding="none">
          {!permission ? (
            <View style={styles.cameraFallback}>
              <ActivityIndicator color={tokens.accent.accentText} />
            </View>
          ) : !permission.granted ? (
            <View style={styles.cameraFallback}>
              <Camera size={24} strokeWidth={1.75} color={tokens.ink} />
              <Text style={[styles.fallbackTitle, { color: tokens.inkBlack }]}>
                Kamerazugriff benötigt
              </Text>
              <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
                Erlaube die Kamera, um Barcodes direkt zu scannen.
              </Text>
              <ActionButton
                variant="primary"
                icon={Camera}
                label="Kamera freigeben"
                onPress={() => void requestPermission()}
              />
            </View>
          ) : (
            <View style={styles.cameraWrap}>
              <CameraView
                style={styles.camera}
                facing="back"
                barcodeScannerSettings={{
                  barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128'],
                }}
                onBarcodeScanned={scanPaused ? undefined : handleCameraScan}
              />
              {isLookingUp ? (
                <View
                  style={[
                    styles.cameraOverlay,
                    { backgroundColor: tokens.card },
                  ]}
                >
                  <ActivityIndicator color={tokens.accent.accentText} />
                  <Text style={[styles.bodySm, { color: tokens.inkBlack }]}>
                    Suche Produkt…
                  </Text>
                </View>
              ) : null}
            </View>
          )}
        </HairlineCard>

        {scanPaused && !isLookingUp ? (
          <ActionButton
            variant="secondary"
            icon={Barcode}
            label="Erneut scannen"
            onPress={() => {
              setScanPaused(false);
              setErrorMessage(null);
            }}
          />
        ) : null}

        <HairlineCard>
          <View style={styles.manualSection}>
            <Text style={[styles.sectionTitle, { color: tokens.inkBlack }]}>
              Barcode manuell eingeben
            </Text>
            <TextInput
              value={manualBarcode}
              onChangeText={setManualBarcode}
              placeholder="z. B. 0049000042566"
              placeholderTextColor={tokens.inkMuted}
              keyboardType="number-pad"
              style={[
                styles.barcodeInput,
                {
                  backgroundColor: tokens.inset,
                  borderColor: tokens.hairlineStrong,
                  color: tokens.inkBlack,
                },
              ]}
            />
            <ActionButton
              variant="primary"
              icon={Search}
              label="Barcode prüfen"
              loading={isLookingUp}
              disabled={isLookingUp}
              onPress={() => void handleBarcodeLookup(manualBarcode)}
            />
          </View>
        </HairlineCard>
      </ScrollView>

      <BottomSheetShell
        ref={logSheetRef}
        title={foundFood?.name ?? 'Produkt loggen'}
        onDismiss={() => setScanPaused(false)}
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
          {foundFood?.servingSizeBaseUnits ? (
            <SegmentedSwitch
              options={logModeOptions}
              value={logMode}
              onChange={(next) => {
                setLogMode(next);
                setLogAmount(next === 'serving' ? '1' : '100');
              }}
              shape="rounded"
            />
          ) : null}
          <View style={styles.fieldGroup}>
            <Text style={[styles.fieldLabel, { color: tokens.ink }]}>
              Menge (
              {logMode === 'serving'
                ? foundFood?.servingName || 'Portion'
                : foundFood?.unitBase === '100ml'
                  ? 'ml'
                  : 'g'}
              )
            </Text>
            <BottomSheetTextInput
              value={logAmount}
              onChangeText={setLogAmount}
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
                const isServing = logMode === 'serving';
                const parsed = parseLocaleNumber(logAmount);
                const fallback = isServing ? 1 : 100;
                const val = parsed !== null && parsed > 0 ? parsed : fallback;
                return isServing
                  ? Math.max(0.5, Math.min(10, val))
                  : Math.max(5, Math.min(1000, val));
              })()}
              min={logMode === 'serving' ? 0.5 : 5}
              max={logMode === 'serving' ? 10 : 1000}
              step={logMode === 'serving' ? 0.5 : 5}
              majorTickEvery={logMode === 'serving' ? 2 : 10}
              unit={
                logMode === 'serving'
                  ? foundFood?.servingName || 'Portion'
                  : foundFood?.unitBase === '100ml'
                    ? 'ml'
                    : 'g'
              }
              formatValue={(v) => {
                const unitLabel =
                  logMode === 'serving'
                    ? foundFood?.servingName || 'Portion'
                    : foundFood?.unitBase === '100ml'
                      ? 'ml'
                      : 'g';
                return `${formatDecimalDe(v, logMode === 'serving' ? 1 : 0)} ${unitLabel}`;
              }}
              compact
              onChange={(val) =>
                setLogAmount(
                  formatDecimalDe(val, logMode === 'serving' ? 1 : 0),
                )
              }
            />
          </View>
          <View style={styles.twoCol}>
            <View style={[styles.fieldGroup, styles.flexOne]}>
              <Text style={[styles.fieldLabel, { color: tokens.ink }]}>Datum</Text>
              <BottomSheetTextInput
                value={logDate}
                onChangeText={setLogDate}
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
              <Text style={[styles.fieldLabel, { color: tokens.ink }]}>Uhrzeit</Text>
              <BottomSheetTextInput
                value={logTime}
                onChangeText={setLogTime}
                maxLength={5}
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
            loading={savingLog}
            disabled={savingLog}
            onPress={() => void handleConfirmLog()}
          />
        </View>
      </BottomSheetShell>

      <BottomSheetShell
        ref={editSheetRef}
        title="Produkt manuell ergänzen"
        onDismiss={() => setScanPaused(false)}
      >
        <View style={styles.sheetBody}>
          {draftMissingNotice ? (
            <StatusBanner
              variant="warning"
              icon={AlertTriangle}
              label="Hinweis"
              description={draftMissingNotice}
            />
          ) : null}
          {draftError ? (
            <StatusBanner
              variant="error"
              icon={AlertTriangle}
              label="Eingabe prüfen"
              description={draftError}
            />
          ) : null}
          <View style={styles.fieldGroup}>
            <Text style={[styles.fieldLabel, { color: tokens.ink }]}>Name</Text>
            <BottomSheetTextInput
              value={draftName}
              onChangeText={setDraftName}
              placeholder="Produktname"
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
              <Text style={[styles.fieldLabel, { color: tokens.ink }]}>Marke</Text>
              <BottomSheetTextInput
                value={draftBrand}
                onChangeText={setDraftBrand}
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
              <Text style={[styles.fieldLabel, { color: tokens.ink }]}>Barcode</Text>
              <BottomSheetTextInput
                value={draftBarcode}
                onChangeText={setDraftBarcode}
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
            value={draftUnitBase}
            onChange={setDraftUnitBase}
            shape="rounded"
          />
          <View style={styles.twoCol}>
            <View style={[styles.fieldGroup, styles.flexOne]}>
              <Text style={[styles.fieldLabel, { color: tokens.ink }]}>
                kcal / {draftUnitBase}
              </Text>
              <BottomSheetTextInput
                value={draftKcal}
                onChangeText={setDraftKcal}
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
                value={draftProtein}
                onChangeText={setDraftProtein}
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
                value={draftCarbs}
                onChangeText={setDraftCarbs}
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
                value={draftFat}
                onChangeText={setDraftFat}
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
          <ActionButton
            variant="primary"
            label="Speichern & eintragen"
            loading={savingDraft}
            disabled={savingDraft}
            onPress={() => void handleSaveManualDraft()}
          />
        </View>
      </BottomSheetShell>
    </>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: SCREEN_MARGIN,
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  cameraWrap: {
    height: 280,
    overflow: 'hidden',
    borderRadius: radii.lg,
  },
  camera: {
    flex: 1,
  },
  cameraOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    opacity: 0.9,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  cameraFallback: {
    padding: spacing.lg,
    gap: spacing.sm,
    alignItems: 'flex-start',
  },
  fallbackTitle: {
    ...typography.titleSm,
  },
  manualSection: {
    gap: spacing.sm,
  },
  sectionTitle: {
    ...typography.titleSm,
  },
  barcodeInput: {
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    ...typography.monoInput,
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
});
