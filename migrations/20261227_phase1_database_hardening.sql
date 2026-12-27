-- Phase 1 final database hardening.
-- Removes client write access to subscription/role and wallet balances, closes
-- public admin SQL execution, makes the active-user view obey base-table RLS,
-- and restricts SECURITY DEFINER RPCs to the minimum caller roles.

-- Public users: allow self-read and self-edit of non-privileged profile fields only.
DROP POLICY IF EXISTS users_own ON public.users;
DROP POLICY IF EXISTS users_select_own ON public.users;
DROP POLICY IF EXISTS users_update_own_profile ON public.users;
CREATE POLICY users_select_own
  ON public.users FOR SELECT TO authenticated
  USING (id::text = auth.uid()::text);
CREATE POLICY users_update_own_profile
  ON public.users FOR UPDATE TO authenticated
  USING (id::text = auth.uid()::text)
  WITH CHECK (id::text = auth.uid()::text);

REVOKE ALL ON TABLE public.users FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.users TO authenticated;
GRANT UPDATE (first_name, last_name, profile_image_url) ON TABLE public.users TO authenticated;
GRANT ALL ON TABLE public.users TO service_role;

-- Wallet balance is server-owned. Authenticated users can read only their balance.
DROP POLICY IF EXISTS "Service role can do anything" ON public.user_credits;
DROP POLICY IF EXISTS "Users can update their own credits" ON public.user_credits;
DROP POLICY IF EXISTS "Users can read their own credits" ON public.user_credits;
DROP POLICY IF EXISTS "Users can view own credits" ON public.user_credits;
DROP POLICY IF EXISTS user_credits_select_own ON public.user_credits;
CREATE POLICY user_credits_select_own
  ON public.user_credits FOR SELECT TO authenticated
  USING (user_id::text = auth.uid()::text);

REVOKE ALL ON TABLE public.user_credits FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.user_credits TO authenticated;
GRANT ALL ON TABLE public.user_credits TO service_role;

-- The active-user view must apply the caller's base-table RLS policies.
ALTER VIEW public.active_users_view SET (security_invoker = true);
REVOKE ALL ON TABLE public.active_users_view FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.active_users_view TO service_role;

-- Dynamic allowlist for SECURITY DEFINER functions.
-- Default: authenticated + service_role. A short list of intentionally public
-- read/telemetry functions also receives anon. Maintenance, webhook, balance,
-- and admin-SQL functions are service_role-only. Trigger functions are not
-- exposed as callable RPCs.
DO $$
DECLARE
  f record;
  service_only text[] := ARRAY[
    'archive_old_posts',
    'auto_archive_old_posts',
    'backfill_creator_tip_history',
    'credit_offer_completion',
    'deduct_stars_for_service',
    'execute_admin_sql',
    'get_admin_setting_num',
    'increment_post_counter',
    'process_task_postback',
    'purge_expired_private_messages',
    'refund_email_verification',
    'update_post_status'
  ];
  public_read text[] := ARRAY[
    'get_available_tasks',
    'get_public_profile_preview',
    'record_public_post_view',
    'resolve_founder_account',
    'resolve_referrer',
    'track_search'
  ];
BEGIN
  FOR f IN
    SELECT p.oid,
           p.oid::regprocedure::text AS signature,
           p.proname,
           p.prorettype::regtype::text AS return_type,
           pg_get_function_identity_arguments(p.oid) AS identity_args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef
  LOOP
    EXECUTE format(
      'REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role',
      f.signature
    );

    IF f.return_type <> 'trigger' THEN
      IF f.proname = ANY(service_only)
         OR (f.proname = 'deduct_voice_credits' AND f.identity_args = 'p_user_id uuid, p_recharge boolean DEFAULT false') THEN
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.signature);
      ELSE
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f.signature);
        IF f.proname = ANY(public_read) THEN
          EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon', f.signature);
        END IF;
      END IF;
    END IF;
  END LOOP;
END;
$$;

-- Add authenticated caller checks to wallet-moving view RPCs. This prevents a
-- signed-in caller from charging a different viewer or crediting an arbitrary
-- uploader. Row locks serialize duplicate view requests per viewer.
DO $$
DECLARE
  v_definition text;
