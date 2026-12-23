# PROGRESS — Issue #2 "Changes"

Wiederaufnahme: Zuerst diese Datei, dann `TASKS.md` lesen; mit der ersten offenen/`[~]` Teilaufgabe weitermachen. Vor jedem Start: reicht das Kontingent, um die Teilaufgabe abzuschließen UND hier zu dokumentieren? Sonst nicht beginnen, sondern Stand sichern.

## Aktueller Stand
- Letzter abgeschlossener Schritt: **E1.2** (`expo prebuild --platform ios --clean --no-install`) + **G1** (`typecheck`, `lint`, `test` 204/204 grün)
- Aktive Teilaufgabe: keine (alle Code- & Prebuild-Arbeiten erledigt)
- Nächste Teilaufgabe: `cd ios && pod install` + iOS-Dev-Build starten und alle `[~]`-Punkte (D3, D2, D1, C1, F1, F2, D4, B1, B2, A1, E1) auf Simulator/Gerät prüfen, dann in Issue #2 abhaken
- Branch: `main` (Working Tree bei Start sauber, Commit `2f73e14`)

## Empfohlene Reihenfolge
D3 → D2 → D1 → C1 → F1 → F2 → D4 → B1 → B2 → A1 → E1 → G (klein/risikoarm zuerst, Planer-Logik gebündelt, Native-Thema E1 zuletzt).

