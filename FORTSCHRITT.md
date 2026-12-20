# Fitpingi — Projektfortschritt & Wiederaufnahme-Stand

> **Status:** **Schritt C.3 abgeschlossen & verifiziert — HARD STOP, wartet auf Nutzerbestätigung vor C.4** (`2026-12-20`)  
> **Arbeits-Branch:** `feat/phase1-c3-dynamic-planner` (lokal, **kein `git push`** für C.3 ausgeführt; C.1 liegt gepusht auf `origin/feat/phase1-c1-auth-profile` @ `8cb7258`, C.2 auf `origin/feat/phase1-c2-workout-logging` @ `4c20b7c`)  
> **Hard Stop:** Unterkapitel C.4 (Ernährung/DE-Seed/OFF/Gemini/Export/Reset-Delete-UI) wurde **nicht** begonnen.

---

## 1. Meilenstein-Überblick

| Schritt | Inhalt | Status |
|---|---|---|
| **Schritt A** | Design-Auswahl: Option 1 „Schweizer Monochrom-Studio“ (`v0` + `Cal.com` Segment-Switches), `hueAngle = 215°` (Kobaltblau) | **DONE** (genehmigt) |
| **Schritt B** | Fundament: `.gitignore`, `DESIGN.md`, `SCHEMA.md`, `PLAN.md`, `PROJECT.md` | **DONE** (genehmigt) |
| **Schritt C.1** | Scaffolding, MMKV v4, Theme-Engine, SQLite/Drizzle/FTS5, Supabase-RLS/RPCs, Outbox/Sync, Domain-Logik, dünne Expo-Router-UI & Unit-Tests | **DONE (committed & gepusht: `8cb7258`)** |
| **Schritt C.2** | Übungskatalog (ExerciseDB v1 + DE + FTS5), Templates, Workout-Logger, `L \| R`-Split-Blöcke, PRs, Pausentimer | **DONE (committed & gepusht: `4c20b7c`)** |
| **Schritt C.3** | Dynamischer Trainingsplan, Revisionen, Scheduler, Auto-Shift, 1-Tap-Undo, Rest-Day-Vorziehen, Einmal-Tausch | **DONE (lokal verifiziert — wartet auf Nutzerbestätigung vor C.4)** |
| **Schritt C.4** | Ernährungstagebuch, DE-Seed, Open Food Facts v2, Gemini `parse-food`, Export & Reset/Delete-UI | PLANNED |

---

## 2. Gelieferte C.3-Module (auf Basis von C.2 `4c20b7c`)

### Reine Domain-Logik (`src/domain/planner/`)
- `scheduler.ts`: DST-immune UTC-Kalenderhelfer (`diffIsoDays`, `addIsoDays`, `formatWeekdayShortDe`, `isValidPlannedTimeLocal`, inkl. Jahre `1..9999`), Revisionsauflösung (`effectiveFromDate <= date`, Tie-Break max `revisionNumber`), Basis-Slot-Berechnung mit gestapelten `auto_shift`/`manual_shift`/`pull_forward`-Overrides, Präzedenzregeln zwischen `swap`, Punkt-Overrides (`missed`/`skipped`) und Shift-Gaps (neuerer expliziter Nutzerentscheid gewinnt), automatische Rest-Day-Erfüllung (`rest_fulfilled` in der Vergangenheit), Schutz von Nacht-Trainings über die `04:00`-Grenze, Isolation freier Workouts (`templateId === null && planRevisionId === null`), gebündeltes `computePendingAutoShift`, 1-Tap-`computeUndoAutoShift` (markiert nur verpasste Trainingstage als `missed`, nie Rest Days), `findNextScheduledWorkout` & `findLatestActiveAutoShiftForUndo`.

### Repository & Session-Link
- `src/features/workouts/workoutRepo.ts`: Optionale `planLink?: SessionPlanLink | null` (`planRevisionId`, `planSlotIndex`) in `startSessionFromTemplate(...)` abwärtskompatibel ergänzt (persistiert atomar in SQLite + `sync_outbox`).
- `src/features/planner/planRepo.ts`: `getActivePlanContext`, `savePlanRevision` (Plan + Rev. 1 oder neue unveränderliche Revision ab heute mit Erhalt vergangener Wochen), `syncAutoShiftIfNeeded`, `undoAutoShift`, `applySpontaneousRestDay` (`shift_plus_one` vs. `skip`), `pullForwardOnRestDay` (`swap` vs. `pull_forward` um `-delta`), `createOneOffSwapOverride` — sämtliche Schreibvorgänge atomar in `runInTransaction()` + `enqueueOutboxItem(..., structural: true)` + `triggerBackgroundSync(userId)`.

