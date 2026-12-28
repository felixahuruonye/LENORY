-- Privacy and input-boundary hardening for authenticated SECURITY DEFINER functions.
-- Viewer demographics are suppressed below five people per bucket; caller-owned counters are bounded.

CREATE OR REPLACE FUNCTION public.get_creator_viewer_ages(p_start timestamp with time zone, p_end timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_result jsonb;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('error', 'not_authenticated'); END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('bucket', bucket, 'count', c) ORDER BY
      array_position(ARRAY['13-17','18-24','25-34','35-44','45-54','55+','unspecified'], bucket)), '[]'::jsonb)
  INTO v_result
  FROM (
    SELECT bucket, count(*) AS c FROM (
      SELECT DISTINCT engager_id,
        CASE
          WHEN dob IS NULL THEN 'unspecified'
          WHEN date_part('year', age(dob)) < 18 THEN '13-17'
          WHEN date_part('year', age(dob)) < 25 THEN '18-24'
          WHEN date_part('year', age(dob)) < 35 THEN '25-34'
          WHEN date_part('year', age(dob)) < 45 THEN '35-44'
          WHEN date_part('year', age(dob)) < 55 THEN '45-54'
          ELSE '55+'
        END AS bucket
      FROM (
        SELECT pv.user_id AS engager_id, up.date_of_birth AS dob
        FROM post_views pv JOIN posts p ON p.id = pv.post_id
        LEFT JOIN user_profiles up ON up.id = pv.user_id
        WHERE p.user_id = v_uid AND pv.viewed_at >= p_start AND pv.viewed_at <= p_end AND pv.user_id IS NOT NULL
        UNION
        SELECT pl.user_id, up.date_of_birth
        FROM post_likes pl JOIN posts p ON p.id = pl.post_id
        LEFT JOIN user_profiles up ON up.id = pl.user_id
        WHERE p.user_id = v_uid AND pl.created_at >= p_start AND pl.created_at <= p_end
        UNION
        SELECT pc.user_id, up.date_of_birth
        FROM post_comments pc JOIN posts p ON p.id = pc.post_id
        LEFT JOIN user_profiles up ON up.id = pc.user_id
        WHERE p.user_id = v_uid AND pc.created_at >= p_start AND pc.created_at <= p_end
        UNION
        SELECT f.follower_id, up.date_of_birth
        FROM followers f
        LEFT JOIN user_profiles up ON up.id = f.follower_id
        WHERE f.following_id = v_uid AND f.created_at >= p_start AND f.created_at <= p_end
      ) engagers
    ) tagged
    GROUP BY bucket
    HAVING count(*) >= 5
  ) grouped;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_creator_viewer_genders(p_start timestamp with time zone, p_end timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_result jsonb;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('error', 'not_authenticated'); END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('gender', g, 'count', c) ORDER BY c DESC), '[]'::jsonb) INTO v_result
  FROM (
    SELECT COALESCE(up.gender, 'unspecified') AS g, count(DISTINCT pv.user_id) AS c
    FROM post_views pv
    JOIN posts p ON p.id = pv.post_id
    LEFT JOIN user_profiles up ON up.id = pv.user_id
    WHERE p.user_id = v_uid AND pv.viewed_at >= p_start AND pv.viewed_at <= p_end AND pv.user_id IS NOT NULL
    GROUP BY 1
    HAVING count(DISTINCT pv.user_id) >= 5
  ) s;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_creator_viewer_locations(p_start timestamp with time zone, p_end timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_result jsonb;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('error', 'not_authenticated'); END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('country', country, 'state', state, 'count', c) ORDER BY c DESC), '[]'::jsonb)
  INTO v_result
  FROM (
    SELECT
      COALESCE(up.location_info->>'country', 'Unknown') AS country,
      up.location_info->>'state' AS state,
      count(DISTINCT pv.user_id) AS c
    FROM post_views pv
    JOIN posts p ON p.id = pv.post_id
    LEFT JOIN user_profiles up ON up.id = pv.user_id
    WHERE p.user_id = v_uid AND pv.viewed_at >= p_start AND pv.viewed_at <= p_end AND pv.user_id IS NOT NULL
    GROUP BY 1, 2
    HAVING count(DISTINCT pv.user_id) >= 5
  ) s;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_authenticated_post_view(p_post_id text, p_viewer_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_already_viewed boolean := false;
begin
  if auth.uid() is null or auth.uid() <> p_viewer_id then
    return json_build_object('success', false, 'error', 'Not allowed');
  end if;

  -- Serialize per-user view recording so concurrent duplicate calls cannot inflate view_count.
  PERFORM 1 FROM public.user_profiles WHERE id = p_viewer_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'error', 'Profile not found');
  END IF;

  select exists (
    select 1 from public.post_views
    where post_id = p_post_id and user_id = p_viewer_id
  ) into v_already_viewed;

  if v_already_viewed then
    return json_build_object('success', true, 'charged', false, 'already_viewed', true);
  end if;

  insert into public.post_views (post_id, user_id)
  values (p_post_id, p_viewer_id)
  on conflict do nothing;

  update public.posts
  set view_count = coalesce(view_count, 0) + 1
  where id = p_post_id and status = 'approved';

  if not found then
    return json_build_object('success', false, 'error', 'Post not found');
  end if;

  return json_build_object('success', true, 'charged', false, 'already_viewed', false, 'viewer_earn', 0);
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_task_click_v2(p_provider_id text, p_offer_id text, p_ip text, p_device_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_profile record;
  v_provider record;
  v_is_admin boolean;
  v_ledger_id uuid;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('success', false, 'error', 'not_authenticated'); END IF;
  v_is_admin := public.has_role(v_uid, 'admin'::public.app_role);

  SELECT * INTO v_profile FROM user_profiles WHERE id = v_uid;
  SELECT * INTO v_provider FROM task_provider_config WHERE provider_id = p_provider_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'provider_unavailable');
  END IF;
  IF NOT COALESCE(v_provider.enabled, false) OR COALESCE(v_provider.maintenance_mode, true) THEN
    RETURN jsonb_build_object('success', false, 'error', 'provider_unavailable');
  END IF;

  IF NOT v_is_admin THEN
    IF NOT EXISTS(SELECT 1 FROM task_rules_acceptance WHERE user_id = v_uid) THEN
      RETURN jsonb_build_object('success', false, 'error', 'rules_not_accepted');
    END IF;
    IF v_profile.earning_restricted THEN
      RETURN jsonb_build_object('success', false, 'error', 'earning_restricted');
    END IF;
    IF v_profile.date_of_birth IS NULL THEN
      RETURN jsonb_build_object('success', false, 'error', 'age_required');
    END IF;
    IF date_part('year', age(v_profile.date_of_birth)) < COALESCE(v_provider.min_age, 18) THEN
      RETURN jsonb_build_object('success', false, 'error', 'age_ineligible');
    END IF;
    IF v_provider.country_availability IS NOT NULL AND v_profile.country_code IS NOT NULL
       AND NOT (v_profile.country_code = ANY(v_provider.country_availability)) THEN
      RETURN jsonb_build_object('success', false, 'error', 'country_ineligible');
    END IF;
    IF v_provider.role = 'advertising' THEN
      RETURN jsonb_build_object('success', false, 'error', 'not_a_task_provider');
    END IF;
  END IF;

  INSERT INTO user_ip_log (user_id, ip_address, context) VALUES (v_uid, p_ip, 'task_click');

  INSERT INTO task_ledger (user_id, provider_id, provider_transaction_id, offer_id, country, device_id, ip_address,
    user_reward_percent_applied, platform_margin_percent_applied, fraud_reserve_percent_applied, status)
  VALUES (v_uid, p_provider_id, 'pending-click-' || gen_random_uuid()::text, p_offer_id, v_profile.country_code, p_device_id, p_ip,
    v_provider.user_reward_percent, v_provider.platform_margin_percent, v_provider.fraud_reserve_percent, 'clicked')
  RETURNING id INTO v_ledger_id;

  RETURN jsonb_build_object('success', true, 'click_id', v_ledger_id);
