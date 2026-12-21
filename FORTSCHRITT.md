# Fitpingi — Projektfortschritt & Wiederaufnahme-Stand

> **Status:** **Alle Phasen (Phase 1, 2.1, 2.2, 3.1 & 3.2) vollständig umgesetzt, verifiziert & in `origin/main` gemerged** (`2026-12-21`)  
> **Branch:** `main` (inkl. `feat/phase3-2-stories-stickers`)  
> **Scope:** Sämtliche Meilensteine aus `plan-final.md` (Phase 1 MVP, Phase 2.1 Streaks/Sharing/Erinnerungen, Phase 2.2 Live Activity & Widgets, Phase 3.1 Freundeskreis/Live-Sharing/Anfeuern, Phase 3.2 24h-Stories & Sticker) sind abgeschlossen.

---

## 1. Meilenstein-Überblick

| Schritt | Inhalt | Status |
|---|---|---|
| **Phase 1 (C.1–C.4)** | Persönliches MVP (Auth/Offline/Sync, Profil/Makros, Workouts/`L \| R`, Planer, Ernährung/OFF/KI, Export/Reset/Delete) + `eas.json` | **DONE (`origin/main` @ `4135819`)** |
| **Phase 2.1** | Intelligente Streaks, Basis-Sharing (`ViewShot` PNG), Supplement- & dynamische Preworkout-Erinnerungen | **DONE (`origin/main` @ `8183134`)** |
| **Phase 2.2** | iOS Live Activity / Dynamic Island, Android Ongoing Notification, WidgetKit / Glance Homescreen-Widgets (`expo-widgets`) | **DONE (`origin/main` @ `0b8bb96`)** |
| **Phase 3.1** | Privater Freundeskreis: Freundesystem (`@handle`/Invite-Link), Opt-in-Projektionen, Live-Workout-Sharing & Realtime-Anfeuern | **DONE (`origin/main` @ `3ae8e00`)** |
| **Phase 3.2** | 24h-Stories (Foto/Text, privater Storage Bucket, `pg_cron`), Workout-/15er-Muskel-SVG-/Makro-Ring-Sticker, Story-Leiste, Vollbild-Viewer & 1-Tap-Export | **DONE (`origin/main`)** |

---

## 2. Gelieferte Phase-3.2-Module (auf Basis von `main` `3ae8e00`)

### Supabase Schema, Privater Storage Bucket & `pg_cron`
- `supabase/migrations/0005_phase3_stories.sql`:
  - Private Kerntabellen bleiben strikt auf `(select auth.uid()) = user_id` beschränkt.
  - 3 neue RLS-geschützte Tabellen: `stories` (24h `expires_at`, `'photo'|'text'`, 4 `background_token`-Werte, `overlay_json`, `caption <= 200`), `story_views` (PK `(story_id, viewer_id)`), `story_cheers` (Quick-Anfeuern).
  - Privater Supabase Storage Bucket `fitpingi-stories` (`public = false`, max. 5 MB, `image/jpeg|png|webp`) mit `storage.objects`-RLS (Owner-Upload/Delete unter `<user_id>/*`; Freunde nur SELECT für nicht-abgelaufene Story-Pfade).
  - `public.purge_expired_stories()` (`SECURITY DEFINER`) inkl. idempotentem stündlichem `pg_cron`-Job (`fitpingi_purge_expired_stories`).
  - Erweiterung von `reset_user_tracking_data()` (und damit `delete_user_account()`) um vollständige Bereinigung von Stories, Views, Cheers & Storage-Objekten.

### Domain, SVG-Sticker & Stories-Service
- `src/domain/social/storiesDomain.ts`: Reine TS-Logik (`STORY_TTL_MS`, `STORY_AUTO_ADVANCE_MS`, `STORY_BACKGROUNDS`, `isStoryActive`, `buildStoryOverlayPayload`, `parseStoryOverlayPayload`, `groupStoriesByAuthor`, `resolveStoryViewerNavigation`, `formatStoryAgeDe`, `computeMacroRingProgress`).
- `src/components/ui/StoryStickers.tsx` & `src/components/ui/index.ts`: 100 % Anti-Slop-konforme SVG-Sticker (`MuscleMapSticker` mit 15-Muskelgruppen Front+Back-Silhouette, `MacroRingSticker` mit SVG-Fortschrittsring & `GeistMono`, `WorkoutSummarySticker`, `StoryStickerOverlay`).
- `src/features/social/storiesService.ts`: Upload via Expo SDK 58 `File.arrayBuffer()`, Batch-Signed-URLs (`createSignedUrls`), `listActiveStories`, `createStory`, `markStoryViewed`, `sendStoryCheer` (DB + Realtime-Broadcast), `deleteOwnStory` sowie lokale SQLite-Sticker-Builder (`buildWorkoutAndMuscleStickersForSession`, `buildLatestWorkoutAndMuscleStickers`, `buildTodayMacroSticker`) + In-Memory-Viewer-Cache.

