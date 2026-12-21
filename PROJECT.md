# Project: Fitpingi

> **Projektkontext:** Rein private, unveröffentlichte Personal-App (React Native + Expo + TypeScript, iOS & Android) für Training, dynamischen Trainingsplan und einfache Ernährung gemäß `/home/antigravity/upload/2ff41e94-3d31-4af5-9e02-cfceab58ee2f/plan-final.md`. **Phase-1-MVP** (`4135819`) und **Phase 2.1** (`8183134`) sind in `origin/main` gemerged und gepusht. **Phase 2.2** (iOS Live Activity / Dynamic Island, Android Ongoing Notification & Homescreen-Widgets via `expo-widgets`) ist lokal auf `feat/phase2-2-live-activity-widgets` umgesetzt & verifiziert (**noch kein Commit / `git push`**; **Stopp vor Phase 3**).

## Architecture
- **Offline-First Local Core:** `expo-sqlite` (`enableFTS: true`, `WAL`, `foreign_keys = ON`) mit `drizzle-orm` (SQLite) als primäre 0-ms-Lese-/Schreibquelle; isolierte MMKV-v4-Instanzen (`fitpingi.app-prefs` für `hueAngle`/`themePreference`, `fitpingi.user-state` für `activeUserId`/`aiConsentGranted`/`aiConsentTimestampMs`/`activeSessionId`/`activeTimerNotificationId` sowie lokale Phase-2.1-Reminder-Keys, `fitpingi.auth-session` mit explizitem `encryptionType: 'AES-256'` und `<= 32` UTF-8-Bytes-Schlüssel in `expo-secure-store`).
- **Non-Blocking Cloud Sync:** 14 synchronisierte Nutzertabellen in striktem azyklischem 6-Rang-FK-DAG (`0..5`), client-generierte UUIDs, clientseitiger `updated_at` (Last-Write-Wins), serverseitiges `server_synced_at` (Pull-Cursor ohne Clock-Skew-Lücken), `deleted_at` (Tombstones) und lokale `sync_outbox` (mit `2.500 ms` Debounce während aktiver Workout-Eingaben).
- **Backend & KI:** Supabase Auth (E-Mail + Passwort, einmaliger Online-Login, dauerhaft offline nutzbar), PostgreSQL mit strikter RLS (`(select auth.uid()) = user_id`), zwei `SECURITY DEFINER`-RPCs (`reset_user_tracking_data`, `delete_user_account` ohne `service_role` im Client), sowie geschützte Deno-Edge-Function `parse-food` (`verify_jwt = true`, Rate-Limit via `ai_daily_usage`/`consume_ai_daily_quota`, `gemini-3.5-flash-lite` Interactions API mit **`store: false`**, `response_format` JSON-Schema, keine Legacy-Sampling-Parameter).
- **Reine Domain-Logik:** Sämtliche zeitkritische, mathematische, Planungs- und Widget-Snapshot-Logik liegt framework-frei unter `src/domain/` und ist ohne Simulator vollständig in Node (`vitest`) unit-testbar.
- **Einheitliche Tagesgrenze:** App-weites `computeLogicalDate(epochMs)` mit `04:00 Uhr` Lokalzeit über reine lokale Kalenderarithmetik (immun gegen 23h/25h-Sommerzeitwechsel).
- **Native Widgets & Live Surfaces (`expo-widgets` ~58.0.34, CNG):** Rein lokal (`enablePushNotifications: false`, App Group `group.com.fitpingi.app`); iOS WidgetKit & ActivityKit (`@expo/ui/swift-ui`, nativer `timerInterval`-Countdown ohne Push-Server) sowie Android Jetpack Glance Widgets & Ongoing Custom Notification (`@expo/ui/jetpack-compose`).

## Feature Inventory
Every feature from `plan-final.md` is assigned a gated milestone (`Schritt B`, `C.1`, `C.2`, `C.3`, `C.4`, `Phase 2.1`, `Phase 2.2`).

| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| 1 | Repo Hygiene & `.gitignore` | `.agents/`, `.env`, Build-/CNG-Artefakte sicher ausschließen | Schritt B | `DISPATCH.md` |
| 2 | Design System (`DESIGN.md`) | Option 1 „Schweizer Monochrom-Studio“ (`v0` + `Cal.com` + `threads`-Listen), `hueAngle = 215°` WCAG-AA-Engine, `Geist` + `Geist Mono` `tabular-nums`, `>= 44×44pt` Touch-Targets, RN-Übersetzung | Schritt B / C.1 | `plan-final.md` §Setup 2–4 |
| 3 | Schema & Conceptual Phase 3 (`SCHEMA.md`) | Vollständiges Phase-1-Schema (SQLite + Postgres + RLS + FTS5 + Outbox/Tombstones + RPCs) + konzeptionelle Phase-3-Skizze (ohne Migration) | Schritt B / C.1 | `plan-final.md` §Setup 1, §Out of Scope |
| 4 | Expo Dev-Build, Drizzle, MMKV & Theme Engine | Expo SDK, `expo-sqlite` (`enableFTS: true`), Drizzle `.sql` Bundling, MMKV v4, `expo-system-ui`, `hueAngle`-Presets + Reset (`215°`) | C.1 | `plan-final.md` §0, §Architektur |
| 5 | Supabase Auth, Offline-Gate & Cloud Restore | E-Mail/Passwort-Login, dauerhafter Offline-Betrieb, vollständiger Reinstall-Restore, Logout mit Outbox-Warnung & lokalem Wipe | C.1 | `plan-final.md` §1 |
| 6 | Outbox & LWW Background Sync | Azyklische Rang-0..5-Outbox, `2.5s`-Session-Debounce, Pull via `server_synced_at`, Tombstones | C.1 | `plan-final.md` §Architektur |
| 7 | `04:00 Uhr` Tagesgrenze & Unit-Tests | DST-immune Kalenderarithmetik für Workouts, Plan, Ernährung | C.1 | `plan-final.md` §Architektur, §Qualität |
| 8 | Profil, Mifflin-St-Jeor & Makro-Konsistenz | Geburtsdatum, `male`/`female`/`unspecified`, sichtbarer/editierbarer Aktivitätsfaktor, Offset default `0`, `1.6g/kg` P / `25%` F / Rest C, Fixierungen, Konfliktregeln 1 & 2 | C.1 | `plan-final.md` §1 |
| 9 | ExerciseDB v1 Provider, DE-Übersetzung & FTS5 | Provider-Abstraktion, ~1.300–1.500 Übungen, 15er-Muskel-Enum, Dual-Folded FTS5 (`exercises_fts`), GIF-Cache + Offline-Fallback | C.2 | `plan-final.md` §Voraussetzungen, §2 |
| 10 | Eigene Übungen & Templates | Custom Exercises (15-Enum, Lastmodus, Seitenmodus), `workout_templates` inkl. Satz-/Koppel-Vorgaben & Pausen | C.2 | `plan-final.md` §2 |
| 11 | Resumable Session, 4 Lastmodi & Save-Back | Max 1 `in_progress`-Session (Partial Unique Index), Template vs Frei, spontanes Ändern + Template-Speichern-Dialog, 4 Lastmodi | C.2 | `plan-final.md` §2 |
| 12 | Unilaterale `L \| R`-Split-Blöcke & 4-Stufen-Koppler | `302pt` 3-Spalten-Satzblock (`>= 44×44pt`), `both`/`weight_only`/`reps_only`/`none` mit Icon+Text, einzelnes `✓ L`/`✓ R`, 1-Satz-Zählung, `L+R`-Volumen | C.2 | `plan-final.md` §2 |
| 13 | Vorwerte, PR/Epley-1RM & Pausen-Timer | Getrenntes Warmup/Work+Side-Vorwert-Matching, PR/1RM (`1–12` Reps, Warmup aus, `L\|R` beste Seite), Timer (`timer_ends_at_ms`), `+/-15s`, `expo-notifications` Lockscreen + `expo-audio` Vordergrund | C.2 | `plan-final.md` §2 |
| 14 | Dynamischer Trainingsplan & Revisionen | Zyklus aus Templates + `Rest Days`, Startdatum + Uhrzeit, Plan-Revisionen (`effective_from_date`), deterministischer lokaler Scheduler | C.3 | `plan-final.md` §3 |
| 15 | Nacht-Training, Auto-Shift, Undo & Vorziehen | `04:00`-Schutz (`in_progress` / `03:50`), gebündeltes `auto_shift`, 1-Tap-Undo (`missed`), spontaner Rest Day (`+1 Tag`/`skipped`), Rest-Day 2-Tap-Dialog (Swap/`-1 Tag`), Einmal-Override vs Revision | C.3 | `plan-final.md` §3 |
| 16 | Chronologisches Ernährungstagebuch & DE-Seed | Chronologische Liste (`04:00`-Grenze, keine Meal-Slots), Nachloggen, 253 Basis-Lebensmittel + `food_items_fts`, zuletzt geloggt bei leerer Suche, `100g/ml` vs Portion | C.4 | `plan-final.md` §4 |
| 17 | Barcode-Pipeline (Open Food Facts v2) | `CameraView`, lokal zuerst -> OFF v2 (`User-Agent`, `kJ->kcal`), Schutz verifizierter manueller Einträge, Fallback Edit-Sheet | C.4 | `plan-final.md` §4 |
| 18 | KI-Freitext (`gemini-3.5-flash-lite`, `store: false`) | Einmalige widerrufbare KI-Einwilligung, Edge Function (`parse-food`), JSON-Bestätigungs-Sheet (`unverified_estimate`), Snapshot in `nutrition_entries` + opt-in Katalogspeicherung | C.4 | `plan-final.md` §Architektur, §Qualität, §4 |
| 19 | Settings, Export (JSON/CSV-ZIP) & Reset/Delete | `hueAngle`-Slider/Presets/Reset, JSON + 5-CSV `.zip`, `reset_user_tracking_data` & `delete_user_account` (`SECURITY DEFINER`) inkl. komplettem lokalen Wipe | C.4 | `plan-final.md` §Qualität |
| 20 | Intelligente Streaks & Basis-Sharing | `computeTrainingStreak` (reguläre Rest Days geschützt, `auto_shift`/`missed`/`skipped`/`manual_shift` brechen), `computeNutritionStreak`, `WorkoutShareCard` (`ViewShot` PNG + `expo-sharing` + Text-Fallback) | Phase 2.1 | `plan-final.md` §Phase 2 |
| 21 | Supplement- & Dynamische Preworkout-Erinnerungen | Tägliche lokale Notifications inkl. OS-Action *„Genommen“*, dynamisches Rescheduling via Plan- & Session-Hooks, Hydration explizit verschoben (bis Wasser-Tracking) | Phase 2.1 | `plan-final.md` §Phase 2 |
| 22 | Native Live Activity, Ongoing Notification & Widgets | iOS Live Activity / Dynamic Island (`WorkoutLiveActivity` mit nativem `timerInterval`), Android Ongoing Notification (`WorkoutOngoingNotification`), iOS WidgetKit & Android Glance Widgets (`FitpingiNutritionWidget`, `FitpingiTrainingWidget`) via `expo-widgets` (App Group `group.com.fitpingi.app`); Hydration-Widget explizit verschoben | Phase 2.2 | `plan-final.md` §Phase 2 |

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|--------------|--------|
| 0 | Schritt A: Design-Auswahl | Auswahl Design-Stil & Start-`hueAngle` aus `VoltAgent/awesome-design-md` | none | DONE (Option 1 + `215°`) |
| 1 | Schritt B: Fundament | `.gitignore`, `DESIGN.md`, `SCHEMA.md`, `PLAN.md`, `PROJECT.md` (strictly NO app code) | Milestone 0 | DONE |
| 2 | Schritt C.1: Auth, Profil & Ziele | Scaffolding, Schema/Migrations/RLS/Sync, Auth/Offline, Profil & Makro-Logik + Unit Tests | Milestone 1 + User Gate Approval | DONE (in `main` @ `4135819`) |
| 3 | Schritt C.2: Übungskatalog & Workout-Logging | ExerciseDB v1 + FTS5, Templates, Resumable Session, `L\|R` Split-Blöcke, PRs, Rest-Timer + Unit Tests | Milestone 2 + User Confirmation | DONE (in `main` @ `4135819`) |
| 4 | Schritt C.3: Dynamischer Trainingsplan | Plan-Revisionen, Scheduler, Auto-Shift, 1-Tap-Undo, Rest-Day 2-Tap-Dialog + Unit Tests | Milestone 3 + User Confirmation | DONE (in `main` @ `4135819`) |
| 5 | Schritt C.4: Ernährung, Export & Settings | DE-Seed (253) + FTS5, OFF Barcode, Gemini `parse-food` Edge Function, JSON/CSV-ZIP Export, Reset/Delete + Unit Tests | Milestone 4 + User Confirmation | DONE (in `main` @ `4135819`) |
| 6 | Phase 2.1: Streaks, Basis-Sharing & Erinnerungen | `streaks.ts`, `reminders.ts`, `streakRepo.ts`, `reminderService.ts`, `WorkoutShareCard`, `reminders/index.tsx`, Today-/Summary-/Settings-Integration + Unit Tests | Milestone 5 + User Confirmation | DONE (in `main` @ `8183134`) |
| 7 | Phase 2.2: Live Activity & Homescreen-Widgets | `expo-widgets` CNG (`group.com.fitpingi.app`, `enableAndroid: true`, `enablePushNotifications: false`), `widgetSnapshots.ts`, iOS/Android Widgets (`FitpingiNutritionWidget`, `FitpingiTrainingWidget`), `WorkoutLiveActivity`, `WorkoutOngoingNotification`, `widgetBridge.ts`, `liveWorkoutBridge.ts` + Unit Tests | Milestone 6 + User Confirmation | DONE (lokal auf `feat/phase2-2-live-activity-widgets`, verifiziert: 17/17 Testdateien, 148/148 Tests, tsc/lint/eslint/drizzle/expo-doctor/iOS+Android-Bundles OK; kein Push) |