END; $function$;

CREATE OR REPLACE FUNCTION public.record_watch_duration(p_post_id text, p_seconds integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR p_seconds IS NULL OR p_seconds <= 0 THEN
    RETURN;
  END IF;

  UPDATE post_views
  SET watch_duration_seconds = watch_duration_seconds + LEAST(p_seconds, 120)
  WHERE post_id = p_post_id AND user_id = auth.uid();
END;
$function$;

CREATE OR REPLACE FUNCTION public.restrict_chat(p_partner_id uuid, p_days integer DEFAULT 14)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_days integer := GREATEST(1, LEAST(COALESCE(p_days, 14), 90));
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  INSERT INTO public.chat_preferences (user_id, partner_id, is_restricted, restricted_until, updated_at)
  VALUES (v_me, p_partner_id, true, now() + make_interval(days => v_days), now())
  ON CONFLICT (user_id, partner_id) DO UPDATE SET
    is_restricted = true, restricted_until = now() + make_interval(days => v_days), updated_at = now();
  RETURN jsonb_build_object('success', true, 'until', now() + make_interval(days => v_days));
END; $function$;

CREATE OR REPLACE FUNCTION public.set_date_of_birth(p_user_id uuid, p_dob date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_locked_at timestamptz;
  v_is_admin boolean;
BEGIN
  IF auth.uid() IS DISTINCT FROM p_user_id THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_dob IS NULL OR p_dob > (CURRENT_DATE - INTERVAL '13 years') THEN
    RETURN jsonb_build_object('success', false, 'error', 'A valid date of birth for an account holder aged 13 or older is required');
  END IF;
  v_is_admin := public.has_role(auth.uid(), 'admin'::public.app_role);
  SELECT age_locked_at INTO v_locked_at FROM user_profiles WHERE id = p_user_id;
  IF NOT v_is_admin AND v_locked_at IS NOT NULL AND now() < v_locked_at + interval '100 days' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Age can be changed again on ' || to_char(v_locked_at + interval '100 days', 'YYYY-MM-DD'));
  END IF;
  UPDATE user_profiles SET date_of_birth = p_dob, age_locked_at = now() WHERE id = p_user_id;
  RETURN jsonb_build_object('success', true);
END; $function$;

CREATE OR REPLACE FUNCTION public.track_search(search_keyword text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_keyword text := lower(trim(COALESCE(search_keyword, '')));
BEGIN
  IF length(v_keyword) < 1 OR length(v_keyword) > 120 THEN RETURN; END IF;
  INSERT INTO public.search_trends (keyword, search_count, last_search_at)
  VALUES (v_keyword, 1, NOW())
  ON CONFLICT (keyword) DO UPDATE
  SET search_count = search_trends.search_count + 1,
      last_search_at = NOW();
END;
$function$;
