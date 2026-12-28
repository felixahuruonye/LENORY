-- Enforce verified email across every LENORY product using Supabase Auth.
-- PostgREST rejects unverified authenticated sessions before Data API/RPC calls.
-- Restrictive RLS policies extend the same rule to public tables, Storage and
-- Realtime while preserving existing ownership policies and service-role writes.

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated, authenticator;

CREATE OR REPLACE FUNCTION private.is_verified_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM auth.users AS u
       WHERE u.id = auth.uid() AND u.email_confirmed_at IS NOT NULL
     );
$$;

REVOKE ALL ON FUNCTION private.is_verified_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_verified_user() TO authenticated, authenticator;

CREATE OR REPLACE FUNCTION private.enforce_verified_email()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role text := COALESCE(
    NULLIF(current_setting('request.jwt.claim.role', true), ''),
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  );
BEGIN
  IF v_role = 'authenticated' AND NOT private.is_verified_user() THEN
    RAISE SQLSTATE 'PT403'
      USING MESSAGE = '{"code":"EMAIL_NOT_VERIFIED","message":"Verify your email to continue."}',
            DETAIL = '{"status":403}';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION private.enforce_verified_email() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.enforce_verified_email() TO authenticator;

-- The project had no existing authenticator pre-request hook at audit time.
ALTER ROLE authenticator SET pgrst.db_pre_request = 'private.enforce_verified_email';
NOTIFY pgrst, 'reload config';

-- Restrictive policies combine with existing owner/admin policies using AND.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT n.nspname, c.relname
    FROM pg_class AS c
    JOIN pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND c.relrowsecurity
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', 'verified_email_required', r.nspname, r.relname);
    EXECUTE format(
      'CREATE POLICY %I ON %I.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT private.is_verified_user())) WITH CHECK ((SELECT private.is_verified_user()))',
      'verified_email_required', r.nspname, r.relname
    );
  END LOOP;
END;
$$;

-- Extend the same check to Supabase Storage and Realtime, which do not use
-- PostgREST's db_pre_request hook.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='storage' AND c.relname='objects' AND c.relrowsecurity
  ) THEN
    DROP POLICY IF EXISTS verified_email_required ON storage.objects;
    CREATE POLICY verified_email_required
      ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
      USING ((SELECT private.is_verified_user()))
      WITH CHECK ((SELECT private.is_verified_user()));
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='realtime' AND c.relname='messages' AND c.relrowsecurity
  ) THEN
    DROP POLICY IF EXISTS verified_email_required ON realtime.messages;
    CREATE POLICY verified_email_required
      ON realtime.messages AS RESTRICTIVE FOR ALL TO authenticated
      USING ((SELECT private.is_verified_user()))
      WITH CHECK ((SELECT private.is_verified_user()));
  END IF;
END;
$$;