BEGIN
  v_definition := pg_get_functiondef('public.process_post_view(text,uuid)'::regprocedure);
  IF position('auth.uid() IS DISTINCT FROM p_viewer_id' IN v_definition) = 0 THEN
    v_definition := replace(
      v_definition,
      E'begin\n  perform set_config',
      E'begin\n  IF auth.uid() IS DISTINCT FROM p_viewer_id THEN RAISE EXCEPTION ''Unauthorized''; END IF;\n  PERFORM 1 FROM public.user_profiles WHERE id = p_viewer_id FOR UPDATE;\n  perform set_config'
    );
    IF position('auth.uid() IS DISTINCT FROM p_viewer_id' IN v_definition) = 0 THEN
      RAISE EXCEPTION 'Could not safely patch process_post_view';
    END IF;
    EXECUTE v_definition;
  END IF;

  v_definition := pg_get_functiondef('public.process_story_view(text,uuid)'::regprocedure);
  IF position('auth.uid() IS DISTINCT FROM p_viewer_id' IN v_definition) = 0 THEN
    v_definition := replace(
      v_definition,
      E'BEGIN\n  -- Allow controlled updates',
      E'BEGIN\n  IF auth.uid() IS DISTINCT FROM p_viewer_id THEN RAISE EXCEPTION ''Unauthorized''; END IF;\n  PERFORM 1 FROM public.user_profiles WHERE id = p_viewer_id FOR UPDATE;\n  -- Allow controlled updates'
    );
    IF position('auth.uid() IS DISTINCT FROM p_viewer_id' IN v_definition) = 0 THEN
      RAISE EXCEPTION 'Could not safely patch process_story_view';
    END IF;
    EXECUTE v_definition;
  END IF;

  v_definition := pg_get_functiondef('public.process_paid_view(text,text,uuid,uuid,integer)'::regprocedure);
  IF position('auth.uid() IS DISTINCT FROM p_viewer_id' IN v_definition) = 0 THEN
    v_definition := replace(
      v_definition,
      '  v_viewer_balance integer;',
      E'  v_viewer_balance integer;\\n  v_actual_uploader uuid;\\n  v_actual_price integer;'
    );
    v_definition := replace(
      v_definition,
      E'BEGIN\n  PERFORM set_config',
      E'BEGIN\n  IF auth.uid() IS DISTINCT FROM p_viewer_id THEN RAISE EXCEPTION ''Unauthorized''; END IF;\n  IF p_content_type = ''story'' THEN\n    SELECT user_id, star_price INTO v_actual_uploader, v_actual_price FROM public.user_storylines WHERE id = p_content_id::uuid AND status = ''active'';\n  ELSIF p_content_type = ''post'' THEN\n    SELECT user_id, star_price INTO v_actual_uploader, v_actual_price FROM public.posts WHERE id = p_content_id AND status = ''approved'';\n  ELSE\n    RAISE EXCEPTION ''Invalid content type'';\n  END IF;\n  IF v_actual_uploader IS NULL OR v_actual_uploader IS DISTINCT FROM p_uploader_id THEN RAISE EXCEPTION ''Invalid uploader''; END IF;\n  p_star_price := COALESCE(v_actual_price, 0);\n  PERFORM 1 FROM public.user_profiles WHERE id = p_viewer_id FOR UPDATE;\n  IF EXISTS (SELECT 1 FROM public.view_transactions vt WHERE vt.viewer_id = p_viewer_id AND ((p_content_type = ''story'' AND vt.story_id = p_content_id::uuid) OR (p_content_type = ''post'' AND vt.post_id = p_content_id))) THEN\n    RETURN jsonb_build_object(''success'', true, ''charged'', false, ''already_viewed'', true);\n  END IF;\n  PERFORM set_config'
    );
    IF position('v_actual_uploader' IN v_definition) = 0 OR position('auth.uid() IS DISTINCT FROM p_viewer_id' IN v_definition) = 0 THEN
      RAISE EXCEPTION 'Could not safely patch process_paid_view';
    END IF;
    EXECUTE v_definition;
  END IF;
END;
$$;

-- The overload without a viewer-auth check is intentionally service-only.
REVOKE EXECUTE ON FUNCTION public.deduct_voice_credits(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.deduct_voice_credits(uuid, boolean) TO service_role;
REVOKE EXECUTE ON FUNCTION public.execute_admin_sql(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.execute_admin_sql(text) TO service_role;
