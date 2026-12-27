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

CREATE POLICY "Admins can manage all post reports"
  ON public.post_reports FOR ALL TO authenticated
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
