# Fitpingi Database & Storage Schema (`SCHEMA.md`)

> **Status:** Schritt B (Fundament, verbindlich für Schritt C).  
> **Scope:** Vollständiges Phase-1-Schema für **SQLite (`expo-sqlite` + Drizzle ORM)**, **Supabase PostgreSQL (RLS + `SECURITY DEFINER`-RPCs)**, **MMKV v4**, **Offline-Sync-Outbox**, **Datenexport** sowie eine **rein konzeptionelle Phase-3-Social-Skizze** (ausdrücklich **ohne** Phase-1-Migration).

---

## 1. Querschnitts-Standards & Invarianten

| Aspekt | SQLite (`drizzle-orm/sqlite-core` + `expo-sqlite`) | Supabase PostgreSQL (`public.*`) | Verbindliche Regel |
|---|---|---|---|
| **Primärschlüssel (`id`)** | `TEXT NOT NULL PRIMARY KEY` | `uuid NOT NULL PRIMARY KEY` | Client-generierte UUID v4 (`expo-crypto` `randomUUID()`). Ausnahme `source='seed'` in `food_items`: deterministische UUIDv5(`user_id`, `seed_key`) gegen Duplikate bei Neuinstallation. |
| **Mandantenbezug (`user_id`)** | `TEXT NOT NULL` (auf allen 14 synchronisierten Tabellen) | `uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` | Lokal nach Logout geleert; in Postgres durch RLS (`(select auth.uid()) = user_id`) und Kaskadenlöschung geschützt. |
| **Zeitstempel (`created_at`, `updated_at`, Ereignisse)** | `INTEGER NOT NULL` / `NULL` (UTC Epoch ms) | `timestamptz NOT NULL` / `NULL` | Sync-Layer wandelt `epochMs ↔ ISO-8601`. `updated_at` wird **clientseitig monoton** gesetzt (`Math.max(Date.now(), prev + 1)`) für Last-Write-Wins (LWW). |
| **Server-Pull-Watermark (`server_synced_at`)** | *(nur lokal in `sync_cursors.last_pulled_server_at`)* | `server_synced_at timestamptz NOT NULL DEFAULT now()` | Ausschließlich durch Postgres-Trigger (`BEFORE INSERT OR UPDATE`: `NEW.server_synced_at := clock_timestamp()`) gepflegt. Verhindert Clock-Skew-Lücken beim Pull ohne `updated_at` zu überschreiben. |
| **Soft-Delete Tombstones (`deleted_at`)** | `INTEGER NULL` (UTC Epoch ms) | `timestamptz NULL` | Löschungen setzen `deleted_at` und erhöhen `updated_at`, damit Offline-Geräte Löschungen sauber synchronisieren. |
| **Kalender-/Logikdaten (`*_date`)** | `TEXT NOT NULL` (`'YYYY-MM-DD'`) | `date NOT NULL` / `NULL` | Ziviles lokales Datum ohne Zeitzonen-Shift. |
| **Lokale Plan-Uhrzeit** | `TEXT NULL CHECK (planned_time_local IS NULL OR (length(planned_time_local) = 5 AND (planned_time_local GLOB '[01][0-9]:[0-5][0-9]' OR planned_time_local GLOB '2[0-3]:[0-5][0-9]')))` | `text NULL CHECK (planned_time_local ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$')` | 24-Stunden-Format `'HH:MM'` für `plan_revisions.planned_time_local` (SQLite via `GLOB`, Postgres via `~`). |
| **Booleans** | `INTEGER NOT NULL DEFAULT 0 CHECK (col IN (0, 1))` | `boolean NOT NULL DEFAULT false` | Drizzle `mode: 'boolean'`; Sync konvertiert `0/1 ↔ false/true`. |
| **SQLite-Pragmas & Transaktionen** | `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;` | Natives Postgres ACID + FK | **Wichtig:** `expo-sqlite` `withExclusiveTransactionAsync()` öffnet eine separate Connection ohne `foreign_keys = ON`; Schreibvorgänge mit FK-Prüfung nutzen zwingend **`withTransactionAsync()`**. |
| **Drizzle & FTS5 Setup** | `dialect: 'sqlite', driver: 'expo'`, `babel-plugin-inline-import` (`.sql`), `metro.config.js` `sourceExts.push('sql')`, `app.json` `["expo-sqlite", { "enableFTS": true }]` | SQL-Migrationen unter `supabase/migrations/` | FTS5-Tabellen und Trigger werden per `npx drizzle-kit generate --custom` in die SQLite-Migrationen eingebettet. |

### 1.1 Einheitliche `04:00 Uhr`-Tagesgrenze (DST-immun)

```ts
// src/domain/date/logicalDate.ts — Reine lokale Kalenderarithmetik (immun gegen 23h/25h-DST-Wechsel)
export function computeLogicalDate(epochMs: number): string {
  if (!Number.isFinite(epochMs) || Math.abs(epochMs) > 8_640_000_000_000_000) {
    throw new RangeError('Invalid timestamp');
  }
  const d = new Date(epochMs);
  let y = d.getFullYear();
  let m = d.getMonth(); // 0..11
  let day = d.getDate(); // 1..31
  if (d.getHours() < 4) {
    const prev = new Date(Date.UTC(y, m, day - 1));
    if (!Number.isFinite(prev.getTime())) {
      throw new RangeError('Invalid timestamp');
    }
    y = prev.getUTCFullYear();
    m = prev.getUTCMonth();
    day = prev.getUTCDate();
  }
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
```

### 1.2 Kanonisches 15er-Muskelgruppen-Enum & ExerciseDB-v1-Normalisierung

Verbindliche Werte in `exercise_catalog`, `custom_exercises` sowie späterer SVG-Muskelkarte (Phase 2/3):
```text
chest, front_delts, side_delts, rear_delts, lats, upper_back, lower_back,
biceps, triceps, forearms, abs, glutes, quads, hamstrings, calves
```
- **Postgres:** `text[]` mit `CHECK (primary_muscles <@ ARRAY['chest','front_delts','side_delts','rear_delts','lats','upper_back','lower_back','biceps','triceps','forearms','abs','glutes','quads','hamstrings','calves']::text[])` und `cardinality(primary_muscles) >= 1` (analog `<@` auf `secondary_muscles`).
- **SQLite:** JSON-Array-String (`TEXT NOT NULL`) mit `CHECK (json_valid(...) AND json_type(...) = 'array' AND json_array_length(primary_muscles_json) >= 1)` + strikte Domain-Validierung gegen das 15er-Enum.
- **ExerciseDB v1 Mapping-Regeln (`ExerciseCatalogProvider`):**
  - Direkte 1:1-Werte: `pectorals` / `upper chest` → `chest`; `latissimus dorsi` / `lats` → `lats`; `upper back` / `rhomboids` / `traps` / `levator scapulae` → `upper_back`; `lower back` / `spine` → `lower_back`; `biceps` / `brachialis` → `biceps`; `triceps` → `triceps`; `forearms` / `wrist flexors` / `wrist extensors` → `forearms`; `abs` / `lower abs` / `obliques` / `serratus anterior` → `abs`; `glutes` / `abductors` → `glutes`; `quadriceps` / `quads` / `adductors` / `hip flexors` → `quads`; `hamstrings` → `hamstrings`; `calves` / `soleus` → `calves`.
  - Schulter-Disambiguierung (`delts` / `deltoids` / `shoulders`): Regelabgleich mit Übungsnamen (`lateral`/`side`/`seitheben` → `side_delts`, `rear`/`reverse`/`face pull`/`bent over` → `rear_delts`, Drücken/Frontheben → `front_delts`, Overhead-Verbundübung → primär `front_delts` + sekundär `side_delts`).
  - `cardiovascular system` → `[]` in `primary_muscles_json` (nur falls im Katalog als Cardio-Eintrag geführt; Kraftübungen verlangen `>= 1` Primärmuskel). Rohwerte bleiben in `raw_target_muscles_json` / `raw_secondary_muscles_json` erhalten.

### 1.3 Verbindliche Enums für Training & Ernährung
- **`load_mode`:** `'external_weight' | 'weighted_bodyweight' | 'bodyweight' | 'assisted_bodyweight'`
- **`side_mode`:** `'bilateral' | 'unilateral_split'`
- **`coupling_mode`:** `'both' | 'weight_only' | 'reps_only' | 'none'` *(UI-Labels: `kg+Wdh`, `nur kg`, `nur Wdh`, `Aus`)*
- **`side`:** `'both' | 'left' | 'right'`
- **`set_type`:** `'warmup' | 'working' | 'dropset' | 'failure'`
- **`source` (Ernährung):** `'seed' | 'open_food_facts' | 'manual' | 'ai'`
- **`verification_status`:** `'verified' | 'unverified_estimate'`

---

## 2. Synchronisierte Nutzertabellen (14 Tabellen im 6-Rang-FK-DAG)

Topologische Sync-Reihenfolge (Eltern → Kind, komplett azyklisch):
- **Rang 0:** `profiles`
- **Rang 1:** `custom_exercises`, `workout_templates`, `training_plans`, `food_items`
- **Rang 2:** `template_exercises`, `plan_revisions`, `nutrition_entries`
- **Rang 3:** `template_sets`, `plan_revision_slots`, `plan_overrides`, `workout_sessions` *(mit Soft-UUID `timer_active_set_id` ohne FK auf Rang 5)*
- **Rang 4:** `session_exercises`
- **Rang 5:** `workout_sets`

