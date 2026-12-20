-- Server-only AI daily rate-limit counter (zero prompt text stored, never synced to client).
CREATE TABLE IF NOT EXISTS public.ai_daily_usage (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_date date NOT NULL,
  request_count integer NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, usage_date)
);

ALTER TABLE public.ai_daily_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ai_daily_usage FROM PUBLIC, anon, authenticated;

-- Atomically checks and increments the authenticated user's daily request counter.
CREATE OR REPLACE FUNCTION public.consume_ai_daily_quota(
  p_daily_limit integer DEFAULT 30
)
RETURNS TABLE(allowed boolean, current_count integer, daily_limit integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := (clock_timestamp() AT TIME ZONE 'UTC')::date;
  v_limit integer := GREATEST(1, LEAST(200, COALESCE(p_daily_limit, 30)));
  v_count integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000';
  END IF;

  INSERT INTO public.ai_daily_usage (user_id, usage_date, request_count, updated_at)
  VALUES (v_uid, v_today, 1, clock_timestamp())
  ON CONFLICT (user_id, usage_date) DO UPDATE
    SET request_count = public.ai_daily_usage.request_count + 1,
        updated_at = clock_timestamp()
    WHERE public.ai_daily_usage.request_count < v_limit
  RETURNING public.ai_daily_usage.request_count INTO v_count;

  IF v_count IS NULL THEN
    SELECT u.request_count INTO v_count
    FROM public.ai_daily_usage u
    WHERE u.user_id = v_uid AND u.usage_date = v_today;

    RETURN QUERY SELECT false, COALESCE(v_count, v_limit), v_limit;
    RETURN;
  END IF;

  RETURN QUERY SELECT true, v_count, v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_ai_daily_quota(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_ai_daily_quota(integer) TO authenticated;
