# Fitpingi Umsetzungsplan (`PLAN.md`) — Schritt B Fundament

> **Verbindliches `/plan`-Gate:** Dieses Dokument definiert die Architektur, den Modulaufbau, die 4 gegateten Umsetzungs-Unterkapitel sowie den Unit-Test-Plan für **Phase 1 (Persönliches MVP)**. Vor der ausdrücklichen Nutzerfreigabe von Schritt B wird **kein** App-, Migrations- oder Test-Code erzeugt. Nach Freigabe startet **Schritt C** mit einem zwingenden **HARD STOP** nach jedem der vier Unterkapitel (`C.1` → `C.2` → `C.3` → `C.4`).

---

## 1. Verifizierter Tech-Stack & Architektur-Grundlagen

| Bereich | Verbindliche Wahl | Technische Details & Kompatibilität |
|---|---|---|
| **App-Framework** | **Expo SDK `58.x` / `59.x`** + React Native + TypeScript (`strict: true`) | Aktuell `expo@58.1.4` (`latest`, RN `0.88`, React `19.3.0`, New Architecture) bzw. `59.0.3` (`next`). Zu Beginn von **C.1** wird per `npm view expo dist-tags` der aktuelle `latest`-Stable-Release gepinnt. Expo Dev Builds für iOS & Android ab C.1. |
| **UI & Theming** | `DESIGN.md` („Schweizer Monochrom-Studio“) + `expo-system-ui` + `expo-navigation-bar` + `@expo-google-fonts/geist` & `geist-mono` | `expo-system-ui` nötig, damit `userInterfaceStyle: "automatic"` auf Android Dev Builds greift. Statische Fonts mit `fontVariant: ['tabular-nums']`, `includeFontPadding: false` und ohne kollidierendes `fontWeight` auf Android. `@gorhom/bottom-sheet` v5 (`BottomSheetModalProvider`, `BottomSheetTextInput`, `android_keyboardInputMode="adjustResize"`), `react-native-keyboard-controller` (`KeyboardToolbar` inkl. `Stepper`-Chips) / `KeyboardAvoidingView behavior="padding"` (kein `pan`), `Pressable` + `expo-haptics`, `SafeAreaProvider`. |
| **Lokale DB & FTS5** | `expo-sqlite` (`["expo-sqlite", { "enableFTS": true }]`) + `drizzle-orm` + `drizzle-kit` | `WAL` + `foreign_keys = ON`; Schreibvorgänge mit FK-Prüfung ausschließlich über `withTransactionAsync()` (nicht `withExclusiveTransactionAsync()`). Drizzle-Bundling über `drizzle.config.ts` (`dialect: 'sqlite', driver: 'expo'`), `metro.config.js` (`sourceExts.push('sql')`) und `babel.config.js` (`babel-plugin-inline-import` für `.sql`). Dual-Folded FTS5-Tabellen (`exercises_fts`, `food_items_fts`) als Custom-SQL-Migration. |
| **Synchroner State (MMKV v4)** | `react-native-mmkv` v4 (`createMMKV`) + `expo-secure-store` | Drei isolierte Instanzen (`SCHEMA.md` §5): **`fitpingi.app-prefs`** (`hueAngle` `0–359` Default `215`, `themePreference`: `'system' \| 'light' \| 'dark'`), **`fitpingi.user-state`** (`activeUserId`, `aiConsentGranted`, `aiConsentTimestampMs`, `activeSessionId`, `activeTimerNotificationId`), **`fitpingi.auth-session`** (`createMMKV({ id: 'fitpingi.auth-session', encryptionKey, encryptionType: 'AES-256' })` — `encryptionType: 'AES-256'` ist Pflicht, da MMKV v4 sonst `'AES-128'` nutzt und ab `> 16` Bytes `std::runtime_error` wirft; der Key-String in `expo-secure-store` darf maximal `32` UTF-8-Bytes lang sein, z. B. 16 CSPRNG-Bytes hex-kodiert = 32 ASCII-Zeichen oder 24 CSPRNG-Bytes base64-kodiert = 32 ASCII-Zeichen, **niemals** 64 Hex- oder 44 Base64-Zeichen!). |
| **Backend & Auth** | Supabase (`@supabase/supabase-js`) + PostgreSQL + RLS + Edge Functions | E-Mail/Passwort-Login (dauerhaft offline nach Erstlogin), strikte RLS (`(select auth.uid()) = user_id`) auf allen 14 Nutzertabellen, Server-Watermark `server_synced_at`, zwei `SECURITY DEFINER`-RPCs (`reset_user_tracking_data()`, `delete_user_account()` ohne `service_role` im Client). |
| **Timer, Kamera & Export** | `expo-notifications`, `expo-audio`, `expo-camera`, `jszip`, `expo-file-system`, `expo-sharing` | Rein lokale Lockscreen-Timer über `expo-notifications` `SchedulableTriggerInputTypes.DATE` (`enableRemoteNotifications: false`) + `expo-audio` im Vordergrund (`recordAudioAndroid: false`, `microphonePermission: false`, kein `expo-av`). Barcodes via `expo-camera` `<CameraView>` (kein `expo-barcode-scanner`). Export via `jszip` (`uint8array`) → `expo-file-system` `File.write(Uint8Array)` → `expo-sharing`. |