> **Hinweis zu jeder synchronisierten Tabelle:** In Postgres trägt jede der 14 Tabellen zusätzlich `server_synced_at timestamptz NOT NULL DEFAULT now()`, einen `idx_<table>_user_id`-Index sowie RLS + Trigger (siehe Abschnitt 6).

### 2.1 Domain 1 — `profiles` (Sync-Rang `0`)

| Spalte | SQLite | Postgres | Null | Default | Constraints & Semantik |
|---|---|---|---|---|---|
| `id` | `TEXT PK` | `uuid PK` | Nein | — | Empfohlen `id = user_id` (UUID v4) |
| `user_id` | `TEXT UNIQUE` | `uuid UNIQUE` | Nein | — | Postgres FK `auth.users(id) ON DELETE CASCADE` |
| `display_name` | `TEXT` | `text` | Ja | `NULL` | Optionaler Anzeigename |
| `height_cm` | `REAL` | `double precision` | Ja | `NULL` | `CHECK (height_cm IS NULL OR (height_cm > 0 AND height_cm <= 300))` |
| `weight_kg` | `REAL` | `double precision` | Ja | `NULL` | `CHECK (weight_kg IS NULL OR (weight_kg > 0 AND weight_kg <= 500))` |
| `birth_date` | `TEXT` | `date` | Ja | `NULL` | `'YYYY-MM-DD'`; bei reiner Jahresangabe `'YYYY-01-01'` + `birth_date_precision = 'year'` |
| `birth_date_precision` | `TEXT` | `text` | Nein | `'full'` | `CHECK (birth_date_precision IN ('full', 'year'))` |
| `mifflin_variant` | `TEXT` | `text` | Nein | `'unspecified'` | `CHECK (mifflin_variant IN ('male', 'female', 'unspecified'))`; `'unspecified'` deaktiviert Schätzformel (manuelle Eingabe) |
| `activity_level` | `TEXT` | `text` | Nein | `'moderate'` | `CHECK (activity_level IN ('sedentary', 'light', 'moderate', 'active', 'very_active', 'custom'))` |
| `activity_factor` | `REAL` | `double precision` | Nein | `1.55` | `CHECK (activity_factor >= 1.0 AND activity_factor <= 3.0)` |
| `goal_type` | `TEXT` | `text` | Nein | `'maintain'` | `CHECK (goal_type IN ('lose', 'maintain', 'gain'))` |
| `goal_offset_kcal` | `INTEGER` | `integer` | Nein | `0` | Vorzeichenbehaftet; **muss bei `0` starten** (kein verstecktes Defizit/Überschuss) |
| `calorie_target_kcal` | `INTEGER` | `integer` | Ja | `NULL` | `CHECK (calorie_target_kcal IS NULL OR calorie_target_kcal >= 0)` |
| `is_calorie_manual_override` | `INTEGER` | `boolean` | Nein | `0`/`false` | `true` bei manueller Kalorienüberschreibung oder `mifflin_variant = 'unspecified'` |
| `protein_g` | `INTEGER` | `integer` | Ja | `NULL` | `CHECK (protein_g IS NULL OR protein_g >= 0)` |
| `carbs_g` | `INTEGER` | `integer` | Ja | `NULL` | `CHECK (carbs_g IS NULL OR carbs_g >= 0)` |
| `fat_g` | `INTEGER` | `integer` | Ja | `NULL` | `CHECK (fat_g IS NULL OR fat_g >= 0)` |
| `is_protein_fixed` | `INTEGER` | `boolean` | Nein | `0`/`false` | Fixiert Protein bei Kalorienänderung |
| `is_carbs_fixed` | `INTEGER` | `boolean` | Nein | `0`/`false` | Fixiert Carbs; wird automatisch gelöst, sobald nach 3-Makro-Edit `calorie_target_kcal` geändert wird |
| `is_fat_fixed` | `INTEGER` | `boolean` | Nein | `0`/`false` | Fixiert Fett bei Kalorienänderung |
| `default_warmup_rest_sec` | `INTEGER` | `integer` | Nein | `120` | `CHECK (default_warmup_rest_sec >= 0)` (`2:00 min` Standard) |
| `default_working_rest_sec` | `INTEGER` | `integer` | Nein | `120` | `CHECK (default_working_rest_sec >= 0)` |
| `default_dropset_rest_sec` | `INTEGER` | `integer` | Nein | `60` | `CHECK (default_dropset_rest_sec >= 0)` |
| `default_failure_rest_sec` | `INTEGER` | `integer` | Nein | `150` | `CHECK (default_failure_rest_sec >= 0)` |
| `onboarding_completed_at` | `INTEGER` | `timestamptz` | Ja | `NULL` | Bleibt bei Reinstall-Restore erhalten |
| `created_at` | `INTEGER` | `timestamptz` | Nein | — | Erstellzeitstempel |
| `updated_at` | `INTEGER` | `timestamptz` | Nein | — | Client-LWW-Zeitstempel |
| `deleted_at` | `INTEGER` | `timestamptz` | Ja | `NULL` | Tombstone |

> **Makro-Rundung & Validierung:** SQL prüft Nicht-Negativität (wegen Atwater-Rundungstoleranz `±2 kcal` kein starres SQL-`4P+4C+9F = kcal`). Die Domain-Schicht (`calorieMacros.ts`) erzwingt: `4*P + 9*F <= kcal` (sonst `carbs_g = 0` + Speicherblockade) sowie bei manuellem Editieren aller 3 Makros die automatische Neuberechnung von `calorie_target_kcal = 4*P + 4*C + 9*F`.

---

### 2.2 Domain 2 — Übungen, Templates, Sessions & `L | R`-Split-Sätze

#### `custom_exercises` (Sync-Rang `1`)
| Spalte | SQLite | Postgres | Null | Default | Constraints & Semantik |
|---|---|---|---|---|---|
| `id` | `TEXT PK` | `uuid PK` | Nein | — | Client-UUID |
| `user_id` | `TEXT` | `uuid` | Nein | — | Postgres FK `auth.users(id) ON DELETE CASCADE` |
| `name` | `TEXT` | `text` | Nein | — | `CHECK (length(trim(name)) > 0)` |
| `aliases` | `TEXT` | `text` | Nein | `''` | Zusätzliche Suchbegriffe |
| `equipment` | `TEXT` | `text` | Ja | `NULL` | Optionales Equipment-Label |
| `primary_muscles_json` / `primary_muscles` | `TEXT` | `text[]` | Nein | — | Min. 1 Wert aus 15er-Muskel-Enum |
| `secondary_muscles_json` / `secondary_muscles` | `TEXT` | `text[]` | Nein | `'[]'`/`'{}'` | 0..N Werte aus 15er-Muskel-Enum |
| `default_load_mode` | `TEXT` | `text` | Nein | `'external_weight'` | `CHECK IN ('external_weight','weighted_bodyweight','bodyweight','assisted_bodyweight')` |
| `default_side_mode` | `TEXT` | `text` | Nein | `'bilateral'` | `CHECK IN ('bilateral','unilateral_split')` |
| `default_coupling_mode` | `TEXT` | `text` | Nein | `'both'` | `CHECK IN ('both','weight_only','reps_only','none')` |
| `notes` | `TEXT` | `text` | Ja | `NULL` | Übungsnotizen |
| `created_at`, `updated_at`, `deleted_at` | `INTEGER` | `timestamptz` | `deleted_at` Ja | — | Standard-Sync-Felder |

Index: `CREATE INDEX idx_custom_exercises_user ON custom_exercises(user_id) WHERE deleted_at IS NULL;`

#### `workout_templates` (Sync-Rang `1`)
| Spalte | SQLite | Postgres | Null | Default | Constraints & Semantik |
|---|---|---|---|---|---|
| `id` | `TEXT PK` | `uuid PK` | Nein | — | Client-UUID |
| `user_id` | `TEXT` | `uuid` | Nein | — | Postgres FK `auth.users(id) ON DELETE CASCADE` |
| `name` | `TEXT` | `text` | Nein | — | `CHECK (length(trim(name)) > 0)` |
| `description` | `TEXT` | `text` | Ja | `NULL` | Optional |
| `is_archived` | `INTEGER` | `boolean` | Nein | `0`/`false` | Archiviertes Template ausblendbar ohne Planhistorie zu brechen |
| `created_at`, `updated_at`, `deleted_at` | `INTEGER` | `timestamptz` | `deleted_at` Ja | — | Standard-Sync-Felder |

Index: `CREATE INDEX idx_workout_templates_user ON workout_templates(user_id) WHERE deleted_at IS NULL;`

