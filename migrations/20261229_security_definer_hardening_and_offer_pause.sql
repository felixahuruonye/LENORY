-- Final Phase 1 SECURITY DEFINER boundary review and rewards-provider pause.
-- The 94 public functions currently pinned to search_path=public all read
-- public objects and public CREATE is not granted to anon/authenticated.
-- Listing pg_temp after public prevents a temporary schema from shadowing
-- those objects while preserving their existing public-qualified resolution.
DO $migration$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) AS identity_args
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.prosecdef
      AND COALESCE(p.proconfig, ARRAY[]::text[]) @> ARRAY['search_path=public']
  LOOP
    EXECUTE format(
      'ALTER FUNCTION %I.%I(%s) SET search_path = public, pg_temp',
      r.nspname, r.proname, r.identity_args
    );
  END LOOP;
END
$migration$;

-- Third-party reward/offer tasks are not part of LENORY AI chat. Keep their
-- discovery, launch and click-recording RPCs unavailable to client roles.
REVOKE EXECUTE ON FUNCTION public.get_available_tasks()
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.start_offer_task(uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.record_task_click(text, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.record_task_click_v2(text, text, text, text)
  FROM PUBLIC, anon, authenticated;

-- Do not expose provider configuration (including future credentials or
-- launch templates) directly through PostgREST to browser roles.
REVOKE ALL PRIVILEGES ON TABLE public.task_provider_config
  FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS "Anyone can view enabled provider config"
  ON public.task_provider_config;

-- Defence in depth: every external provider stays paused until an appropriate
-- age-eligibility policy is verified and the feature is reviewed again.
UPDATE public.task_provider_config
SET enabled = false,
    maintenance_mode = true
WHERE enabled IS DISTINCT FROM false
   OR maintenance_mode IS DISTINCT FROM true;
