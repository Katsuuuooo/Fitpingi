# Fitpingi — Projektfortschritt & Wiederaufnahme-Stand

> **Status:** **Schritt C.1 abgeschlossen & verifiziert — HARD STOP, wartet auf Nutzerbestätigung vor C.2** (`2026-12-20`)  
> **Arbeits-Branch:** `feat/phase1-c1-auth-profile` (lokal, **kein `git push`** ausgeführt)  
> **Hard Stop:** Unterkapitel C.2 (ExerciseDB/Workout-Logger/`L | R`-UI), C.3 (Dynamischer Plan) und C.4 (Ernährung/OFF/Gemini/Export/Reset-Delete-UI) wurden **nicht** begonnen.

---

## 1. Meilenstein-Überblick

| Schritt | Inhalt | Status |
|---|---|---|
| **Schritt A** | Design-Auswahl: Option 1 „Schweizer Monochrom-Studio“ (`v0` + `Cal.com` Segment-Switches), `hueAngle = 215°` (Kobaltblau) | **DONE** (genehmigt) |
| **Schritt B** | Fundament: `.gitignore`, `DESIGN.md`, `SCHEMA.md`, `PLAN.md`, `PROJECT.md` | **DONE** (genehmigt) |
| **Schritt C.1** | Scaffolding, MMKV v4, Theme-Engine, SQLite/Drizzle/FTS5, Supabase-RLS/RPCs, Outbox/Sync, Domain-Logik, dünne Expo-Router-UI & Unit-Tests | **DONE (verifiziert — wartet auf Nutzerbestätigung vor C.2)** |
| **Schritt C.2** | Übungskatalog (ExerciseDB v1 + DE + FTS5), Templates, Workout-Logger, `L \| R`-Split-Blöcke, PRs, Pausentimer | PLANNED |
| **Schritt C.3** | Dynamischer Trainingsplan, Revisionen, Auto-Shift, 1-Tap-Undo, Rest-Day-Vorziehen | PLANNED |
| **Schritt C.4** | Ernährungstagebuch, DE-Seed, Open Food Facts v2, Gemini `parse-food`, Export & Reset/Delete-UI | PLANNED |

---

## 2. Gelieferte C.1-Module

### Wave 1 — Foundation & Konfiguration
- Root-Konfiguration: `package.json`, `package-lock.json` (`expo@~58.1.4`, `react@19.3.0`, `react-dom@19.3.0`, `react-native@0.88.2`, `typescript@~6.0.3`, `eslint@~9.39.5`, `drizzle-orm@0.45.4`, `drizzle-kit@0.31.11`, `react-native-mmkv@4.3.2`, `vitest@5.1.2`), `tsconfig.json` (`strict: true`), `app.json` (alle SDK-58-Plugins inkl. `expo-sqlite` mit `enableFTS: true`, `expo-navigation-bar`, `expo-notifications` lokal-only, `expo-audio`/`expo-camera` ohne Mikrofon, `expo-secure-store` mit `faceIDPermission: false` & `configureAndroidBackup: true`), `drizzle.config.ts`, `metro.config.js` (`.sql`), `babel.config.js` (`babel-plugin-inline-import`), `vitest.config.ts`, `eslint.config.js`, `.env.example` (`EXPO_PUBLIC_SUPABASE_URL` & `EXPO_PUBLIC_SUPABASE_ANON_KEY`).
- Storage (`src/storage/`): `keys.ts`, `mmkv.ts` (`fitpingi.app-prefs`, `fitpingi.user-state`, `fitpingi.auth-session` mit `AES-256` & 32-Byte-Hex-Schlüssel aus `expo-crypto` + `expo-secure-store`, Unterscheidung fehlender Key vs. transienter Lesefehler, koordiniertes `clearAuthStorage()`).
- Theme (`src/theme/`): `hueEngine.ts` (reines TS, 8-Bit-`hslToHex`-Binärsuche, alle 720 Zustände WCAG-AA-geprüft, Default `215°`, 6 Anti-Slop-Presets), `tokens.ts`, `typography.ts` (13 Tokens, statische `Geist`/`Geist Mono`-Faces ohne `fontWeight`), `ThemeProvider.tsx` (`NavigationBar.setStyle(isDark ? 'light' : 'dark')` passend zum SDK-58-Kotlin-Code).
- Domain-Basis: `src/domain/muscles.ts` (15er-Muskel-Enum + deutsche Labels).