#### `template_exercises` (Sync-Rang `2`)
| Spalte | SQLite | Postgres | Null | Default | Constraints & Semantik |
|---|---|---|---|---|---|
| `id` | `TEXT PK` | `uuid PK` | Nein | — | Client-UUID |
| `user_id` | `TEXT` | `uuid` | Nein | — | Postgres FK `auth.users(id) ON DELETE CASCADE` |
| `template_id` | `TEXT` | `uuid` | Nein | — | FK `workout_templates(id) ON DELETE CASCADE` |
| `exercise_source` | `TEXT` | `text` | Nein | — | `CHECK (exercise_source IN ('catalog', 'custom'))` |
| `catalog_exercise_id` | `TEXT` | `text` | Ja | `NULL` | SQLite FK `exercise_catalog(id)`; Postgres `text` |
| `custom_exercise_id` | `TEXT` | `uuid` | Ja | `NULL` | FK `custom_exercises(id)` (Soft-Delete statt Hard-Delete, um XOR nicht zu verletzen) |
| `sort_order` | `INTEGER` | `integer` | Nein | — | `CHECK (sort_order >= 0)` |
| `default_load_mode` | `TEXT` | `text` | Nein | `'external_weight'` | 4er-Lastmodus-Enum |
| `default_side_mode` | `TEXT` | `text` | Nein | `'bilateral'` | `'bilateral' \| 'unilateral_split'` |
| `default_coupling_mode` | `TEXT` | `text` | Nein | `'both'` | `'both' \| 'weight_only' \| 'reps_only' \| 'none'` |
| `rest_seconds` | `INTEGER` | `integer` | Ja | `NULL` | `CHECK (rest_seconds IS NULL OR rest_seconds >= 0)` |
| `side_switch_rest_seconds` | `INTEGER` | `integer` | Nein | `0` | `CHECK (side_switch_rest_seconds >= 0)` (`0` = aus) |
| `notes` | `TEXT` | `text` | Ja | `NULL` | — |
| `created_at`, `updated_at`, `deleted_at` | `INTEGER` | `timestamptz` | `deleted_at` Ja | — | Standard-Sync-Felder |

- **XOR-CHECK:** `(exercise_source = 'catalog' AND catalog_exercise_id IS NOT NULL AND custom_exercise_id IS NULL) OR (exercise_source = 'custom' AND custom_exercise_id IS NOT NULL AND catalog_exercise_id IS NULL)`
- **Index:** `CREATE INDEX idx_template_exercises_order ON template_exercises(template_id, sort_order) WHERE deleted_at IS NULL;`

#### `template_sets` (Sync-Rang `3`)
| Spalte | SQLite | Postgres | Null | Default | Constraints & Semantik |
|---|---|---|---|---|---|
| `id` | `TEXT PK` | `uuid PK` | Nein | — | Client-UUID |
| `user_id` | `TEXT` | `uuid` | Nein | — | Postgres FK `auth.users(id) ON DELETE CASCADE` |
| `template_exercise_id` | `TEXT` | `uuid` | Nein | — | FK `template_exercises(id) ON DELETE CASCADE` |
| `set_number` | `INTEGER` | `integer` | Nein | — | `CHECK (set_number >= 1)` |
| `side` | `TEXT` | `text` | Nein | `'both'` | `CHECK (side IN ('both', 'left', 'right'))` |
| `set_type` | `TEXT` | `text` | Nein | `'working'` | `CHECK (set_type IN ('warmup', 'working', 'dropset', 'failure'))` |
| `target_weight_kg` | `REAL` | `double precision` | Ja | `NULL` | `CHECK (target_weight_kg IS NULL OR target_weight_kg >= 0)` |
| `target_reps` | `INTEGER` | `integer` | Ja | `NULL` | `CHECK (target_reps IS NULL OR target_reps >= 0)` |
| `rest_seconds_override` | `INTEGER` | `integer` | Ja | `NULL` | `CHECK (rest_seconds_override IS NULL OR rest_seconds_override >= 0)` |
| `created_at`, `updated_at`, `deleted_at` | `INTEGER` | `timestamptz` | `deleted_at` Ja | — | Standard-Sync-Felder |

Index: `CREATE UNIQUE INDEX uq_template_sets_active_slot ON template_sets(template_exercise_id, set_number, side) WHERE deleted_at IS NULL;`

#### `workout_sessions` (Sync-Rang `3` — strikt privat, niemals Phase-3-`active_workout_sessions`)
| Spalte | SQLite | Postgres | Null | Default | Constraints & Semantik |
|---|---|---|---|---|---|
| `id` | `TEXT PK` | `uuid PK` | Nein | — | Client-UUID |
| `user_id` | `TEXT` | `uuid` | Nein | — | Postgres FK `auth.users(id) ON DELETE CASCADE` |
| `template_id` | `TEXT` | `uuid` | Ja | `NULL` | FK `workout_templates(id) ON DELETE SET NULL` (`NULL` = freies Training) |
| `plan_revision_id` | `TEXT` | `uuid` | Ja | `NULL` | FK `plan_revisions(id) ON DELETE SET NULL` |
| `plan_slot_index` | `INTEGER` | `integer` | Ja | `NULL` | `CHECK (plan_slot_index IS NULL OR plan_slot_index >= 0)` |
| `title` | `TEXT` | `text` | Nein | — | Snapshot des Template-Namens oder `'Freies Training'` |
| `status` | `TEXT` | `text` | Nein | `'in_progress'` | `CHECK (status IN ('in_progress', 'completed', 'discarded'))` |
| `started_at` | `INTEGER` | `timestamptz` | Nein | — | UTC-Startzeit; bestimmt `logical_date` (`04:00 Uhr`-Regel) |
| `logical_date` | `TEXT` | `date` | Nein | — | `'YYYY-MM-DD'` aus `started_at` |
| `completed_at` | `INTEGER` | `timestamptz` | Ja | `NULL` | Gesetzt bei `status = 'completed'` |
| `timer_ends_at_ms` | `INTEGER` | `bigint` | Ja | `NULL` | Absoluter UTC-Epoch-ms-Zielzeitpunkt für laufenden Pausen-Timer |
| `timer_total_seconds` | `INTEGER` | `integer` | Ja | `NULL` | `CHECK (timer_total_seconds IS NULL OR timer_total_seconds >= 0)` für Fortschrittsbalken |
| `timer_active_set_id` | `TEXT` | `uuid` | Ja | `NULL` | **Soft-UUID** (kein FK auf Rang-5-`workout_sets`, wahrt azyklischen DAG) |
| `timer_kind` | `TEXT` | `text` | Ja | `NULL` | `CHECK (timer_kind IS NULL OR timer_kind IN ('rest', 'side_switch'))` |
| `notes` | `TEXT` | `text` | Ja | `NULL` | — |
| `created_at`, `updated_at`, `deleted_at` | `INTEGER` | `timestamptz` | `deleted_at` Ja | — | Standard-Sync-Felder |

- **Kritischer Partial Unique Index:** `CREATE UNIQUE INDEX uq_workout_sessions_one_active ON workout_sessions(user_id) WHERE status = 'in_progress' AND deleted_at IS NULL;`
- **Lookup-Indizes:** `(user_id, logical_date) WHERE deleted_at IS NULL`, `(user_id, status, completed_at DESC) WHERE deleted_at IS NULL`.

#### `session_exercises` (Sync-Rang `4`)
| Spalte | SQLite | Postgres | Null | Default | Constraints & Semantik |
|---|---|---|---|---|---|
| `id` | `TEXT PK` | `uuid PK` | Nein | — | Client-UUID |
| `user_id` | `TEXT` | `uuid` | Nein | — | Postgres FK `auth.users(id) ON DELETE CASCADE` |
| `session_id` | `TEXT` | `uuid` | Nein | — | FK `workout_sessions(id) ON DELETE CASCADE` |
| `exercise_source` | `TEXT` | `text` | Nein | — | `CHECK (exercise_source IN ('catalog', 'custom'))` |
| `catalog_exercise_id` | `TEXT` | `text` | Ja | `NULL` | SQLite FK `exercise_catalog(id)`; Postgres `text` |
| `custom_exercise_id` | `TEXT` | `uuid` | Ja | `NULL` | FK `custom_exercises(id)` |
| `exercise_name_snapshot` | `TEXT` | `text` | Nein | — | Snapshot des Übungsnamens zum Trainingszeitpunkt |
| `sort_order` | `INTEGER` | `integer` | Nein | — | `CHECK (sort_order >= 0)` |
| `load_mode` | `TEXT` | `text` | Nein | `'external_weight'` | 4er-Lastmodus-Enum |
| `side_mode` | `TEXT` | `text` | Nein | `'bilateral'` | `'bilateral' \| 'unilateral_split'` |
| `coupling_mode` | `TEXT` | `text` | Nein | `'both'` | `'both' \| 'weight_only' \| 'reps_only' \| 'none'` |
| `rest_seconds` | `INTEGER` | `integer` | Ja | `NULL` | `CHECK (rest_seconds IS NULL OR rest_seconds >= 0)` |
| `side_switch_rest_seconds` | `INTEGER` | `integer` | Nein | `0` | `CHECK (side_switch_rest_seconds >= 0)` |
| `notes` | `TEXT` | `text` | Ja | `NULL` | — |
| `created_at`, `updated_at`, `deleted_at` | `INTEGER` | `timestamptz` | `deleted_at` Ja | — | Standard-Sync-Felder |

- **XOR-CHECK:** identisch zu `template_exercises`.
- **Indizes:** `(session_id, sort_order) WHERE deleted_at IS NULL`, `(user_id, catalog_exercise_id) WHERE deleted_at IS NULL`, `(user_id, custom_exercise_id) WHERE deleted_at IS NULL`.