## Interface Contracts
- **Domain ↔ Repositories (`src/domain/*` ↔ `src/features/*/repo.ts`):** Pure TypeScript DTOs/functions in `src/domain/` with zero Expo/RN runtime imports; repositories execute SQLite writes + `sync_outbox` enqueue atomically inside `db.withTransactionAsync()`.
- **Sync Outbox (`src/sync/outbox.ts`):** Immediate flush (`available_at_ms = now`) for structural edits; `2500 ms` coalescing debounce (`uq_sync_outbox_pending`) for rapid `workout_sets` edits; topological push/pull across Ranks `0..5` (within same table/rank, sort tombstones/inactive rows before active rows).
- **Exercise Provider (`src/providers/exercise/types.ts`):** `ExerciseCatalogProvider` maps ExerciseDB v1 into canonical `MuscleGroup15[]` + German translations (`exercises_fts` dual-folded).
- **Food & AI Channels (`src/providers/{nutrition,ai}/`):** `openFoodFactsClient` reads OFF v2 with mandatory `User-Agent` and respects `verified` manual entries; `geminiFoodParserClient` requires `aiConsentGranted === true` and calls Supabase `parse-food` Edge Function (never holding `GEMINI_API_KEY` on client).
- **Reminder Scheduling (`src/features/reminders/reminderService.ts`):** `planRepo.ts` and `workoutRepo.ts` trigger `syncPreworkoutReminders(userId)` via lazy dynamic `import()` to prevent circular imports; `cancelAllScheduledAppNotifications()` in `accountActions.ts` cancels timer, supplement, and preworkout notifications across `logout()`, `resetTrackingData()`, and `deleteAccount()`.
- **Widgets & Live Activity Bridges (`src/features/widgets/`):** `widgetBridge.ts` and `liveWorkoutBridge.ts` are triggered via lazy dynamic `import()` from `nutritionRepo.ts`, `profileRepo.ts`, `planRepo.ts`, `workoutRepo.ts` (300 ms debounce on rapid set field edits, immediate on set completion/timer/start/end), `ThemeProvider.tsx`, `accountActions.ts`, and `TodayScreen` focus. All `'widget'` functions under `src/widgets/` are strictly self-contained (zero module-scope references).
- **Account Lifecycle (`src/sync/accountActions.ts`):** `logout()` checks pending outbox -> cancels all scheduled app notifications -> wipes `fitpingi.user-state`, `fitpingi.auth-session`, `sync_outbox`/`sync_cursors`, and all 14 SQLite user tables (`Rank 5 -> 0`) -> ends Live Activity/Ongoing Notification & clears widgets; `resetTrackingData()` calls `reset_user_tracking_data()` RPC -> cancels notifications -> wipes 13 SQLite tracking tables + `sync_outbox`/`sync_cursors` + tracking `user-state` keys (preserving `activeUserId` & `profiles`) -> ends Live Activity -> re-seeds staple foods & refreshes widgets; `deleteAccount()` calls `delete_user_account()` RPC -> `signOut({ scope: 'local' })` -> wipes all 14 SQLite user tables, `sync_outbox`/`sync_cursors`, and all 3 MMKV stores -> ends Live Activity & clears widgets.