---

## 2. Externe Schnittstellen & Provider-Strategien

### 2.1 KI-Freitext-Parsing (`supabase/functions/parse-food/index.ts`)
- **Authentifizierung & Schutz:** `verify_jwt = true` + serverseitige Prüfung über `supabase.auth.getUser()`, Eingabelängen-Limit und persistentes nutzerbezogenes Tages-Rate-Limit über eine kleine serverseitige Postgres-Tabelle **`ai_daily_usage(user_id, usage_date, request_count)`** in C.4 (rein server-only ohne Client-Sync und mit **null** Prompt-Text). `GEMINI_API_KEY` liegt **ausschließlich** in Supabase Edge Function Secrets (niemals im Mobile-Client oder `EXPO_PUBLIC_*`).
- **Gemini-API-Vertrag (`gemini-3.5-flash-lite`, Paid Tier):**
  - Aufruf gegen die **Interactions API** (`v1beta/interactions`) mit explizit **`store: false`** (kein 55-Tage-Server-Log, kein Modelltraining).
  - Verwendung des aktuellen **Mai-2026-Schemas**: strukturierte JSON-Ausgabe über `response_format: { type: "text", mime_type: "application/json", schema }` und Auslesen über `interaction.steps` (`type === "model_output"`), gefolgt von strenger Zod-Validierung in der Edge Function.
  - **Verboten:** keine entfernten Legacy-Felder (`outputs`, `response_mime_type`) und **keine** veralteten Sampling-Parameter (`temperature`, `top_p`, `top_k`).
- **Datenschutz & Persistenz:** Einmalige widerrufbare Einwilligung (`aiConsentGranted` in `fitpingi.user-state`). Weder Edge Function noch Client persistieren rohe Nutzereingaben in Datenbank oder Logs. Bestätigte Posten landen standardmäßig nur als Snapshot in `nutrition_entries` (`food_item_id = NULL`, `source = 'ai'`, `verification_status = 'unverified_estimate'`), sofern nicht explizit *„Auch in meinen Lebensmitteln speichern“* aktiviert wird.

### 2.2 `ExerciseCatalogProvider` (ExerciseDB v1 + Deutsche Übersetzungen)
- **Umgang mit Upstream-Reset:** Da `ExerciseDB/exercisedb-api` auf `main` im November 2025 auf eine v2-API-README umgestellt wurde (ohne JSON/GIFs), lädt `ExerciseCatalogProvider` einen gepinnten Open-Source-v1-Snapshot (`assets/data/exercisedb-v1-normalized.json`, z. B. aus `bootstrapping-lab/exercisedb-api` `AGPL-3.0` / schema-äquivalentem v1-Export) zusammen mit `assets/data/exercises-de.json` (~1.300–1.500 Übungen).
- **Normalisierung & Offline-GIFs:** Jede Übung wird deterministisch auf das kanonische 15er-Muskel-Enum (`chest`, `front_delts`, `side_delts`, `rear_delts`, `lats`, `upper_back`, `lower_back`, `biceps`, `triceps`, `forearms`, `abs`, `glutes`, `quads`, `hamstrings`, `calves`) gemappt und mit deutschen Primärnamen sowie englischen Originalnamen als Aliasen in `exercises_fts` indexiert. GIFs werden 2-stufig aufgelöst: lokaler Cache via `new File(Paths.document, 'exercise-media', `${id}.gif`)` (`Directory`-API aus `expo-file-system`, z. B. `new Directory(Paths.document, 'exercise-media')`; bei Netz bei Bedarf geladen) mit sofortigem Offline-Fallback auf eine klare monochrome Übungs-Silhouette + deutsche Schrittanleitung (`0 ms` Blockade beim Training).

