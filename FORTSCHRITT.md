# Fitpingi — Projektfortschritt & Wiederaufnahme-Stand

> **Status:** **Phase 1 (`4135819`) & Phase 2.1 (`8183134`) in `origin/main` · Phase 2.2 lokal abgeschlossen & verifiziert — Stopp vor Phase 3** (`2026-12-21`)  
> **Arbeits-Branch:** `feat/phase2-2-live-activity-widgets` (abgezweigt von `main` @ `8183134`, lokal, **kein Commit / `git push`** für Phase 2.2)  
> **Scope:** Phase 2 komplett umgesetzt (Phase 2.1 gepusht; Phase 2.2 lokal verifiziert: iOS Live Activity / Dynamic Island, Android Ongoing Notification, iOS WidgetKit & Android Glance Homescreen-Widgets via `expo-widgets`). **Keine** Phase-3-Social-Tabellen, **kein** APNs-/FCM-Push-Server (`enablePushNotifications: false`), **kein** Hydration-Widget (explizit verschoben bis Wasser-Tracking).

---

## 1. Meilenstein-Überblick

| Schritt | Inhalt | Status |
|---|---|---|
| **Schritt A & B** | Design-Auswahl (Option 1 „Schweizer Monochrom-Studio“, `hueAngle = 215°`) & Fundament (`DESIGN.md`, `SCHEMA.md`, `PLAN.md`, `PROJECT.md`) | **DONE** |
| **Phase 1 (C.1–C.4)** | Vollständiger MVP (Auth/Offline/Sync, Profil/Makros, Workouts/`L \| R`, Planer, Ernährung/OFF/KI, Export/Reset/Delete) + `eas.json` | **DONE (`origin/main` @ `4135819`)** |
| **Phase 2.1** | Intelligente Streaks, Basis-Sharing (`ViewShot` PNG + Text-Fallback), Supplement- & dynamische Preworkout-Erinnerungen | **DONE (`origin/main` @ `8183134`)** |
| **Phase 2.2** | iOS Live Activity / Dynamic Island, Android Ongoing Notification, iOS WidgetKit & Android Glance Homescreen-Widgets (`expo-widgets`) | **DONE (lokal verifiziert — wartet auf Commit/Push-Freigabe)** |
| **Phase 3** | Privater Freundeskreis (Social-Projektionen, Live-Workout-Sharing, Anfeuern, 24h-Stories) | **OFFEN (Stopp vor Phase 3)** |

---

## 2. Gelieferte Phase-2.2-Module (auf Basis von `main` `8183134`)

### Pakete & Expo CNG Konfiguration
- `expo-widgets` (`~58.0.34`) + `@expo/ui` (`~58.2.0`) installiert (`package.json`, `package-lock.json`).
- `app.json`: `"expo-widgets"` Plugin konfiguriert (`bundleIdentifier: "com.fitpingi.app.ExpoWidgetsTarget"`, `groupIdentifier: "group.com.fitpingi.app"`, `enablePushNotifications: false`, `enableAndroid: true`, Widgets `FitpingiNutritionWidget` & `FitpingiTrainingWidget` jeweils mit `ios.initialLayout` & `android.initialLayout`). Per `npx expo config --type introspect` geprüft: `com.apple.security.application-groups: ["group.com.fitpingi.app"]`, kein `aps-environment`.

### Reine Domain-Logik (`src/domain/widgets/`)
- `src/domain/widgets/widgetSnapshots.ts`:
  - `buildNutritionWidgetSnapshot` (`04:00`-Tagesgrenze, verbleibende / überschrittene Kalorien, geklemmte `0..1` Makro-Fortschritte, `hueAngle`-Akzentfarben, `fitpingi://(tabs)/nutrition`).
  - `buildTrainingWidgetSnapshot` (aktives Training bevorzugt → `fitpingi://workout/active`, geplantes Training mit Uhrzeit/Ziel-Muskelgruppen/Streak, Rest Day mit nächstem Training, Kein-Plan-Fallback).
  - `buildWorkoutLiveActivitySnapshot` (aktive Übung & erster offener Satzblock, `Satz X/Y`, expliziter `L | R`-Seitenstatus, alle 4 Lastmodi `kg`/`+kg`/`BW`/`-kg`, nativer Countdown-Zeitraum `timerStartedAtMs`/`timerEndsAtMs` für `rest` & `side_switch`).
  - `buildAndroidOngoingNotificationCopy` (kompakter DE-Titel & -Text für Android Notification Shade / Screenreader).

