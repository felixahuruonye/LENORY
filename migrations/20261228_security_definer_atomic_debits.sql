-- Serialize profile wallet mutations and first-view monetization to prevent concurrent double debits.

CREATE OR REPLACE FUNCTION public.deduct_voice_credits(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_voice_credits INTEGER;
  v_star_balance INTEGER;
BEGIN
  PERFORM set_config('app.bypass_profile_protection', '1', true);

  IF auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT voice_credits, star_balance INTO v_voice_credits, v_star_balance
  FROM user_profiles WHERE id = p_user_id FOR UPDATE;

  IF v_voice_credits <= 0 THEN
    IF v_star_balance >= 300 THEN
      UPDATE user_profiles
      SET star_balance = star_balance - 300, voice_credits = 50
      WHERE id = p_user_id;
      RETURN jsonb_build_object('success', true, 'recharged', true, 'credits', 50);
    ELSE
      RETURN jsonb_build_object('success', false, 'error', 'Insufficient stars');
    END IF;
  ELSE
    UPDATE user_profiles
    SET voice_credits = voice_credits - 1
    WHERE id = p_user_id;
    RETURN jsonb_build_object('success', true, 'credits', v_voice_credits - 1);
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_post_first_view(p_post_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_viewer uuid := auth.uid();
  v_post record;
  v_already boolean;
  v_stars integer;
  v_star_ngn numeric;
  v_gross numeric;
  v_creator_pct numeric;
  v_musician_pct numeric;
  v_viewer_pct numeric;
  v_platform_pct numeric;
  v_creator_amt numeric;
  v_musician_amt numeric;
  v_viewer_amt numeric;
  v_platform_amt numeric;
  v_musician_id uuid;
  v_viewer_stars integer;
  v_auto_spend boolean;
  v_creator_banned boolean;
  v_creator_level smallint;
BEGIN
  IF v_viewer IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  PERFORM set_config('app.bypass_profile_protection', '1', true);

  -- Serialize first-view charges per viewer to prevent concurrent double debits.
  PERFORM 1 FROM public.user_profiles WHERE id = v_viewer FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'profile_not_found');
  END IF;

  SELECT id, user_id, music_track_id INTO v_post FROM public.posts WHERE id = p_post_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'post_not_found');
  END IF;

  -- self-view: record but do not charge
  IF v_post.user_id = v_viewer THEN
    INSERT INTO public.post_views(post_id, user_id, is_first_view, stars_charged)
    VALUES (p_post_id, v_viewer, true, 0)
    ON CONFLICT (post_id, user_id) DO NOTHING;
    RETURN jsonb_build_object('success', true, 'charged', false, 'reason', 'self_view');
  END IF;

  -- Check if this viewer already viewed this post
  SELECT EXISTS(SELECT 1 FROM public.post_views WHERE post_id = p_post_id AND user_id = v_viewer) INTO v_already;
  IF v_already THEN
    RETURN jsonb_build_object('success', true, 'charged', false, 'first_view', false, 'reason', 'already_viewed');
  END IF;

  -- Read viewer preferences + balance
  SELECT COALESCE(star_balance,0), COALESCE(auto_spend, true)
    INTO v_viewer_stars, v_auto_spend
    FROM public.user_profiles WHERE id = v_viewer;

  v_stars := GREATEST(0, public.get_admin_setting_num('first_view_stars', 1))::integer;

  -- If auto-spend off or insufficient stars → record free first view only
  IF NOT v_auto_spend OR v_viewer_stars < v_stars THEN
    INSERT INTO public.post_views(post_id, user_id, is_first_view, stars_charged)
    VALUES (p_post_id, v_viewer, true, 0)
    ON CONFLICT (post_id, user_id) DO NOTHING;
    RETURN jsonb_build_object('success', true, 'charged', false, 'first_view', true,
      'reason', CASE WHEN NOT v_auto_spend THEN 'auto_spend_off' ELSE 'insufficient_stars' END);
  END IF;

  -- Creator ban check → still record free first view (no charge)
  SELECT COALESCE(earning_banned,false), COALESCE(monetization_level,0)
    INTO v_creator_banned, v_creator_level
    FROM public.user_profiles WHERE id = v_post.user_id;

  IF v_creator_banned OR v_creator_level = 0 THEN
    INSERT INTO public.post_views(post_id, user_id, is_first_view, stars_charged)
    VALUES (p_post_id, v_viewer, true, 0)
    ON CONFLICT (post_id, user_id) DO NOTHING;
    RETURN jsonb_build_object('success', true, 'charged', false, 'first_view', true, 'reason', 'creator_not_monetized');
  END IF;

  -- Compute split
  v_star_ngn := public.get_admin_setting_num('star_to_ngn_rate', 300);
  v_gross := v_stars * v_star_ngn;

  IF v_post.music_track_id IS NOT NULL THEN
    SELECT artist_id INTO v_musician_id FROM public.music_tracks WHERE id = v_post.music_track_id;
    v_creator_pct := public.get_admin_setting_num('split_creator_music_pct', 30);
    v_musician_pct := public.get_admin_setting_num('split_musician_pct', 10);
  ELSE
    v_creator_pct := public.get_admin_setting_num('split_creator_pct', 40);
    v_musician_pct := 0;
  END IF;
  v_viewer_pct := public.get_admin_setting_num('split_viewer_cashback_pct', 35);
  v_platform_pct := public.get_admin_setting_num('split_platform_pct', 25);

  v_creator_amt := v_gross * v_creator_pct / 100;
  v_musician_amt := v_gross * v_musician_pct / 100;
  v_viewer_amt := v_gross * v_viewer_pct / 100;
  v_platform_amt := v_gross * v_platform_pct / 100;

  -- Charge viewer stars
  UPDATE public.user_profiles
     SET star_balance = star_balance - v_stars,
         wallet_balance = COALESCE(wallet_balance,0) + v_viewer_amt,
         updated_at = now()
   WHERE id = v_viewer;

  -- Credit creator wallet
  UPDATE public.user_profiles
     SET wallet_balance = COALESCE(wallet_balance,0) + v_creator_amt,
         total_earned = COALESCE(total_earned,0) + v_creator_amt,
         view_earn_progress = COALESCE(view_earn_progress,0) + 1,
         updated_at = now()
   WHERE id = v_post.user_id;

  -- Credit musician if any
  IF v_musician_id IS NOT NULL AND v_musician_amt > 0 THEN
    UPDATE public.user_profiles
       SET wallet_balance = COALESCE(wallet_balance,0) + v_musician_amt,
           total_earned = COALESCE(total_earned,0) + v_musician_amt,
           updated_at = now()
     WHERE id = v_musician_id;
  END IF;

  -- Log post_view (first)
  INSERT INTO public.post_views(post_id, user_id, is_first_view, stars_charged)
  VALUES (p_post_id, v_viewer, true, v_stars)
  ON CONFLICT (post_id, user_id) DO NOTHING;

  -- Log wallet history entries (used by transaction UI)
  INSERT INTO public.wallet_history(user_id, type, amount, currency, meta) VALUES
    (v_viewer, 'view_charge', -v_stars, 'STARS', jsonb_build_object('post_id', p_post_id)),
    (v_viewer, 'view_cashback', v_viewer_amt, 'NGN', jsonb_build_object('post_id', p_post_id)),
    (v_post.user_id, 'view_earn', v_creator_amt, 'NGN', jsonb_build_object('post_id', p_post_id, 'viewer_id', v_viewer));
  IF v_musician_id IS NOT NULL AND v_musician_amt > 0 THEN
    INSERT INTO public.wallet_history(user_id, type, amount, currency, meta)
    VALUES (v_musician_id, 'music_royalty', v_musician_amt, 'NGN', jsonb_build_object('post_id', p_post_id));
  END IF;

  -- Ledger
  INSERT INTO public.monetization_events(event_type, post_id, viewer_id, creator_id, musician_id, stars_spent, ngn_gross, creator_amount, viewer_cashback, musician_amount, platform_amount, meta)
  VALUES ('first_view', p_post_id, v_viewer, v_post.user_id, v_musician_id, v_stars, v_gross, v_creator_amt, v_viewer_amt, v_musician_amt, v_platform_amt, '{}'::jsonb);

  RETURN jsonb_build_object(
    'success', true,
    'charged', true,
    'first_view', true,
    'stars_spent', v_stars,
    'creator_amount', v_creator_amt,
    'viewer_cashback', v_viewer_amt,
    'musician_amount', v_musician_amt
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.unlock_creator_analytics(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_balance integer;
  v_cost integer := 250;
  v_expires timestamptz := now() + interval '100 days';
BEGIN
  IF auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT star_balance INTO v_balance FROM user_profiles WHERE id = p_user_id FOR UPDATE;
  IF v_balance IS NULL OR v_balance < v_cost THEN
    RETURN jsonb_build_object('success', false, 'error', 'Insufficient stars');
  END IF;

  UPDATE user_profiles SET star_balance = star_balance - v_cost WHERE id = p_user_id;

  INSERT INTO wallet_history (user_id, type, amount, currency, meta)
  VALUES (p_user_id, 'creator_analytics_unlock', -v_cost, 'stars', '{}'::jsonb);

  INSERT INTO creator_analytics_unlocks (user_id, unlocked_at, expires_at)
  VALUES (p_user_id, now(), v_expires)
  ON CONFLICT (user_id) DO UPDATE SET unlocked_at = now(), expires_at = v_expires;

  RETURN jsonb_build_object('success', true, 'expires_at', v_expires);
END;
$function$;

CREATE OR REPLACE FUNCTION public.unlock_post_insights(p_post_id text, p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_balance integer;
  v_cost integer := 25;
  v_expires timestamptz := now() + interval '28 days';
BEGIN
  PERFORM set_config('app.bypass_profile_protection', '1', true);

  IF auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT star_balance INTO v_user_balance FROM user_profiles WHERE id = p_user_id FOR UPDATE;

  IF v_user_balance IS NULL OR v_user_balance < v_cost THEN
    RETURN jsonb_build_object('success', false, 'error', 'Insufficient stars');
  END IF;

  UPDATE user_profiles
  SET star_balance = star_balance - v_cost
  WHERE id = p_user_id;

  INSERT INTO wallet_history (user_id, type, amount, currency, meta)
  VALUES (p_user_id, 'post_insights_unlock', -v_cost, 'stars', jsonb_build_object('post_id', p_post_id));

  INSERT INTO post_insight_unlocks (post_id, user_id, unlocked_at, expires_at)
  VALUES (p_post_id, p_user_id, now(), v_expires)
  ON CONFLICT (post_id, user_id)
  DO UPDATE SET unlocked_at = now(), expires_at = v_expires;

  RETURN jsonb_build_object('success', true, 'expires_at', v_expires);
END;
$function$;

CREATE OR REPLACE FUNCTION public.use_ai_credit(p_user_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ai_credits INTEGER;
  v_star_balance INTEGER;
BEGIN
  PERFORM set_config('app.bypass_profile_protection', '1', true);

  IF auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT ai_credits, star_balance INTO v_ai_credits, v_star_balance
  FROM user_profiles WHERE id = p_user_id FOR UPDATE;

  -- If has AI credits, deduct one
  IF v_ai_credits > 0 THEN
    UPDATE user_profiles SET ai_credits = ai_credits - 1 WHERE id = p_user_id;
    RETURN json_build_object('success', true, 'credits_remaining', v_ai_credits - 1, 'recharged', false);
  END IF;

  -- If no AI credits, try to recharge from stars (100 stars = 250 credits)
  IF v_star_balance >= 100 THEN
    UPDATE user_profiles
    SET star_balance = star_balance - 100,
        ai_credits = 249  -- 250 - 1 (for current use)
    WHERE id = p_user_id;

    INSERT INTO wallet_history (user_id, type, amount, currency, meta)
    VALUES (p_user_id, 'ai_credit_purchase', -100, 'STARS', jsonb_build_object('credits_purchased', 250));

    RETURN json_build_object('success', true, 'credits_remaining', 249, 'recharged', true, 'stars_deducted', 100);
  END IF;

  RETURN json_build_object('success', false, 'error', 'Insufficient stars for AI credits', 'required_stars', 100, 'available_stars', v_star_balance);
END;
$function$;

CREATE OR REPLACE FUNCTION public.use_voice_credit(p_user_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_voice_credits INTEGER;
  v_star_balance INTEGER;
BEGIN
  PERFORM set_config('app.bypass_profile_protection', '1', true);

  IF auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT voice_credits, star_balance INTO v_voice_credits, v_star_balance
  FROM user_profiles WHERE id = p_user_id FOR UPDATE;

  -- If has voice credits, deduct one
  IF v_voice_credits > 0 THEN
    UPDATE user_profiles SET voice_credits = voice_credits - 1 WHERE id = p_user_id;
    RETURN json_build_object('success', true, 'credits_remaining', v_voice_credits - 1, 'recharged', false);
  END IF;

  -- If no voice credits, try to recharge from stars (300 stars = 50 credits)
  IF v_star_balance >= 300 THEN
    UPDATE user_profiles
    SET star_balance = star_balance - 300,
        voice_credits = 49  -- 50 - 1 (for current use)
    WHERE id = p_user_id;

    INSERT INTO wallet_history (user_id, type, amount, currency, meta)
    VALUES (p_user_id, 'voice_credit_purchase', -300, 'STARS', jsonb_build_object('credits_purchased', 50));

    RETURN json_build_object('success', true, 'credits_remaining', 49, 'recharged', true, 'stars_deducted', 300);
  END IF;

  RETURN json_build_object('success', false, 'error', 'Insufficient stars for voice credits', 'required_stars', 300, 'available_stars', v_star_balance);
END;
$function$;