### 2.3 Open Food Facts v2 (nur Barcode-Pipeline)
- **Ablauf:** Barcode-Scan prüft zuerst lokal SQLite (`food_items` über `(user_id, barcode)`). Nur bei lokalem Miss erfolgt ein `GET` auf `https://world.openfoodfacts.org/api/v2/product/{barcode}.json` mit Pflicht-Header `User-Agent: Fitpingi/1.0 (private-personal-app)`.
- **Schutzregeln:** Fehlt `energy-kcal_100g`, wird `Math.round(nutriments['energy-kj_100g'] / 4.184)` berechnet (mit optionalem Fallback auf `energy_100g`, falls die Einheit `kJ` ist / `energy_unit !== 'kcal'`). Bei fehlenden Pflicht-Makros oder Produkt-Miss öffnet sich direkt das vorausgefüllte manuelle Bearbeitungs-Sheet. Bestehende Einträge mit `source = 'manual' AND verification_status = 'verified'` werden niemals durch OFF-Daten überschrieben.

---

## 3. Modularer Code-Aufbau & Schnittstellenverträge

```text
Fitpingi/
├── .gitignore                        # Schließt .agents/, Build-/CNG-Ordner, Secrets & Signing-Keys aus
├── .env.example                      # Ausschließlich EXPO_PUBLIC_SUPABASE_URL & öffentlicher Key
├── DESIGN.md / SCHEMA.md / PLAN.md / PROJECT.md
├── app/                              # Dünne Expo-Router-Screens (keine Domain-Mathematik/SQL)
│   ├── _layout.tsx                   # SafeAreaProvider, GestureHandlerRootView, BottomSheetModalProvider, Drizzle Migrations, ThemeProvider, AuthGuard
│   ├── (auth)/login.tsx
│   ├── (tabs)/{index,workout,nutrition,settings}.tsx
│   ├── workout/{active.tsx,summary/[sessionId].tsx}
│   ├── templates/[templateId].tsx
│   ├── exercises/{picker.tsx,create.tsx}
│   ├── plan/editor.tsx
│   ├── nutrition/{search.tsx,scanner.tsx,ai-parse.tsx}
│   └── profile/goals.tsx
├── assets/                           # exercisedb-v1-normalized.json, exercises-de.json, foods-de-seed.json, rest-complete.wav
├── src/
│   ├── theme/                        # tokens.ts, hueEngine.ts, typography.ts, ThemeProvider.tsx
│   ├── storage/                      # mmkv.ts (3 isolierte Instanzen), keys.ts
│   ├── db/                           # client.ts, schema.ts, fts.ts, migrations/, seed/{seedExercises,seedFoods}.ts
│   ├── sync/                         # supabaseClient.ts, outbox.ts, syncEngine.ts, accountActions.ts
│   ├── domain/                       # 100% reine TypeScript-Logik (OHNE RN-/Expo-Imports, direkt in Vitest testbar)
│   │   ├── muscles.ts                # Kanonisches 15er-Muskel-Enum
│   │   ├── date/logicalDate.ts       # 04:00-Uhr-Logiktag (DST-immune Kalenderarithmetik)
│   │   ├── nutrition/calorieMacros.ts
│   │   ├── workouts/{prAndVolume,priorMatching,couplingState}.ts
│   │   ├── planner/scheduler.ts
│   │   └── export/exportSerializer.ts
│   ├── providers/                    # exercise/ (ExerciseCatalogProvider), nutrition/ (OFF v2), ai/ (parse-food Client)
│   ├── components/ui/                # HairlineCard, SegmentedSwitch, SplitSetRow, CouplerButton, StickyRestTimer, BottomSheetShell, Badges
│   └── features/                     # auth, profile, workouts, planner, nutrition, settings
├── supabase/
│   ├── migrations/                   # 0001_mvp_core_schema.sql (RLS), 0002_rpc_reset_delete.sql
│   └── functions/parse-food/index.ts
└── tests/unit/*.test.ts              # Vitest-Suite für alle reinen Domain- & Parser-Module
```