#### `workout_sets` (Sync-Rang `5`)
| Spalte | SQLite | Postgres | Null | Default | Constraints & Semantik |
|---|---|---|---|---|---|
| `id` | `TEXT PK` | `uuid PK` | Nein | — | Client-UUID |
| `user_id` | `TEXT` | `uuid` | Nein | — | Postgres FK `auth.users(id) ON DELETE CASCADE` |
| `session_exercise_id` | `TEXT` | `uuid` | Nein | — | FK `session_exercises(id) ON DELETE CASCADE` |
| `set_number` | `INTEGER` | `integer` | Nein | — | `CHECK (set_number >= 1)`; `L` und `R` teilen dieselbe `set_number` |
| `side` | `TEXT` | `text` | Nein | `'both'` | `CHECK (side IN ('both', 'left', 'right'))` |
| `set_type` | `TEXT` | `text` | Nein | `'working'` | `CHECK (set_type IN ('warmup', 'working', 'dropset', 'failure'))` |
| `weight_kg` | `REAL` | `double precision` | Ja | `NULL` | `CHECK (weight_kg IS NULL OR weight_kg >= 0)` (`+kg` Zusatzgewicht bzw. `-kg` Betrag bei Unterstützung; `NULL`/`0` bei `bodyweight`) |
| `reps` | `INTEGER` | `integer` | Ja | `NULL` | `CHECK (reps IS NULL OR reps >= 0)` |
| `rest_seconds_override` | `INTEGER` | `integer` | Ja | `NULL` | `CHECK (rest_seconds_override IS NULL OR rest_seconds_override >= 0)` |
| `is_completed` | `INTEGER` | `boolean` | Nein | `0`/`false` | Einzelnes `✓ L` / `✓ R`-Abhaken |
| `completed_at` | `INTEGER` | `timestamptz` | Ja | `NULL` | Zeitstempel beim Abhaken |
| `created_at`, `updated_at`, `deleted_at` | `INTEGER` | `timestamptz` | `deleted_at` Ja | — | Standard-Sync-Felder |

- **Kritischer Partial Unique Index:** `CREATE UNIQUE INDEX uq_workout_sets_active_slot ON workout_sets(session_exercise_id, set_number, side) WHERE deleted_at IS NULL;`
- **Mid-Session-Moduswechsel (`Beidseitig ↔ L | R`):** Bestehende Zeile(n) erhalten `deleted_at = now` (Tombstone), die neuen Zeilen (`left`+`right` bzw. `both`) erhalten frische UUIDs ohne Slot-Kollision.
- **Query-Invarianten:**
  - *Vorwerte:* Letzte `completed`-Session derselben Übung + `load_mode` trennen in `track = 'warmup'` (`set_type = 'warmup'`, Index `1..k` je `side`) vs. `track = 'work'` (`set_type <> 'warmup'`, Index `1..m` je `side`).
  - *PR & Epley-1RM:* Filter `is_completed AND deleted_at IS NULL AND set_type <> 'warmup'`. Durch getrennte `left`/`right`-Zeilen prüft `MAX(...)` stets die beste Einzelseite; Übungsvolumen summiert `(weight_kg * reps)` über beide Seiten. `assisted_bodyweight` erzeugt keine PR/1RM-Badges; `bodyweight` zählt nur Max-Reps; Epley `1 <= reps <= 12` (`reps === 1 ? weight : weight * (1 + reps / 30)`).
  - *Pausenpriorität:* `COALESCE(workout_sets.rest_seconds_override, session_exercises.rest_seconds, profile_default_for_set_type)`.

---

### 2.3 Domain 3 — Dynamischer Trainingsplan

#### `training_plans` (Sync-Rang `1`)
| Spalte | SQLite | Postgres | Null | Default | Constraints & Semantik |
|---|---|---|---|---|---|
| `id` | `TEXT PK` | `uuid PK` | Nein | — | Client-UUID |
| `user_id` | `TEXT` | `uuid` | Nein | — | Postgres FK `auth.users(id) ON DELETE CASCADE` |
| `name` | `TEXT` | `text` | Nein | — | `CHECK (length(trim(name)) > 0)` |
| `is_active` | `INTEGER` | `boolean` | Nein | `1`/`true` | Max. 1 aktiver Plan pro Nutzer |
| `created_at`, `updated_at`, `deleted_at` | `INTEGER` | `timestamptz` | `deleted_at` Ja | — | Standard-Sync-Felder |

Index: `CREATE UNIQUE INDEX uq_training_plans_one_active ON training_plans(user_id) WHERE is_active = 1 AND deleted_at IS NULL;` (Postgres: `WHERE is_active = true AND deleted_at IS NULL`).

#### `plan_revisions` (Sync-Rang `2`)
| Spalte | SQLite | Postgres | Null | Default | Constraints & Semantik |
|---|---|---|---|---|---|
| `id` | `TEXT PK` | `uuid PK` | Nein | — | Client-UUID |
| `user_id` | `TEXT` | `uuid` | Nein | — | Postgres FK `auth.users(id) ON DELETE CASCADE` |
| `training_plan_id` | `TEXT` | `uuid` | Nein | — | FK `training_plans(id) ON DELETE CASCADE` |
| `revision_number` | `INTEGER` | `integer` | Nein | — | `CHECK (revision_number >= 1)`, streng steigend pro Plan |
| `effective_from_date` | `TEXT` | `date` | Nein | — | `'YYYY-MM-DD'`; „dauerhaft ab sofort“ setzt `today` (Vergangenheit bleibt deterministisch an alter Revision) |
| `cycle_start_date` | `TEXT` | `date` | Nein | — | `'YYYY-MM-DD'` Ankerdatum für `slot_index = 0` |
| `planned_time_local` | `TEXT` | `text` | Ja | `NULL` | `'HH:MM'` geplante Trainingsuhrzeit (SQLite `CHECK` per `GLOB`, Postgres per `~`; siehe §1) |
| `cycle_length_days` | `INTEGER` | `integer` | Nein | — | `CHECK (cycle_length_days >= 1)` |
| `created_at`, `updated_at`, `deleted_at` | `INTEGER` | `timestamptz` | `deleted_at` Ja | — | Standard-Sync-Felder |

Indizes:
- `CREATE UNIQUE INDEX uq_plan_revisions_number ON plan_revisions(training_plan_id, revision_number) WHERE deleted_at IS NULL;` (erlaubt mehrere dauerhafte Änderungen am selben Kalendertag!).
- `CREATE INDEX idx_plan_revisions_lookup ON plan_revisions(training_plan_id, effective_from_date DESC, revision_number DESC) WHERE deleted_at IS NULL;`

#### `plan_revision_slots` (Sync-Rang `3`)
| Spalte | SQLite | Postgres | Null | Default | Constraints & Semantik |
|---|---|---|---|---|---|
| `id` | `TEXT PK` | `uuid PK` | Nein | — | Client-UUID |
| `user_id` | `TEXT` | `uuid` | Nein | — | Postgres FK `auth.users(id) ON DELETE CASCADE` |
| `plan_revision_id` | `TEXT` | `uuid` | Nein | — | FK `plan_revisions(id) ON DELETE CASCADE` |
| `slot_index` | `INTEGER` | `integer` | Nein | — | `CHECK (slot_index >= 0)` |
| `slot_type` | `TEXT` | `text` | Nein | — | `CHECK (slot_type IN ('workout', 'rest'))` |
| `template_id` | `TEXT` | `uuid` | Ja | `NULL` | FK `workout_templates(id)` (bei `'rest'` zwingend `NULL`) |
| `created_at`, `updated_at`, `deleted_at` | `INTEGER` | `timestamptz` | `deleted_at` Ja | — | Standard-Sync-Felder |

- **CHECK:** `(slot_type = 'workout' AND template_id IS NOT NULL) OR (slot_type = 'rest' AND template_id IS NULL)`
- **Index:** `CREATE UNIQUE INDEX uq_plan_revision_slots_idx ON plan_revision_slots(plan_revision_id, slot_index) WHERE deleted_at IS NULL;`

#### `plan_overrides` (Sync-Rang `3`)
| Spalte | SQLite | Postgres | Null | Default | Constraints & Semantik |
|---|---|---|---|---|---|
| `id` | `TEXT PK` | `uuid PK` | Nein | — | Client-UUID |
| `user_id` | `TEXT` | `uuid` | Nein | — | Postgres FK `auth.users(id) ON DELETE CASCADE` |
| `training_plan_id` | `TEXT` | `uuid` | Nein | — | FK `training_plans(id) ON DELETE CASCADE` |
| `revision_id` | `TEXT` | `uuid` | Nein | — | FK `plan_revisions(id) ON DELETE CASCADE` |
| `logical_date` | `TEXT` | `date` | Nein | — | `'YYYY-MM-DD'` effektives/betroffenes Logikdatum |
| `override_type` | `TEXT` | `text` | Nein | — | `CHECK (override_type IN ('auto_shift', 'manual_shift', 'missed', 'skipped', 'swap', 'pull_forward'))` |
| `origin_date` | `TEXT` | `date` | Ja | `NULL` | Ursprungsdatum vor Verschiebung/Vorziehen |
| `shift_days` | `INTEGER` | `integer` | Ja | `NULL` | Positiv bei Verzögerung (`+1`, gebündelt `+3`), negativ bei Vorziehen (`-1`), sonst `0`/`NULL` |
| `swapped_with_date` | `TEXT` | `date` | Ja | `NULL` | Gegendatum bei `'swap'` am Rest Day |
| `target_slot_index` | `INTEGER` | `integer` | Ja | `NULL` | Einmalige Slot-Zuordnung |
| `target_template_id` | `TEXT` | `uuid` | Ja | `NULL` | FK `workout_templates(id)` für einmalige Reihenfolgeänderung |
| `shift_batch_id` | `TEXT` | `uuid` | Ja | `NULL` | Gruppiert gebündelten `auto_shift` für atomares 1-Tap-Undo |
| `reverted_at` | `INTEGER` | `timestamptz` | Ja | `NULL` | Durch 1-Tap-Undo gesetzt; aktive Overrides filtern `reverted_at IS NULL AND deleted_at IS NULL` |
| `created_at`, `updated_at`, `deleted_at` | `INTEGER` | `timestamptz` | `deleted_at` Ja | — | Standard-Sync-Felder |

