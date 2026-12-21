# Project: Fitpingi

> **Projektkontext:** Rein private, unveröffentlichte Personal-App (React Native + Expo + TypeScript, iOS & Android) für Training, dynamischen Trainingsplan und einfache Ernährung gemäß `/home/antigravity/upload/2ff41e94-3d31-4af5-9e02-cfceab58ee2f/plan-final.md`. **Alle Meilensteine aus `plan-final.md` (Phase 1, Phase 2.1, Phase 2.2, Phase 3.1 & Phase 3.2)** sind vollständig umgesetzt, verifiziert und in `origin/main` gemerged.

## Architecture
- **Offline-First Local Core:** `expo-sqlite` (`enableFTS: true`, `WAL`, `foreign_keys = ON`) mit `drizzle-orm` (SQLite) als primäre 0-ms-Lese-/Schreibquelle; isolierte MMKV-v4-Instanzen (`fitpingi.app-prefs` für `hueAngle`/`themePreference`, `fitpingi.user-state` für `activeUserId`/`aiConsentGranted`/`aiConsentTimestampMs`/`activeSessionId`/`activeTimerNotificationId`, lokale Reminder-Keys sowie Social-Privacy-Opt-In-Cache, `fitpingi.auth-session` mit explizitem `encryptionType: 'AES-256'` und `<= 32` UTF-8-Bytes-Schlüssel in `expo-secure-store`).
- **Non-Blocking Cloud Sync:** 14 synchronisierte Nutzertabellen in striktem azyklischem 6-Rang-FK-DAG (`0..5`), client-generierte UUIDs, clientseitiger `updated_at` (Last-Write-Wins), serverseitiges `server_synced_at` (Pull-Cursor ohne Clock-Skew-Lücken), `deleted_at` (Tombstones) und lokale `sync_outbox` (mit `2.500 ms` Debounce während aktiver Workout-Eingaben).
- **Backend, KI & Social Projections:** Supabase Auth (E-Mail + Passwort), PostgreSQL mit strikter RLS (`(select auth.uid()) = user_id` unverändert auf allen privaten Kerntabellen), getrennte Opt-in-Projektionstabellen (`social_profiles`, `friendships`, `shared_daily_summaries`, `shared_activity_events`, `active_workout_sessions`, `workout_cheers`), 24h-Stories (`stories`, `story_views`, `story_cheers`, privater Bucket `fitpingi-stories` + stündlicher `pg_cron`-Cleanup `purge_expired_stories`), Supabase Realtime für Live-Workouts & Anfeuern, zwei `SECURITY DEFINER`-Lifecycle-RPCs (`reset_user_tracking_data`, `delete_user_account`) sowie geschützte Deno-Edge-Function `parse-food` (`verify_jwt = true`, `gemini-3.5-flash-lite` mit `store: false`).
- **Reine Domain-Logik:** Sämtliche zeitkritische, mathematische, Planungs-, Widget-, Social- und Story-Logik liegt framework-frei unter `src/domain/` und ist ohne Simulator vollständig in Node (`vitest`) unit-testbar.
- **Einheitliche Tagesgrenze:** App-weites `computeLogicalDate(epochMs)` mit `04:00 Uhr` Lokalzeit über reine lokale Kalenderarithmetik (immun gegen 23h/25h-Sommerzeitwechsel).
- **Native Widgets & Live Surfaces (`expo-widgets` ~58.0.34, CNG):** Rein lokal (`enablePushNotifications: false`, App Group `group.com.fitpingi.app`); iOS WidgetKit & ActivityKit (`@expo/ui/swift-ui`, nativer `timerInterval`-Countdown ohne Push-Server) sowie Android Jetpack Glance Widgets & Ongoing Custom Notification (`@expo/ui/jetpack-compose`).

## Feature Inventory
Every feature from `plan-final.md` is assigned a gated milestone (`Schritt B`, `C.1–C.4`, `Phase 2.1–2.2`, `Phase 3.1–3.2`).

| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| 1 | Repo Hygiene & `.gitignore` | `.agents/`, `.env`, Build-/CNG-Artefakte sicher ausschließen | Schritt B | `DISPATCH.md` |
| 2 | Design System (`DESIGN.md`) | Option 1 „Schweizer Monochrom-Studio“ (`v0` + `Cal.com` + `threads`-Listen), `hueAngle = 215°` WCAG-AA-Engine, `Geist` + `Geist Mono` `tabular-nums`, `>= 44×44pt` Touch-Targets, RN-Übersetzung | Schritt B / C.1 | `plan-final.md` §Setup 2–4 |
| 3 | Schema & Conceptual Phase 3 (`SCHEMA.md`) | Vollständiges Phase-1-Schema (SQLite + Postgres + RLS + FTS5 + Outbox/Tombstones + RPCs) + konzeptionelle Phase-3-Skizze | Schritt B / C.1 | `plan-final.md` §Setup 1, §Out of Scope |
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
| 20 | Intelligente Streaks & Basis-Sharing | `computeTrainingStreak`, `computeNutritionStreak`, `WorkoutShareCard` (`ViewShot` PNG + `expo-sharing` + Text-Fallback) | Phase 2.1 | `plan-final.md` §Phase 2 |
| 21 | Supplement- & Dynamische Preworkout-Erinnerungen | Tägliche lokale Notifications inkl. OS-Action *„Genommen“*, dynamisches Rescheduling via Plan- & Session-Hooks | Phase 2.1 | `plan-final.md` §Phase 2 |
| 22 | Native Live Activity, Ongoing Notification & Widgets | iOS Live Activity / Dynamic Island (`WorkoutLiveActivity`), Android Ongoing Notification (`WorkoutOngoingNotification`), iOS WidgetKit & Android Glance Widgets (`FitpingiNutritionWidget`, `FitpingiTrainingWidget`) via `expo-widgets` | Phase 2.2 | `plan-final.md` §Phase 2 |
| 23 | Privater Freundeskreis, Opt-in-Projektionen, Live-Sharing & Anfeuern | `0004_phase3_social_projections.sql` (strikte Projektionstabellen & RLS), `@handle`/Invite-Suche, `Freunde`-Tab, Live-Workout-Opt-in & animiertes Realtime-Anfeuern-Banner mit Haptik | Phase 3.1 | `plan-final.md` §Phase 3 |
| 24 | 24h-Stories, Sticker & Vollbild-Viewer | `0005_phase3_stories.sql` (privater Bucket `fitpingi-stories` + `pg_cron`-Cleanup), Foto-/Text-Composer (`expo-image-picker`), Workout-/15er-Muskel-SVG-/Makro-Ring-Sticker, Story-Leiste, Vollbild-Viewer mit Preloading & Quick-Anfeuern, 1-Tap-Export aus Workout-Zusammenfassung | Phase 3.2 | `plan-final.md` §Phase 3 |

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|--------------|--------|
| 0 | Schritt A: Design-Auswahl | Auswahl Design-Stil & Start-`hueAngle` aus `VoltAgent/awesome-design-md` | none | DONE (Option 1 + `215°`) |
| 1 | Schritt B: Fundament | `.gitignore`, `DESIGN.md`, `SCHEMA.md`, `PLAN.md`, `PROJECT.md` (strictly NO app code) | Milestone 0 | DONE |
| 2–5 | Phase 1 (C.1–C.4) | Vollständiges persönliches MVP + `eas.json` | Milestone 1 | DONE (in `main` @ `4135819`) |
| 6 | Phase 2.1: Streaks, Basis-Sharing & Erinnerungen | `streaks.ts`, `reminders.ts`, `WorkoutShareCard`, `reminders/index.tsx` | Milestone 5 | DONE (in `main` @ `8183134`) |
| 7 | Phase 2.2: Live Activity & Homescreen-Widgets | `expo-widgets` CNG, `widgetSnapshots.ts`, iOS/Android Widgets, Live Activity & Ongoing Notification | Milestone 6 | DONE (in `main` @ `0b8bb96`) |
| 8 | Phase 3.1: Freundesystem, Projektionen, Live-Sharing & Anfeuern | `0004_phase3_social_projections.sql`, `socialDomain.ts`, `socialService.ts`, `app/(tabs)/social.tsx`, Live-Share-Chip & Cheer-Banner in `active.tsx` | Milestone 7 | DONE (in `main` @ `3ae8e00`) |
| 9 | Phase 3.2: 24h-Stories, Sticker & Vollbild-Viewer | `0005_phase3_stories.sql`, `storiesDomain.ts`, `StoryStickers.tsx`, `storiesService.ts`, `story-create.tsx`, `story-viewer.tsx`, Story-Leiste & 1-Tap-Summary-Export + Unit Tests | Milestone 8 | DONE (in `main`, verifiziert: 19/19 Testdateien, 164/164 Tests) |