### Zentrale Interface-Contracts
1. **`src/domain/*` ↔ `src/features/*/repo.ts`:** Repositories übergeben reine DTOs/Zeitstempel (`nowMs`) an `src/domain/` und schreiben SQLite-Änderungen + `sync_outbox`-Eintrag atomar innerhalb derselben `db.withTransactionAsync(...)`-Transaktion.
2. **`src/sync/outbox.ts` & `src/sync/syncEngine.ts`:** Strukturelle Mutationen (`available_at_ms = now`) vs. schnelle Eingaben auf `workout_sets` (`available_at_ms = now + 2500` über `uq_sync_outbox_pending`). Push & Pull arbeiten streng in azyklischer Rangfolge **`0 → 5`** (`profiles` → Rang 1 → … → `workout_sets`) mit clientseitigem `updated_at` (LWW) und Server-`server_synced_at`; innerhalb desselben Rangs/derselben Tabelle push-sortiert `syncEngine` Tombstones (`deleted_at IS NOT NULL`) und deaktivierte Zeilen (`status <> 'in_progress'`, `is_active = false`) stets **vor** aktiven Zeilen. Bei Neuinstallation läuft `seedExercises()` vor dem Cloud-Pull und `seedFoods(userId)` (`INSERT ... ON CONFLICT DO NOTHING`) nach dem initialen Pull.
3. **`src/domain/workouts/couplingState.ts`:** Nutzt ausschließlich den kanonischen Enum `'both' | 'weight_only' | 'reps_only' | 'none'` (UI: `kg+Wdh`, `nur kg`, `nur Wdh`, `Aus`) und propagiert Änderungen zwischen `left` und `right` ohne die getrennte `✓ L`/`✓ R`-Abhaklogik zu koppeln.
4. **`src/sync/accountActions.ts`:**
   - **`logout()`:** prüft ausstehende `sync_outbox`-Zeilen (Warnhinweis bei `pending > 0`) → bricht geplante `activeTimerNotificationId`-Notification ab → `signOut()` → löscht alle **14** SQLite-Nutzertabellen in `Rang 5 → 0`-Reihenfolge innerhalb `withTransactionAsync()` + leert `sync_outbox` & `sync_cursors` → ruft `clearAll()` auf `fitpingi.user-state` & `fitpingi.auth-session` auf (behält `fitpingi.app-prefs` + `exercise_catalog`/`exercise_translations_de`).
   - **`resetTrackingData()`:** erfordert Online-Verbindung und ruft RPC `reset_user_tracking_data()` auf → bricht geplante `activeTimerNotificationId`-Notification ab → löscht **13** SQLite-Tracking-Tabellen in `Rang 5 → 0`-Reihenfolge innerhalb `withTransactionAsync()` + entfernt zugehörige Zeilen für diese 13 Tracking-Tabellen aus `sync_outbox` & `sync_cursors` (**`profiles` bleibt erhalten**) → entfernt aus `fitpingi.user-state` **ausschließlich** die 4 Keys (`aiConsentGranted`, `aiConsentTimestampMs`, `activeSessionId`, `activeTimerNotificationId`) und **behält `activeUserId`** → re-seeded Basis-Lebensmittel via `INSERT ... ON CONFLICT DO NOTHING`.
   - **`deleteAccount()`:** ruft RPC `delete_user_account()` auf → `supabase.auth.signOut({ scope: 'local' })` → bricht geplante Timer-Notification ab → löscht alle **14** SQLite-Tabellen (`Rang 5 → 0`) + `sync_outbox` + `sync_cursors` → ruft `clearAll()` auf allen 3 MMKV-Instanzen auf.

---

## 4. Gegateter Umsetzungsplan für Schritt C (4 Unterkapitel)

> **Arbeitsregel je Unterkapitel:** Implementieren → `npx tsc --noEmit` + `npx expo lint` + `npx vitest run` → Verifikation → **HARD STOP & Nutzerbestätigung abwarten**.

