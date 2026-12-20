-- Fitpingi Phase 1 MVP Core Schema (Supabase PostgreSQL)
-- Strictly 14 private user-scoped tables ordered in FK-DAG Rank 0 -> 5.
-- Excludes SQLite-only catalog tables, FTS5 virtual tables, local sync tables,
-- and any later-phase features.

-- ============================================================================
-- Server-side Pull Watermark Trigger Function
-- ============================================================================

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

-- ============================================================================
-- Rank 0: profiles
-- ============================================================================

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY NOT NULL,
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NULL,
  height_cm double precision NULL CHECK (height_cm IS NULL OR (height_cm > 0 AND height_cm <= 300)),
  weight_kg double precision NULL CHECK (weight_kg IS NULL OR (weight_kg > 0 AND weight_kg <= 500)),
  birth_date date NULL,
  birth_date_precision text NOT NULL DEFAULT 'full' CHECK (birth_date_precision IN ('full', 'year')),
  mifflin_variant text NOT NULL DEFAULT 'unspecified' CHECK (mifflin_variant IN ('male', 'female', 'unspecified')),
  activity_level text NOT NULL DEFAULT 'moderate' CHECK (activity_level IN ('sedentary', 'light', 'moderate', 'active', 'very_active', 'custom')),
  activity_factor double precision NOT NULL DEFAULT 1.55 CHECK (activity_factor >= 1.0 AND activity_factor <= 3.0),
  goal_type text NOT NULL DEFAULT 'maintain' CHECK (goal_type IN ('lose', 'maintain', 'gain')),
  goal_offset_kcal integer NOT NULL DEFAULT 0,
  calorie_target_kcal integer NULL CHECK (calorie_target_kcal IS NULL OR calorie_target_kcal >= 0),
  is_calorie_manual_override boolean NOT NULL DEFAULT false,
  protein_g integer NULL CHECK (protein_g IS NULL OR protein_g >= 0),
  carbs_g integer NULL CHECK (carbs_g IS NULL OR carbs_g >= 0),
  fat_g integer NULL CHECK (fat_g IS NULL OR fat_g >= 0),
  is_protein_fixed boolean NOT NULL DEFAULT false,
  is_carbs_fixed boolean NOT NULL DEFAULT false,
  is_fat_fixed boolean NOT NULL DEFAULT false,
  default_warmup_rest_sec integer NOT NULL DEFAULT 120 CHECK (default_warmup_rest_sec >= 0),
  default_working_rest_sec integer NOT NULL DEFAULT 120 CHECK (default_working_rest_sec >= 0),
  default_dropset_rest_sec integer NOT NULL DEFAULT 60 CHECK (default_dropset_rest_sec >= 0),
  default_failure_rest_sec integer NOT NULL DEFAULT 150 CHECK (default_failure_rest_sec >= 0),
  onboarding_completed_at timestamptz NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz NULL,
  server_synced_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- Rank 1: custom_exercises, workout_templates, training_plans, food_items
-- ============================================================================

CREATE TABLE public.custom_exercises (
  id uuid PRIMARY KEY NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) > 0),
  aliases text NOT NULL DEFAULT '',
  equipment text NULL,
  primary_muscles text[] NOT NULL CHECK (
    primary_muscles <@ ARRAY[
      'chest','front_delts','side_delts','rear_delts','lats','upper_back','lower_back',
      'biceps','triceps','forearms','abs','glutes','quads','hamstrings','calves'
    ]::text[] AND cardinality(primary_muscles) >= 1
  ),
  secondary_muscles text[] NOT NULL DEFAULT '{}' CHECK (
    secondary_muscles <@ ARRAY[
      'chest','front_delts','side_delts','rear_delts','lats','upper_back','lower_back',
      'biceps','triceps','forearms','abs','glutes','quads','hamstrings','calves'
    ]::text[]
  ),
  default_load_mode text NOT NULL DEFAULT 'external_weight' CHECK (default_load_mode IN ('external_weight', 'weighted_bodyweight', 'bodyweight', 'assisted_bodyweight')),
  default_side_mode text NOT NULL DEFAULT 'bilateral' CHECK (default_side_mode IN ('bilateral', 'unilateral_split')),
  default_coupling_mode text NOT NULL DEFAULT 'both' CHECK (default_coupling_mode IN ('both', 'weight_only', 'reps_only', 'none')),
  notes text NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz NULL,
  server_synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_custom_exercises_user ON public.custom_exercises (user_id) WHERE deleted_at IS NULL;