Index: `CREATE INDEX idx_plan_overrides_active ON plan_overrides(training_plan_id, logical_date) WHERE deleted_at IS NULL AND reverted_at IS NULL;`

---

### 2.4 Domain 4 — Ernährung

#### `food_items` (Sync-Rang `1`)
| Spalte | SQLite | Postgres | Null | Default | Constraints & Semantik |
|---|---|---|---|---|---|
| `id` | `TEXT PK` | `uuid PK` | Nein | — | UUID v4 bzw. UUIDv5(`user_id`, `seed_key`) für `source='seed'` |
| `user_id` | `TEXT` | `uuid` | Nein | — | Postgres FK `auth.users(id) ON DELETE CASCADE` |
| `seed_key` | `TEXT` | `text` | Ja | `NULL` | Eindeutiger Slug für die ~200 deutschen Grundnahrungsmittel |
| `barcode` | `TEXT` | `text` | Ja | `NULL` | EAN/UPC als Text (erhält führende Nullen) |
| `name` | `TEXT` | `text` | Nein | — | `CHECK (length(trim(name)) > 0)` |
| `brand` | `TEXT` | `text` | Ja | `NULL` | Marke |
| `kcal_per_100` | `REAL` | `double precision` | Nein | — | `CHECK (kcal_per_100 >= 0)` |
| `protein_per_100` | `REAL` | `double precision` | Nein | — | `CHECK (protein_per_100 >= 0)` |
| `carbs_per_100` | `REAL` | `double precision` | Nein | — | `CHECK (carbs_per_100 >= 0)` |
| `fat_per_100` | `REAL` | `double precision` | Nein | — | `CHECK (fat_per_100 >= 0)` |
| `unit_base` | `TEXT` | `text` | Nein | `'100g'` | `CHECK (unit_base IN ('100g', '100ml'))` |
| `serving_name` | `TEXT` | `text` | Ja | `NULL` | z. B. `'Stück'`, `'Scheibe'`, `'Portion'` |
| `serving_size_base_units` | `REAL` | `double precision` | Ja | `NULL` | `CHECK (serving_size_base_units IS NULL OR serving_size_base_units > 0)` (`g` oder `ml` pro Portion) |
| `source` | `TEXT` | `text` | Nein | — | `CHECK (source IN ('seed', 'open_food_facts', 'manual', 'ai'))` |
| `verification_status` | `TEXT` | `text` | Nein | — | `CHECK (verification_status IN ('verified', 'unverified_estimate'))` |
| `last_used_at` | `INTEGER` | `timestamptz` | Ja | `NULL` | Speist „Zuletzt geloggt“ bei leerer Suchleiste |
| `created_at`, `updated_at`, `deleted_at` | `INTEGER` | `timestamptz` | `deleted_at` Ja | — | Standard-Sync-Felder |

- **Partielle Indizes (wichtig: mandantenspezifisch für Postgres!):**
  - `CREATE UNIQUE INDEX uq_food_items_user_barcode ON food_items(user_id, barcode) WHERE barcode IS NOT NULL AND deleted_at IS NULL;`
  - `CREATE UNIQUE INDEX uq_food_items_user_seed ON food_items(user_id, seed_key) WHERE seed_key IS NOT NULL AND deleted_at IS NULL;`
  - `CREATE INDEX idx_food_items_recent ON food_items(user_id, last_used_at DESC) WHERE deleted_at IS NULL;`
- **Schutz verifizierter manueller Werte:** OFF-Cache-Upserts prüfen lokal wie in Postgres `WHERE source <> 'manual' OR verification_status <> 'verified'`.

#### `nutrition_entries` (Sync-Rang `2`)
| Spalte | SQLite | Postgres | Null | Default | Constraints & Semantik |
|---|---|---|---|---|---|
| `id` | `TEXT PK` | `uuid PK` | Nein | — | Client-UUID |
| `user_id` | `TEXT` | `uuid` | Nein | — | Postgres FK `auth.users(id) ON DELETE CASCADE` |
| `food_item_id` | `TEXT` | `uuid` | Ja | `NULL` | FK `food_items(id) ON DELETE SET NULL` (**`NULL`** bei KI-Snapshots ohne Katalog-Opt-in) |
| `item_name` | `TEXT` | `text` | Nein | — | `CHECK (length(trim(item_name)) > 0)` |
| `brand_snapshot` | `TEXT` | `text` | Ja | `NULL` | Snapshot zum Log-Zeitpunkt |
| `amount_value` | `REAL` | `double precision` | Nein | — | `CHECK (amount_value > 0)` |
| `amount_unit` | `TEXT` | `text` | Nein | — | `CHECK (amount_unit IN ('g', 'ml', 'serving'))` |
| `grams_equivalent` | `REAL` | `double precision` | Ja | `NULL` | `CHECK (grams_equivalent IS NULL OR grams_equivalent >= 0)` |
| `kcal` | `REAL` | `double precision` | Nein | — | `CHECK (kcal >= 0)` |
| `protein_g` | `REAL` | `double precision` | Nein | — | `CHECK (protein_g >= 0)` |
| `carbs_g` | `REAL` | `double precision` | Nein | — | `CHECK (carbs_g >= 0)` |
| `fat_g` | `REAL` | `double precision` | Nein | — | `CHECK (fat_g >= 0)` |
| `source` | `TEXT` | `text` | Nein | — | `CHECK (source IN ('seed', 'open_food_facts', 'manual', 'ai'))` |
| `verification_status` | `TEXT` | `text` | Nein | — | `CHECK (verification_status IN ('verified', 'unverified_estimate'))` |
| `logged_at` | `INTEGER` | `timestamptz` | Nein | — | Chronologische Sortierung (`04:00 Uhr` bestimmt `logical_date`) |
| `logical_date` | `TEXT` | `date` | Nein | — | `'YYYY-MM-DD'` aus `logged_at` |
| `created_at`, `updated_at`, `deleted_at` | `INTEGER` | `timestamptz` | `deleted_at` Ja | — | Standard-Sync-Felder |

Index: `CREATE INDEX idx_nutrition_entries_day ON nutrition_entries(user_id, logical_date, logged_at ASC) WHERE deleted_at IS NULL;`

---

## 3. Lokale Referenz- & FTS5-Tabellen (nur SQLite)

### 3.1 Gebündelte Katalog-Tabellen (2 Tabellen, nicht pro Nutzer synchronisiert)

#### `exercise_catalog`
| Spalte | SQLite | Null | Default | Constraints & Semantik |
|---|---|---|---|---|
| `id` | `TEXT PK` | Nein | — | ExerciseDB v1 `exerciseId` |
| `provider` | `TEXT` | Nein | `'exercisedb_v1'` | Herkunftskennung |
| `external_id` | `TEXT` | Nein | — | Externe ID |
| `name_en` | `TEXT` | Nein | — | Englischer Originalname |
| `body_part_en` | `TEXT` | Nein | — | Ursprüngliche ExerciseDB-Körperregion |
| `equipment` | `TEXT` | Nein | — | Gerätebezeichnung |
| `gif_url` | `TEXT` | Ja | `NULL` | Optionale Remote-URL für Lazy-Cache via `new File(Paths.document, 'exercise-media', `${id}.gif`)` |
| `primary_muscles_json` | `TEXT` | Nein | — | `CHECK (json_valid(primary_muscles_json) AND json_type(primary_muscles_json) = 'array')` (15er-Enum) |
| `secondary_muscles_json` | `TEXT` | Nein | `'[]'` | `CHECK (json_valid(secondary_muscles_json) AND json_type(secondary_muscles_json) = 'array')` (15er-Enum) |
| `raw_target_muscles_json` | `TEXT` | Nein | `'[]'` | Verlustfreie ExerciseDB-Rohwerte |
| `raw_secondary_muscles_json` | `TEXT` | Nein | `'[]'` | Verlustfreie ExerciseDB-Rohwerte |
| `instructions_en_json` | `TEXT` | Nein | `'[]'` | Englische Schrittanleitung |
| `suggested_load_mode` | `TEXT` | Nein | `'external_weight'` | 4er-Lastmodus-Enum |
| `suggested_side_mode` | `TEXT` | Nein | `'bilateral'` | `'bilateral' \| 'unilateral_split'` |
| `catalog_version` | `INTEGER` | Nein | `1` | Seed-Version für idempotente App-Updates |

#### `exercise_translations_de`
| Spalte | SQLite | Null | Default | Constraints & Semantik |
|---|---|---|---|---|
| `exercise_id` | `TEXT PK` | Nein | — | FK `exercise_catalog(id) ON DELETE CASCADE` |
| `name_de` | `TEXT` | Nein | — | Deutscher Primärname |
| `aliases_de` | `TEXT` | Nein | `''` | Deutsche Synonyme / Abkürzungen |
| `instructions_de_json` | `TEXT` | Nein | `'[]'` | Deutsche Schrittanleitung (`CHECK json_valid`) |