### Unterkapitel 1 (`C.1`): Scaffolding, Auth, Nutzerprofil & Zielberechnung
- **Voraussetzungen:** Nutzerfreigabe von Schritt B; Abgleich Expo SDK (`npm view expo dist-tags`) und Supabase-Umgebungsvariablen (`.env.example`).
- **Umfang:**
  1. Projekt-Scaffolding (`package.json`, `app.json` inkl. Plugins `expo-router`, `expo-navigation-bar`, `["expo-sqlite", { "enableFTS": true }]`, `expo-system-ui`, `expo-font`, `["expo-notifications", { "enableRemoteNotifications": false }]`, `expo-camera`, `["expo-audio", { "recordAudioAndroid": false, "microphonePermission": false }]`, `drizzle.config.ts`, `metro.config.js`, `babel.config.js`, `vitest.config.ts`).
  2. Theme-Engine (`DESIGN.md`: `tokens.ts`, `hueEngine.ts` mit `215°` Kobaltblau & 8-Bit-`hslToHex`-Quantisierung in der Binärsuche, `typography.ts`), MMKV-v4-Instanzen (`fitpingi.app-prefs`, `fitpingi.user-state`, `fitpingi.auth-session` mit `encryptionType: 'AES-256'` + `<= 32` UTF-8-Byte-Key), komplettes SQLite/Drizzle-Schema + Custom-FTS5-Migrationen, Supabase-Migrationen `0001_mvp_core_schema.sql` & `0002_rpc_reset_delete.sql`, `sync_outbox` + LWW-Sync-Engine (inkl. Same-Rank Tombstone-First Sortierung).
  3. E-Mail/Passwort-Auth (`login.tsx`, dauerhaft offline nach Erstlogin, vollständiger Reinstall-Restore, Logout-Outbox-Warnung & lokaler Wipe).
  4. Profil & Ziele (`goals.tsx`, `logicalDate.ts`, `calorieMacros.ts`): Geburtsdatum/-jahr, explizite Mifflin-Variante (`male` | `female` | `unspecified`), sichtbarer/editierbarer Aktivitätsfaktor, `goal_offset_kcal` Default `0`, Atwater-Vorschlag (`1,6 g/kg` P, `25 %` F, Rest C), Fixier-Toggles sowie Konfliktregeln 1 (`4P+9F > kcal` kappt C auf `0` & blockiert Speichern) & 2 (alle 3 Makros → `kcal` neu berechnen; direkter `kcal`-Edit entsperrt Carbs).
- **Gate C.1:** `tsc --noEmit`, `expo lint`, `vitest run` (`logicalDate.test.ts`, `calorieMacros.test.ts`) + Nachweis Offline-Start & Profilberechnung → **HARD STOP**.

### Unterkapitel 2 (`C.2`): Übungskatalog, Unilaterale `L | R`-Split-Blöcke & Workout-Logging
- **Voraussetzungen:** Freigegebenes Gate C.1.
- **Umfang:**
  1. `ExerciseCatalogProvider` + ~1.300–1.500 normalisierte ExerciseDB-v1-Übungen + deutsche Übersetzungen + dual-folded `exercises_fts` + GIF-Lazy-Cache (`new File(Paths.document, 'exercise-media', ...)`) / Offline-Fallback + Übungs-Picker (`picker.tsx`, 15er-Muskel-Filter) & eigene Übungen (`create.tsx`).
  2. Templates (`templates/[templateId].tsx`, `workout.tsx`): Übungen, Zielsätze, Standard-Lastmodus, `Beidseitig` vs. `L / R getrennt`, Standard-`coupling_mode` (`'both'`), Satz-/Seitenwechsel-Pausen.
  3. Aktive Session (`active.tsx`, `summary/[sessionId].tsx`): Max. 1 `in_progress`-Session (`uq_workout_sessions_one_active`), Start aus Template oder frei, spontanes Ändern inkl. *„Änderungen auch im Template speichern?“*, App-Kill-Persistenz + `2.500 ms` debounced Sync.
  4. `302pt`-3-Spalten-`L | R`-Split-Satzblock (`>= 44×44pt`, `flex: 1` mit `minWidth: 44` auf `kg`/`Wdh`, `<= 2pt` Input-Horizontal-Padding, `maxFontSizeMultiplier={1.2}` auf kompakten `L | R`-Zellen, `< 322pt`-Compact-/Vertical-Stack-Fallback), 2-zeilige `63×44pt` `Pressable`-Vorwert-Zelle für **1-Tap „Vorwert übernehmen“** (+ optional *„Alle Vorwerte übernehmen“* im Übungs-Header & bilaterale Vorwert-Übernahme), konsistente links-nach-rechts `kg | Wdh`-Reihenfolge auch im `R`-Teilblock, zentraler 4-Stufen-Koppler (`both | weight_only | reps_only | none`), getrennte `✓ L`/`✓ R`, 1-Block = 1-Satz-Zählung, `L + R`-Volumen.
  5. **`Stepper`-Chips (`-2,5` / `-1,25` / `+1,25` / `+2,5 kg` bzw. `-2` / `-1` / `+1` / `+2 Wdh`, `>= 44pt`)** in der `KeyboardToolbar`-Accessory-Bar über der numerischen Tastatur sowie im bilateralen/Template-Editor, alle 4 Lastmodi, getrenntes Warmup- vs. Arbeitssatz+Seite-Vorwert-Matching, PR & Epley-1RM (`1–12` Reps, Warmup ausgeschlossen, `L | R` beste Einzelseite), Sticky Rest-Timer (`timer_ends_at_ms`, Priorität `Satz > Übung > Global`, Warmup `2:00 min`, `+/-15s`, `expo-notifications` `DATE`-Trigger + `expo-audio` Vordergrund-Cue).
