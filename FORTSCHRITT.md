# Fitpingi — Projektfortschritt & Wiederaufnahme-Stand

> **Status:** **Phase-1-MVP vollständig umgesetzt & verifiziert (C.1–C.4) — wartet auf Commit/Push-Freigabe für C.4** (`2026-12-20`)  
> **Arbeits-Branch:** `feat/phase1-c4-nutrition-export-settings` (lokal, **kein `git push`** für C.4 ausgeführt; C.1 @ `8cb7258`, C.2 @ `4c20b7c` & C.3 @ `31c234c` liegen auf `origin`)  
> **Scope:** Strikte Einhaltung von Phase 1 (keine Phase-3-Social-Tabellen, keine Remote-Push-Kampagnen, keine Widgets/Supersets/Cardio/i18n/E2E).

---

## 1. Meilenstein-Überblick

| Schritt | Inhalt | Status |
|---|---|---|
| **Schritt A** | Design-Auswahl: Option 1 „Schweizer Monochrom-Studio“ (`v0` + `Cal.com` Segment-Switches), `hueAngle = 215°` (Kobaltblau) | **DONE** (genehmigt) |
| **Schritt B** | Fundament: `.gitignore`, `DESIGN.md`, `SCHEMA.md`, `PLAN.md`, `PROJECT.md` | **DONE** (genehmigt) |
| **Schritt C.1** | Scaffolding, MMKV v4, Theme-Engine, SQLite/Drizzle/FTS5, Supabase-RLS/RPCs, Outbox/Sync, Auth & Profil/Makros | **DONE (committed & gepusht: `8cb7258`)** |
| **Schritt C.2** | Übungskatalog (1.500 ExerciseDB v1 + DE + FTS5), Templates, Workout-Logger, `L \| R`-Split-Blöcke, PRs, Pausentimer | **DONE (committed & gepusht: `4c20b7c`)** |
| **Schritt C.3** | Dynamischer Trainingsplan, Revisionen, Scheduler, Auto-Shift, 1-Tap-Undo, Rest-Day-Vorziehen, Einmal-Tausch | **DONE (committed & gepusht: `31c234c`)** |
| **Schritt C.4** | Ernährungstagebuch, DE-Seed (253), Open Food Facts v2, Gemini `parse-food`, JSON/5-CSV-ZIP-Export, Hue-Slider & Reset/Delete-UI | **DONE (lokal verifiziert — wartet auf Push-Freigabe)** |

---

## 2. Gelieferte C.4-Module (auf Basis von C.3 `31c234c`)

### Pakete, Config & MMKV
- `expo-sharing` (SDK 58 + Config-Plugin) und `jszip` (`3.10.2`) installiert.
- `tsconfig.json`: `"exclude": ["supabase/functions"]` für Deno Edge Functions ergänzt.
- `src/storage/mmkv.ts`: `getAiConsent()`, `grantAiConsent()`, `revokeAiConsent()`.

### Deutscher Basis-Lebensmittelseed & UUIDv5
- `assets/data/foods-de-seed.json`: **253** kuratierte unverpackte deutsche Grundnahrungsmittel mit realistischen `100g/100ml`-Werten, Portionsgrößen sowie Umlauten/`ß` für Dual-Folded-FTS5.
- `src/domain/nutrition/uuidv5.ts`: Reines RFC-4122-UUIDv5 (SHA-1, ohne Node-/Expo-Imports) + `foodSeedUuid(userId, seedKey)`.
- `src/db/seed/seedFoodsCore.ts` & `src/db/seed/seedFoods.ts`: Idempotentes `INSERT OR IGNORE` (historischer LWW-Timestamp `1_700_000_000_000`, ohne initiale Outbox-Verschmutzung; bewahrt `last_used_at` & Tombstones bei Neuinstallation).

### Reine Domain-Logik (`src/domain/`)
- `nutrition/nutritionMath.ts`: Skalierung `g`/`ml`/`serving`, Tages-Aggregation, `resolveLoggedAtForLogicalDate` (`00:00–03:59` auf nächsten Kalendertag), DE-Formatierung.
- `nutrition/openFoodFactsParser.ts`: Barcode-Normalisierung (erhält führende Nullen), `energy-kcal_100g` → `energy-kj_100g / 4.184` → `energy_100g`-Fallback, `incomplete`-Erkennung, Schutz von `manual + verified`.
- `nutrition/aiParseValidator.ts`: Strenge `{ items }` Validierung (1..20 Posten) & `derivePer100FromAiItem`.
- `export/exportSerializer.ts`: Vollständiges JSON-Envelope (`schema_version: 1`, nur `deleted_at IS NULL` inkl. Kind-Arrays), RFC-4180-Escaping & alle 5 exakten `SCHEMA.md` §7 CSV-Header (`profile.csv`, `workouts.csv`, `workout_sets.csv`, `plan_overrides.csv`, `nutrition.csv`).

