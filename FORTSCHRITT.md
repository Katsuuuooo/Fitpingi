# Fitpingi — Projektfortschritt & Wiederaufnahme-Stand

> **Status:** **Schritt C.2 abgeschlossen & verifiziert — HARD STOP, wartet auf Nutzerbestätigung vor C.3** (`2026-12-20`)  
> **Arbeits-Branch:** `feat/phase1-c2-workout-logging` (lokal, **kein `git push`** für C.2 ausgeführt; C.1 liegt gepusht auf `origin/feat/phase1-c1-auth-profile` @ `8cb7258`)  
> **Hard Stop:** Unterkapitel C.3 (Dynamischer Plan) und C.4 (Ernährung/OFF/Gemini/Export/Reset-Delete-UI) wurden **nicht** begonnen.

---

## 1. Meilenstein-Überblick

| Schritt | Inhalt | Status |
|---|---|---|
| **Schritt A** | Design-Auswahl: Option 1 „Schweizer Monochrom-Studio“ (`v0` + `Cal.com` Segment-Switches), `hueAngle = 215°` (Kobaltblau) | **DONE** (genehmigt) |
| **Schritt B** | Fundament: `.gitignore`, `DESIGN.md`, `SCHEMA.md`, `PLAN.md`, `PROJECT.md` | **DONE** (genehmigt) |
| **Schritt C.1** | Scaffolding, MMKV v4, Theme-Engine, SQLite/Drizzle/FTS5, Supabase-RLS/RPCs, Outbox/Sync, Domain-Logik, dünne Expo-Router-UI & Unit-Tests | **DONE (committed & gepusht: `8cb7258`)** |
| **Schritt C.2** | Übungskatalog (ExerciseDB v1 + DE + FTS5), Templates, Workout-Logger, `L \| R`-Split-Blöcke, PRs, Pausentimer | **DONE (verifiziert — wartet auf Nutzerbestätigung vor C.3)** |
| **Schritt C.3** | Dynamischer Trainingsplan, Revisionen, Auto-Shift, 1-Tap-Undo, Rest-Day-Vorziehen | PLANNED |
| **Schritt C.4** | Ernährungstagebuch, DE-Seed, Open Food Facts v2, Gemini `parse-food`, Export & Reset/Delete-UI | PLANNED |

---

## 2. Gelieferte C.2-Module (auf Basis von C.1 `8cb7258`)

### Assets & Abhängigkeiten
- `expo-file-system` (SDK 58 kompatibel) installiert.
- `assets/data/exercisedb-v1-normalized.json` (1,3 MB — **1.500** normalisierte Open-Source-ExerciseDB-v1-Übungen aus `bootstrapping-lab/exercisedb-api`, alle 50 Rohmuskeln auf das 15er-Enum gemappt, 33 Cardio-Einträge mit `[]`, 221 unilateral vorgeschlagen).
- `assets/data/exercises-de.json` (206 KB — 1:1 für alle 1.500 IDs, 72 kuratierte exakte DE-Übersetzungen inkl. Gym-Aliase + deterministische Phrasenübersetzung für die übrigen Übungen).
- `assets/sounds/rest-complete.wav` (39 KB — 0,45s 16-Bit mono PCM Bell-Chime für den `expo-audio` Vordergrund-Pausen-Cue).

### Reine Domain-Logik (`src/domain/workouts/`)
- `couplingState.ts`: 4-Stufen-Koppler (`both | weight_only | reps_only | none`), Feld-Propagation, 1-Tap-Vorwert-Übernahme, Stepper-Deltas (`>= 0`), getrenntes `✓ L`/`✓ R`, 1-Block = 1-Satz-Zählung, Timer-Trigger (`side_switch_rest` vs. `full_set_rest`).
- `priorMatching.ts`: Getrenntes Matching nach `(warmup | work, side)` (extra Aufwärmsätze verschieben keine Arbeitssatz-Vorwerte), kompakte DE-Formatierung (`102,5×12`, `+15×8`, `-20×10`, `14 Wdh`) und positive Deltas (inkl. geringeres Gegengewicht bei `assisted_bodyweight`).
- `prAndVolume.ts`: Epley-1RM (`reps === 1` exakt, `1..12` inklusiv, `13`/`0` ausgeschlossen), Warmup-Ausschluss, `L | R` beste Einzelseite für PRs vs. `L + R` für Volumen, alle 4 Lastmodi (`assisted_bodyweight` ohne PR/Volumen), Pausen-Priorität `Satzwert > Übungswert > Global`.

### Provider, Medien-Cache & Katalog-Seeder
- `src/providers/exercise/types.ts`, `exerciseDbV1Provider.ts`, `exerciseMediaCache.ts` (`Directory`/`File`/`Paths.document/exercise-media/{id}.gif`, 2-stufiges Caching mit sofortigem Offline-Fallback).
- `src/db/seed/seedExercisesCore.ts` (reine, Expo-freie idempotente Seeding-Logik für `node:sqlite`/Vitest) & `src/db/seed/seedExercises.ts` (App-Wrapper in `runInTransaction()`).