### UI & Navigation (`app/`)
- `app/_layout.tsx`: Stack-Route `plan/editor` (*„Trainingsplan“*) registriert.
- `app/(tabs)/index.tsx` (*„Heute“*): `auto_shift`-Undo-Banner mit `>= 44pt` *„Rückgängig“*-Aktion, Heute-Plankarte (Training starten mit `planLink`, Fortsetzen, Zusammenfassung, *„Spontaner Rest Day“*-`BottomSheetShell` mit `+1 Tag schieben` vs. `Heute überspringen`; am Rest Day Vorschau auf nächstes Training, *„Nächstes Training vorziehen“*-2-Tap-`BottomSheetShell` mit Tauschen vs. Zyklus vorziehen & direktem Session-Start, plus *„Freies Training starten“*), `SegmentedSwitch` (`Kalender` 7-Tage-Vorschau ↔ `Zyklus` `Tag 1..N`), unter Beibehaltung der bestehenden Outbox-Warnung, Resume-Karte und *„Profil & Ziele“*-Karte.
- `app/plan/editor.tsx`: Planname, `cycleStartDate` (`-1 Tag` / `Heute` / `+1 Tag`), optionale `plannedTimeLocal` (`HH:MM` mit Inline-Validierung), geordnete Slot-Liste (Vorlage über `BottomSheetShell`, `+ Rest Day`, `↑`/`↓`, Entfernen), Revisions-Speicherbutton (*„Dauerhaft ab heute speichern“*), sowie Sektion *„Zwei Tage einmalig tauschen“* für die nächsten 7 Tage.

### Tests (`tests/unit/` — **11 Testdateien, 102 Unit-Tests**)
- C.1/C.2-Suiten (unverändert grün): 10 Dateien, 91 Tests.
- Neue C.3-Suite: `plannerScheduler.test.ts` (**11 Tests** — `HH:MM`-Validierung, DST-immune Datumsarithmetik & Jahre `< 100`, Revisionen & Same-Day-Tie-Break, `cycleStartDate`, `04:00`-Nacht-Training-Schutz für `in_progress` & `completed`, automatische Rest-Day-Erfüllung, Isolation freier Workouts, gebündeltes `auto_shift` & 1-Tap-Undo ohne Re-Shift, spontaner Rest Day `+1` vs. `skipped`, `pull_forward` per `swap` vs. `-1`, bidirektionaler Einmal-Tausch & Recency-Präzedenz).

---

## 3. Verifizierte Prüfergebnisse (Final Stand C.3)

- `npx tsc --noEmit` → **Exit 0** (0 Fehler)
- `npx expo lint` → **Exit 0** (0 Fehler, 0 Warnungen auf `src/` & `app/`)
- `npx eslint tests/unit/*.test.ts` → **Exit 0** (0 Fehler, 0 Warnungen)
- `TZ=Europe/Berlin npx vitest run` → **Exit 0** (`11 passed (11)`, `102 passed (102)`, `1.98s`)
- `TZ=UTC npx vitest run` → **Exit 0** (`11 passed (11)`, `102 passed (102)`, `1.84s`)
- `npx drizzle-kit check` → **Exit 0** (`Everything's fine`)
- `npx expo-doctor` → **Exit 0** (`20/20 checks passed. No issues detected!`)
- Anti-Slop- & Scope-Grep (`app/`, `src/components/`, `src/features/planner/`, `src/domain/planner/`) → **`CLEAN_ANTI_SLOP`**

---

## 4. Offene Hinweise & Caveats

- **Nativer Dev-Build:** Kein iOS-/Android-Native-Build (`expo prebuild` / Xcode / Gradle) auf dieser Headless-Linux-VM ausgeführt; Runtime-Prüfung (`L | R`-Split-Touch-Targets, `KeyboardStickyView`, Lockscreen-Pausentimer, `expo-audio`, `BottomSheetModal`, Heute-Tab/Plan-Editor) steht auf realen Geräten aus.
- **Deutsche Übersetzungen:** 72 Kernübungen sind exakt kuratiert übersetzt; die übrigen der 1.500 ExerciseDB-v1-Übungen nutzen deterministische Phrasenübersetzung + volle englische `name_en`-Suche (`instructionsDe` aktuell noch `[]` mit UI-Fallback auf `instructionsEn`).
- **Live-Supabase-Migrationen:** `supabase db push` gegen das Live-Projekt steht weiterhin aus.
- **Optionale Minor-Hardening-Hinweise (aus C.1 `reviewer_c1_r4`, nicht blockierend):** `activeUserId`-Clear vor Wipe-`await`, Unit-Test für `mmkv.ts`, Test für parallele doppelte `in_flight`-Recovery, Cross-Pass-Parent-Deferral.
- **Nächster Schritt:** **HARD STOP** — warten auf Nutzerbestätigung (Commit/Push von C.3 + Freigabe für **Schritt C.4: Ernährung, DE-Seed, Open Food Facts v2, Gemini `parse-food`, Export & Reset/Delete-UI**).
