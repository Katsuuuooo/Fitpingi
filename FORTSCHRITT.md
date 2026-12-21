# Fitpingi — Projektfortschritt & Wiederaufnahme-Stand

> **Status:** **Phase-1-MVP in `origin/main` (`4135819`) · Phase 2.1 lokal abgeschlossen & verifiziert — Stopp vor Phase 2.2** (`2026-12-21`)  
> **Arbeits-Branch:** `feat/phase2-1-streaks-sharing-reminders` (abgezweigt von `main` @ `4135819`, lokal, **kein Commit / `git push`** für Phase 2.1)  
> **Scope:** Phase 2.1 umgesetzt (Intelligente Streaks, Basis-Sharing, Supplement- & dynamische Preworkout-Erinnerungen). **Kein** Phase-2.2-Native-Bridge-Code, keine Phase-3-Social-Tabellen, keine Remote-Push-Kampagnen, keine Fake-Wasser-UI (Hydration explizit verschoben).

---

## 1. Meilenstein-Überblick

| Schritt | Inhalt | Status |
|---|---|---|
| **Schritt A** | Design-Auswahl: Option 1 „Schweizer Monochrom-Studio“ (`v0` + `Cal.com`), `hueAngle = 215°` (Kobaltblau) | **DONE** (genehmigt) |
| **Schritt B** | Fundament: `.gitignore`, `DESIGN.md`, `SCHEMA.md`, `PLAN.md`, `PROJECT.md` | **DONE** (genehmigt) |
| **Schritt C.1–C.4** | Vollständiger Phase-1-MVP (Auth, Profil/Makros, Workouts/`L \| R`, Planer, Ernährung/OFF/KI, Export/Reset/Delete) + `eas.json` | **DONE (`origin/main` @ `4135819`)** |
| **Phase 2.1** | Intelligente Streaks, Basis-Sharing (`ViewShot` PNG + Text-Fallback), Supplement- & dynamische Preworkout-Erinnerungen | **DONE (lokal verifiziert — wartet auf Commit/Push-Freigabe)** |
| **Phase 2.2** | iOS Live Activity / Dynamic Island, Android Ongoing Notification, Homescreen-Widgets (WidgetKit / Glance) + native Storage Bridge | **OFFEN (Hard Stop nach Phase 2.1)** |

---

## 2. Gelieferte Phase-2.1-Module (auf Basis von `main` `4135819`)

### Pakete, MMKV & Account-Cleanup
- `react-native-view-shot` installiert (`package.json`, `package-lock.json`).
- `src/storage/keys.ts` & `src/storage/mmkv.ts`: 4 lokale `userState`-Keys (`supplementRemindersJson`, `supplementTakenByDateJson`, `preworkoutReminderConfigJson`, `preworkoutNotificationIdsJson`) inkl. typisierter Getter/Setter und Aufnahme in `TRACKING_USER_STATE_KEYS`.
- `src/sync/accountActions.ts`: `cancelAllScheduledAppNotifications()` bricht Timer-, Supplement- und Preworkout-Benachrichtigungen bei `logout()`, `resetTrackingData()` und `deleteAccount()` ab.

### Reine Domain-Logik (`src/domain/`)
- `src/domain/streaks/streaks.ts`: `computeTrainingStreak` (reguläre geplante Rest Days geschützt; 0-Workout-Plan = `0`; `auto_shift`, `missed`, `skipped`, `manual_shift` brechen strikt; offenes Heute erhält Gestern; Plan-Revisionen bleiben konsistent; Fallback ohne Plan), `computeNutritionStreak`, `formatWorkoutShareText`.
- `src/domain/reminders/reminders.ts`: `parseLocalTimeHHMM`, `normalizeLeadMinutes`, `computePreworkoutReminderSchedule` (nur `workout_planned`, überspringt Rest Days / `auto_shift` / `manual_rest` / `skipped` / `in_progress` / `completed` / vergangene Trigger, beachtet `swap` & `pull_forward` sowie `04:00`-Tagesgrenze), `isSupplementTakenForDate`, `toggleSupplementTakenForDate`, `pruneOldTakenDates`.

### Services, Repos & Scheduling-Hooks
- `src/features/streaks/streakRepo.ts`: `getStreakSnapshot(userId, logicalToday)` auf Basis von SQLite (`workout_sessions`, `nutrition_entries`) und aktivem `planRepo`-Kontext.
- `src/features/workouts/restTimerService.ts`: Vordergrund-Banner/Sound für `supplement_reminder` und `preworkout_reminder` aktiviert; `rest_timer` im Vordergrund weiter unterdrückt und per `data.kind` markiert.
- `src/features/reminders/reminderService.ts`: Android-Channel `fitpingi-reminders`, Notification-Action-Category `supplement_reminder` (ohne `:`/`-`) mit Action `mark_taken` (*„Genommen“*, `opensAppToForeground: true`), Supplement-CRUD (`DAILY`), Preworkout-Config & `syncPreworkoutReminders` (`DATE` + `preworkoutSyncSeq`-Race-Guard).
- `src/features/planner/planRepo.ts` (`savePlanRevision`, `syncAutoShiftIfNeeded`, `undoAutoShift`, `applySpontaneousRestDay`, `pullForwardOnRestDay`, `createOneOffSwapOverride`) & `src/features/workouts/workoutRepo.ts` (`startSessionFromTemplate`, `completeSession`, `discardSession`): Lazy `import('@/features/reminders/reminderService')` zur zyklusfreien Preworkout-Resynchronisation.