### 3.2 Dual-Folded Deutsche FTS5-Suchtabellen (`exercises_fts`, `food_items_fts`)

`unicode61 remove_diacritics 2` bildet Umlaute (`ä→a`, `ö→o`, `ü→u`) ab, **nicht** jedoch `ß → ss` oder `ä/ö/ü → ae/oe/ue`. Daher indexiert `search_folded` per reinem SQLite-SQL **beide** Varianten parallel (`(ß/ẞ→ss)` + `' '` + `(ß/ẞ→ss, ä/Ä→ae, ö/Ö→oe, ü/Ü→ue)`), sodass *„Süßkartoffel“*, *„Susskartoffel“* und *„Suesskartoffel“* bzw. *„Großmutter“* und *„Grossmutter“* gleichermaßen treffen. App-Suchstrings escapen in jedem Token zuerst `"` → `""` und formulieren doppelt-gequotete Präfix-Tokens (`"tok"*`), um FTS5-Syntaxfehler bei `12"`, `T-Bar`, `0,33l`, `90°` oder `NOT/AND/OR` auszuschließen; enthält ein Query-Token `ß`/`ẞ`, wird es optional per `("tok"* OR "folded_tok"*)` (`ß/ẞ→ss`) erweitert, damit auch gemischte/Schweizer DB-Einträge (*„Weissbrot“*, *„Sueßkartoffel“*) treffen. Bei einem `catalog_version`-Update aktualisiert `trg_ex_cat_au` (sowie `seedExercises()` über `exercise_translations_de`) `exercises_fts` automatisch.

```sql
-- 1. Übungen-FTS5 (vereint Katalog DE+EN & eigene Übungen)
CREATE VIRTUAL TABLE exercises_fts USING fts5(
  exercise_key UNINDEXED,
  source UNINDEXED,        -- 'catalog' | 'custom'
  user_id UNINDEXED,       -- '' für Katalog, user_id für custom_exercises
  name_de,
  name_en,
  aliases,
  equipment,
  muscles_text,
  search_folded,
  tokenize='unicode61 remove_diacritics 2'
);

-- Katalog-Trigger (auf exercise_translations_de + exercise_catalog)
CREATE TRIGGER trg_ex_de_ai AFTER INSERT ON exercise_translations_de BEGIN
  INSERT INTO exercises_fts(exercise_key, source, user_id, name_de, name_en, aliases, equipment, muscles_text, search_folded)
  SELECT c.id, 'catalog', '', NEW.name_de, c.name_en, NEW.aliases_de, c.equipment,
         c.primary_muscles_json || ' ' || c.secondary_muscles_json,
         replace(replace(NEW.name_de || ' ' || NEW.aliases_de || ' ' || c.name_en, 'ß', 'ss'), 'ẞ', 'ss') || ' ' ||
         replace(replace(replace(replace(replace(replace(replace(replace(NEW.name_de || ' ' || NEW.aliases_de, 'ä', 'ae'), 'Ä', 'ae'), 'ö', 'oe'), 'Ö', 'oe'), 'ü', 'ue'), 'Ü', 'ue'), 'ß', 'ss'), 'ẞ', 'ss')
  FROM exercise_catalog c WHERE c.id = NEW.exercise_id;
END;

CREATE TRIGGER trg_ex_de_au AFTER UPDATE ON exercise_translations_de BEGIN
  DELETE FROM exercises_fts WHERE exercise_key = OLD.exercise_id AND source = 'catalog';
  INSERT INTO exercises_fts(exercise_key, source, user_id, name_de, name_en, aliases, equipment, muscles_text, search_folded)
  SELECT c.id, 'catalog', '', NEW.name_de, c.name_en, NEW.aliases_de, c.equipment,
         c.primary_muscles_json || ' ' || c.secondary_muscles_json,
         replace(replace(NEW.name_de || ' ' || NEW.aliases_de || ' ' || c.name_en, 'ß', 'ss'), 'ẞ', 'ss') || ' ' ||
         replace(replace(replace(replace(replace(replace(replace(replace(NEW.name_de || ' ' || NEW.aliases_de, 'ä', 'ae'), 'Ä', 'ae'), 'ö', 'oe'), 'Ö', 'oe'), 'ü', 'ue'), 'Ü', 'ue'), 'ß', 'ss'), 'ẞ', 'ss')
  FROM exercise_catalog c WHERE c.id = NEW.exercise_id;
END;

CREATE TRIGGER trg_ex_de_ad AFTER DELETE ON exercise_translations_de BEGIN
  DELETE FROM exercises_fts WHERE exercise_key = OLD.exercise_id AND source = 'catalog';
END;

CREATE TRIGGER trg_ex_cat_au AFTER UPDATE ON exercise_catalog BEGIN
  DELETE FROM exercises_fts WHERE exercise_key = OLD.id AND source = 'catalog';
  INSERT INTO exercises_fts(exercise_key, source, user_id, name_de, name_en, aliases, equipment, muscles_text, search_folded)
  SELECT NEW.id, 'catalog', '', d.name_de, NEW.name_en, d.aliases_de, NEW.equipment,
         NEW.primary_muscles_json || ' ' || NEW.secondary_muscles_json,
         replace(replace(d.name_de || ' ' || d.aliases_de || ' ' || NEW.name_en, 'ß', 'ss'), 'ẞ', 'ss') || ' ' ||
         replace(replace(replace(replace(replace(replace(replace(replace(d.name_de || ' ' || d.aliases_de, 'ä', 'ae'), 'Ä', 'ae'), 'ö', 'oe'), 'Ö', 'oe'), 'ü', 'ue'), 'Ü', 'ue'), 'ß', 'ss'), 'ẞ', 'ss')
  FROM exercise_translations_de d WHERE d.exercise_id = NEW.id;
END;

-- Custom-Exercise-Trigger (Tombstones automatisch aus Index entfernen)
CREATE TRIGGER trg_custom_ex_ai AFTER INSERT ON custom_exercises WHEN NEW.deleted_at IS NULL BEGIN
  INSERT INTO exercises_fts(exercise_key, source, user_id, name_de, name_en, aliases, equipment, muscles_text, search_folded)
  VALUES (
    NEW.id, 'custom', NEW.user_id, NEW.name, '', NEW.aliases, coalesce(NEW.equipment, ''),
    NEW.primary_muscles_json || ' ' || NEW.secondary_muscles_json,
    replace(replace(NEW.name || ' ' || NEW.aliases, 'ß', 'ss'), 'ẞ', 'ss') || ' ' ||
    replace(replace(replace(replace(replace(replace(replace(replace(NEW.name || ' ' || NEW.aliases, 'ä', 'ae'), 'Ä', 'ae'), 'ö', 'oe'), 'Ö', 'oe'), 'ü', 'ue'), 'Ü', 'ue'), 'ß', 'ss'), 'ẞ', 'ss')
  );
END;

CREATE TRIGGER trg_custom_ex_au AFTER UPDATE ON custom_exercises BEGIN
  DELETE FROM exercises_fts WHERE exercise_key = OLD.id AND source = 'custom';
  INSERT INTO exercises_fts(exercise_key, source, user_id, name_de, name_en, aliases, equipment, muscles_text, search_folded)
  SELECT NEW.id, 'custom', NEW.user_id, NEW.name, '', NEW.aliases, coalesce(NEW.equipment, ''),
         NEW.primary_muscles_json || ' ' || NEW.secondary_muscles_json,
         replace(replace(NEW.name || ' ' || NEW.aliases, 'ß', 'ss'), 'ẞ', 'ss') || ' ' ||
         replace(replace(replace(replace(replace(replace(replace(replace(NEW.name || ' ' || NEW.aliases, 'ä', 'ae'), 'Ä', 'ae'), 'ö', 'oe'), 'Ö', 'oe'), 'ü', 'ue'), 'Ü', 'ue'), 'ß', 'ss'), 'ẞ', 'ss')
  WHERE NEW.deleted_at IS NULL;
END;

CREATE TRIGGER trg_custom_ex_ad AFTER DELETE ON custom_exercises BEGIN
  DELETE FROM exercises_fts WHERE exercise_key = OLD.id AND source = 'custom';
END;

-- 2. Lebensmittel-FTS5 (food_items)
CREATE VIRTUAL TABLE food_items_fts USING fts5(
  food_item_id UNINDEXED,
  user_id UNINDEXED,
  name,
  brand,
  search_folded,
  tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER trg_food_ai AFTER INSERT ON food_items WHEN NEW.deleted_at IS NULL BEGIN
  INSERT INTO food_items_fts(food_item_id, user_id, name, brand, search_folded)
  VALUES (
    NEW.id, NEW.user_id, NEW.name, coalesce(NEW.brand, ''),
    replace(replace(NEW.name || ' ' || coalesce(NEW.brand, ''), 'ß', 'ss'), 'ẞ', 'ss') || ' ' ||
    replace(replace(replace(replace(replace(replace(replace(replace(NEW.name || ' ' || coalesce(NEW.brand, ''), 'ä', 'ae'), 'Ä', 'ae'), 'ö', 'oe'), 'Ö', 'oe'), 'ü', 'ue'), 'Ü', 'ue'), 'ß', 'ss'), 'ẞ', 'ss')
  );
END;

CREATE TRIGGER trg_food_au AFTER UPDATE ON food_items BEGIN
  DELETE FROM food_items_fts WHERE food_item_id = OLD.id;
  INSERT INTO food_items_fts(food_item_id, user_id, name, brand, search_folded)
  SELECT NEW.id, NEW.user_id, NEW.name, coalesce(NEW.brand, ''),
         replace(replace(NEW.name || ' ' || coalesce(NEW.brand, ''), 'ß', 'ss'), 'ẞ', 'ss') || ' ' ||
         replace(replace(replace(replace(replace(replace(replace(replace(NEW.name || ' ' || coalesce(NEW.brand, ''), 'ä', 'ae'), 'Ä', 'ae'), 'ö', 'oe'), 'Ö', 'oe'), 'ü', 'ue'), 'Ü', 'ue'), 'ß', 'ss'), 'ẞ', 'ss')
  WHERE NEW.deleted_at IS NULL;
END;

CREATE TRIGGER trg_food_ad AFTER DELETE ON food_items BEGIN
  DELETE FROM food_items_fts WHERE food_item_id = OLD.id;
END;
```