### UI, Composer, Viewer & 1-Tap-Export
- `app.json` & `package.json`: `expo-image-picker` (SDK 58 kompatibel) mit deutschen `photosPermission`/`cameraPermission`-Beschreibungen.
- `app/_layout.tsx`: Routen `social/story-create` & `social/story-viewer` (`fullScreenModal`).
- `app/social/story-create.tsx`: Foto- & Text-Composer mit `?sessionId=`-Übernahme, 4 Theme-Hintergrund-Tokens, Kamera/Galerie-Picker, Sticker-Auswahl (*Ohne / Workout / Muskelkarte / Makro-Ring*), Live-Vorschau & Caption.
- `app/social/story-viewer.tsx`: Vollbild-Story-Viewer mit Next-Frame-Image-Preloading (`Image.prefetch`), segmentierter 6s-Fortschrittsleiste, Halten-zum-Pausieren, Links/Rechts-Tap-Zonen, Gesehen-Tracking, Owner-Aufrufzahl & Löschen sowie 3 Quick-**Anfeuern**-Buttons mit Haptik.
- `app/(tabs)/social.tsx`: Horizontale **Story-Leiste** (`+ Story` + aktive eigene/Freunde-Ringe mit Akzent-Ring bei ungesehenen Stories).
- `app/workout/summary/[sessionId].tsx`: 1-Tap-Button **„Als Story teilen (24h)“** mit vorbefülltem Workout- & Muskelkarten-Sticker.

### Unit-Tests (`tests/unit/` — **19 Testdateien, 164 Unit-Tests**)
- Neu: `tests/unit/storiesDomain.test.ts` (8 Tests inkl. statischem SQL-RLS-, Private-Bucket- & `pg_cron`-Audit für `0005_phase3_stories.sql`).

---

## 3. Verifizierte Prüfergebnisse (Phase 3.2)

- `npx tsc --noEmit` → **Exit `0`** (0 Fehler)
- `npx expo lint` → **Exit `0`** (0 Fehler, 0 Warnungen)
- `npx eslint tests/unit/*.test.ts` → **Exit `0`** (0 Fehler, 0 Warnungen)
- `TZ=Europe/Berlin npx vitest run` → **Exit `0`** (`19 passed (19)`, `164 passed (164)`, `3.68s`)
- `TZ=UTC npx vitest run` → **Exit `0`** (`19 passed (19)`, `164 passed (164)`, `3.42s`)
- `npx drizzle-kit check` → **Exit `0`** (`Everything's fine`)
- `npx expo-doctor` → **Exit `0`** (`20/20 checks passed. No issues detected!`)
- `expo config --type introspect` → iOS Kamera-/Foto-Permissions & App Group `group.com.fitpingi.app` verifiziert
- Anti-Slop- & Secrets-Grep → **`CLEAN_UI_ANTI_SLOP`** & **`CLEAN_CLIENT_SECRETS`**
- iOS-Metro-Bundle-Dry-Run (`npx expo export --platform ios`) → **Exit `0`** (`4636 modules`, Hermes `10MB`)

---

## 4. Betrieb & Deployment (Nächste Schritte auf deinem Gerät / Supabase)

- **Supabase Datenbank:** Migrationen `0001`–`0005` per `supabase db push` (oder im Supabase SQL Editor) ausrollen.
- **Supabase Edge Function (KI-Freitext):** `supabase functions deploy parse-food` und `GEMINI_API_KEY` als Edge-Function-Secret setzen.
- **Lokal testen (Mac / Xcode):** Auf `main` wechseln (`git checkout main && git pull`), `npm install` und `npx expo prebuild --clean && npm run ios`.