### UI & Navigation (`app/`, `src/components/ui/`)
- `src/components/ui/WorkoutShareCard.tsx` (+ Re-Export in `src/components/ui/index.ts`): Monochrom+Akzent-Card (`FITPINGI`, Datum, Dauer, Titel, 4-Metrik-Grid inkl. **Trainings-Streak** mit `Flame`, bis zu 5 Übungen + PR-Badges).
- `app/workout/summary/[sessionId].tsx`: Lädt `getStreakSnapshot`, rendert `<ViewShot options={{ format: 'png', quality: 1, result: 'tmpfile' }}><WorkoutShareCard /></ViewShot>` und teilt via `expo-sharing` mit `Share.share`-Text-Fallback.
- `app/_layout.tsx`: Route `reminders/index` registriert, `configureReminderNotifications()` beim Start, Foreground- & Cold-Start-Listener für `"Genommen"`-Action nach `infraReady`.
- `app/reminders/index.tsx`: Preworkout-Schalter (`Aus`/`Ein`), Vorlaufzeit-Chips (`15`/`30`/`45`/`60 Min.`), Live-Vorschau (oder Link zu `/plan/editor`), Supplement-CRUD (`BottomSheetShell` + `BottomSheetTextInput`, Validierung, *„Genommen“*-Toggle, Pause/Aktiv, Löschen) sowie `StatusBanner` für explizit verschobene Trink-Erinnerungen.
- `app/(tabs)/index.tsx`: **Streaks-Karte** (Training `Flame` + Ernährung `Utensils`, `monoHero`, Bestwert, Status-Badges inkl. *„Rest Day geschützt“*) und kompakte **Supplements heute**-Karte bei aktiven Supplements.
- `app/(tabs)/settings.tsx`: Navigationszeile *„Erinnerungen“* (`Bell`) → `/reminders`.

### Unit-Tests (`tests/unit/` — **16 Testdateien, 138 Unit-Tests**)
- Neu: `tests/unit/streaks.test.ts` (12 Tests), `tests/unit/reminders.test.ts` (8 Tests).
- Aktualisiert: `tests/unit/syncEngine.test.ts` (`getSupplementRemindersJson` & `getPreworkoutNotificationIdsJson` im `@/storage/mmkv`-Mock ergänzt).

---

## 3. Verifizierte Prüfergebnisse (Phase 2.1)

- `npx tsc --noEmit` → **Exit `0`** (0 Fehler)
- `npx expo lint` → **Exit `0`** (0 Fehler, 0 Warnungen)
- `npx eslint tests/unit/*.test.ts` → **Exit `0`** (0 Fehler, 0 Warnungen)
- `TZ=Europe/Berlin npx vitest run` → **Exit `0`** (`16 passed (16)`, `138 passed (138)`, `2.51s`)
- `TZ=UTC npx vitest run` → **Exit `0`** (`16 passed (16)`, `138 passed (138)`, `2.30s`)
- `npx drizzle-kit check` → **Exit `0`** (`Everything's fine`)
- `npx expo-doctor` → **Exit `0`** (`20/20 checks passed. No issues detected!`)
- Anti-Slop-Grep (`app/`, `src/components/`) → **`CLEAN_UI_ANTI_SLOP`**
- Scope-Grep (`app/`, `src/`) → keine Secrets/Phase-3-Implementierung (nur Kommentar in `src/db/schema.ts:731`)
- iOS-Metro-Bundle-Dry-Run (`npx expo export --platform ios`) → **Exit `0`** (`4617 modules`, `60` Assets, Hermes `10MB`, `/tmp/fitpingi-ios-export` bereinigt)

---

## 4. Offene Schritte (Phase 2.2 & Geräte-/Deployment-Tests)

- **Entscheidung / nächstes Gate:** Commit & Push von `feat/phase2-1-streaks-sharing-reminders` sowie Freigabe für **Phase 2.2** (iOS Live Activity / Dynamic Island, Android Ongoing Notification, Homescreen-Widgets WidgetKit/Glance + App Groups / SharedPreferences Bridge).
- **Geräte- & Deployment-Tests:** Nativen iOS-/Android-Dev-Build prüfen (insb. `ViewShot`-PNG-Export, Notification-Action *„Genommen“* bei geschlossener App, `DAILY`/`DATE`-Trigger, `CameraView`, `L | R`-Split, Lockscreen-Timer) sowie Supabase `0001`–`0003` + `parse-food` Edge Function + `GEMINI_API_KEY` (Paid Tier) deployen.
