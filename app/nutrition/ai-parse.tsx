import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  AlertTriangle,
  Check,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react-native';
import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  ActionButton,
  HairlineCard,
  StatusBanner,
} from '@/components/ui';
import {
  getCurrentLogicalDate,
  isValidIsoDate,
} from '@/domain/date/logicalDate';
import type { ParsedAiFoodItem } from '@/domain/nutrition/aiParseValidator';
import {
  formatDecimalDe,
  formatLocalTimeHHMM,
  parseLocaleNumber,
  resolveLoggedAtForLogicalDate,
  type NutritionAmountUnit,
} from '@/domain/nutrition/nutritionMath';
import { useAuth } from '@/features/auth/AuthProvider';
import { logSnapshotEntries } from '@/features/nutrition/nutritionRepo';
import { parseFoodFreeText } from '@/providers/ai/geminiFoodParserClient';
import { getAiConsent, grantAiConsent } from '@/storage/mmkv';
import {
  MIN_TOUCH_TARGET,
  radii,
  SCREEN_MARGIN,
  spacing,
} from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

interface EditableAiDraft {
  id: string;
  itemName: string;
  amountText: string;
  amountUnit: NutritionAmountUnit;
  gramsEquivalent: number | null;
  kcalText: string;
  proteinText: string;
  carbsText: string;
  fatText: string;
  assumptionNote?: string;
  saveToCatalog: boolean;
}

function toDraft(item: ParsedAiFoodItem, index: number): EditableAiDraft {
  return {
    id: `ai-${index}-${item.itemName.slice(0, 8)}`,
    itemName: item.itemName,
    amountText: formatDecimalDe(item.amountValue, 1),
    amountUnit: item.amountUnit,
    gramsEquivalent: item.gramsEquivalent,
    kcalText: String(Math.round(item.kcal)),
    proteinText: formatDecimalDe(item.proteinG, 1),
    carbsText: formatDecimalDe(item.carbsG, 1),
    fatText: formatDecimalDe(item.fatG, 1),
    assumptionNote: item.assumptionNote,
    saveToCatalog: false,
  };
}

