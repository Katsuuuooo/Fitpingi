-- Fitpingi Phase 3.1: Private Social Projections, Friendships, Live Workout Opt-In & Cheers
--
-- PRIVACY & COLUMN ISOLATION INVARIANT:
-- Private core tables (`profiles`, `workout_sessions`, `workout_sets`,
-- `nutrition_entries`, `food_items`) remain STRICTLY locked to
-- `(select auth.uid()) = user_id`. Friends NEVER read private core tables.
-- All friend access goes exclusively through explicit opt-in projection tables.

-- 1. Social Profiles (handle, invite_code, explicit opt-in sharing flags — ALL OFF by default)
CREATE TABLE IF NOT EXISTS public.social_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  handle text NOT NULL UNIQUE CHECK (handle ~ '^[a-z0-9_]{3,24}$'),
  display_name text NOT NULL CHECK (char_length(trim(display_name)) BETWEEN 1 AND 60),
  invite_code text NOT NULL UNIQUE CHECK (invite_code ~ '^[A-Za-z0-9_-]{8,32}$'),
  share_live_workout_default boolean NOT NULL DEFAULT false,
  share_macros_enabled boolean NOT NULL DEFAULT false,
  share_activity_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Friendships (symmetric uniqueness across requester/addressee pair)
CREATE TABLE IF NOT EXISTS public.friendships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  addressee_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('pending', 'accepted', 'blocked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (requester_id <> addressee_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_friendships_pair
  ON public.friendships (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));

CREATE INDEX IF NOT EXISTS idx_friendships_requester ON public.friendships (requester_id, status);
CREATE INDEX IF NOT EXISTS idx_friendships_addressee ON public.friendships (addressee_id, status);

-- 3. Helper: fast symmetric friendship check (accepted only)
CREATE OR REPLACE FUNCTION public.are_accepted_friends(p_a uuid, p_b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.friendships f
    WHERE f.status = 'accepted'
      AND (
        (f.requester_id = p_a AND f.addressee_id = p_b)
        OR (f.requester_id = p_b AND f.addressee_id = p_a)
      )
  );
$$;

REVOKE ALL ON FUNCTION public.are_accepted_friends(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.are_accepted_friends(uuid, uuid) TO authenticated;

-- 4. Shared Daily Summaries (opt-in macro & workout completion projection)
CREATE TABLE IF NOT EXISTS public.shared_daily_summaries (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  logical_date date NOT NULL,
  calories_consumed integer NOT NULL DEFAULT 0 CHECK (calories_consumed >= 0),
  calorie_target integer CHECK (calorie_target IS NULL OR calorie_target > 0),
  protein_g numeric(6,1) NOT NULL DEFAULT 0 CHECK (protein_g >= 0),
  carbs_g numeric(6,1) NOT NULL DEFAULT 0 CHECK (carbs_g >= 0),
  fat_g numeric(6,1) NOT NULL DEFAULT 0 CHECK (fat_g >= 0),
  workout_completed boolean NOT NULL DEFAULT false,
  share_macros_enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, logical_date)
);

CREATE INDEX IF NOT EXISTS idx_shared_daily_summaries_date
  ON public.shared_daily_summaries (logical_date, user_id);

-- 5. Shared Activity Events (opt-in workout completed, PR achieved, goal reached)
CREATE TABLE IF NOT EXISTS public.shared_activity_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  logical_date date NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('workout_completed', 'pr_achieved', 'goal_reached')),
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 120),
  subtitle text CHECK (subtitle IS NULL OR char_length(subtitle) <= 200),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shared_activity_events_user_created
  ON public.shared_activity_events (user_id, created_at DESC);