## Code Layout
```text
Fitpingi/
├── .gitignore                  # Includes .agents/ (teamwork metadata excluded from git)
├── .env.example                # EXPO_PUBLIC_SUPABASE_URL & EXPO_PUBLIC_SUPABASE_ANON_KEY (Publishable Key nutzt denselben Slot)
├── app.json                    # Expo CNG plugins (inkl. expo-widgets: App Group + iOS/Android Widgets)
├── eas.json                    # EAS Build profiles (inkl. preview-simulator für iOS)
├── DESIGN.md                   # Schritt B visual & RN system tokens
├── SCHEMA.md                   # Schritt B SQLite/Drizzle + Supabase + conceptual Phase 3 schema
├── PLAN.md                     # Schritt B gated implementation & test plan (DE)
├── PROJECT.md                  # Living project architecture, feature inventory & milestone tracker
├── app/                        # Expo Router screens (inkl. reminders/index.tsx)
├── assets/                     # Normalized ExerciseDB v1 JSON, DE translations, DE food seed, sounds
├── src/
│   ├── theme/                  # tokens.ts, hueEngine.ts, typography.ts, ThemeProvider.tsx
│   ├── storage/                # MMKV v4 isolated instances & key contracts (inkl. Reminder-Keys)
│   ├── db/                     # Drizzle SQLite client, schema, FTS5 custom migrations, seeds
│   ├── sync/                   # Supabase client, outbox, LWW sync engine, account actions
│   ├── domain/                 # Pure TS logic (+ streaks.ts, reminders.ts, widgetSnapshots.ts)
│   ├── providers/              # ExerciseCatalogProvider, OpenFoodFactsClient, GeminiFoodParserClient
│   ├── components/ui/          # HairlineCard, SegmentedSwitch, SplitSetRow, CouplerButton, StickyRestTimer, BottomSheetShell, Badges, WorkoutShareCard
│   ├── widgets/                # Isolated 'widget' layouts (.ios.tsx SwiftUI, .android.tsx Compose Glance, .ts stubs)
│   └── features/               # auth, profile, workouts, planner, nutrition, settings, streaks, reminders, widgets
├── supabase/
│   ├── migrations/             # 0001_mvp_core_schema.sql (RLS), 0002_rpc_reset_delete.sql, 0003_ai_daily_usage.sql
│   └── functions/parse-food/   # Deno Edge Function (JWT + rate limit + Gemini 3.5 Flash-Lite store:false)
└── tests/unit/                 # 17 Vitest pure unit test suites (148 tests)
```
