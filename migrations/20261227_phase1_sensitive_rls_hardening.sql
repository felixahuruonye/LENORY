-- Phase 1 cross-product RLS review: remove permissive policies from private,
-- financial, moderation and operational tables. Server-side service_role writes
-- continue to work; client access is owner-scoped or admin-role-scoped.

-- Remove broad policies that overrode the intended owner/admin rules.
DROP POLICY IF EXISTS "Allow public access to admin_questions" ON public.admin_questions;
DROP POLICY IF EXISTS "Allow public access to chat_responses" ON public.chat_responses;
DROP POLICY IF EXISTS "Admins can view all disputes" ON public.disputes;
DROP POLICY IF EXISTS "Allow payment operations" ON public.payments;
DROP POLICY IF EXISTS "System can insert balance history" ON public.balance_history;
DROP POLICY IF EXISTS "Users can create chat sessions" ON public.live_chat_sessions;
DROP POLICY IF EXISTS "Users can update own chat sessions" ON public.live_chat_sessions;
DROP POLICY IF EXISTS "Users can view own chat sessions" ON public.live_chat_sessions;
DROP POLICY IF EXISTS "Authenticated can resolve reports" ON public.post_reports;
DROP POLICY IF EXISTS "Authenticated can view all reports" ON public.post_reports;
DROP POLICY IF EXISTS "Admins can manage requests" ON public.review_requests;
DROP POLICY IF EXISTS "Allow admin access to system errors" ON public.system_errors;
DROP POLICY IF EXISTS "Allow task submissions" ON public.task_submissions;
DROP POLICY IF EXISTS "Allow telegram operations" ON public.telegram_messages;
DROP POLICY IF EXISTS "Allow activity logging" ON public.user_activity_logs;
DROP POLICY IF EXISTS "Anyone can read bookmark rows" ON public.user_bookmarks;
DROP POLICY IF EXISTS "Allow users to manage their own checkins" ON public.user_checkins;
DROP POLICY IF EXISTS "Admins can manage user reports" ON public.user_reports;
DROP POLICY IF EXISTS "Admins can view all documents" ON public.verification_documents;
DROP POLICY IF EXISTS "Users can create video jobs" ON public.video_jobs;
DROP POLICY IF EXISTS "Users can view video jobs" ON public.video_jobs;
DROP POLICY IF EXISTS "Admins can manage website content" ON public.website_content;
DROP POLICY IF EXISTS "Admins can manage withdrawal requests" ON public.withdrawal_requests;

-- Admin-only policies must actually check the database admin role.
DROP POLICY IF EXISTS "Admins can manage all questions" ON public.admin_questions;
CREATE POLICY "Admins can manage all questions"
  ON public.admin_questions FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Admins can manage all payments" ON public.payments;
CREATE POLICY "Admins can manage all payments"
  ON public.payments FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Admins can manage all disputes"
  ON public.disputes FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Admins can manage review requests"
  ON public.review_requests FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Admins can view system errors"
  ON public.system_errors FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Admins can manage task submissions"
  ON public.task_submissions FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Admins can manage user reports"
  ON public.user_reports FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Admins can manage verification documents"
  ON public.verification_documents FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Admins can manage website content"
  ON public.website_content FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Admins can manage withdrawal requests"
  ON public.withdrawal_requests FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

-- Owner-only client access to private records. Financial/reward fields remain
-- server-written through service_role, not user-controlled browser inserts.
CREATE POLICY "Users can view own chat responses"
  ON public.chat_responses FOR SELECT TO authenticated
  USING (user_id = auth.uid()::text);
CREATE POLICY "Users can insert own chat responses"
  ON public.chat_responses FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid()::text);

CREATE POLICY "Users can create own live chat sessions"
  ON public.live_chat_sessions FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());
CREATE POLICY "Users can view own live chat sessions"
  ON public.live_chat_sessions FOR SELECT TO authenticated
  USING (user_id = auth.uid());
CREATE POLICY "Users can update own live chat sessions"
  ON public.live_chat_sessions FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can view own task submissions"
  ON public.task_submissions FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Users can view own video jobs"
  ON public.video_jobs FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Users can view own activity logs"
  ON public.user_activity_logs FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Users can view own checkins"
  ON public.user_checkins FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- user_bookmarks already has owner SELECT/INSERT/DELETE policies after the
-- public SELECT policy is removed. balance_history already has owner SELECT;
-- its INSERT path is server-only. telegram_messages is server-only.