-- Private verification documents must not have anonymous SELECT/INSERT policies.
UPDATE storage.buckets SET public = false WHERE id = 'verification-documents';
DROP POLICY IF EXISTS "Users can upload verification documents" ON storage.objects;
DROP POLICY IF EXISTS "Users can upload own verification documents" ON storage.objects;
DROP POLICY IF EXISTS "Users can view own verification documents" ON storage.objects;
CREATE POLICY "Users can upload own verification documents"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'verification-documents'
    AND (SELECT private.is_verified_user())
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
CREATE POLICY "Users can view own verification documents"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'verification-documents'
    AND (SELECT private.is_verified_user())
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Replace the three broad upload policies with verified owner-scoped versions.
DROP POLICY IF EXISTS "Users can upload avatars" ON storage.objects;
CREATE POLICY "Verified users upload own legacy avatars"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (SELECT private.is_verified_user())
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Group owners can upload group avatars" ON storage.objects;
CREATE POLICY "Verified group owners upload group avatars"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'group-avatars'
    AND (SELECT private.is_verified_user())
    AND EXISTS (
      SELECT 1 FROM public.groups AS g
      WHERE g.id::text = (storage.foldername(name))[1]
        AND g.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Authenticated users can upload music" ON storage.objects;
CREATE POLICY "Verified users upload own music"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'music'
    AND (SELECT private.is_verified_user())
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Remove inherited PUBLIC/anon EXECUTE from public SECURITY DEFINER functions
-- while retaining explicit user-facing grants and service_role access. Admin RPCs
-- are backend-only; three read-only onboarding lookups remain callable by anon.
DO $$
DECLARE
  r record;
  v_auth boolean;
  v_service boolean;
BEGIN
  FOR r IN
    SELECT
      p.oid,
      p.oid::regprocedure AS signature,
      p.proname,
      EXISTS (
        SELECT 1
        FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) AS a
        JOIN pg_roles AS gr ON gr.oid = a.grantee
        WHERE gr.rolname = 'authenticated'
          AND a.privilege_type = 'EXECUTE'
      ) AS auth_explicit,
      EXISTS (
        SELECT 1
        FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) AS a
        JOIN pg_roles AS gr ON gr.oid = a.grantee
        WHERE gr.rolname = 'service_role'
          AND a.privilege_type = 'EXECUTE'
      ) AS service_explicit
    FROM pg_proc AS p
    JOIN pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef
  LOOP
    -- has_function_privilege() is intentionally not used here: it includes
    -- inherited PUBLIC access and would accidentally re-grant all 71 functions
    -- to authenticated after PUBLIC is revoked.
    v_auth := r.auth_explicit;
    v_service := r.service_explicit;
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.signature);
    -- Administrative RPCs are invoked only through the backend's requireAdmin
    -- routes using service_role; browser sessions must not call them directly.
    IF v_auth
      AND left(r.proname, 6) <> 'admin_'
      AND r.proname NOT IN ('get_available_tasks', 'start_offer_task') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.signature);
    END IF;
    IF v_service THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.signature); END IF;
    IF r.proname IN ('get_public_profile_preview', 'resolve_founder_account', 'resolve_referrer') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon', r.signature);
    END IF;
  END LOOP;
END;
$$;

COMMENT ON FUNCTION public.get_public_profile_preview(text) IS
  'Intentionally anonymous onboarding lookup. Returns public profile fields only; prefix validation prevents broad enumeration.';
COMMENT ON FUNCTION public.resolve_founder_account() IS
  'Intentionally anonymous onboarding lookup. Returns the founder public profile only.';
COMMENT ON FUNCTION public.resolve_referrer(text) IS
  'Intentionally anonymous referral lookup. Returns public profile fields only; prefix validation prevents broad enumeration.';

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles AS ur
    WHERE ur.user_id = _user_id
      AND ur.role = _role
      AND (
        _user_id = auth.uid()
        OR COALESCE(
          NULLIF(current_setting('request.jwt.claim.role', true), ''),
          NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
        ) = 'service_role'
      )
      AND (
        COALESCE(
          NULLIF(current_setting('request.jwt.claim.role', true), ''),
          NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
        ) = 'service_role'
        OR EXISTS (
          SELECT 1 FROM auth.users AS u
          WHERE u.id = auth.uid() AND u.email_confirmed_at IS NOT NULL
        )
      )
  );
$$;