-- 6. Active Workout Sessions (opt-in Live Projection — strictly separate from private workout_sessions)
CREATE TABLE IF NOT EXISTS public.active_workout_sessions (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  workout_title text NOT NULL CHECK (char_length(trim(workout_title)) BETWEEN 1 AND 100),
  current_exercise_name text NOT NULL CHECK (char_length(trim(current_exercise_name)) BETWEEN 1 AND 120),
  current_set_index integer NOT NULL DEFAULT 1 CHECK (current_set_index >= 0),
  total_sets integer NOT NULL DEFAULT 0 CHECK (total_sets >= 0),
  side_status_label text NOT NULL DEFAULT 'Beidseitig',
  target_label text NOT NULL DEFAULT '',
  started_at timestamptz NOT NULL,
  is_live_shared boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Workout Cheers ("Anfeuern" reactions during live shared workouts)
CREATE TABLE IF NOT EXISTS public.workout_cheers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL,
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  icon_key text NOT NULL DEFAULT 'flame' CHECK (icon_key IN ('flame', 'zap', 'trophy')),
  message text NOT NULL CHECK (char_length(trim(message)) BETWEEN 1 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (sender_id <> recipient_id)
);

CREATE INDEX IF NOT EXISTS idx_workout_cheers_recipient_created
  ON public.workout_cheers (recipient_id, created_at DESC);

-- 8. Exact Handle / Invite-Code Lookup RPC (prevents open user enumeration)
CREATE OR REPLACE FUNCTION public.find_social_profile_by_handle_or_invite(p_query text)
RETURNS TABLE (
  user_id uuid,
  handle text,
  display_name text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean text := lower(trim(leading '@' from trim(coalesce(p_query, ''))));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000';
  END IF;
  IF char_length(v_clean) < 3 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT sp.user_id, sp.handle, sp.display_name
  FROM public.social_profiles sp
  WHERE sp.user_id <> v_uid
    AND (
      sp.handle = v_clean
      OR lower(sp.invite_code) = v_clean
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.friendships f
      WHERE f.status = 'blocked'
        AND (
          (f.requester_id = v_uid AND f.addressee_id = sp.user_id)
          OR (f.requester_id = sp.user_id AND f.addressee_id = v_uid)
        )
    )
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.find_social_profile_by_handle_or_invite(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_social_profile_by_handle_or_invite(text) TO authenticated;

-- 9. Enable Row Level Security on all Phase 3.1 tables
ALTER TABLE public.social_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_daily_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_activity_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.active_workout_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workout_cheers ENABLE ROW LEVEL SECURITY;

-- social_profiles policies
DROP POLICY IF EXISTS social_profiles_select ON public.social_profiles;
CREATE POLICY social_profiles_select ON public.social_profiles
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.friendships f
      WHERE f.status IN ('pending', 'accepted')
        AND (
          (f.requester_id = (SELECT auth.uid()) AND f.addressee_id = social_profiles.user_id)
          OR (f.addressee_id = (SELECT auth.uid()) AND f.requester_id = social_profiles.user_id)
        )
    )
  );

DROP POLICY IF EXISTS social_profiles_insert ON public.social_profiles;
CREATE POLICY social_profiles_insert ON public.social_profiles
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS social_profiles_update ON public.social_profiles;
CREATE POLICY social_profiles_update ON public.social_profiles
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS social_profiles_delete ON public.social_profiles;
CREATE POLICY social_profiles_delete ON public.social_profiles
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- friendships policies
DROP POLICY IF EXISTS friendships_select ON public.friendships;
CREATE POLICY friendships_select ON public.friendships
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IN (requester_id, addressee_id));

DROP POLICY IF EXISTS friendships_insert ON public.friendships;
CREATE POLICY friendships_insert ON public.friendships
  FOR INSERT TO authenticated
  WITH CHECK (
    requester_id = (SELECT auth.uid())
    AND requester_id <> addressee_id
    AND status = 'pending'
  );

DROP POLICY IF EXISTS friendships_update ON public.friendships;
CREATE POLICY friendships_update ON public.friendships
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) IN (requester_id, addressee_id))
  WITH CHECK (
    (addressee_id = (SELECT auth.uid()) AND status IN ('accepted', 'blocked'))
    OR (requester_id = (SELECT auth.uid()) AND status = 'blocked')
  );

DROP POLICY IF EXISTS friendships_delete ON public.friendships;
CREATE POLICY friendships_delete ON public.friendships
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) IN (requester_id, addressee_id));

