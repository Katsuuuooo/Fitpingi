# Fitpingi — Projektfortschritt & Wiederaufnahme-Stand

> **Status:** **Phase 1 (`4135819`), Phase 2.1 (`8183134`) & Phase 2.2 (`0b8bb96`) in `origin/main` · Phase 3.1 lokal abgeschlossen & verifiziert — Stopp vor Phase 3.2** (`2026-12-21`)  
> **Arbeits-Branch:** `feat/phase3-1-social-friends-live` (abgezweigt von `main` @ `0b8bb96`, lokal, **kein Commit / `git push`** für Phase 3.1)  
> **Scope:** Phase 3.1 umgesetzt (Privater Freundeskreis: Freundesystem, strikte Projektionstabellen, Live-Workout-Opt-In & Realtime-Anfeuern). **Noch kein** Phase-3.2-Stories-Code (Hard Stop vor 3.2).

---

## 1. Meilenstein-Überblick

| Schritt | Inhalt | Status |
|---|---|---|
| **Phase 1 (C.1–C.4)** | Persönliches MVP (Auth/Offline/Sync, Profil/Makros, Workouts/`L \| R`, Planer, Ernährung/OFF/KI, Export/Reset/Delete) + `eas.json` | **DONE (`origin/main` @ `4135819`)** |
| **Phase 2.1** | Intelligente Streaks, Basis-Sharing (`ViewShot` PNG), Supplement- & dynamische Preworkout-Erinnerungen | **DONE (`origin/main` @ `8183134`)** |
| **Phase 2.2** | iOS Live Activity / Dynamic Island, Android Ongoing Notification, WidgetKit / Glance Homescreen-Widgets (`expo-widgets`) | **DONE (`origin/main` @ `0b8bb96`)** |
| **Phase 3.1** | Privater Freundeskreis: Freundesystem (`@handle`/Invite-Link), Opt-in-Projektionen, Live-Workout-Sharing & Realtime-Anfeuern | **DONE (lokal verifiziert — wartet auf Commit/Push-Freigabe)** |
| **Phase 3.2** | 24h-Stories (Foto/Text, privater Storage Bucket, `pg_cron`), Workout-/15er-Muskel-SVG-/Makro-Sticker, Story-Leiste & Vollbild-Viewer | **OFFEN (Stopp vor Phase 3.2)** |

---

## 2. Gelieferte Phase-3.1-Module (auf Basis von `main` `0b8bb96`)

### Supabase Schema & Strikte RLS-Isolation
- `supabase/migrations/0004_phase3_social_projections.sql`:
  - Private Kerntabellen (`profiles`, `workout_sessions`, `workout_sets`, `nutrition_entries`, `food_items`) bleiben unverändert streng privat (`(select auth.uid()) = user_id`).
  - 6 neue Phase-3.1-Tabellen mit aktivierter RLS: `social_profiles` (alle 3 Freigabe-Flags default `false`), `friendships` (symmetrischer Unique-Index `uq_friendships_pair`), `shared_daily_summaries`, `shared_activity_events`, `active_workout_sessions`, `workout_cheers`.
  - Hilfsfunktionen `are_accepted_friends(p_a, p_b)` und `find_social_profile_by_handle_or_invite(p_query)` (`SECURITY DEFINER`, exakte Suche ohne offene Nutzer-Enumeration).
  - Idempotente Aufnahme von `active_workout_sessions` und `workout_cheers` in `supabase_realtime`.
  - Erweiterung von `reset_user_tracking_data()` und `delete_user_account()` um sauberes Löschen aller Phase-3.1-Tabellen.

### Domain, MMKV & Social-Service
- `src/domain/social/socialDomain.ts`: Reine TS-Logik (`normalizeSocialHandle`, `buildInviteLink`, `parseFriendLookupQuery`, `generateInviteCode`, `partitionFriendships`, `isCheerRateLimited`, `CHEER_PRESETS`, `buildSharedDailySummaryPayload`, `buildActiveLiveWorkoutPayload`, `buildActivityEventPayload`, `formatLiveElapsedMinutesDe`).
- `src/storage/keys.ts` & `src/storage/mmkv.ts`: `socialPrivacyJson` & `activeLiveShareSessionId` inkl. typisierter Getter/Setter.
- `src/features/social/socialService.ts`: Social-Profil-CRUD mit sofortigem Widerruf, Freundes-Suche/-Verwaltung, Live-Workouts, Tages-Makro-Projektionen, Aktivitäts-Events, `sendWorkoutCheer` (DB + Realtime-Broadcast) und `subscribeToIncomingCheers` (Broadcast + `postgres_changes` mit Deduplizierung).

### UI & Hooks
- `app/(tabs)/_layout.tsx` & `app/(tabs)/social.tsx`: Neuer **Freunde**-Tab (`Users`) mit *Live & Feed* (Live-Workouts + **Anfeuern**-Presets, Tagesstände, Aktivitäten), *Freunde* (Suche per `@handle` oder `fitpingi://social?invite=...`, Einladungs-Link teilen, Anfragen annehmen/ablehnen/entfernen) und *Freigaben* (3 einzeln widerrufbare Opt-in-Schalter, alle default **Aus**).
- `app/workout/active.tsx`: Opt-in-Chip **Privat / Live** im Header (`>= 44pt`) + animiertes Reanimated-**Anfeuern**-Banner (`FadeInDown`/`FadeOutUp`, Haptik via `expo-haptics`, Auto-Hide nach 4,5 s).
- Lazy `import()`-Hooks in `workoutRepo.ts` (Live-Sync, Stop bei Finish/Discard, opt-in `workout_completed`/`pr_achieved`-Events), `nutritionRepo.ts` (opt-in `shared_daily_summaries`) und `accountActions.ts` (Remote-Live-Cleanup bei Logout/Reset/Delete).

### Unit-Tests (`tests/unit/` — **18 Testdateien, 156 Unit-Tests**)
- Neu: `tests/unit/socialDomain.test.ts` (8 Tests inkl. SQL-Migration-RLS-Invarianzprüfung).

---

## 3. Verifizierte Prüfergebnisse (Phase 3.1)

- `npx tsc --noEmit` → **Exit `0`** (0 Fehler)
- `npx expo lint` → **Exit `0`** (0 Fehler, 0 Warnungen)
- `npx eslint tests/unit/*.test.ts` → **Exit `0`** (0 Fehler, 0 Warnungen)
- `TZ=Europe/Berlin npx vitest run` → **Exit `0`** (`18 passed (18)`, `156 passed (156)`)
- `TZ=UTC npx vitest run` → **Exit `0`** (`18 passed (18)`, `156 passed (156)`, `2.63s`)
- `npx drizzle-kit check` → **Exit `0`** (`Everything's fine`)
- `npx expo-doctor` → **Exit `0`** (`20/20 checks passed. No issues detected!`)
- Anti-Slop- & Secrets-Grep → **`CLEAN_UI_ANTI_SLOP`** & **`CLEAN_CLIENT_SECRETS`**
- iOS-Metro-Bundle-Dry-Run (`npx expo export --platform ios`) → **Exit `0`** (`4627 modules`, Hermes `10MB`)

---

## 4. Offene Schritte

- **Nächstes Gate:** Commit & Push von `feat/phase3-1-social-friends-live` (optional Merge in `main`) und Freigabe für **Phase 3.2** (*24h-Stories, private Storage Bucket + `pg_cron`, 15er-Muskel-SVG- & Makro-Sticker, Story-Leiste & Vollbild-Viewer*).
- **Supabase Deployment:** Migrationen `0001`–`0004` via `supabase db push` ausrollen.