-- The verification bucket is private. Objects are stored under <auth.uid()>/<file>.
DROP POLICY IF EXISTS "Users can upload verification documents" ON storage.objects;
DROP POLICY IF EXISTS "Users can view own verification documents" ON storage.objects;
CREATE POLICY "Users can upload own verification documents"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'verification-documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
CREATE POLICY "Users can view own verification documents"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'verification-documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
CREATE POLICY "Admins can access verification documents"
  ON storage.objects FOR ALL TO authenticated
  USING (
    bucket_id = 'verification-documents'
    AND public.has_role(auth.uid(), 'admin'::public.app_role)
  )
  WITH CHECK (
    bucket_id = 'verification-documents'
    AND public.has_role(auth.uid(), 'admin'::public.app_role)
  );


-- SECURITY DEFINER RPC review:
-- These two functions do not need anonymous callers. Their callers are
-- authenticated LENORY users; remove inherited PUBLIC/anon execution.
REVOKE EXECUTE ON FUNCTION public.track_search(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.track_search(text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.record_public_post_view(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_public_post_view(text) TO authenticated;

-- Public profile previews/referral lookup intentionally remain anonymous,
-- but accept only a meaningful UUID prefix to prevent wildcard/short-prefix
-- enumeration of profile records.
CREATE OR REPLACE FUNCTION public.get_public_profile_preview(p_id_prefix text)
RETURNS TABLE(username text, avatar_url text, bio text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT up.username, up.avatar_url, up.bio
  FROM public.user_profiles AS up
  WHERE p_id_prefix ~ '^[0-9a-fA-F-]{8,36}$'
    AND lower(up.id::text) LIKE lower(p_id_prefix) || '%'
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.resolve_referrer(p_id_prefix text)
RETURNS TABLE(id uuid, username text, avatar_url text, bio text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT up.id, up.username, up.avatar_url, up.bio
  FROM public.user_profiles AS up
  WHERE p_id_prefix ~ '^[0-9a-fA-F-]{8,36}$'
    AND lower(up.id::text) LIKE lower(p_id_prefix) || '%'
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.track_search(search_keyword text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_keyword text;
BEGIN
  v_keyword := left(trim(regexp_replace(coalesce(search_keyword, ''), '[[:cntrl:]]', '', 'g')), 120);
  IF v_keyword = '' THEN RETURN; END IF;
  INSERT INTO public.search_trends AS existing (keyword, search_count, last_search_at)
  VALUES (v_keyword, 1, now())
  ON CONFLICT (keyword) DO UPDATE
    SET search_count = existing.search_count + 1,
        last_search_at = now();
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_public_post_view(p_post_id text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.posts WHERE id = p_post_id AND status = 'approved'
  ) THEN
    RETURN json_build_object('success', false, 'error', 'Post not found');
  END IF;
  RETURN json_build_object('success', true, 'counted', false, 'reason', 'login_required_for_profile_view_count');
END;
$function$;

COMMENT ON FUNCTION public.get_available_tasks() IS
  'Intentional anonymous read-only endpoint: returns only enabled public task-provider display configuration, never provider secrets.';
COMMENT ON FUNCTION public.resolve_founder_account() IS
  'Intentional anonymous read-only endpoint: returns the public founder profile only.';
COMMENT ON FUNCTION public.get_public_profile_preview(text) IS
  'Intentional anonymous read-only endpoint: UUID prefix must be at least 8 characters; returns public profile fields only.';
COMMENT ON FUNCTION public.resolve_referrer(text) IS
  'Intentional anonymous read-only referral lookup: UUID prefix must be at least 8 characters; returns public profile fields only.';

-- Keep the two remaining anonymous SECURITY DEFINER functions read-only and
-- schema-qualified; they intentionally expose only public display metadata.
CREATE OR REPLACE FUNCTION public.get_available_tasks()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_result jsonb;
BEGIN
  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_result
  FROM (
    SELECT
      provider_id, display_name, category, featured, min_age, country_availability,
      api_credentials ->> 'launch_url_template' AS launch_url_template,
      COALESCE(api_credentials ->> 'embed_type', 'link') AS embed_type,
      api_credentials ->> 'site_id' AS site_id
    FROM public.task_provider_config
    WHERE enabled = true AND maintenance_mode = false AND category <> 'advertising'
      AND api_credentials ->> 'launch_url_template' IS NOT NULL
    ORDER BY sort_order ASC
  ) AS t;
  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.resolve_founder_account()
RETURNS TABLE(id uuid, username text, avatar_url text, bio text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT up.id, up.username, up.avatar_url, up.bio
  FROM public.user_profiles AS up
  WHERE lower(replace(up.username, ' ', '')) IN (
    'felixahuruonye', 'lenorysocial', 'lenory_social', 'lenory'
  )
  ORDER BY CASE lower(replace(up.username, ' ', ''))
    WHEN 'lenorysocial' THEN 0
    WHEN 'lenory_social' THEN 0
    WHEN 'felixahuruonye' THEN 1
    ELSE 2
  END
  LIMIT 1;
$function$;