---

## 4. Lokale Sync-Tabellen (nur SQLite — niemals in Supabase)

### 4.1 `sync_outbox`
| Spalte | SQLite | Null | Default | Constraints & Semantik |
|---|---|---|---|---|
| `id` | `TEXT PK` | Nein | — | UUID |
| `user_id` | `TEXT` | Nein | — | Aktiver Nutzer |
| `table_name` | `TEXT` | Nein | — | `CHECK` auf alle 14 synchronisierten Tabellennamen |
| `record_id` | `TEXT` | Nein | — | PK der geänderten Zeile |
| `operation` | `TEXT` | Nein | — | `CHECK (operation IN ('upsert', 'delete'))` |
| `payload_json` | `TEXT` | Nein | — | `CHECK (json_valid(payload_json))` vollständiger Serialisierungs-Snapshot |
| `priority_rank` | `INTEGER` | Nein | — | `CHECK (priority_rank BETWEEN 0 AND 5)` (DAG-Topologie) |
| `available_at_ms` | `INTEGER` | Nein | — | `now + 2500` für schnelle `workout_sets`-Tippänderungen; `now` für strukturelle Events |
| `attempt_count` | `INTEGER` | Nein | `0` | Retry-Zähler |
| `next_retry_at_ms` | `INTEGER` | Nein | `0` | Exponentielles Backoff |
| `last_error` | `TEXT` | Ja | `NULL` | Letzte Fehlermeldung |
| `status` | `TEXT` | Nein | `'pending'` | `CHECK (status IN ('pending', 'in_flight', 'failed_permanent'))` |
| `created_at`, `updated_at` | `INTEGER` | Nein | — | — |

- **Coalescing Index (`2500 ms` Debounce):** `CREATE UNIQUE INDEX uq_sync_outbox_pending ON sync_outbox(user_id, table_name, record_id) WHERE status = 'pending';` (mittels `ON CONFLICT ... DO UPDATE` verschmilzt schnelles Tippen in einen einzelnen Outbox-Eintrag).
- **Drain Index:** `CREATE INDEX idx_sync_outbox_drain ON sync_outbox(user_id, status, priority_rank ASC, available_at_ms ASC, created_at ASC);`

### 4.2 `sync_cursors`
| Spalte | SQLite | Null | Default | Constraints & Semantik |
|---|---|---|---|---|
| `user_id` | `TEXT` | Nein | — | Teil des zusammengesetzten PK |
| `table_name` | `TEXT` | Nein | — | Teil des zusammengesetzten PK (`PRIMARY KEY (user_id, table_name)`) |
| `last_pulled_server_at` | `TEXT` | Ja | `NULL` | Zuletzt verarbeiteter Postgres-`server_synced_at`-ISO-Zeitstempel |
| `last_sync_status` | `TEXT` | Nein | `'idle'` | `CHECK (last_sync_status IN ('idle', 'syncing', 'ok', 'error'))` |
| `last_error` | `TEXT` | Ja | `NULL` | — |
| `updated_at` | `INTEGER` | Nein | — | — |

### 4.3 `syncEngine`-Sortier- & Seed-Invarianten
- **Same-Rank Tombstone-First Sortierung:** Innerhalb desselben Rangs bzw. derselben Tabelle (insbesondere bei partiellen Unique-Indizes wie `workout_sets`, `template_sets`, `workout_sessions`, `training_plans`, `food_items`) sortiert `syncEngine` beim Push Tombstones (`deleted_at IS NOT NULL`) sowie deaktivierte Zeilen (`status <> 'in_progress'`, `is_active = false`) zwingend **vor** aktiven Zeilen (`deleted_at IS NULL`, `status = 'in_progress'`, `is_active = true`), um transiente `23505`/`UNIQUE`-Kollisionen beim Wechsel (`Beidseitig ↔ L | R`, Session-/Plan-Wechsel) auszuschließen.
- **Reinstall-Seed-Reihenfolge:** `seedExercises()` (globaler Katalog `exercise_catalog` + `exercise_translations_de`) läuft zwingend **vor** dem Cloud-Pull (FK-Schutz für `template_exercises`/`session_exercises` bei `PRAGMA foreign_keys = ON`). `seedFoods(userId)` (`food_items` via deterministischer UUIDv5) läuft erst **nach** dem initialen Cloud-Pull mit `INSERT ... ON CONFLICT(id) DO NOTHING`, damit wiederhergestellte `last_used_at`-Werte und Tombstones erhalten bleiben.

---

## 5. Harmonisierter MMKV-v4-Vertrag (`react-native-mmkv` `createMMKV`)

Drei getrennte MMKV-Instanzen isolieren UI-Präferenzen, Nutzer-State und Auth-Tokens sauber und umgehen das `2048`-Byte-Limit von `expo-secure-store`:

| Instanz-ID | Key | Typ | Default | Synced? | Logout | `reset_user_tracking_data()` | `delete_user_account()` | Zweck |
|---|---|---|---|---|---|---|---|---|
| `fitpingi.app-prefs` | `hueAngle` | `number` (`0–359`) | `215` | Nein | Behalten | Behalten | **Reset (`clearAll`)** | Aktiver Akzentfarbton (Kobaltblau `215°`) |
| `fitpingi.app-prefs` | `themePreference` | `'system'\|'light'\|'dark'` | `'system'` | Nein | Behalten | Behalten | **Reset (`clearAll`)** | Theme-Auswahl (`expo-system-ui`) |
| `fitpingi.user-state` | `activeUserId` | `string \| undefined` | `undefined` | Nein | **Clear** (`clearAll`) | **Behalten** | **Clear (`clearAll`)** | Offline-Startprüfung |
| `fitpingi.user-state` | `aiConsentGranted` | `boolean` | `false` | Nein | **Clear** (`clearAll`) | **Remove** (`false`) | **Clear (`clearAll`)** | Einmalige Gemini-Einwilligung |
| `fitpingi.user-state` | `aiConsentTimestampMs` | `number \| undefined` | `undefined` | Nein | **Clear** (`clearAll`) | **Remove** | **Clear (`clearAll`)** | Zeitstempel der Einwilligung |
| `fitpingi.user-state` | `activeSessionId` | `string \| undefined` | `undefined` | Nein | **Clear** (`clearAll`) | **Remove** | **Clear (`clearAll`)** | Schnelles Resume der aktiven Session |
| `fitpingi.user-state` | `activeTimerNotificationId` | `string \| undefined` | `undefined` | Nein | **Clear** (`clearAll`) | **Remove** | **Clear (`clearAll`)** | Lokale `expo-notifications`-ID |
| `fitpingi.auth-session` | Supabase Session Keys | Verschlüsseltes JSON | — | Auth SDK | **Clear** (`signOut` + `clearAll`) | Behalten | **Clear** (`signOut({ scope: 'local' })` + `clearAll`) | `createMMKV({ id: 'fitpingi.auth-session', encryptionKey, encryptionType: 'AES-256' })`; Key-String in `expo-secure-store` strikt `<= 32` UTF-8-Bytes (z. B. 16 CSPRNG-Bytes hex = 32 ASCII-Zeichen oder 24 CSPRNG-Bytes base64 = 32 ASCII-Zeichen — **niemals** 64 Hex / 44 Base64; ohne `encryptionType: 'AES-256'` wirft MMKV v4 ab `> 16` Bytes `std::runtime_error`) |

---

## 6. Supabase RLS, Server-Trigger & `SECURITY DEFINER`-RPCs

### 6.1 Einheitliches RLS- & Watermark-Muster (für alle 14 Nutzertabellen)
```sql
CREATE OR REPLACE FUNCTION public.set_server_synced_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.server_synced_at := clock_timestamp();
  RETURN NEW;
END;
$$;

-- Je Tabelle <tbl> aus den 14 synchronisierten Nutzertabellen:
CREATE INDEX IF NOT EXISTS idx_<tbl>_user_id ON public.<tbl> (user_id);

CREATE TRIGGER trg_<tbl>_server_synced_at
  BEFORE INSERT OR UPDATE ON public.<tbl>
  FOR EACH ROW EXECUTE FUNCTION public.set_server_synced_at();

ALTER TABLE public.<tbl> ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.<tbl> FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.<tbl> TO authenticated;

CREATE POLICY "<tbl>_select_own" ON public.<tbl>
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "<tbl>_insert_own" ON public.<tbl>
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "<tbl>_update_own" ON public.<tbl>
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "<tbl>_delete_own" ON public.<tbl>
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);
```