### Repositories & Timer-Service (`src/features/workouts/`)
- `exercisePickerBridge.ts`, `exerciseRepo.ts` (Dual-Folded FTS5 + 15er-Muskel-Filter + Custom-Exercise-CRUD mit Outbox), `templateRepo.ts` (CRUD, Tombstone-Kaskade, sichere Tombstone-First `bilateral ↔ unilateral_split`-Konvertierung), `workoutRepo.ts` (Resume, Start aus Template oder frei, `2500 ms`-Debounce auf `workout_sets`, Live-Edit/Swap/Reorder, Vorwert-Übernahme, PRs/Volumen, `hasTemplateDivergence` + Save-Back-Option, Abschluss/Verwerfen), `restTimerService.ts` (benannte `AndroidImportance`/`AndroidNotificationVisibility`-Imports, `SchedulableTriggerInputTypes.DATE` ohne Push-Server, `expo-audio` Vordergrund-Cue + Haptik).

### Neue UI-Primitives (`src/components/ui/`) & Screens (`app/`)
- 7 neue Anti-Slop-Komponenten (+ Re-Export in `index.ts`): `BottomSheetShell.tsx`, `Badges.tsx`, `CouplerButton.tsx`, `StickyRestTimer.tsx`, `SplitSetRow.tsx` (`302pt`-3-Spalten-Raster, `flex: 1`/`minWidth: 44`, `kg | Wdh` links-nach-rechts auch in `R`, `< 322pt` Vertical-Stack-Fallback, base-gebundener Live-Draft-State), `BilateralSetRow.tsx` (inkl. `Clock`-Kontrast auf `accentSubtleBg` und Live-Draft-State), `ExerciseMediaStage.tsx`.
- Screens & Layout: `app/_layout.tsx` (`<KeyboardProvider>`, `seedExercisesIfNeeded()`, `configureRestNotifications()`, 5 neue Routen), `app/(tabs)/index.tsx` (kompakte *„Training fortsetzen“*-Karte), `app/(tabs)/workout.tsx` (Training-Hub), `app/exercises/picker.tsx`, `app/exercises/create.tsx`, `app/templates/[templateId].tsx`, `app/workout/active.tsx` (`KeyboardStickyView`-Stepper-Chips `-2,5/-1,25/+1,25/+2,5 kg` bzw. `-2/-1/+1/+2 Wdh` + `Vorwert`, `clockMs`-State, Save-Back-Dialog), `app/workout/summary/[sessionId].tsx`.

### Tests (`tests/unit/` — **10 Testdateien, 91 Unit-Tests**)
- C.1-Suiten (unverändert grün): `logicalDate.test.ts` (17), `calorieMacros.test.ts` (32), `hueEngine.test.ts` (5), `outbox.test.ts` (8), `dbSchema.test.ts` (7), `syncEngine.test.ts` (7).
- Neue C.2-Suiten: `couplingState.test.ts` (5), `priorMatching.test.ts` (3), `prAndVolume.test.ts` (5), `exerciseCatalog.test.ts` (2 — echte 1.500 Übungen + `node:sqlite`-FTS5-Suche DE/EN/Umlaute/Idempotenz).

---

## 3. Verifizierte Prüfergebnisse (Final Stand C.2)

- `npx tsc --noEmit` → **Exit 0** (0 Fehler)
- `npx expo lint` → **Exit 0** (0 Fehler, 0 Warnungen auf `src/` & `app/`)
- `npx eslint tests/unit/*.test.ts` → **Exit 0** (0 Fehler, 0 Warnungen)
- `TZ=Europe/Berlin npx vitest run` → **Exit 0** (`10 passed (10)`, `91 passed (91)`)
- `TZ=UTC npx vitest run` → **Exit 0** (`10 passed (10)`, `91 passed (91)`)
- `npx drizzle-kit check` → **Exit 0** (`Everything's fine`)
- `npx expo-doctor` → **Exit 0** (`20/20 checks passed. No issues detected!`)
- Nach Live-Input-/Kontrast-Nachbesserung (`SplitSetRow.tsx`, `BilateralSetRow.tsx`): `npx tsc --noEmit && npx expo lint && npx vitest run` → **Exit 0** (`10 passed (10)`, `91 passed (91)`, `1.54s`)
- Anti-Slop- & Scope-Grep (`app/`, `src/components/`, `src/features/workouts/`) → **`CLEAN_ANTI_SLOP`**

---

## 4. Offene Hinweise & Caveats

- **Nativer Dev-Build:** Kein iOS-/Android-Native-Build (`expo prebuild` / Xcode / Gradle) auf dieser Headless-Linux-VM ausgeführt; Runtime-Prüfung (`L | R`-Split-Touch-Targets auf `360–375pt`, `KeyboardStickyView`, Lockscreen-Pausentimer, `expo-audio`, `BottomSheetModal`, GIF-Cache) steht auf realen Geräten aus.
- **Deutsche Übersetzungen:** 72 Kernübungen sind exakt kuratiert übersetzt; die übrigen der 1.500 ExerciseDB-v1-Übungen nutzen deterministische Phrasenübersetzung + volle englische `name_en`-Suche (`instructionsDe` aktuell noch `[]` mit UI-Fallback auf `instructionsEn`).
- **Live-Supabase-Migrationen:** `supabase db push` gegen das Live-Projekt steht weiterhin aus.
- **Optionale Minor-Hardening-Hinweise (aus C.1 `reviewer_c1_r4`, nicht blockierend):** `activeUserId`-Clear vor Wipe-`await`, Unit-Test für `mmkv.ts`, Test für parallele doppelte `in_flight`-Recovery, Cross-Pass-Parent-Deferral.
- **Nächster Schritt:** **HARD STOP** — warten auf Nutzerbestätigung (Commit/Push von C.2 + Freigabe für **Schritt C.3: Dynamischer Trainingsplan**).