- **Gate C.2:** `tsc --noEmit`, `expo lint`, `vitest run` (`prAndVolume.test.ts`, `priorMatching.test.ts`, `couplingState.test.ts`) + Nachweis Session-Resume & `L | R`-Geometrie → **HARD STOP**.

### Unterkapitel 3 (`C.3`): Dynamischer Trainingsplan
- **Voraussetzungen:** Freigegebenes Gate C.2.
- **Umfang:**
  1. Reiner Scheduler (`src/domain/planner/scheduler.ts`) + Zyklus-Editor (`app/plan/editor.tsx`) & Heute-Screen (`app/(tabs)/index.tsx`).
  2. Geordnete Zyklus-Sequenz (Templates + `Rest Days`), Startdatum + optionale Uhrzeit, dauerhafte Änderungen als neue **Plan-Revision** (`effective_from_date = heute`, Vergangenheit unverändert).
  3. `04:00 Uhr`-Nachttraining-Schutz (`03:50` zählt zu gestern; laufendes `in_progress` verhindert `auto_shift`), gebündeltes `auto_shift` über mehrtägige Pausen + `auto_shift`-Banner mit 1-Tap-Undo (stellt Originalplan her & markiert ausgelassene Workouts als `missed`), spontaner Rest Day (`+1 Tag` / `skipped`), Rest-Day-2-Tap-Dialog (*„Mit nächstem Trainingstag tauschen“* vs. *„Gesamten Zyklus um 1 Tag vorziehen“* `-1 Tag`; freies Workout lässt Plan unberührt).
- **Gate C.3:** `tsc --noEmit`, `expo lint`, `vitest run` (`plannerScheduler.test.ts`) → **HARD STOP**.

### Unterkapitel 4 (`C.4`): Ernährung, Export & Datenschutz-Einstellungen
- **Voraussetzungen:** Freigegebenes Gate C.3.
- **Umfang:**
  1. Kuratierter deutscher Basis-Seed (`foods-de-seed.json`, ~200 unverpackte Grundnahrungsmittel, nach Cloud-Pull via `INSERT ... ON CONFLICT DO NOTHING`) + `food_items_fts` + leere Suche zeigt „Zuletzt geloggt“ + `100 g/ml` vs. benannte Portion.
  2. Chronologisches Tagebuch (`nutrition.tsx`, `search.tsx`, `04:00 Uhr`-Logiktag, Nachloggen mit freiem Datum/Uhrzeit, keine starren Meal-Slots, `Threads`-Reihen).
  3. Barcode-Pipeline (`scanner.tsx` mit `CameraView`, `openFoodFactsClient.ts` mit `User-Agent`, `energy-kj_100g → kcal` + `energy_100g`-Fallback, Schutz verifizierter manueller Einträge, Fallback Edit-Sheet).
  4. KI-Freitext (`ai-parse.tsx` + `supabase/functions/parse-food/index.ts` + server-only Migration `ai_daily_usage(user_id, usage_date, request_count)` ohne Prompt-Speicherung): einmaliger widerrufbarer Einwilligungsdialog, `gemini-3.5-flash-lite` (`store: false`), editierbares 1..N Bestätigungs-Sheet (`KI-Schätzung` / `unverified_estimate`), Standard-Snapshot in `nutrition_entries` + opt-in Katalogspeicherung.
  5. Einstellungen (`settings.tsx`): `hueAngle`-Presets + Slider + Reset auf `215°`, Theme-Schalter, KI-Einwilligungswiderruf, JSON- & 5-CSV-`.zip`-Export (`jszip` + `expo-file-system` + `expo-sharing`), `resetTrackingData()` & `deleteAccount()`.
