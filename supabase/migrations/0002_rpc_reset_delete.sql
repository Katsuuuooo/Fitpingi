-- Fitpingi Hardened Account Lifecycle RPCs (SECURITY DEFINER, no service_role in client)

-- 1. Reset all 13 tracking tables in strict child -> parent order.
--    Preserves public.profiles and auth.users.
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

-- 2. Permanently delete account and all user rows.
--    Explicitly removes child tracking rows and profiles BEFORE deleting auth.users
--    to prevent PostgreSQL 23503 sibling ON DELETE CASCADE ordering violations on
--    NO ACTION FKs targeting Rank-1 custom_exercises and workout_templates.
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
  DELETE FROM public.profiles WHERE user_id = v_uid;
  DELETE FROM auth.users WHERE id = v_uid;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_user_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_user_account() TO authenticated;