-- Email verification is free and handled by Supabase Auth, not Stars.
CREATE OR REPLACE FUNCTION public.charge_email_verification(p_user_id uuid, p_email text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS DISTINCT FROM p_user_id THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  RETURN jsonb_build_object('success', true, 'charged', false, 'message', 'Email verification is handled by Supabase Auth.');
END;
$$;

-- Bind the legacy two-argument voice debit RPC to auth.uid() and fail closed.
CREATE OR REPLACE FUNCTION public.deduct_voice_credits(p_user_id uuid, p_recharge boolean DEFAULT false)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_credits integer;
  v_stars integer;
BEGIN
  IF auth.uid() IS DISTINCT FROM p_user_id THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  PERFORM set_config('app.bypass_profile_protection', '1', true);

  SELECT COALESCE(voice_credits, 0), COALESCE(star_balance, 0)
    INTO v_credits, v_stars
  FROM public.user_profiles WHERE id = p_user_id FOR UPDATE;

  IF NOT FOUND THEN RETURN -1; END IF;

  IF p_recharge THEN
    IF v_stars < 20 THEN RETURN -1; END IF;
    UPDATE public.user_profiles SET voice_credits = 10, star_balance = star_balance - 20 WHERE id = p_user_id;
    INSERT INTO public.user_notifications (user_id, title, message, type, notification_category)
    VALUES (p_user_id, 'Voice Credits Recharged', '20 Stars deducted. 10 voice recordings added!', 'system', 'billing');
    RETURN 10;
  END IF;

  IF v_credits <= 0 THEN RETURN 0; END IF;
  UPDATE public.user_profiles
  SET voice_credits = GREATEST(0, COALESCE(voice_credits, 0) - 1)
  WHERE id = p_user_id;
  RETURN GREATEST(0, v_credits - 1);
END;
$$;

-- Recompute tip splits inside the trusted tip_post RPC; ignore caller-supplied
-- NGN amounts and percentages.
CREATE OR REPLACE FUNCTION public.record_complete_tip(
  p_post_id text, p_to_user_id uuid, p_stars integer,
  p_source text DEFAULT 'manual'::text,
  p_viewer_ngn numeric DEFAULT 0, p_creator_ngn numeric DEFAULT 0,
  p_musician_ngn numeric DEFAULT 0, p_platform_ngn numeric DEFAULT 0,
  p_rate numeric DEFAULT 300, p_creator_pct numeric DEFAULT 40,
  p_viewer_pct numeric DEFAULT 35, p_platform_pct numeric DEFAULT 25,
  p_musician_pct numeric DEFAULT 0
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_post_owner uuid;
BEGIN
  IF auth.uid() IS NULL THEN RETURN json_build_object('success', false, 'error', 'Not authenticated'); END IF;
  IF p_stars IS NULL OR p_stars < 1 THEN RETURN json_build_object('success', false, 'error', 'Invalid star amount'); END IF;

  SELECT p.user_id INTO v_post_owner
  FROM public.posts AS p
  WHERE p.id = p_post_id AND p.status = 'approved';

  IF NOT FOUND OR v_post_owner IS DISTINCT FROM p_to_user_id THEN
    RETURN json_build_object('success', false, 'error', 'Invalid recipient');
  END IF;

  RETURN public.tip_post(p_post_id, p_stars, COALESCE(NULLIF(p_source, ''), 'manual'));
END;
$$;

-- Read the group fee from the database, lock the group/profile rows, and never
-- trust the client-supplied p_entry_fee value.
CREATE OR REPLACE FUNCTION public.join_group_with_fee(p_group_id text, p_user_id uuid, p_entry_fee integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_balance integer;
  v_owner_id uuid;
  v_owner_share numeric;
  v_entry_fee integer;
  v_suspended boolean;
  v_member_status text;
  v_star_value numeric := 500;
BEGIN
  IF auth.uid() IS DISTINCT FROM p_user_id THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  PERFORM set_config('app.bypass_profile_protection', '1', true);

  SELECT g.owner_id, COALESCE(g.entry_fee_stars, 0), COALESCE(g.is_suspended, false)
    INTO v_owner_id, v_entry_fee, v_suspended
  FROM public.groups AS g WHERE g.id = p_group_id FOR UPDATE;

  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'error', 'Group not found'); END IF;
  IF v_suspended THEN RETURN jsonb_build_object('success', false, 'error', 'This group is unavailable'); END IF;

  SELECT gm.status INTO v_member_status
  FROM public.group_members AS gm
  WHERE gm.group_id = p_group_id AND gm.user_id = p_user_id
  FOR UPDATE;

  IF v_member_status = 'active' THEN RETURN jsonb_build_object('success', true, 'alreadyMember', true); END IF;
  IF v_member_status = 'banned' THEN RETURN jsonb_build_object('success', false, 'error', 'You cannot join this group'); END IF;

  IF v_owner_id = p_user_id THEN v_entry_fee := 0; END IF;

  IF v_entry_fee > 0 THEN
    IF v_owner_id IS NULL THEN RETURN jsonb_build_object('success', false, 'error', 'Group owner is unavailable'); END IF;
    SELECT COALESCE(up.star_balance, 0) INTO v_user_balance
    FROM public.user_profiles AS up WHERE up.id = p_user_id FOR UPDATE;
    IF NOT FOUND OR v_user_balance < v_entry_fee THEN
      RETURN jsonb_build_object('success', false, 'error', 'Insufficient stars');
    END IF;

    v_owner_share := v_entry_fee * v_star_value * 0.80;
    UPDATE public.user_profiles SET star_balance = COALESCE(star_balance, 0) - v_entry_fee WHERE id = p_user_id;
    UPDATE public.user_profiles
    SET wallet_balance = COALESCE(wallet_balance, 0) + v_owner_share,
        total_earned = COALESCE(total_earned, 0) + v_owner_share
    WHERE id = v_owner_id;

    INSERT INTO public.wallet_history (user_id, type, amount, meta)
    VALUES
      (v_owner_id, 'group_fee', v_owner_share, jsonb_build_object('group_id', p_group_id, 'member_id', p_user_id)),
      (p_user_id, 'group_join', -v_entry_fee * v_star_value, jsonb_build_object('group_id', p_group_id));
  END IF;

  IF v_member_status IS NULL THEN
    INSERT INTO public.group_members (group_id, user_id, status) VALUES (p_group_id, p_user_id, 'active');
  ELSE
    UPDATE public.group_members SET status = 'active' WHERE group_id = p_group_id AND user_id = p_user_id;
  END IF;

  UPDATE public.groups SET member_count = COALESCE(member_count, 0) + 1 WHERE id = p_group_id;
  RETURN jsonb_build_object('success', true, 'entryFeeStars', v_entry_fee);
END;
$$;

-- Tighten public UUID-prefix lookups; they return only public profile fields.
CREATE OR REPLACE FUNCTION public.get_public_profile_preview(p_id_prefix text)
RETURNS TABLE(username text, avatar_url text, bio text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT up.username, up.avatar_url, up.bio
  FROM public.user_profiles AS up
  WHERE p_id_prefix ~ '^[0-9a-fA-F-]{6,36}$'
    AND length(p_id_prefix) BETWEEN 6 AND 36
    AND up.id::text LIKE lower(p_id_prefix) || '%'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.resolve_referrer(p_id_prefix text)
RETURNS TABLE(id uuid, username text, avatar_url text, bio text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT up.id, up.username, up.avatar_url, up.bio
  FROM public.user_profiles AS up
  WHERE p_id_prefix ~ '^[0-9a-fA-F-]{6,36}$'
    AND length(p_id_prefix) BETWEEN 6 AND 36
    AND up.id::text LIKE lower(p_id_prefix) || '%'
  LIMIT 1;
$$;

COMMENT ON FUNCTION public.get_public_profile_preview(text) IS
  'Intentionally anonymous onboarding lookup. Returns public profile fields only; prefix validation prevents broad enumeration.';
COMMENT ON FUNCTION public.resolve_founder_account() IS
  'Intentionally anonymous onboarding lookup. Returns the founder public profile only.';
COMMENT ON FUNCTION public.resolve_referrer(text) IS
  'Intentionally anonymous referral lookup. Returns public profile fields only; prefix validation prevents broad enumeration.';