- **Gate C.4:** Vollständiges `tsc --noEmit`, `expo lint`, `vitest run` + vollständige MVP-Abnahme (inkl. Reinstall-Restore ohne Duplikate) → **MVP-Abschlussbericht**.

---

## 5. Unit-Test-Plan (`tests/unit/*.test.ts`, Vitest, ohne E2E im MVP)

| Testdatei | Abgedeckte Logik & Edge Cases (`plan-final.md`) |
|---|---|
| `tests/unit/logicalDate.test.ts` | `03:59` vs. `04:00` Tagesgrenze, Sommerzeit-Sprung (23h-Tag März), Winterzeit-Rückstellung (25h-Tag inkl. doppelter `02:30`-Stunde), Jahreswechsel & Schaltjahr. |
| `tests/unit/calorieMacros.test.ts` | Mifflin-St-Jeor (`male` vs. `female` vs. `unspecified` ohne Formel-Raten), editierbarer PAL-Faktor, `goal_offset_kcal = 0`-Default, `1,6 g/kg` P / `25 %` F / Rest C, Fixier-Locks, Konfliktregel 1 (`4P+9F > kcal` → `C=0` + Blockade), Konfliktregel 2 (3-Makro-Summe → `kcal` + Lösen von `is_carbs_fixed` bei erneutem `kcal`-Edit). |
| `tests/unit/prAndVolume.test.ts` | Alle 4 Lastmodi (`external_weight`, `weighted_bodyweight`, `bodyweight`, `assisted_bodyweight` ohne PR), Epley-1RM (`reps = 1` exakt, `1..12` inklusiv, `13` ausgeschlossen), Warmup-Ausschluss, `L \| R` beste Einzelseite für PR/1RM vs. `L + R` für Gesamtvolumen. |
| `tests/unit/priorMatching.test.ts` | Getrenntes Matching von Warmup-Index (`1..k`) vs. Arbeitssatz-Index (`1..m`) je `side` (`both`, `left`, `right`), sodass zusätzliche Aufwärmsätze die Arbeitssatz-Vorwerte nicht verschieben. |
| `tests/unit/couplingState.test.ts` | Zyklische Übergänge `'both' → 'weight_only' → 'reps_only' → 'none' → 'both'`, Wert-Propagation zwischen `L` und `R` pro Modus, unabhängiges `✓ L`/`✓ R`, 1-Satz-Status. |
| `tests/unit/plannerScheduler.test.ts` | Plan-Revisionen (`effective_from_date` schützt Vergangenheit, mehrere Revisionen am selben Tag), `04:00 Uhr`-Schutz (`03:50` beendet, aktives `in_progress` blockiert Auto-Shift), automatische Rest-Day-Erfüllung, gebündelter Mehrtages-`auto_shift`, 1-Tap-Undo → `missed`, spontaner Rest Day (`+1` vs. `skipped`), Rest-Day-Vorziehen (Swap vs. `-1 Tag`), freies Workout lässt Plan intakt. |
| `tests/unit/openFoodFactsParser.test.ts` | `energy-kcal_100g` direkt, `energy-kj_100g / 4.184` & `energy_100g` (`kJ`) Fallback, fehlende Pflicht-Makros → Fallback-Trigger, Erhalt führender Barcode-Nullen, Schutz bestehender `manual` + `verified` Produkte. |
| `tests/unit/exportSerializer.test.ts` | Vollständiger JSON-Envelope (`deleted_at IS NULL`, inkl. verschachtelter Kind-Arrays), RFC-4180-Escaping (Anführungszeichen, Kommas, Zeilenumbrüche), exakte Spaltenköpfe aller 5 CSVs (`profile.csv`, `workouts.csv`, `workout_sets.csv`, `plan_overrides.csv`, `nutrition.csv`). |