### 6.2 Zwei gehärtete `SECURITY DEFINER`-RPCs (kein `service_role` im Client)
```sql
-- 1. Trainings- & Ernährungsdaten zurücksetzen (Account & Profilziele bleiben erhalten)
CREATE OR REPLACE FUNCTION public.reset_user_tracking_data()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000';
  END IF;

  DELETE FROM public.workout_sets        WHERE user_id = v_uid;
  DELETE FROM public.session_exercises   WHERE user_id = v_uid;
  DELETE FROM public.workout_sessions    WHERE user_id = v_uid;
  DELETE FROM public.plan_overrides      WHERE user_id = v_uid;
  DELETE FROM public.plan_revision_slots WHERE user_id = v_uid;
  DELETE FROM public.plan_revisions      WHERE user_id = v_uid;
  DELETE FROM public.training_plans      WHERE user_id = v_uid;
  DELETE FROM public.template_sets       WHERE user_id = v_uid;
  DELETE FROM public.template_exercises  WHERE user_id = v_uid;
  DELETE FROM public.workout_templates   WHERE user_id = v_uid;
  DELETE FROM public.custom_exercises    WHERE user_id = v_uid;
  DELETE FROM public.nutrition_entries   WHERE user_id = v_uid;
  DELETE FROM public.food_items          WHERE user_id = v_uid;
END;
$$;

REVOKE ALL ON FUNCTION public.reset_user_tracking_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_user_tracking_data() TO authenticated;

-- 2. Account & alle Daten endgültig löschen (ON DELETE CASCADE über auth.users)
CREATE OR REPLACE FUNCTION public.delete_user_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000';
  END IF;

  DELETE FROM auth.users WHERE id = v_uid;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_user_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_user_account() TO authenticated;
```
> **Pflichtablauf auf dem Client (alle 3 Lifecycle-Aktionen in `src/sync/accountActions.ts`):**
> 1. **`logout()`:** Prüft ausstehende `sync_outbox`-Zeilen (Warnhinweis bei `pending > 0`) → bricht geplante lokale Timer-Notification (`activeTimerNotificationId`) ab → `await supabase.auth.signOut()` → löscht alle **14** SQLite-Nutzertabellen in topologischer Reihenfolge **`Rang 5 → 0`** innerhalb `withTransactionAsync()` + leert `sync_outbox` & `sync_cursors` → ruft `clearAll()` auf `fitpingi.user-state` und `fitpingi.auth-session` auf (`fitpingi.app-prefs` + `exercise_catalog`/`exercise_translations_de` bleiben erhalten).
> 2. **`resetTrackingData()`:** Erfordert Online-Verbindung und ruft RPC `reset_user_tracking_data()` auf → bricht geplante lokale Timer-Notification (`activeTimerNotificationId`) ab → löscht die **13** SQLite-Tracking-Tabellen in **`Rang 5 → 0`** innerhalb `withTransactionAsync()` + löscht `sync_outbox`- & `sync_cursors`-Zeilen für genau diese 13 Tracking-Tabellen (**`profiles` bleibt erhalten!**) → entfernt aus `fitpingi.user-state` **ausschließlich** die 4 Keys (`aiConsentGranted`, `aiConsentTimestampMs`, `activeSessionId`, `activeTimerNotificationId`) und **behält `activeUserId`** → re-seeded Basis-Lebensmittel via `INSERT ... ON CONFLICT(id) DO NOTHING`.
> 3. **`deleteAccount()`:** Ruft RPC `delete_user_account()` auf → **`await supabase.auth.signOut({ scope: 'local' })`** (ein globales `signOut()` liefert `401 Invalid user`, da `auth.users` bereits gelöscht ist) → bricht geplante Timer-Notification ab → löscht alle **14** SQLite-Nutzertabellen (`Rang 5 → 0`) + `sync_outbox` + `sync_cursors` → ruft `clearAll()` auf **allen 3** MMKV-Instanzen (`fitpingi.app-prefs`, `fitpingi.user-state`, `fitpingi.auth-session`) auf.

---

## 7. Datenexport-Spezifikation (JSON + 5-CSV-`.zip`)

Exportiert werden ausschließlich aktive Datensätze (`deleted_at IS NULL`):
- **JSON (`fitpingi-export-YYYY-MM-DD.json`):** Gesamtobjekt `{ schema_version: 1, exported_at_utc, app: "fitpingi", user_id, profile, custom_exercises, workout_templates, training_plans, plan_revisions, plan_overrides, workout_sessions, food_items, nutrition_entries }`. Die 5 abhängigen Kind-Tabellen (ebenfalls mit `deleted_at IS NULL`) sind darin verschachtelt eingebettet: `workout_templates[].exercises` (`template_exercises`) inkl. `.sets` (`template_sets`), `plan_revisions[].slots` (`plan_revision_slots`) sowie `workout_sessions[].exercises` (`session_exercises`) inkl. `.sets` (`workout_sets`).
- **CSV-`.zip` (`fitpingi-export-YYYY-MM-DD.zip`):** UTF-8 RFC-4180 CSVs mit Header-Zeile:
  1. `profile.csv`: `id,user_id,display_name,height_cm,weight_kg,birth_date,birth_date_precision,mifflin_variant,activity_level,activity_factor,goal_type,goal_offset_kcal,calorie_target_kcal,is_calorie_manual_override,protein_g,carbs_g,fat_g,is_protein_fixed,is_carbs_fixed,is_fat_fixed,default_warmup_rest_sec,default_working_rest_sec,default_dropset_rest_sec,default_failure_rest_sec,updated_at_iso`
  2. `workouts.csv`: `session_id,logical_date,title,status,template_id,plan_revision_id,plan_slot_index,started_at_iso,completed_at_iso,notes`
  3. `workout_sets.csv`: `set_id,session_id,logical_date,exercise_sort_order,exercise_name,exercise_source,catalog_exercise_id,custom_exercise_id,load_mode,side_mode,coupling_mode,set_number,side,set_type,weight_kg,reps,rest_seconds_override,is_completed,completed_at_iso`
  4. `plan_overrides.csv`: `override_id,training_plan_id,revision_id,logical_date,override_type,origin_date,shift_days,swapped_with_date,target_slot_index,target_template_id,shift_batch_id,reverted_at_iso,created_at_iso`
  5. `nutrition.csv`: `entry_id,logical_date,logged_at_iso,food_item_id,item_name,brand,amount_value,amount_unit,grams_equivalent,kcal,protein_g,carbs_g,fat_g,source,verification_status`

---

## 8. Konzeptioneller Anhang: Phase 3 Social (NICHT in Phase 1 anlegen!)

> **STRIKTE ABGRENZUNG (`/plan` & `plan-final.md` §Setup 1, §Out of Scope):** Keine der nachfolgenden 5 Tabellen darf in Phase-1-SQLite- oder Supabase-Migrationen angelegt werden. Private Kerntabellen (`profiles`, `workout_sessions`, `workout_sets`, `nutrition_entries`, `food_items`) bleiben dauerhaft streng privat (`(select auth.uid()) = user_id`); Freundeszugriffe entstehen erst in Phase 3 über explizit opt-in befüllte Projektionen:

1. **`friendships` (Konzeptionell):** `id uuid PK`, `requester_id uuid FK auth.users`, `addressee_id uuid FK auth.users`, `status text ('pending' | 'accepted' | 'blocked')`, `created_at`, `updated_at`; Unique-Index auf `(least(requester_id, addressee_id), greatest(requester_id, addressee_id))`.
2. **`shared_daily_summaries` (Konzeptionelle Projektion):** `(user_id, logical_date) PK`, `calories_consumed`, `protein_g`, `carbs_g`, `fat_g`, `workout_completed boolean`, `share_macros_enabled boolean`, `updated_at`. Lesezugriff per RLS ausschließlich für akzeptierte Freunde bei aktivierter Tagesfreigabe.
3. **`shared_activity_events` (Konzeptionelle Projektion):** `id uuid PK`, `user_id uuid`, `event_type ('workout_completed' | 'pr_achieved' | 'goal_reached')`, `logical_date`, `payload_json jsonb` (zusammengefasste Metadaten ohne private Roh-Satztabellen), `created_at`.
4. **`active_workout_sessions` (Konzeptionelle Live-Opt-In-Projektion — strikt getrennt von Phase-1-`workout_sessions`):** `user_id uuid PK`, `session_id uuid`, `current_exercise_name text`, `current_set_index int`, `total_sets int`, `target_weight_kg double precision`, `target_reps int`, `started_at timestamptz`, `is_live_shared boolean`, `updated_at`. Gekoppelt mit Supabase Realtime für „Anfeuern“-Reaktionen.
5. **`stories` (+ `story_views`, Konzeptionell 24h-Stories):** `id uuid PK`, `user_id uuid`, `story_type ('photo' | 'text')`, `storage_object_path text` (privater Supabase Storage Bucket), `background_token text`, `overlay_json jsonb` (Workout-Summary / 15er-Muskel-SVG-Heatmap / Makro-Ring), `caption text`, `created_at timestamptz`, `expires_at timestamptz DEFAULT (now() + interval '24 hours')` (Bereinigung via `pg_cron` + Storage-Cleanup).
