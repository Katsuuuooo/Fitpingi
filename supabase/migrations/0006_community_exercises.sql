-- Community-shared exercises (visible to all authenticated users, editable only by creator).

CREATE TABLE IF NOT EXISTS public.community_exercises (
  id uuid PRIMARY KEY NOT NULL,
  creator_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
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

CREATE INDEX IF NOT EXISTS idx_community_exercises_active
  ON public.community_exercises (server_synced_at, id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_community_exercises_creator
  ON public.community_exercises (creator_user_id);

DROP TRIGGER IF EXISTS trg_community_exercises_server_synced_at ON public.community_exercises;
CREATE TRIGGER trg_community_exercises_server_synced_at
  BEFORE INSERT OR UPDATE ON public.community_exercises
  FOR EACH ROW EXECUTE FUNCTION public.set_server_synced_at();

ALTER TABLE public.community_exercises ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.community_exercises FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.community_exercises TO authenticated;

CREATE POLICY "community_exercises_select_all_active" ON public.community_exercises
  FOR SELECT TO authenticated
  USING (deleted_at IS NULL OR (select auth.uid()) = creator_user_id);

CREATE POLICY "community_exercises_insert_own" ON public.community_exercises
  FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = creator_user_id);

CREATE POLICY "community_exercises_update_own" ON public.community_exercises
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = creator_user_id)
  WITH CHECK ((select auth.uid()) = creator_user_id);

CREATE POLICY "community_exercises_delete_own" ON public.community_exercises
  FOR DELETE TO authenticated
  USING ((select auth.uid()) = creator_user_id);