### Wave 2A & Iteration 5 — Datenbank, FTS5, Supabase, Sync & Account-Lifecycle
- SQLite/Drizzle (`src/db/`): `schema.ts` (14 Nutzertabellen im 6-Rang-FK-DAG, 2 Katalogtabellen, `sync_outbox`, `sync_cursors`), `fts.ts` (`buildFtsMatchQuery` mit `' AND '`-Verknüpfung & `\u0000`-Filterung + parametrisierte Suchhelfer), `client.ts` (`WAL`, `foreign_keys = ON`, `recursive_triggers = ON`, serialisiertes `withTransactionAsync()`).
- Migrationen (`src/db/migrations/`): `0000_shiny_tarantula.sql` (18 Tabellen, CHECKs, partielle UNIQUEs), `0001_fts5_dual_folded.sql` (`exercises_fts`, `food_items_fts`, alle 10 Trigger), `migrations.js`, `meta/`.
- Supabase (`supabase/migrations/`): `0001_mvp_core_schema.sql` (14 PG-Tabellen, `server_synced_at`-Trigger, 56 strikte RLS-Policies `(select auth.uid()) = user_id`), `0002_rpc_reset_delete.sql` (`reset_user_tracking_data()` für 13 Tabellen & gehärtetes `delete_user_account()`). Strikt **keine** Phase-3-Social-Tabellen und kein `ai_daily_usage`.
- Sync & Lifecycle (`src/sync/`): `supabaseClient.ts`, `outbox.ts` (Rang `0..5`, `2500 ms` Debounce für `workout_sets`, `MIN(available_at_ms)`-Coalescing, Same-Rank-Tombstone-First-Sortierung, Round-Trip-Serialisierung inkl. `timer_ends_at_ms` als `bigint` & `primary_muscles_json ↔ primary_muscles`, Reject bei leerem `timer_ends_at_ms`), `syncEngine.ts` (`syncEpoch`-Cancellation/`invalidateAndDrainActiveSync()`, Single-Flight-Lock je `(userId, epoch)`, Crash-Recovery für verwaiste `'in_flight'`-Zeilen, Parent-Rank-Deferral, LWW-Cleanup überholter Outbox-Zeilen, Keyset-Pull `(server_synced_at, id)`, alle Writes in `runInTransaction()`, selbstheilendes `onAfterInitialPull`), `accountActions.ts` (`logout`, `resetTrackingData`, `deleteAccount` inkl. vorherigem `invalidateAndDrainActiveSync()`).

### Wave 2B & Iteration 5 — Reine Domain-Logik
- `src/domain/date/logicalDate.ts`: `computeLogicalDate` (`04:00 Uhr`-Grenze, DST-immun, inkl. Jahre `0..99` via `setUTCFullYear`), `getCurrentLogicalDate`, `formatLocalIsoDate`, `isValidIsoDate`, `computeAgeYears`.
- `src/domain/nutrition/calorieMacros.ts`: Mifflin-St-Jeor (`male` / `female` / `unspecified -> null`), editierbarer Aktivitätsfaktor (`1.0–3.0`), `goal_offset_kcal = 0`, Atwater `4/4/9`, `1,6 g/kg` P / `25 %` F / Rest C, vollständige 8-Zellen-Fixiermatrix, `Math.floor`-Rundungsparität, PG-`int32`-Grenzen, Null-kcal-Check, Negativ-Guards, Unpin-Overflow-Schutz, Konfliktregeln 1 & 2.

### Wave 3 & Iteration 5 — UI-Primitives, Auth/Profile, Expo-Router-Screens & Tests
- UI-Primitives (`src/components/ui/`): `HairlineCard.tsx`, `SegmentedSwitch.tsx` (ohne Clipping bei `360pt`), `StatusBanner.tsx`, `ActionButton.tsx`, `index.ts` (0 Schatten, 0 Verläufe, 0 `fontWeight`, `>= 44×44pt`, Dark-`subtleBg`-Regel eingehalten).
- Features: `src/features/auth/AuthProvider.tsx` (offline-fähiges `activeUserId`-Gate nach Erstlogin, `ensureProfileExists()` gegen unvollständigen Pull abgesichert), `src/features/profile/profileRepo.ts` (`getProfile`, `ensureProfileExists`, `saveProfileGoals` atomar mit Rank-0-Outbox-Enqueue inkl. Soft-Delete-Wiederherstellung).
- Screens (`app/`): `_layout.tsx` (Provider-Reihenfolge, 7 statische Fonts, SplashScreen, Fehler-/Retry-Screen, offline-fähiger AuthGuard), `(auth)/login.tsx` (nur E-Mail/Passwort), `(tabs)/_layout.tsx`, `index.tsx` (*„Heute“* mit `04:00`-Datum & Ziel-Link), `workout.tsx` (C.2-Platzhalter), `nutrition.tsx` (C.4-Platzhalter), `settings.tsx` (Theme-Switch, 6 `hueAngle`-Presets + Reset auf `215°`, Outbox-Status ohne falsches grünes „Synchronisiert“ bei `lastSyncError`, Logout mit Warnung bei offenen Outbox-Einträgen; keine Reset/Delete/Export/KI-UI), `profile/goals.tsx` (vollständiger Profil- & Makro-Editor mit „Manuell“/„Schätzung“-Pill, Dezimalkomma/-punkt, Fixier-Toggles, Konfliktregeln 1 & 2).
- Tests (`tests/unit/` — **6 Testdateien, 76 Unit-Tests**):
  - `logicalDate.test.ts` (17 Tests)
  - `calorieMacros.test.ts` (32 Tests)
  - `hueEngine.test.ts` (5 Tests)
  - `outbox.test.ts` (8 Tests)
  - `dbSchema.test.ts` (7 Tests — reales `node:sqlite` auf den echten SQL-Migrationen inkl. Dual-Fold-FTS5)
  - `syncEngine.test.ts` (7 Tests — reales `node:sqlite`, Cancellation/Recovery/LWW/Account-Wipe)