## Log
| Zeit | Schritt | Ergebnis | Geänderte Dateien | Verifiziert? | Offene Fehler / Folgeaktionen |
|---|---|---|---|---|---|
| 2026-12-23 14:49 | 0 Planung | Issue #2 gelesen, TASKS.md + PROGRESS.md erstellt | TASKS.md, PROGRESS.md | n/a (nur Doku) | Keine Implementierung begonnen |
| 2026-12-23 14:58 | D3 Akkordeon | Reine Logik `exerciseAccordion.ts`; `active.tsx` nutzt abgeleitete offene Übung (erste mit offenem Satz) + Override für manuelles Aufklappen, der beim Wechsel der aktuellen Übung verfällt | src/domain/workouts/exerciseAccordion.ts, tests/unit/exerciseAccordion.test.ts, app/workout/active.tsx | tsc, eslint, 4 Vitest grün; UI nicht auf Gerät geprüft | D3.3 manuell prüfen; Edge: alle Sätze erledigt → alles eingeklappt |
| 2026-12-23 14:54 | D2 Weiter in Satzpause | Reine Logik `nextSet.ts`; `handleSkipTimer` springt zur nächsten offenen Übung (Akkordeon-Override + `scrollTo` via `onLayout`-Position, `React.ComponentRef<typeof ScrollView>`). | src/domain/workouts/nextSet.ts, tests/unit/nextSet.test.ts, app/workout/active.tsx | tsc, eslint, 195/195 Vitest grün; Scroll-Verhalten nicht auf Gerät geprüft | D2.2 manuell prüfen; scrollt zur Übungskarte, noch kein Input-Autofokus auf einzelnen Satz |
| 2026-12-23 14:56 | D1 Workout-Widget kompakter & runder | Ursache Whitespace: `GlobalActiveWorkoutBar` zog `insets.top` oberhalb `<Stack>`, und `<Tabs>`/`<Stack>`-Header zogen `insets.top` nochmal. Gelöst über `SafeAreaInsetsContext.Provider` (`top: 0`, solange Bar sichtbar) in `app/_layout.tsx` + kompaktere Karte (`radii.xl`, `radii.md`, geringere Padding/Höhen). | src/components/ui/GlobalActiveWorkoutBar.tsx, app/_layout.tsx | tsc, eslint grün; visuell nicht auf Gerät geprüft | D1.3 manuell im Simulator prüfen (insb. mit Notch/Dynamic Island & laufendem Timer) |
| 2026-12-23 14:57 | C1 Vorlage: Button unten gepinnt | `+ Übung hinzufügen` aus dem ScrollView-Ende entfernt und als kleine Pill-Leiste (`minHeight: 38`, `radii.full`) mit `insets.bottom` unten angepinnt; ScrollView hat passendes `paddingBottom`. | app/templates/[templateId].tsx | tsc, eslint grün; visuell nicht auf Gerät geprüft | C1.2 manuell prüfen |
| 2026-12-23 14:58 | F1 Ernährung: Swipe rechts löschen | `SwipeToDuplicateRow` zu `SwipeableNutritionRow` erweitert: `renderLeftActions` (Löschen) bei Swipe rechts (`direction === 'right'`), Swipe links bleibt Duplizieren. Für Haupt- und Unter-Zeilen (Stacks) verdrahtet. | app/(tabs)/nutrition.tsx | tsc, eslint grün; Geste nicht auf Gerät geprüft | F1.2 manuell prüfen; Anbindung an Undo/Redo folgt in F2 |
| 2026-12-23 14:59 | F2 Ernährung: Undo/Redo | Reiner Stack `undoRedoStack.ts` (max 20, Vitest 4/4). `restoreNutritionEntry` in `nutritionRepo.ts` nutzt Soft-Delete (`deletedAt: null`) + Outbox-Sync. Buttons (`Undo2`/`Redo2`) neben „Tagesverlauf“ verdrahtet für Duplizieren, Swipe-Löschen und Edit-Sheet-Löschen. | src/domain/nutrition/undoRedoStack.ts, tests/unit/undoRedoStack.test.ts, src/features/nutrition/nutritionRepo.ts, app/(tabs)/nutrition.tsx | tsc, eslint, 4/4 Vitest grün; UI nicht auf Gerät geprüft | F2.3 manuell prüfen; History ist In-Memory (reset bei App-Neustart) |
| 2026-12-23 15:01 | D4 Drag & Drop Übungen | Reine Logik `reorderList.ts` (`moveItemByIndex`, `resolveDropIndex`, Vitest 3/3 — Grenzbug `<= cursor + h` durch Test gefangen). `ExerciseDragHandle` (`GripVertical` + `Gesture.Pan`) rechts neben `⋯`; optimistische Sortierung + bestehendes `reorderSessionExercises`. | src/domain/workouts/reorderList.ts, tests/unit/reorderList.test.ts, app/workout/active.tsx | tsc, eslint, 3/3 Vitest grün; Geste nicht auf Gerät geprüft | D4 manuell prüfen (Scroll-Sperre während Ziehen, Drop auf Zielposition) |
| 2026-12-23 15:02 | B1 + B2 Vorziehen mit Vorschau | Reine Vorschau-Logik `schedulePreview.ts` (`previewSwapSchedule`, `previewShiftCycleSchedule`, Vitest 2/2). `shiftCycleByDays` in `planRepo.ts` ergänzt. `pullSheetRef` in `app/(tabs)/index.tsx` bietet konkreten Trainingstag-Tausch (`createOneOffSwapOverride`), `−1 Tag vor` / `+1 Tag zurück` und Gesamtdelta — jeweils mit 7-Tage-Vorschau (`Vorher → Nachher`) vor Bestätigung. | src/domain/planner/schedulePreview.ts, tests/unit/schedulePreview.test.ts, src/features/planner/planRepo.ts, app/(tabs)/index.tsx | tsc, eslint, 2/2 Vitest grün; UI nicht auf Gerät geprüft | B1/B2 manuell prüfen; Hinweis: nach Bestätigung wird der Plan aktualisiert (Training startet man dann über Heute-Karte, nicht automatisch) |
| 2026-12-23 15:04 | A1 Heute-Kalender Drag & Drop | `CalendarDragHandle` (`GripVertical` + `Gesture.Pan`) in den 7 Kalenderzeilen von `app/(tabs)/index.tsx`; Zielzeile wird beim Ziehen hervorgehoben. Beim Loslassen wird `resolveDropIndex` + bestehendes `createOneOffSwapOverride` genutzt, Plan neu geladen und Bestätigungstext angezeigt. | app/(tabs)/index.tsx | tsc, eslint grün; Geste nicht auf Gerät geprüft | A1 manuell prüfen |
| 2026-12-23 15:05 | E1.1 Live-Widgets Ursache | JS/TS (`src/widgets/*`, `liveWorkoutBridge.ts`, `widgetBridge.ts`) und `app.json` (`expo-widgets`-Plugin mit `enableAndroid: true`, App Group, 2 Widgets) sind vollständig verdrahtet. Das `expo-widgets`-Plugin injiziert `NSSupportsLiveActivities`, `com.apple.security.application-groups` und `ExpoWidgetsTarget` erst beim Prebuild. Der lokale `ios/`-Ordner (gitignored, 21.12. 01:43) hat keines davon. | TASKS.md, PROGRESS.md (noch kein Code/Native geändert) | Statische Prüfung | E1.2: `npx expo prebuild --platform ios` + Neu-Build (Simulator/Gerät); Android braucht entsprechend Dev-Build |
| 2026-12-23 15:07 | E1.2 + G1 Prebuild & Gesamtcheck | `CI=1 npx expo prebuild --platform ios --clean --no-install` ausgeführt. `ios/ExpoWidgetsTarget/`, `Fitpingi.entitlements`, `ExpoWidgetsTarget.entitlements`, `NSSupportsLiveActivities` & `ExpoWidgetsAppGroupIdentifier` verifiziert. Gesamtcheck `npm run typecheck`, `npm run lint`, `npm test` (30 Dateien, 204 Tests) grün. | ios/ (gitignored, neu generiert), TASKS.md, PROGRESS.md | typecheck, lint, 204/204 Vitest grün; `pod install` & Geräte-Test offen | `cd ios && pod install` bzw. `npx expo run:ios` / `eas build` ausführen und alle `[~]`-Punkte prüfen |