## Interface Contracts
- **Domain ↔ Repositories (`src/domain/*` ↔ `src/features/*/repo.ts`):** Pure TypeScript DTOs/functions in `src/domain/` with zero Expo/RN runtime imports; repositories execute SQLite writes + `sync_outbox` enqueue atomically inside `db.withTransactionAsync()`.
- **Sync Outbox (`src/sync/outbox.ts`):** Immediate flush (`available_at_ms = now`) for structural edits; `2500 ms` coalescing debounce (`uq_sync_outbox_pending`) for rapid `workout_sets` edits; topological push/pull across Ranks `0..5`.
- **Exercise Provider (`src/providers/exercise/types.ts`):** `ExerciseCatalogProvider` maps ExerciseDB v1 into canonical `MuscleGroup15[]` + German translations (`exercises_fts` dual-folded).
- **Food & AI Channels (`src/providers/{nutrition,ai}/`):** `openFoodFactsClient` reads OFF v2 with mandatory `User-Agent`; `geminiFoodParserClient` requires `aiConsentGranted === true` and calls Supabase `parse-food` Edge Function.
- **Reminder Scheduling (`src/features/reminders/reminderService.ts`):** Triggered via lazy dynamic `import()` from `planRepo.ts` and `workoutRepo.ts`; cancelled via `cancelAllScheduledAppNotifications()` in `accountActions.ts`.
- **Widgets & Live Activity Bridges (`src/features/widgets/`):** Triggered via lazy dynamic `import()`; all `'widget'` functions under `src/widgets/` are strictly self-contained.
- **Social Projections, Stories & Realtime (`src/features/social/{socialService,storiesService}.ts`):** Strictly opt-in; private core tables never exposed to friends; private Storage bucket `fitpingi-stories` serves signed URLs only to owner & accepted friends while `expires_at > now()`; Realtime channel `fitpingi:cheers:<userId>` + `postgres_changes` deliver incoming cheers to `ActiveWorkoutScreen`.
- **Account Lifecycle (`src/sync/accountActions.ts`):** `logout()`, `resetTrackingData()`, and `deleteAccount()` cancel all notifications, stop remote `active_workout_sessions`, end Live Activities/Ongoing Notifications, remove stories & storage objects (server-side RPC), and clear/refresh widgets.

## Code Layout
```text
Fitpingi/
├── .gitignore                  # Includes .agents/ (teamwork metadata excluded from git)
├── .env.example                # EXPO_PUBLIC_SUPABASE_URL & EXPO_PUBLIC_SUPABASE_ANON_KEY (Publishable Key nutzt denselben Slot)
├── app.json                    # Expo CNG plugins (inkl. expo-widgets + expo-image-picker)
├── eas.json                    # EAS Build profiles (inkl. preview-simulator für iOS)
├── DESIGN.md / SCHEMA.md / PLAN.md / PROJECT.md
├── app/                        # Expo Router screens (inkl. (tabs)/social.tsx, social/story-create.tsx, social/story-viewer.tsx, reminders/index.tsx)
├── assets/                     # Normalized ExerciseDB v1 JSON, DE translations, DE food seed, sounds
├── src/
│   ├── theme/                  # tokens.ts, hueEngine.ts, typography.ts, ThemeProvider.tsx
│   ├── storage/                # MMKV v4 isolated instances & key contracts (inkl. Reminder- & Social-Keys)
│   ├── db/                     # Drizzle SQLite client, schema, FTS5 custom migrations, seeds
│   ├── sync/                   # Supabase client, outbox, LWW sync engine, account actions
│   ├── domain/                 # Pure TS logic (+ streaks.ts, reminders.ts, widgetSnapshots.ts, socialDomain.ts, storiesDomain.ts)
│   ├── providers/              # ExerciseCatalogProvider, OpenFoodFactsClient, GeminiFoodParserClient
│   ├── components/ui/          # HairlineCard, SegmentedSwitch, SplitSetRow, CouplerButton, StickyRestTimer, BottomSheetShell, Badges, WorkoutShareCard, StoryStickers
│   ├── widgets/                # Isolated 'widget' layouts (.ios.tsx SwiftUI, .android.tsx Compose Glance, .ts stubs)
│   └── features/               # auth, profile, workouts, planner, nutrition, settings, streaks, reminders, widgets, social
├── supabase/
│   ├── migrations/             # 0001..0005 (MVP Core, Reset/Delete RPCs, AI Quota, Phase 3.1 Social Projections, Phase 3.2 Stories & Storage/pg_cron)
│   └── functions/parse-food/   # Deno Edge Function (JWT + rate limit + Gemini 3.5 Flash-Lite store:false)
└── tests/unit/                 # 19 Vitest pure unit test suites (164 tests)
```
