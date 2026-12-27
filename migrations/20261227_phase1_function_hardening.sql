-- Phase 1 follow-up: close remaining unguarded helper RPCs and mutable paths.
-- RLS helper functions remain callable only by authenticated users and bind
-- their user argument to auth.uid().

CREATE OR REPLACE FUNCTION public.is_chat_blocked(_a uuid, _b uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $function$
  SELECT CASE
    WHEN auth.uid() IS NULL OR (auth.uid() <> _a AND auth.uid() <> _b) THEN false
    ELSE EXISTS (
      SELECT 1 FROM public.blocked_users
      WHERE (blocker_id = _a AND blocked_id = _b)
         OR (blocker_id = _b AND blocked_id = _a)
    )
  END;
$function$;

CREATE OR REPLACE FUNCTION public.is_classroom_lecturer(p_classroom_id uuid, p_user_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $function$
  SELECT CASE
    WHEN auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid()::text THEN false
    ELSE EXISTS (
      SELECT 1 FROM public.classroom_members m
      WHERE m.classroom_id = p_classroom_id
        AND m.user_id = auth.uid()::text
        AND m.status = 'active'
        AND m.role IN ('owner', 'co-lecturer')
    )
  END;
$function$;

CREATE OR REPLACE FUNCTION public.is_classroom_member(p_classroom_id uuid, p_user_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $function$
  SELECT CASE
    WHEN auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid()::text THEN false
    ELSE EXISTS (
      SELECT 1 FROM public.classroom_members m
      WHERE m.classroom_id = p_classroom_id
        AND m.user_id = auth.uid()::text
        AND m.status = 'active'
    )
  END;
$function$;

-- Server/trigger operations only: no client-supplied user IDs may mutate these records.
REVOKE EXECUTE ON FUNCTION public.log_tip_histories(uuid, uuid, integer, numeric, numeric, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.log_tip_histories(uuid, uuid, integer, numeric, numeric, text, uuid) TO service_role;

REVOKE EXECUTE ON FUNCTION public.reserve_action_browser_slot(text, text, integer, numeric, integer, integer, integer, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_action_browser_slot(text, text, integer, numeric, integer, integer, integer, numeric) TO service_role;

REVOKE EXECUTE ON FUNCTION public.sync_post_view_count(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_post_view_count(text) TO service_role;

REVOKE EXECUTE ON FUNCTION public.increment_checkin_balance(uuid, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_checkin_balance(uuid, numeric) TO service_role;

-- Resolve the remaining mutable search_path warnings on legacy helpers and trigger functions.
ALTER FUNCTION public.check_auto_withdrawal() SET search_path = public;
ALTER FUNCTION public.check_profile_update_allowed() SET search_path = public;
ALTER FUNCTION public.get_user_device_info(text) SET search_path = public;
ALTER FUNCTION public.handle_balance_transfer() SET search_path = public;
ALTER FUNCTION public.increment_checkin_balance(uuid, numeric) SET search_path = public;
ALTER FUNCTION public.log_balance_changes() SET search_path = public;
ALTER FUNCTION public.log_user_activity() SET search_path = public;
ALTER FUNCTION public.mark_hot_topic() SET search_path = public;
ALTER FUNCTION public.notify_user_events() SET search_path = public;
ALTER FUNCTION public.reward_vip_post() SET search_path = public;
ALTER FUNCTION public.update_updated_at_column() SET search_path = public;
ALTER FUNCTION public.update_user_balance_on_deposit() SET search_path = public;