export default function AiParseScreen() {
  const { tokens } = useTheme();
  const { userId } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ date?: string }>();

  const defaultDate =
    typeof params.date === 'string' && isValidIsoDate(params.date)
      ? params.date
      : getCurrentLogicalDate();

  const [consentGranted, setConsentGranted] = useState(
    () => getAiConsent().granted,
  );
  const [freeText, setFreeText] = useState('');
  const [dateText, setDateText] = useState(defaultDate);
  const [timeText, setTimeText] = useState(() => formatLocalTimeHHMM(Date.now()));
  const [isParsing, setIsParsing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<EditableAiDraft[]>([]);

  const handleGrantConsent = () => {
    grantAiConsent();
    setConsentGranted(true);
    setErrorMessage(null);
  };

  const handleParse = async () => {
    setErrorMessage(null);
    setDrafts([]);
    setIsParsing(true);
    try {
      const items = await parseFoodFreeText(freeText);
      setDrafts(items.map(toDraft));
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'KI-Schätzung fehlgeschlagen.',
      );
    } finally {
      setIsParsing(false);
    }
  };

  const updateDraft = (id: string, patch: Partial<EditableAiDraft>) => {
    setDrafts((prev) =>
      prev.map((d) => (d.id === id ? { ...d, ...patch } : d)),
    );
  };

  const removeDraft = (id: string) => {
    setDrafts((prev) => prev.filter((d) => d.id !== id));
  };

  const handleConfirmSave = async () => {
    if (!userId || drafts.length === 0) return;
    setErrorMessage(null);

    let loggedAt: number;
    try {
      loggedAt = resolveLoggedAtForLogicalDate(dateText.trim(), timeText.trim());
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Ungültiges Datum oder Uhrzeit.',
      );
      return;
    }

    const toSave = [];
    for (const d of drafts) {
      const cleanName = d.itemName.trim();
      const amount = parseLocaleNumber(d.amountText);
      const kcal = parseLocaleNumber(d.kcalText);
      const protein = parseLocaleNumber(d.proteinText);
      const carbs = parseLocaleNumber(d.carbsText);
      const fat = parseLocaleNumber(d.fatText);
      if (
        !cleanName ||
        amount === null ||
        amount <= 0 ||
        kcal === null ||
        kcal < 0 ||
        protein === null ||
        protein < 0 ||
        carbs === null ||
        carbs < 0 ||
        fat === null ||
        fat < 0
      ) {
        setErrorMessage('Bitte prüfe alle Namen, Mengen und Nährwerte.');
        return;
      }
      toSave.push({
        itemName: cleanName,
        amountValue: amount,
        amountUnit: d.amountUnit,
        gramsEquivalent: d.gramsEquivalent,
        kcal,
        proteinG: protein,
        carbsG: carbs,
        fatG: fat,
        saveToCatalog: d.saveToCatalog,
        source: 'ai' as const,
        verificationStatus: 'unverified_estimate' as const,
      });
    }

    setIsSaving(true);
    try {
      await logSnapshotEntries(userId, toSave, loggedAt);
      router.back();
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Speichern fehlgeschlagen.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  if (!consentGranted) {
    return (
      <ScrollView
        style={{ backgroundColor: tokens.canvas }}
        contentContainerStyle={styles.content}
      >
        <HairlineCard>
          <View style={styles.consentWrap}>
            <View style={styles.rowCenter}>
              <ShieldCheck
                size={20}
                strokeWidth={1.75}
                color={tokens.accent.accentText}
              />
              <Text style={[styles.sectionTitle, { color: tokens.inkBlack }]}>
                Einwilligung für KI-Schätzung
              </Text>
            </View>
            <Text style={[styles.bodySm, { color: tokens.ink }]}>
              Wenn du eine Mahlzeit per Freitext beschreibst, wird dein Text über
              eine geschützte Supabase Edge Function an Google Gemini
              (gemini-3.5-flash-lite, Paid Tier, store: false) übertragen, um
              eine strukturierte Nährwertschätzung zu berechnen.
            </Text>
            <Text style={[styles.bodySm, { color: tokens.inkSecondary }]}>
              Es werden keine rohen Eingaben in Datenbank oder Logs gespeichert.
              Alle Ergebnisse sind als KI-Schätzung markiert und werden erst
              nach deiner Bestätigung gespeichert. Du kannst diese Einwilligung
              jederzeit in den Einstellungen widerrufen.
            </Text>
            <ActionButton
              variant="primary"
              icon={Sparkles}
              label="Verstanden & zustimmen"
              onPress={handleGrantConsent}
            />
            <ActionButton
              variant="secondary"
              label="Abbrechen"
              onPress={() => router.back()}
            />
          </View>
        </HairlineCard>
      </ScrollView>
    );
  }

  return (
    <ScrollView
      style={{ backgroundColor: tokens.canvas }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      {errorMessage ? (
        <StatusBanner
          variant="error"
          icon={AlertTriangle}
          label="Hinweis"
          description={errorMessage}
        />
      ) : null}

      <HairlineCard>
        <View style={styles.section}>
          <View style={styles.rowCenter}>
            <Sparkles
              size={18}
              strokeWidth={1.75}
              color={tokens.accent.accentText}
            />
            <Text style={[styles.sectionTitle, { color: tokens.inkBlack }]}>
              Mahlzeit beschreiben
            </Text>
          </View>
          <TextInput
            value={freeText}
            onChangeText={setFreeText}
            multiline
            maxLength={500}
            placeholder="z. B. 1 Döner ohne Soße und 1 Cola Zero 0,33l"
            placeholderTextColor={tokens.inkMuted}
            style={[
              styles.textArea,
              {
                backgroundColor: tokens.inset,
                borderColor: tokens.hairlineStrong,
                color: tokens.inkBlack,
              },
            ]}
          />
          <Text style={[styles.monoCaption, { color: tokens.inkMuted }]}>
            {freeText.length} / 500 Zeichen · store: false
          </Text>

          <View style={styles.twoCol}>
            <View style={[styles.fieldGroup, styles.flexOne]}>
              <Text style={[styles.fieldLabel, { color: tokens.ink }]}>
                Datum (JJJJ-MM-TT)
              </Text>
              <TextInput
                value={dateText}
                onChangeText={setDateText}
                autoCapitalize="none"
                placeholderTextColor={tokens.inkMuted}
                style={[
                  styles.monoInput,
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
              <TextInput
                value={timeText}
                onChangeText={setTimeText}
                autoCapitalize="none"
                maxLength={5}
                placeholder="12:30"
                placeholderTextColor={tokens.inkMuted}
                style={[
                  styles.monoInput,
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
            icon={Sparkles}
            label="Nährwerte schätzen"
            loading={isParsing}
            disabled={isParsing || freeText.trim().length === 0}
            onPress={() => void handleParse()}
          />
        </View>
      </HairlineCard>

      {drafts.length > 0 ? (
        <View style={styles.draftsWrap}>
          <StatusBanner
            variant="warning"
            icon={Sparkles}
            label="KI-Schätzung prüfen"
            description="Bitte korrigiere Mengen oder Nährwerte vor dem Speichern."
          />

          {drafts.map((draft) => (
            <HairlineCard key={draft.id}>
              <View style={styles.draftCard}>
                <View style={styles.draftTopRow}>
                  <View
                    style={[
                      styles.aiBadge,
                      {
                        backgroundColor: tokens.semantic.warning.subtleBg,
                        borderColor: tokens.semantic.warning.border,
                      },
                    ]}
                  >
                    <Sparkles
                      size={12}
                      strokeWidth={1.75}
                      color={tokens.semantic.warning.fg}
                    />
                    <Text
                      style={[
                        styles.aiBadgeText,
                        { color: tokens.semantic.warning.fg },
                      ]}
                    >
                      KI-Schätzung
                    </Text>
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${draft.itemName} entfernen`}
                    onPress={() => removeDraft(draft.id)}
                    style={({ pressed }) => [
                      styles.trashBtn,
                      {
                        backgroundColor: tokens.inset,
                        borderColor: tokens.hairlineStrong,
                        opacity: pressed ? 0.75 : 1,
                      },
                    ]}
                  >
                    <Trash2
                      size={16}
                      strokeWidth={1.75}
                      color={tokens.semantic.error.fg}
                    />
                  </Pressable>
                </View>

                <TextInput
                  value={draft.itemName}
                  onChangeText={(val) => updateDraft(draft.id, { itemName: val })}
                  placeholderTextColor={tokens.inkMuted}
                  style={[
                    styles.textInput,
                    {
                      backgroundColor: tokens.inset,
                      borderColor: tokens.hairlineStrong,
                      color: tokens.inkBlack,
                    },
                  ]}
                />

                {draft.assumptionNote ? (
                  <Text style={[styles.caption, { color: tokens.inkSecondary }]}>
                    Annahme: {draft.assumptionNote}
                  </Text>
                ) : null}

                <View style={styles.twoCol}>
                  <View style={[styles.fieldGroup, styles.flexOne]}>
                    <Text style={[styles.fieldLabel, { color: tokens.ink }]}>
                      Menge ({draft.amountUnit === 'serving' ? 'Portion' : draft.amountUnit})
                    </Text>
                    <TextInput
                      value={draft.amountText}
                      onChangeText={(val) => updateDraft(draft.id, { amountText: val })}
                      keyboardType="decimal-pad"
                      style={[
                        styles.monoInput,
                        {
                          backgroundColor: tokens.inset,
                          borderColor: tokens.hairlineStrong,
                          color: tokens.inkBlack,
                        },
                      ]}
                    />
                  </View>
                  <View style={[styles.fieldGroup, styles.flexOne]}>
                    <Text style={[styles.fieldLabel, { color: tokens.ink }]}>kcal</Text>
                    <TextInput
                      value={draft.kcalText}
                      onChangeText={(val) => updateDraft(draft.id, { kcalText: val })}
                      keyboardType="decimal-pad"
                      style={[
                        styles.monoInput,
                        {
                          backgroundColor: tokens.inset,
                          borderColor: tokens.hairlineStrong,
                          color: tokens.inkBlack,
                        },
                      ]}
                    />
                  </View>
                </View>

                <View style={styles.threeCol}>
                  <View style={[styles.fieldGroup, styles.flexOne]}>
                    <Text style={[styles.fieldLabel, { color: tokens.ink }]}>P (g)</Text>
                    <TextInput
                      value={draft.proteinText}
                      onChangeText={(val) => updateDraft(draft.id, { proteinText: val })}
                      keyboardType="decimal-pad"
                      style={[
                        styles.monoInput,
                        {
                          backgroundColor: tokens.inset,
                          borderColor: tokens.hairlineStrong,
                          color: tokens.inkBlack,
                        },
                      ]}
                    />
                  </View>
                  <View style={[styles.fieldGroup, styles.flexOne]}>
                    <Text style={[styles.fieldLabel, { color: tokens.ink }]}>K (g)</Text>
                    <TextInput
                      value={draft.carbsText}
                      onChangeText={(val) => updateDraft(draft.id, { carbsText: val })}
                      keyboardType="decimal-pad"
                      style={[
                        styles.monoInput,
                        {
                          backgroundColor: tokens.inset,
                          borderColor: tokens.hairlineStrong,
                          color: tokens.inkBlack,
                        },
                      ]}
                    />
                  </View>
                  <View style={[styles.fieldGroup, styles.flexOne]}>
                    <Text style={[styles.fieldLabel, { color: tokens.ink }]}>F (g)</Text>
                    <TextInput
                      value={draft.fatText}
                      onChangeText={(val) => updateDraft(draft.id, { fatText: val })}
                      keyboardType="decimal-pad"
                      style={[
                        styles.monoInput,
                        {
                          backgroundColor: tokens.inset,
                          borderColor: tokens.hairlineStrong,
                          color: tokens.inkBlack,
                        },
                      ]}
                    />
                  </View>
                </View>

                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: draft.saveToCatalog }}
                  onPress={() =>
                    updateDraft(draft.id, { saveToCatalog: !draft.saveToCatalog })
                  }
                  style={({ pressed }) => [
                    styles.optInRow,
                    {
                      backgroundColor: draft.saveToCatalog
                        ? tokens.accent.accentSubtleBg
                        : tokens.inset,
                      borderColor: draft.saveToCatalog
                        ? tokens.accent.accentBorder
                        : tokens.hairlineStrong,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.checkboxBox,
                      {
                        backgroundColor: draft.saveToCatalog
                          ? tokens.accent.accentFill
                          : tokens.card,
                        borderColor: draft.saveToCatalog
                          ? tokens.accent.accentBorder
                          : tokens.hairlineStrong,
                      },
                    ]}
                  >
                    {draft.saveToCatalog ? (
                      <Check
                        size={14}
                        strokeWidth={2.25}
                        color={tokens.accent.onAccentText}
                      />
                    ) : null}
                  </View>
                  <Text style={[styles.optInLabel, { color: tokens.ink }]}>
                    Auch in meinen Lebensmitteln speichern
                  </Text>
                </Pressable>
              </View>
            </HairlineCard>
          ))}

          <ActionButton
            variant="primary"
            icon={Check}
            label={`${drafts.length} ${drafts.length === 1 ? 'Posten' : 'Posten'} bestätigen & speichern`}
            loading={isSaving}
            disabled={isSaving}
            onPress={() => void handleConfirmSave()}
          />
          <ActionButton
            variant="secondary"
            label="Verwerfen"
            disabled={isSaving}
            onPress={() => setDrafts([])}
          />
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: SCREEN_MARGIN,
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  consentWrap: {
    gap: spacing.sm,
  },
  section: {
    gap: spacing.sm,
  },
  rowCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  sectionTitle: {
    ...typography.titleSm,
  },
  textArea: {
    minHeight: 96,
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.sm,
    textAlignVertical: 'top',
    ...typography.body,
  },
  textInput: {
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    ...typography.label,
  },
  monoInput: {
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    ...typography.monoInput,
  },
  fieldGroup: {
    gap: spacing.xxs,
  },
  fieldLabel: {
    ...typography.caption,
  },
  twoCol: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  threeCol: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  flexOne: {
    flex: 1,
  },
  draftsWrap: {
    gap: spacing.sm,
  },
  draftCard: {
    gap: spacing.xs,
  },
  draftTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  aiBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs,
    paddingVertical: 4,
    borderRadius: radii.xs,
    borderWidth: StyleSheet.hairlineWidth,
  },
  aiBadgeText: {
    ...typography.badge,
  },
  trashBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optInRow: {
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  checkboxBox: {
    width: 22,
    height: 22,
    borderWidth: 1,
    borderRadius: radii.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optInLabel: {
    ...typography.caption,
    flex: 1,
  },
  bodySm: {
    ...typography.bodySm,
  },
  caption: {
    ...typography.caption,
  },
  monoCaption: {
    ...typography.monoCaption,
  },
});
