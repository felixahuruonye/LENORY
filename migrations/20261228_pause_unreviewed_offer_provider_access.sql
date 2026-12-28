-- Pause direct client access to offer-provider discovery/launch until
-- provider age eligibility and category restrictions are enforced server-side.
-- Trusted backend reconciliation can still use service_role.
REVOKE EXECUTE ON FUNCTION public.get_available_tasks()
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.start_offer_task(uuid)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.get_available_tasks() TO service_role;
GRANT EXECUTE ON FUNCTION public.start_offer_task(uuid) TO service_role;
