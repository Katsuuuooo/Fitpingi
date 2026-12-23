# TASKS — Issue #2 "Changes"

Quelle: https://github.com/Katsuuuooo/Fitpingi/issues/2
Legende: `[ ]` offen · `[~]` in Arbeit/unvollständig · `[x]` fertig UND verifiziert (typecheck/lint/test oder manuell geprüft, Nachweis in PROGRESS.md)

Regeln: eine Teilaufgabe zugleich · TASKS.md sofort nach jeder Teilaufgabe aktualisieren · PROGRESS.md nach jedem Arbeitsschritt · nie "fertig" ohne Verifikation.

## A. Heute / Plan-Kalender
- [~] **A1 Drag & Drop im Heute-Kalender** — Code + tsc/eslint grün, Geräte-Check offen
  - [x] A1.1 Ist-Stand analysieren (7-Tage-Kalender in `app/(tabs)/index.tsx`)
  - [x] A1.2 Domain-Logik: `resolveDropIndex` aus `reorderList.ts` wiederverwendet
  - [x] A1.3 UI: `CalendarDragHandle` (`GripVertical` + `Gesture.Pan`) + Ziel-Highlight + Scroll-Sperre
  - [~] A1.4 Persistenz (`createOneOffSwapOverride`) angebunden + Verifikation (Geräte-Check offen)

## B. Nächstes Training vorziehen
- [~] **B1 Tausch mit konkretem Trainingstag** — Code + Unit-Tests + tsc/eslint grün, Geräte-Check offen
  - [x] B1.1 Domain: Tausch-Berechnung + Vorschau des geänderten Verlaufs (`schedulePreview.ts`, Vitest)
  - [x] B1.2 UI: Tag auswählen (nächste 6 Trainingstage in 14 Tagen), 7-Tage-Vorschau, Bestätigen/Abbrechen
  - [~] B1.3 Anwenden (`createOneOffSwapOverride`) + Verifikation (Geräte-Check offen)
- [~] **B2 Zyklus um ±1 Tag verschieben** — Code + Unit-Tests + tsc/eslint grün, Geräte-Check offen
  - [x] B2.1 Domain: Zyklus-Shift + Vorschau (`schedulePreview.ts`, Vitest)
  - [x] B2.2 UI: `−1 Tag vor` / `+1 Tag zurück` (+ Gesamtdelta), 7-Tage-Vorschau, Bestätigen/Abbrechen
  - [~] B2.3 Anwenden (`shiftCycleByDays`) + Verifikation (Geräte-Check offen)

## C. Vorlage bearbeiten
- [~] **C1 "Übung hinzufügen" unten klein gepinnt** — Code + tsc/eslint grün, Geräte-Check offen
  - [x] C1.1 Screen finden, Button als fixierte Leiste (safe area, kein Überdecken von Inhalt)
  - [ ] C1.2 Verifikation im Simulator/Gerät

## D. Aktives Training
- [~] **D1 Widget-/Header-Bereich kompakter & runder** — Code + tsc/eslint grün, Geräte-Check offen
  - [x] D1.1 Reservierten Platz/Whitespace ermitteln und reduzieren (doppeltes `insets.top` im RootNavigator behoben)
  - [x] D1.2 Ecken abrunden (`radii.xl` Karte, `radii.md` Buttons, kompaktere Paddings)
  - [ ] D1.3 Verifikation im Simulator/Gerät
- [~] **D2 Satzpause: "Weiter" springt zu nächster Übung/Satz (chronologisch)** — Code + Unit-Tests grün, Geräte-Check offen
  - [x] D2.1 Domain: nächster Satz bestimmen (Vitest)
  - [~] D2.2 UI/Navigation anbinden + Verifikation (tsc/eslint/vitest grün; manuelles Scroll-/Fokus-Testen im Simulator offen)
- [~] **D3 Nur eine Übung ausgeklappt (Akkordeon)** — Code + Unit-Tests grün, Geräte-Check offen
  - [x] D3.1 Zustand: Start = erste Übung offen, Rest zu
  - [x] D3.2 Letzter Satz erledigt → Übung zu, nächste auf (Vitest für Logik)
  - [ ] D3.3 Verifikation im Simulator/Gerät (max. eine offen, manuelles Aufklappen)
- [~] **D4 Übungen per Drag & Drop umsortieren (Griff rechts neben ⋯)** — Code + Unit-Tests + tsc/eslint grün, Geräte-Check offen
  - [x] D4.1 Domain: Reihenfolge ändern (`reorderList.ts`, Vitest 3/3)
  - [x] D4.2 UI: `ExerciseDragHandle` (`GripVertical` + `Gesture.Pan`) rechts neben `⋯`
  - [~] D4.3 Persistenz (`reorderSessionExercises`) angebunden + Verifikation (Geräte-Check offen)

## E. Live-Widgets
- [~] **E1 Live-Widgets in Mitteilungszentrale (Live Activity) und Homescreen sichtbar**
  - [x] E1.1 Ursache untersucht: JS/TS & `app.json` (`expo-widgets`) sind verdrahtet, aber `ios/` (vom 21.12. 01:43, gitignored) enthält **kein** `ExpoWidgetsTarget`, **kein** `NSSupportsLiveActivities` und **keine** `com.apple.security.application-groups`-Entitlements → Prebuild nötig!
  - [x] E1.2 Fix umgesetzt: `CI=1 npx expo prebuild --platform ios --clean --no-install` → `ios/ExpoWidgetsTarget`, `Fitpingi.entitlements`, `NSSupportsLiveActivities` und `ExpoWidgetsAppGroupIdentifier` sind erzeugt und verifiziert
  - [ ] E1.3 `pod install` + Native-Build & Verifikation auf Simulator/Gerät (Live Activity + Homescreen-Widgets)

## F. Ernährung
- [~] **F1 Swipe rechts = schnell löschen** — Code + tsc/eslint grün, Geräte-Check offen
  - [x] F1.1 Swipe-Aktion am Eintrag (`SwipeableNutritionRow`, `renderLeftActions` + `direction === 'right'`)
  - [ ] F1.2 Verifikation im Simulator/Gerät
- [~] **F2 Undo/Redo-Knopf neben "Tagesverlauf"** — Code + Unit-Tests + tsc/eslint grün, Geräte-Check offen
  - [x] F2.1 Domain: Undo/Redo-Stack für Aktionen (Löschen, Duplizieren) (Vitest)
  - [x] F2.2 UI: Knopf neben „Tagesverlauf“, Redo nach Undo + `restoreNutritionEntry` (sync-fähig über Soft-Delete)
  - [ ] F2.3 Verifikation im Simulator/Gerät

## G. Abschluss
- [x] G1 `npm run typecheck`, `npm run lint`, `npm test` grün (30/30 Testdateien, 204/204 Tests)
- [~] G2 Issue #2 Checkliste abgleichen — alle 9 Punkte sind code-/prebuild-seitig umgesetzt, aber Geräte-/Simulator-Checks stehen noch aus (daher in GitHub Issue #2 bewusst noch nicht abgehakt)