## Unvollständige Implementierungen
_keine_

- D3: manueller Aufklapp-Check im Simulator steht aus (Verhalten bei Satz-Un-Done, Start-Modus).
- D2: Scroll-/Fokus-Check bei „Weiter“ in der Satzpause steht auf Gerät aus; aktuell wird die nächste Übung geöffnet und dorthin gescrollt (kein expliziter Input-Fokus auf den einzelnen Satz).
- D1: Visueller Check der kompakten, abgerundeten `GlobalActiveWorkoutBar` und des entfernten doppelten `insets.top` steht auf Gerät/Simulator aus.
- C1: Visueller Check der fixierten „Übung hinzufügen“-Leiste in `app/templates/[templateId].tsx` steht aus.
- F1: Swipe-rechts-Löschgeste in `app/(tabs)/nutrition.tsx` nicht auf Gerät getestet (insb. zusammen mit Stacks und Tab-Swipe/Back-Geste).
- F2: Undo/Redo-Buttons und Sync nach `restoreNutritionEntry` nicht auf Gerät getestet; History gilt nur für Löschen/Duplizieren in der aktuellen Session (nicht nach App-Neustart).
- D4: Drag-&-Drop-Geste (`ExerciseDragHandle`) im aktiven Training nicht auf Gerät getestet.
- B1/B2: Tausch-/Shift-Sheet und 7-Tage-Vorschau in `app/(tabs)/index.tsx` nicht auf Gerät getestet; nach Bestätigung wird der Plan aktualisiert, das Training startet nicht mehr automatisch.
- A1: Drag-&-Drop-Tausch im Heute-Kalender nicht auf Gerät getestet.
- E1: `ios/` wurde mit `--no-install` neu generiert (`ExpoWidgetsTarget`, Entitlements & `NSSupportsLiveActivities` sind jetzt vorhanden). Vor dem nächsten iOS-Build muss `cd ios && pod install` (oder `npx expo run:ios` / `eas build`) laufen; echtes Gerät/Simulator-Test steht für Live Activity und Homescreen-Widgets noch aus.

## Hinweise
- Altes Dokument `FORTSCHRITT.md` betrifft frühere Phasen; unverändert.
- Verifikation: `npm run typecheck`, `npm run lint`, `npm test`; UI/Native-Punkte (E1, Gesten) brauchen Gerät → sonst nur als "umgesetzt, nicht auf Gerät geprüft" markieren.