---

## 3. Verifizierte Prüfergebnisse (Final Stand C.1)

- `TZ=Europe/Berlin npx vitest run` → **Exit 0** (`Test Files 6 passed (6)`, `Tests 76 passed (76)`, `1.06s`)
- `TZ=UTC npx vitest run` → **Exit 0** (`Test Files 6 passed (6)`, `Tests 76 passed (76)`, `1.03s`)
- `npx tsc --noEmit` → **Exit 0** (0 Fehler)
- `npx expo lint` → **Exit 0** (0 Fehler/Warnungen auf `src/` & `app/`)
- `npx drizzle-kit check` → **Exit 0** (`Everything's fine`)
- `npx expo-doctor` → **Exit 0** (`20/20 checks passed. No issues detected!`)
- **Wave-6-Abnahme:** `reviewer_c1_r3` = **`APPROVE`**, `reviewer_c1_r4` = **`APPROVE`**, `auditor_c1_r2` = **`CLEAN`** (0 offene Critical/Major/Medium-Mängel, 0 Integrity Violations, 0 Phase-3-Tabellen).
- **Anti-Slop- & Scope-Audit (`app/`, `src/components/`, `src/features/`):** 0 Drop-Shadows/Elevation, 0 `LinearGradient`, 0 `TouchableOpacity`, 0 `fontWeight`, 0 hartcodierte Hex-Farben, 0 `inkMuted`/`inkSecondary` auf Dark `subtleBg`, 0 C.4-Lösch-/Export-/KI-UI.

---

## 4. Offene Hinweise & Caveats

- **Nativer Dev-Build:** Kein iOS-/Android-Native-Build (`expo prebuild` / Xcode / Gradle) auf dieser Headless-Linux-VM ausgeführt; Runtime-Check (`@gorhom/bottom-sheet`, `Geist` Fonts via `getLoadedFonts()`, `expo-navigation-bar`-Icon-Kontrast) erfolgt im ersten echten Dev-Build.
- **Live-Supabase-Migrationen:** `supabase/migrations/0001_mvp_core_schema.sql` und `0002_rpc_reset_delete.sql` wurden statisch geprüft; `supabase db push` gegen das Live-Projekt steht noch aus.
- **Optionale Minor-Hardening-Punkte für C.2 (aus `reviewer_c1_r4`, nicht blockierend):**
  - `activeUserId` in `logout()`/`deleteAccount()` schon vor dem Wipe-`await` leeren (kleines ms-Fenster gegen `AppState`-Sync).
  - Unit-Test-Datei für `src/storage/mmkv.ts` ergänzen sowie expliziten Regressionstest für parallele doppelte `in_flight`-Recovery-Zeilen in `syncEngine.test.ts` aufnehmen.
  - Cross-Pass-Parent-Deferral bei bereits in Backoff befindlichen Rank-1-Eltern mit neuem Rank-2-Kind.
- **Transitive `npm audit` / `vitest.config.ts`:** Harmloser Vite-ESM-Konfigurationshinweis bei `vitest.config.ts` und Node `ExperimentalWarning: SQLite` in Tests (SDK-58-Pins bewusst unverändert).
- **Nächster Schritt:** **HARD STOP** — warten auf ausdrückliche Nutzerbestätigung vor Start von **Schritt C.2** (und Entscheidung, ob C.1 zuvor lokal committed/gepusht wird).