CREATE TABLE public.workout_templates (
  id uuid PRIMARY KEY NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) > 0),
  description text NULL,
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz NULL,
  server_synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_workout_templates_user ON public.workout_templates (user_id) WHERE deleted_at IS NULL;

CREATE TABLE public.training_plans (
  id uuid PRIMARY KEY NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) > 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz NULL,
  server_synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_training_plans_one_active ON public.training_plans (user_id) WHERE is_active = true AND deleted_at IS NULL;

CREATE TABLE public.food_items (
  id uuid PRIMARY KEY NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  seed_key text NULL,
  barcode text NULL,
  name text NOT NULL CHECK (length(trim(name)) > 0),
  brand text NULL,
  kcal_per_100 double precision NOT NULL CHECK (kcal_per_100 >= 0),
  protein_per_100 double precision NOT NULL CHECK (protein_per_100 >= 0),
  carbs_per_100 double precision NOT NULL CHECK (carbs_per_100 >= 0),
  fat_per_100 double precision NOT NULL CHECK (fat_per_100 >= 0),
  unit_base text NOT NULL DEFAULT '100g' CHECK (unit_base IN ('100g', '100ml')),
  serving_name text NULL,
  serving_size_base_units double precision NULL CHECK (serving_size_base_units IS NULL OR serving_size_base_units > 0),
  source text NOT NULL CHECK (source IN ('seed', 'open_food_facts', 'manual', 'ai')),
  verification_status text NOT NULL CHECK (verification_status IN ('verified', 'unverified_estimate')),
  last_used_at timestamptz NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz NULL,
  server_synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_food_items_user_barcode ON public.food_items (user_id, barcode) WHERE barcode IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_food_items_user_seed ON public.food_items (user_id, seed_key) WHERE seed_key IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX idx_food_items_recent ON public.food_items (user_id, last_used_at DESC) WHERE deleted_at IS NULL;

-- ============================================================================
-- Rank 2: template_exercises, plan_revisions, nutrition_entries
-- ============================================================================

CREATE TABLE public.template_exercises (
  id uuid PRIMARY KEY NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  template_id uuid NOT NULL REFERENCES public.workout_templates(id) ON DELETE CASCADE,
  exercise_source text NOT NULL CHECK (exercise_source IN ('catalog', 'custom')),
  catalog_exercise_id text NULL,
  custom_exercise_id uuid NULL REFERENCES public.custom_exercises(id),
  sort_order integer NOT NULL CHECK (sort_order >= 0),
  default_load_mode text NOT NULL DEFAULT 'external_weight' CHECK (default_load_mode IN ('external_weight', 'weighted_bodyweight', 'bodyweight', 'assisted_bodyweight')),
  default_side_mode text NOT NULL DEFAULT 'bilateral' CHECK (default_side_mode IN ('bilateral', 'unilateral_split')),
  default_coupling_mode text NOT NULL DEFAULT 'both' CHECK (default_coupling_mode IN ('both', 'weight_only', 'reps_only', 'none')),
  rest_seconds integer NULL CHECK (rest_seconds IS NULL OR rest_seconds >= 0),
  side_switch_rest_seconds integer NOT NULL DEFAULT 0 CHECK (side_switch_rest_seconds >= 0),
  notes text NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz NULL,
  server_synced_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (exercise_source = 'catalog' AND catalog_exercise_id IS NOT NULL AND custom_exercise_id IS NULL)
    OR (exercise_source = 'custom' AND custom_exercise_id IS NOT NULL AND catalog_exercise_id IS NULL)
  )
);

CREATE INDEX idx_template_exercises_order ON public.template_exercises (template_id, sort_order) WHERE deleted_at IS NULL;