### Backend, Provider, Services & Auth
- `supabase/migrations/0003_ai_daily_usage.sql`: Server-only `ai_daily_usage` (0 Prompt-Text) + atomare `SECURITY DEFINER`-RPC `consume_ai_daily_quota(p_daily_limit DEFAULT 30)`.
- `supabase/config.toml` (`verify_jwt = true`) & `supabase/functions/parse-food/index.ts` (Deno, `supabase.auth.getUser()`, `gemini-3.5-flash-lite` Interactions API mit **`store: false`**, `response_format` JSON-Schema, `steps`-Extraktion, `zod`-Validierung, ohne Legacy-Felder / Sampling-Parameter / `service_role`).
- `src/providers/nutrition/openFoodFactsClient.ts` (`User-Agent: Fitpingi/1.0 (private-personal-app)`, 10 s Timeout) & `src/providers/ai/geminiFoodParserClient.ts` (Einwilligungs-Gate, Fehler-Mapping).
- `src/features/nutrition/nutritionRepo.ts`: FTS5-Suche, „Zuletzt geloggt“, Barcode-Lookup, atomare `food_items` + `nutrition_entries`-Outbox-Writes, AI-Snapshot-Persistenz (`food_item_id = NULL` standardmäßig, opt-in Katalogspeicherung), Edit & Tombstone-Delete.
- `src/features/settings/exportService.ts`: JSON & 5-CSV-`.zip` (`JSZip` `uint8array` → `expo-file-system` `File` → `expo-sharing`).
- `src/features/auth/AuthProvider.tsx`: `DEFAULT_SYNC_HOOKS` (`seedExercisesIfNeeded` vor Pull, `seedFoodsForUser` nach Pull), Offline-Seed-Fallback sowie `resetTrackingData()` & `deleteAccount()`.

### UI & Navigation (`app/`)
- `app/_layout.tsx`: Routen `nutrition/search`, `nutrition/scanner`, `nutrition/ai-parse` registriert.
- `app/(tabs)/nutrition.tsx`: `04:00`-Tagesnavigation, Makro-Summary-Karte, Schnellaktionen, ungeboxte `Threads`-Liste (`hairlineWidth`, Icon+Text-Badges), Edit-/Delete-`BottomSheetShell`.
- `app/nutrition/search.tsx`: 0-ms-FTS5-Suche, „Zuletzt geloggt & Basis“, Mengen-Sheet (`100 g/ml` ↔ `Portion`, Nachloggen), `+ Eigenes`-Sheet (`manual`/`verified`).
- `app/nutrition/scanner.tsx`: `CameraView` + `useCameraPermissions`, manueller Barcode-Fallback (führende Nullen), SQLite zuerst → OFF v2 → vorausgefülltes manuelles Fallback-Sheet.
- `app/nutrition/ai-parse.tsx`: Widerrufbarer Einwilligungsdialog (`store: false`), Freitext-Eingabe (max. 500 Zeichen), editierbare `1..N` `KI-Schätzung`-Karten mit opt-in *„Auch in meinen Lebensmitteln speichern“*.
- `app/(tabs)/settings.tsx`: `GestureDetector`-Hue-Slider (ohne Verläufe) + `-5°`/`+5°` Steppers + 6 Presets + Reset `215°`, KI-Datenschutz-Widerruf, JSON- & 5-CSV-`.zip`-Export sowie getrennte bestätigte Aktionen für *Daten zurücksetzen* und *Account endgültig löschen*.

### Tests (`tests/unit/` — **14 Testdateien, 118 Unit-Tests**)
- C.1–C.3-Suiten (unverändert grün): 11 Dateien, 102 Tests.
- Neue C.4-Suiten: `openFoodFactsParser.test.ts` (7), `exportSerializer.test.ts` (3 — inkl. echtem `JSZip`-Roundtrip), `nutritionSeedAndMath.test.ts` (6 — inkl. 253-Seed-Validierung, UUIDv5, echtem `node:sqlite`-FTS5-Seed mit Erhalt von `last_used_at` & Tombstones + `Süßkartoffel`/`Suesskartoffel`/`Susskartoffel`, `Weißbrot`/`Weissbrot`, `Hähnchen`/`Haehnchen`).

---

## 3. Verifizierte Prüfergebnisse (Final Stand C.4)

- `npx tsc --noEmit` → **Exit 0** (0 Fehler)
- `npx expo lint` → **Exit 0** (0 Fehler, 0 Warnungen auf `src/` & `app/`)
- `npx eslint tests/unit/*.test.ts` → **Exit 0** (0 Fehler, 0 Warnungen)
- `TZ=Europe/Berlin npx vitest run` → **Exit 0** (`14 passed (14)`, `118 passed (118)`, `2.82s`)
- `TZ=UTC npx vitest run` → **Exit 0** (`14 passed (14)`, `118 passed (118)`, `2.16s`)
- `npx drizzle-kit check` → **Exit 0** (`Everything's fine`)
- `npx expo-doctor` → **Exit 0** (`20/20 checks passed. No issues detected!`)
- Anti-Slop-Grep (`app/`, `src/components/`) → **`CLEAN_UI_ANTI_SLOP`**
- Edge-Function-Audit (`supabase/functions/parse-food/index.ts`) → **`CLEAN_EDGE_FUNCTION`**

---

## 4. Verbleibende Deployment- & Geräte-Aufgaben

- **Nativer Dev-Build:** Runtime-Prüfung auf echten iOS-/Android-Geräten (`expo prebuild` / EAS / Xcode / Gradle): `L | R`-Split-Touch-Targets, `KeyboardStickyView`, Lockscreen-Pausentimer, `expo-audio`, `CameraView`-Scanner, `expo-sharing`-Sheet, `GestureDetector`-Hue-Slider.
- **Supabase Deployment:** `supabase db push` (inkl. `0001`, `0002`, **`0003_ai_daily_usage.sql`**), Edge Function deployen (`supabase functions deploy parse-food`) und `GEMINI_API_KEY` (Paid Tier) ausschließlich als Supabase Edge Function Secret setzen.
- **Deutsche Übungsanleitungen:** 72 Kernübungen exakt kuratiert; übrige ExerciseDB-v1-Übungen nutzen deterministische Phrasenübersetzung + EN-Suche (`instructionsDe` aktuell `[]` mit UI-Fallback auf `instructionsEn`).
- **Nächster Schritt:** Nutzerfreigabe für Commit & Push von `feat/phase1-c4-nutrition-export-settings`.