### Isolierte `'widget'`-Layouts (`src/widgets/`)
- **Ernährung:** `FitpingiNutritionWidget.ios.tsx` (`@expo/ui/swift-ui`, `containerBackground(..., 'widget')`, `widgetURL`, `monospacedDigit`, `systemSmall`/`systemMedium`), `FitpingiNutritionWidget.android.tsx` (`@expo/ui/jetpack-compose`, `LinearProgressIndicator`, `openURL`), `FitpingiNutritionWidget.ts` (Web-/Node-Stub).
- **Training heute:** `FitpingiTrainingWidget.ios.tsx`, `FitpingiTrainingWidget.android.tsx`, `FitpingiTrainingWidget.ts`.
- **iOS Live Activity / Dynamic Island:** `WorkoutLiveActivity.ios.tsx` (`createLiveActivity`, Lock-Screen `banner`, `compactLeading`, `compactTrailing`, `minimal`, `expandedLeading`, `expandedTrailing`, `expandedBottom`, nativer `Text` + `ProgressView` `timerInterval`/`countsDown` ohne Polling/Push) + `WorkoutLiveActivity.ts`.
- **Android Ongoing Notification:** `WorkoutOngoingNotification.android.tsx` (`createCustomNotification`, `collapsed` & `expanded` Glance-Layout, `ongoing: true`, `alertOnlyOnce: true`, `openURL('fitpingi://workout/active')`) + `WorkoutOngoingNotification.ts`.

### Bridges & Lebenszyklus-Hooks (`src/features/widgets/` & Repos)
- `src/features/widgets/widgetBridge.ts`: `syncNutritionWidget`, `syncTrainingWidget`, `syncAllWidgets`, `clearWidgetsOnSignOut`.
- `src/features/widgets/liveWorkoutBridge.ts`: `syncActiveWorkoutLiveSurface` (re-attached an laufende iOS-Instanzen via `getInstances()`), `syncActiveWorkoutLiveSurfaceForUser`, `endActiveWorkoutLiveSurface`.
- Lazy `import()`-Hooks in `nutritionRepo.ts`, `profileRepo.ts`, `planRepo.ts`, `workoutRepo.ts` (inkl. 300 ms Debounce bei schnellen `kg`/`Wdh`-Eingaben), `ThemeProvider.tsx` (`hueAngle`-Wechsel), `accountActions.ts` (Cleanup bei Logout/Reset/Delete) und `app/(tabs)/index.tsx` (Focus-Sync für `04:00`-Tageswechsel).

### Unit-Tests (`tests/unit/` — **17 Testdateien, 148 Unit-Tests**)
- Neu: `tests/unit/widgetSnapshots.test.ts` (10 Tests für Ernährung, Training, Muskel-Deduplizierung, `L | R`-Live-Activity, alle 4 Lastmodi, Timer-Ablauf & Android-Ongoing-Text).

---

## 3. Verifizierte Prüfergebnisse (Phase 2.2)

- `npx tsc --noEmit` → **Exit `0`** (0 Fehler)
- `npx expo lint` → **Exit `0`** (0 Fehler, 0 Warnungen)
- `npx eslint tests/unit/*.test.ts` → **Exit `0`** (0 Fehler, 0 Warnungen)
- `TZ=Europe/Berlin npx vitest run` → **Exit `0`** (`17 passed (17)`, `148 passed (148)`, `3.20s`)
- `TZ=UTC npx vitest run` → **Exit `0`** (`17 passed (17)`, `148 passed (148)`, `2.56s`)
- `npx drizzle-kit check` → **Exit `0`** (`Everything's fine`)
- `npx expo-doctor` → **Exit `0`** (`20/20 checks passed. No issues detected!`)
- `npx expo config --type introspect` → App Group `group.com.fitpingi.app` aktiv, kein `aps-environment`
- Anti-Slop-Grep (`app/`, `src/components/`) → **`CLEAN_UI_ANTI_SLOP`**
- iOS-Metro-Bundle-Dry-Run (`npx expo export --platform ios`) → **Exit `0`** (`4624 modules`, Hermes `10MB`)
- Android-Metro-Bundle-Dry-Run (`npx expo export --platform android`) → **Exit `0`** (`4719 modules`, Hermes `10MB`)

---

## 4. Offene Schritte

- **Entscheidung / nächstes Gate:** Commit & Push von `feat/phase2-2-live-activity-widgets` (optional Merge in `main`), anschließend Entscheidung zwischen lokalem Geräte-/Simulator-Test (`npx expo prebuild --clean` + `npm run ios` / `npm run android`) oder Startplanung für **Phase 3**.
- **Wichtig beim nächsten nativen Build:** Da `expo-widgets` ein neues natives Extension-Target (iOS Widget Extension + App Group / Android Glance Provider) ergänzt, ist auf dem MacBook einmalig ein frischer Native-Prebuild (`npx expo prebuild --clean` bzw. `npm run ios`) nötig.