CREATE TABLE public.plan_revisions (
  id uuid PRIMARY KEY NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  training_plan_id uuid NOT NULL REFERENCES public.training_plans(id) ON DELETE CASCADE,
  revision_number integer NOT NULL CHECK (revision_number >= 1),
  effective_from_date date NOT NULL,
  cycle_start_date date NOT NULL,
  planned_time_local text NULL CHECK (planned_time_local IS NULL OR planned_time_local ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  cycle_length_days integer NOT NULL CHECK (cycle_length_days >= 1),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz NULL,
  server_synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_plan_revisions_number ON public.plan_revisions (training_plan_id, revision_number) WHERE deleted_at IS NULL;
CREATE INDEX idx_plan_revisions_lookup ON public.plan_revisions (training_plan_id, effective_from_date DESC, revision_number DESC) WHERE deleted_at IS NULL;

CREATE TABLE public.nutrition_entries (
  id uuid PRIMARY KEY NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  food_item_id uuid NULL REFERENCES public.food_items(id) ON DELETE SET NULL,
  item_name text NOT NULL CHECK (length(trim(item_name)) > 0),
  brand_snapshot text NULL,
  amount_value double precision NOT NULL CHECK (amount_value > 0),
  amount_unit text NOT NULL CHECK (amount_unit IN ('g', 'ml', 'serving')),
  grams_equivalent double precision NULL CHECK (grams_equivalent IS NULL OR grams_equivalent >= 0),
  kcal double precision NOT NULL CHECK (kcal >= 0),
  protein_g double precision NOT NULL CHECK (protein_g >= 0),
  carbs_g double precision NOT NULL CHECK (carbs_g >= 0),
  fat_g double precision NOT NULL CHECK (fat_g >= 0),
  source text NOT NULL CHECK (source IN ('seed', 'open_food_facts', 'manual', 'ai')),
  verification_status text NOT NULL CHECK (verification_status IN ('verified', 'unverified_estimate')),
  logged_at timestamptz NOT NULL,
  logical_date date NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz NULL,
  server_synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_nutrition_entries_day ON public.nutrition_entries (user_id, logical_date, logged_at ASC) WHERE deleted_at IS NULL;

-- ============================================================================
-- Rank 3: template_sets, plan_revision_slots, plan_overrides, workout_sessions
-- ============================================================================

CREATE TABLE public.template_sets (
  id uuid PRIMARY KEY NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  template_exercise_id uuid NOT NULL REFERENCES public.template_exercises(id) ON DELETE CASCADE,
  set_number integer NOT NULL CHECK (set_number >= 1),
  side text NOT NULL DEFAULT 'both' CHECK (side IN ('both', 'left', 'right')),
  set_type text NOT NULL DEFAULT 'working' CHECK (set_type IN ('warmup', 'working', 'dropset', 'failure')),
  target_weight_kg double precision NULL CHECK (target_weight_kg IS NULL OR target_weight_kg >= 0),
  target_reps integer NULL CHECK (target_reps IS NULL OR target_reps >= 0),
  rest_seconds_override integer NULL CHECK (rest_seconds_override IS NULL OR rest_seconds_override >= 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz NULL,
  server_synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_template_sets_active_slot ON public.template_sets (template_exercise_id, set_number, side) WHERE deleted_at IS NULL;

CREATE TABLE public.plan_revision_slots (
  id uuid PRIMARY KEY NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_revision_id uuid NOT NULL REFERENCES public.plan_revisions(id) ON DELETE CASCADE,
  slot_index integer NOT NULL CHECK (slot_index >= 0),
  slot_type text NOT NULL CHECK (slot_type IN ('workout', 'rest')),
  template_id uuid NULL REFERENCES public.workout_templates(id),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz NULL,
  server_synced_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (slot_type = 'workout' AND template_id IS NOT NULL)
    OR (slot_type = 'rest' AND template_id IS NULL)
  )
);

CREATE UNIQUE INDEX uq_plan_revision_slots_idx ON public.plan_revision_slots (plan_revision_id, slot_index) WHERE deleted_at IS NULL;

CREATE TABLE public.plan_overrides (
  id uuid PRIMARY KEY NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  training_plan_id uuid NOT NULL REFERENCES public.training_plans(id) ON DELETE CASCADE,
  revision_id uuid NOT NULL REFERENCES public.plan_revisions(id) ON DELETE CASCADE,
  logical_date date NOT NULL,
  override_type text NOT NULL CHECK (override_type IN ('auto_shift', 'manual_shift', 'missed', 'skipped', 'swap', 'pull_forward')),
  origin_date date NULL,
  shift_days integer NULL,
  swapped_with_date date NULL,
  target_slot_index integer NULL CHECK (target_slot_index IS NULL OR target_slot_index >= 0),
  target_template_id uuid NULL REFERENCES public.workout_templates(id),
  shift_batch_id uuid NULL,
  reverted_at timestamptz NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz NULL,
  server_synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_plan_overrides_active ON public.plan_overrides (training_plan_id, logical_date) WHERE deleted_at IS NULL AND reverted_at IS NULL;

CREATE TABLE public.workout_sessions (
  id uuid PRIMARY KEY NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  template_id uuid NULL REFERENCES public.workout_templates(id) ON DELETE SET NULL,
  plan_revision_id uuid NULL REFERENCES public.plan_revisions(id) ON DELETE SET NULL,
  plan_slot_index integer NULL CHECK (plan_slot_index IS NULL OR plan_slot_index >= 0),
  title text NOT NULL,
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'discarded')),
  started_at timestamptz NOT NULL,
  logical_date date NOT NULL,
  completed_at timestamptz NULL,
  timer_ends_at_ms bigint NULL,
  timer_total_seconds integer NULL CHECK (timer_total_seconds IS NULL OR timer_total_seconds >= 0),
  -- Soft-UUID intentionally WITHOUT FK to Rank-5 workout_sets to keep DAG acyclic.
  timer_active_set_id uuid NULL,
  timer_kind text NULL CHECK (timer_kind IS NULL OR timer_kind IN ('rest', 'side_switch')),
  notes text NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz NULL,
  server_synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_workout_sessions_one_active ON public.workout_sessions (user_id) WHERE status = 'in_progress' AND deleted_at IS NULL;
CREATE INDEX idx_workout_sessions_user_date ON public.workout_sessions (user_id, logical_date) WHERE deleted_at IS NULL;
CREATE INDEX idx_workout_sessions_user_status_completed ON public.workout_sessions (user_id, status, completed_at DESC) WHERE deleted_at IS NULL;

-- ============================================================================
-- Rank 4: session_exercises
-- ============================================================================

CREATE TABLE public.session_exercises (
  id uuid PRIMARY KEY NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES public.workout_sessions(id) ON DELETE CASCADE,
  exercise_source text NOT NULL CHECK (exercise_source IN ('catalog', 'custom')),
  catalog_exercise_id text NULL,
  custom_exercise_id uuid NULL REFERENCES public.custom_exercises(id),
  exercise_name_snapshot text NOT NULL,
  sort_order integer NOT NULL CHECK (sort_order >= 0),
  load_mode text NOT NULL DEFAULT 'external_weight' CHECK (load_mode IN ('external_weight', 'weighted_bodyweight', 'bodyweight', 'assisted_bodyweight')),
  side_mode text NOT NULL DEFAULT 'bilateral' CHECK (side_mode IN ('bilateral', 'unilateral_split')),
  coupling_mode text NOT NULL DEFAULT 'both' CHECK (coupling_mode IN ('both', 'weight_only', 'reps_only', 'none')),
  rest_seconds integer NULL CHECK (rest_seconds IS NULL OR rest_seconds >= 0),
  side_switch_rest_seconds integer NOT NULL DEFAULT 0 CHECK (side_switch_rest_seconds >= 0),
  notes text NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz NULL,
  server_synced_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (exercise_source = 'catalog' AND catalog_exercise_id IS NOT NULL AND custom_exercise_id IS NULL)
    OR (exercise_source = 'custom' AND custom_exercise_id IS NOT NULL AND catalog_exercise_id IS NULL)
  )
);

CREATE INDEX idx_session_exercises_order ON public.session_exercises (session_id, sort_order) WHERE deleted_at IS NULL;
CREATE INDEX idx_session_exercises_user_catalog ON public.session_exercises (user_id, catalog_exercise_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_session_exercises_user_custom ON public.session_exercises (user_id, custom_exercise_id) WHERE deleted_at IS NULL;

-- ============================================================================
-- Rank 5: workout_sets
-- ============================================================================

CREATE TABLE public.workout_sets (
  id uuid PRIMARY KEY NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_exercise_id uuid NOT NULL REFERENCES public.session_exercises(id) ON DELETE CASCADE,
  set_number integer NOT NULL CHECK (set_number >= 1),
  side text NOT NULL DEFAULT 'both' CHECK (side IN ('both', 'left', 'right')),
  set_type text NOT NULL DEFAULT 'working' CHECK (set_type IN ('warmup', 'working', 'dropset', 'failure')),
  weight_kg double precision NULL CHECK (weight_kg IS NULL OR weight_kg >= 0),
  reps integer NULL CHECK (reps IS NULL OR reps >= 0),
  rest_seconds_override integer NULL CHECK (rest_seconds_override IS NULL OR rest_seconds_override >= 0),
  is_completed boolean NOT NULL DEFAULT false,
  completed_at timestamptz NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz NULL,
  server_synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_workout_sets_active_slot ON public.workout_sets (session_exercise_id, set_number, side) WHERE deleted_at IS NULL;

-- ============================================================================
-- Per-table User Indexes, Watermark Indexes, Triggers, Grants & Strict RLS
-- (14 tables x 4 policies = 56 policies)
-- ============================================================================

-- 1. profiles
CREATE INDEX IF NOT EXISTS idx_profiles_user_id ON public.profiles (user_id);
CREATE INDEX IF NOT EXISTS idx_profiles_user_server_synced ON public.profiles (user_id, server_synced_at, id);
CREATE TRIGGER trg_profiles_server_synced_at
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_server_synced_at();
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.profiles FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.profiles TO authenticated;
CREATE POLICY "profiles_select_own" ON public.profiles
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "profiles_insert_own" ON public.profiles
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "profiles_delete_own" ON public.profiles
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

-- 2. custom_exercises
CREATE INDEX IF NOT EXISTS idx_custom_exercises_user_id ON public.custom_exercises (user_id);
CREATE INDEX IF NOT EXISTS idx_custom_exercises_user_server_synced ON public.custom_exercises (user_id, server_synced_at, id);
CREATE TRIGGER trg_custom_exercises_server_synced_at
  BEFORE INSERT OR UPDATE ON public.custom_exercises
  FOR EACH ROW EXECUTE FUNCTION public.set_server_synced_at();
ALTER TABLE public.custom_exercises ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.custom_exercises FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.custom_exercises TO authenticated;
CREATE POLICY "custom_exercises_select_own" ON public.custom_exercises
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "custom_exercises_insert_own" ON public.custom_exercises
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "custom_exercises_update_own" ON public.custom_exercises
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "custom_exercises_delete_own" ON public.custom_exercises
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

-- 3. workout_templates
CREATE INDEX IF NOT EXISTS idx_workout_templates_user_id ON public.workout_templates (user_id);
CREATE INDEX IF NOT EXISTS idx_workout_templates_user_server_synced ON public.workout_templates (user_id, server_synced_at, id);
CREATE TRIGGER trg_workout_templates_server_synced_at
  BEFORE INSERT OR UPDATE ON public.workout_templates
  FOR EACH ROW EXECUTE FUNCTION public.set_server_synced_at();
ALTER TABLE public.workout_templates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workout_templates FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workout_templates TO authenticated;
CREATE POLICY "workout_templates_select_own" ON public.workout_templates
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "workout_templates_insert_own" ON public.workout_templates
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "workout_templates_update_own" ON public.workout_templates
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "workout_templates_delete_own" ON public.workout_templates
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

-- 4. training_plans
CREATE INDEX IF NOT EXISTS idx_training_plans_user_id ON public.training_plans (user_id);
CREATE INDEX IF NOT EXISTS idx_training_plans_user_server_synced ON public.training_plans (user_id, server_synced_at, id);
CREATE TRIGGER trg_training_plans_server_synced_at
  BEFORE INSERT OR UPDATE ON public.training_plans
  FOR EACH ROW EXECUTE FUNCTION public.set_server_synced_at();
ALTER TABLE public.training_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.training_plans FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.training_plans TO authenticated;
CREATE POLICY "training_plans_select_own" ON public.training_plans
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "training_plans_insert_own" ON public.training_plans
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "training_plans_update_own" ON public.training_plans
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "training_plans_delete_own" ON public.training_plans
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

-- 5. food_items
CREATE INDEX IF NOT EXISTS idx_food_items_user_id ON public.food_items (user_id);
CREATE INDEX IF NOT EXISTS idx_food_items_user_server_synced ON public.food_items (user_id, server_synced_at, id);
CREATE TRIGGER trg_food_items_server_synced_at
  BEFORE INSERT OR UPDATE ON public.food_items
  FOR EACH ROW EXECUTE FUNCTION public.set_server_synced_at();
ALTER TABLE public.food_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.food_items FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.food_items TO authenticated;
CREATE POLICY "food_items_select_own" ON public.food_items
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "food_items_insert_own" ON public.food_items
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "food_items_update_own" ON public.food_items
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "food_items_delete_own" ON public.food_items
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

-- 6. template_exercises
CREATE INDEX IF NOT EXISTS idx_template_exercises_user_id ON public.template_exercises (user_id);
CREATE INDEX IF NOT EXISTS idx_template_exercises_user_server_synced ON public.template_exercises (user_id, server_synced_at, id);
CREATE TRIGGER trg_template_exercises_server_synced_at
  BEFORE INSERT OR UPDATE ON public.template_exercises
  FOR EACH ROW EXECUTE FUNCTION public.set_server_synced_at();
ALTER TABLE public.template_exercises ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.template_exercises FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.template_exercises TO authenticated;
CREATE POLICY "template_exercises_select_own" ON public.template_exercises
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "template_exercises_insert_own" ON public.template_exercises
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "template_exercises_update_own" ON public.template_exercises
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "template_exercises_delete_own" ON public.template_exercises
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

-- 7. plan_revisions
CREATE INDEX IF NOT EXISTS idx_plan_revisions_user_id ON public.plan_revisions (user_id);
CREATE INDEX IF NOT EXISTS idx_plan_revisions_user_server_synced ON public.plan_revisions (user_id, server_synced_at, id);
CREATE TRIGGER trg_plan_revisions_server_synced_at
  BEFORE INSERT OR UPDATE ON public.plan_revisions
  FOR EACH ROW EXECUTE FUNCTION public.set_server_synced_at();
ALTER TABLE public.plan_revisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.plan_revisions FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.plan_revisions TO authenticated;
CREATE POLICY "plan_revisions_select_own" ON public.plan_revisions
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "plan_revisions_insert_own" ON public.plan_revisions
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "plan_revisions_update_own" ON public.plan_revisions
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "plan_revisions_delete_own" ON public.plan_revisions
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

-- 8. nutrition_entries
CREATE INDEX IF NOT EXISTS idx_nutrition_entries_user_id ON public.nutrition_entries (user_id);
CREATE INDEX IF NOT EXISTS idx_nutrition_entries_user_server_synced ON public.nutrition_entries (user_id, server_synced_at, id);
CREATE TRIGGER trg_nutrition_entries_server_synced_at
  BEFORE INSERT OR UPDATE ON public.nutrition_entries
  FOR EACH ROW EXECUTE FUNCTION public.set_server_synced_at();
ALTER TABLE public.nutrition_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.nutrition_entries FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.nutrition_entries TO authenticated;
CREATE POLICY "nutrition_entries_select_own" ON public.nutrition_entries
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "nutrition_entries_insert_own" ON public.nutrition_entries
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "nutrition_entries_update_own" ON public.nutrition_entries
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "nutrition_entries_delete_own" ON public.nutrition_entries
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

-- 9. template_sets
CREATE INDEX IF NOT EXISTS idx_template_sets_user_id ON public.template_sets (user_id);
CREATE INDEX IF NOT EXISTS idx_template_sets_user_server_synced ON public.template_sets (user_id, server_synced_at, id);
CREATE TRIGGER trg_template_sets_server_synced_at
  BEFORE INSERT OR UPDATE ON public.template_sets
  FOR EACH ROW EXECUTE FUNCTION public.set_server_synced_at();
ALTER TABLE public.template_sets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.template_sets FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.template_sets TO authenticated;
CREATE POLICY "template_sets_select_own" ON public.template_sets
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "template_sets_insert_own" ON public.template_sets
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "template_sets_update_own" ON public.template_sets
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "template_sets_delete_own" ON public.template_sets
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

-- 10. plan_revision_slots
CREATE INDEX IF NOT EXISTS idx_plan_revision_slots_user_id ON public.plan_revision_slots (user_id);
CREATE INDEX IF NOT EXISTS idx_plan_revision_slots_user_server_synced ON public.plan_revision_slots (user_id, server_synced_at, id);
CREATE TRIGGER trg_plan_revision_slots_server_synced_at
  BEFORE INSERT OR UPDATE ON public.plan_revision_slots
  FOR EACH ROW EXECUTE FUNCTION public.set_server_synced_at();
ALTER TABLE public.plan_revision_slots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.plan_revision_slots FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.plan_revision_slots TO authenticated;
CREATE POLICY "plan_revision_slots_select_own" ON public.plan_revision_slots
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "plan_revision_slots_insert_own" ON public.plan_revision_slots
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "plan_revision_slots_update_own" ON public.plan_revision_slots
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "plan_revision_slots_delete_own" ON public.plan_revision_slots
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

-- 11. plan_overrides
CREATE INDEX IF NOT EXISTS idx_plan_overrides_user_id ON public.plan_overrides (user_id);
CREATE INDEX IF NOT EXISTS idx_plan_overrides_user_server_synced ON public.plan_overrides (user_id, server_synced_at, id);
CREATE TRIGGER trg_plan_overrides_server_synced_at
  BEFORE INSERT OR UPDATE ON public.plan_overrides
  FOR EACH ROW EXECUTE FUNCTION public.set_server_synced_at();
ALTER TABLE public.plan_overrides ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.plan_overrides FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.plan_overrides TO authenticated;
CREATE POLICY "plan_overrides_select_own" ON public.plan_overrides
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "plan_overrides_insert_own" ON public.plan_overrides
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "plan_overrides_update_own" ON public.plan_overrides
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "plan_overrides_delete_own" ON public.plan_overrides
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

-- 12. workout_sessions
CREATE INDEX IF NOT EXISTS idx_workout_sessions_user_id ON public.workout_sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_workout_sessions_user_server_synced ON public.workout_sessions (user_id, server_synced_at, id);
CREATE TRIGGER trg_workout_sessions_server_synced_at
  BEFORE INSERT OR UPDATE ON public.workout_sessions
  FOR EACH ROW EXECUTE FUNCTION public.set_server_synced_at();
ALTER TABLE public.workout_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workout_sessions FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workout_sessions TO authenticated;
CREATE POLICY "workout_sessions_select_own" ON public.workout_sessions
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "workout_sessions_insert_own" ON public.workout_sessions
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "workout_sessions_update_own" ON public.workout_sessions
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "workout_sessions_delete_own" ON public.workout_sessions
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

-- 13. session_exercises
CREATE INDEX IF NOT EXISTS idx_session_exercises_user_id ON public.session_exercises (user_id);
CREATE INDEX IF NOT EXISTS idx_session_exercises_user_server_synced ON public.session_exercises (user_id, server_synced_at, id);
CREATE TRIGGER trg_session_exercises_server_synced_at
  BEFORE INSERT OR UPDATE ON public.session_exercises
  FOR EACH ROW EXECUTE FUNCTION public.set_server_synced_at();
ALTER TABLE public.session_exercises ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.session_exercises FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.session_exercises TO authenticated;
CREATE POLICY "session_exercises_select_own" ON public.session_exercises
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "session_exercises_insert_own" ON public.session_exercises
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "session_exercises_update_own" ON public.session_exercises
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "session_exercises_delete_own" ON public.session_exercises
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

-- 14. workout_sets
CREATE INDEX IF NOT EXISTS idx_workout_sets_user_id ON public.workout_sets (user_id);
CREATE INDEX IF NOT EXISTS idx_workout_sets_user_server_synced ON public.workout_sets (user_id, server_synced_at, id);
CREATE TRIGGER trg_workout_sets_server_synced_at
  BEFORE INSERT OR UPDATE ON public.workout_sets
  FOR EACH ROW EXECUTE FUNCTION public.set_server_synced_at();
ALTER TABLE public.workout_sets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workout_sets FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workout_sets TO authenticated;
CREATE POLICY "workout_sets_select_own" ON public.workout_sets
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "workout_sets_insert_own" ON public.workout_sets
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "workout_sets_update_own" ON public.workout_sets
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "workout_sets_delete_own" ON public.workout_sets
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);
