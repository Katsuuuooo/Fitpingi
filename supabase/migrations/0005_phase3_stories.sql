-- Fitpingi Phase 3.2: 24h Stories (Photo & Text), Views, Story Cheers,
-- Private Storage Bucket (`fitpingi-stories`), and Automatic `pg_cron` Expiry Cleanup.
--
-- PRIVACY INVARIANT:
-- Private core tables remain strictly `(select auth.uid()) = user_id`.
-- Stories are visible ONLY to the owner and accepted friends while `expires_at > now()`.

-- 1. Stories table (24h expiry default)
CREATE TABLE IF NOT EXISTS public.stories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  story_type text NOT NULL CHECK (story_type IN ('photo', 'text')),
  storage_object_path text,
  background_token text NOT NULL DEFAULT 'monochrome_dark'
    CHECK (background_token IN ('monochrome_dark', 'monochrome_light', 'accent_subtle', 'accent_solid')),
  overlay_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  caption text CHECK (caption IS NULL OR char_length(caption) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  CHECK (
    (story_type = 'photo' AND storage_object_path IS NOT NULL)
    OR (story_type = 'text')
  )
);

CREATE INDEX IF NOT EXISTS idx_stories_user_expires
  ON public.stories (user_id, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_stories_expires_at
  ON public.stories (expires_at);

-- 2. Story Views ("Gesehen"-Tracking)
CREATE TABLE IF NOT EXISTS public.story_views (
  story_id uuid NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  viewer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  viewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, viewer_id)
);

CREATE INDEX IF NOT EXISTS idx_story_views_viewer
  ON public.story_views (viewer_id, story_id);

-- 3. Story Cheers (Quick-Anfeuern reactions inside Story Viewer)
CREATE TABLE IF NOT EXISTS public.story_cheers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id uuid NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  icon_key text NOT NULL DEFAULT 'flame' CHECK (icon_key IN ('flame', 'zap', 'trophy')),
  message text NOT NULL CHECK (char_length(trim(message)) BETWEEN 1 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (sender_id <> recipient_id)
);

CREATE INDEX IF NOT EXISTS idx_story_cheers_recipient
  ON public.story_cheers (recipient_id, created_at DESC);

-- 4. Enable Row Level Security
ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_cheers ENABLE ROW LEVEL SECURITY;

-- stories policies
DROP POLICY IF EXISTS stories_select ON public.stories;
CREATE POLICY stories_select ON public.stories
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (
      expires_at > now()
      AND public.are_accepted_friends((SELECT auth.uid()), user_id)
    )
  );

DROP POLICY IF EXISTS stories_insert ON public.stories;
CREATE POLICY stories_insert ON public.stories
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS stories_update ON public.stories;
CREATE POLICY stories_update ON public.stories
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS stories_delete ON public.stories;
CREATE POLICY stories_delete ON public.stories
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- story_views policies
DROP POLICY IF EXISTS story_views_select ON public.story_views;
CREATE POLICY story_views_select ON public.story_views
  FOR SELECT TO authenticated
  USING (
    viewer_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.stories s
      WHERE s.id = story_views.story_id
        AND s.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS story_views_insert ON public.story_views;
CREATE POLICY story_views_insert ON public.story_views
  FOR INSERT TO authenticated
  WITH CHECK (
    viewer_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.stories s
      WHERE s.id = story_views.story_id
        AND s.expires_at > now()
        AND (
          s.user_id = (SELECT auth.uid())
          OR public.are_accepted_friends((SELECT auth.uid()), s.user_id)
        )
    )
  );

DROP POLICY IF EXISTS story_views_update ON public.story_views;
CREATE POLICY story_views_update ON public.story_views
  FOR UPDATE TO authenticated
  USING (viewer_id = (SELECT auth.uid()))
  WITH CHECK (viewer_id = (SELECT auth.uid()));

-- story_cheers policies
DROP POLICY IF EXISTS story_cheers_select ON public.story_cheers;
CREATE POLICY story_cheers_select ON public.story_cheers
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IN (sender_id, recipient_id));

DROP POLICY IF EXISTS story_cheers_insert ON public.story_cheers;
CREATE POLICY story_cheers_insert ON public.story_cheers
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = (SELECT auth.uid())
    AND sender_id <> recipient_id
    AND public.are_accepted_friends((SELECT auth.uid()), recipient_id)
    AND EXISTS (
      SELECT 1 FROM public.stories s
      WHERE s.id = story_cheers.story_id
        AND s.user_id = recipient_id
        AND s.expires_at > now()
    )
  );

-- 5. Private Supabase Storage Bucket (`fitpingi-stories`) & Storage RLS
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'fitpingi-stories',
  'fitpingi-stories',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS fitpingi_stories_owner_insert ON storage.objects;
CREATE POLICY fitpingi_stories_owner_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'fitpingi-stories'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

DROP POLICY IF EXISTS fitpingi_stories_owner_delete ON storage.objects;
CREATE POLICY fitpingi_stories_owner_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'fitpingi-stories'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

DROP POLICY IF EXISTS fitpingi_stories_friends_select ON storage.objects;
CREATE POLICY fitpingi_stories_friends_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'fitpingi-stories'
    AND (
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
      OR EXISTS (
        SELECT 1 FROM public.stories s
        WHERE s.storage_object_path = storage.objects.name
          AND s.expires_at > now()
          AND public.are_accepted_friends((SELECT auth.uid()), s.user_id)
      )
    )
  );

-- 6. Automatic 24h Story & Storage Expiry Cleanup (`pg_cron` hourly when available)
CREATE OR REPLACE FUNCTION public.purge_expired_stories()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_deleted_count integer := 0;
  v_paths text[];
BEGIN
  SELECT array_agg(storage_object_path)
  INTO v_paths
  FROM public.stories
  WHERE expires_at <= now()
    AND storage_object_path IS NOT NULL;

  DELETE FROM public.stories
  WHERE expires_at <= now();

  GET DIAGNOSTICS v_deleted_count = ROW_COUNT;

  IF v_paths IS NOT NULL AND array_length(v_paths, 1) > 0 THEN
    DELETE FROM storage.objects
    WHERE bucket_id = 'fitpingi-stories'
      AND name = ANY(v_paths);
  END IF;

  RETURN v_deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_expired_stories() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule('fitpingi_purge_expired_stories')
    WHERE EXISTS (
      SELECT 1 FROM cron.job WHERE jobname = 'fitpingi_purge_expired_stories'
    );
    PERFORM cron.schedule(
      'fitpingi_purge_expired_stories',
      '0 * * * *',
      'SELECT public.purge_expired_stories();'
    );
  END IF;
END $$;

-- 7. Extend lifecycle RPCs so tracking reset & account deletion remove stories + storage objects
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

  DELETE FROM public.story_cheers            WHERE recipient_id = v_uid OR sender_id = v_uid;
  DELETE FROM public.story_views             WHERE viewer_id = v_uid;
  DELETE FROM public.stories                 WHERE user_id = v_uid;
  DELETE FROM storage.objects
    WHERE bucket_id = 'fitpingi-stories'
      AND (storage.foldername(name))[1] = v_uid::text;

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