-- shared_daily_summaries policies (only visible to accepted friends when explicitly enabled)
DROP POLICY IF EXISTS shared_daily_summaries_select ON public.shared_daily_summaries;
CREATE POLICY shared_daily_summaries_select ON public.shared_daily_summaries
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (
      share_macros_enabled = true
      AND public.are_accepted_friends((SELECT auth.uid()), user_id)
      AND EXISTS (
        SELECT 1 FROM public.social_profiles sp
        WHERE sp.user_id = shared_daily_summaries.user_id
          AND sp.share_macros_enabled = true
      )
    )
  );

DROP POLICY IF EXISTS shared_daily_summaries_write ON public.shared_daily_summaries;
CREATE POLICY shared_daily_summaries_write ON public.shared_daily_summaries
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- shared_activity_events policies (only visible to accepted friends when share_activity_enabled = true)
DROP POLICY IF EXISTS shared_activity_events_select ON public.shared_activity_events;
CREATE POLICY shared_activity_events_select ON public.shared_activity_events
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (
      public.are_accepted_friends((SELECT auth.uid()), user_id)
      AND EXISTS (
        SELECT 1 FROM public.social_profiles sp
        WHERE sp.user_id = shared_activity_events.user_id
          AND sp.share_activity_enabled = true
      )
    )
  );

DROP POLICY IF EXISTS shared_activity_events_write ON public.shared_activity_events;
CREATE POLICY shared_activity_events_write ON public.shared_activity_events
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- active_workout_sessions policies (only visible to accepted friends when is_live_shared = true)
DROP POLICY IF EXISTS active_workout_sessions_select ON public.active_workout_sessions;
CREATE POLICY active_workout_sessions_select ON public.active_workout_sessions
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (
      is_live_shared = true
      AND public.are_accepted_friends((SELECT auth.uid()), user_id)
    )
  );

DROP POLICY IF EXISTS active_workout_sessions_write ON public.active_workout_sessions;
CREATE POLICY active_workout_sessions_write ON public.active_workout_sessions
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- workout_cheers policies (accepted friends only, targeting an actively shared live session)
DROP POLICY IF EXISTS workout_cheers_select ON public.workout_cheers;
CREATE POLICY workout_cheers_select ON public.workout_cheers
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IN (sender_id, recipient_id));

DROP POLICY IF EXISTS workout_cheers_insert ON public.workout_cheers;
CREATE POLICY workout_cheers_insert ON public.workout_cheers
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = (SELECT auth.uid())
    AND sender_id <> recipient_id
    AND public.are_accepted_friends((SELECT auth.uid()), recipient_id)
    AND EXISTS (
      SELECT 1 FROM public.active_workout_sessions aws
      WHERE aws.user_id = recipient_id
        AND aws.session_id = workout_cheers.session_id
        AND aws.is_live_shared = true
    )
  );

DROP POLICY IF EXISTS workout_cheers_delete ON public.workout_cheers;
CREATE POLICY workout_cheers_delete ON public.workout_cheers
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) IN (sender_id, recipient_id));

-- 10. Add live tables to Supabase Realtime publication (idempotent)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'active_workout_sessions'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.active_workout_sessions;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'workout_cheers'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.workout_cheers;
    END IF;
  END IF;
END $$;

-- 11. Extend lifecycle RPCs so tracking reset & account deletion clean Phase 3.1 projections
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

  DELETE FROM public.workout_cheers          WHERE recipient_id = v_uid OR sender_id = v_uid;
  DELETE FROM public.active_workout_sessions WHERE user_id = v_uid;
  DELETE FROM public.shared_activity_events  WHERE user_id = v_uid;
  DELETE FROM public.shared_daily_summaries  WHERE user_id = v_uid;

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

  PERFORM public.reset_user_tracking_data();
  DELETE FROM public.friendships     WHERE requester_id = v_uid OR addressee_id = v_uid;
  DELETE FROM public.social_profiles WHERE user_id = v_uid;
  DELETE FROM public.profiles        WHERE user_id = v_uid;
  DELETE FROM auth.users             WHERE id = v_uid;
END;
$$;
