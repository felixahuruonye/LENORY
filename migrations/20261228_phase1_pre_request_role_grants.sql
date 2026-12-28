-- PostgREST invokes db_pre_request in the effective request role for
-- service-role and anonymous API calls too. The private schema is not exposed
-- through PostgREST, so granting these roles access only enables the hook to
-- run; it does not expose private RPC endpoints.
GRANT USAGE ON SCHEMA private TO anon, authenticated, service_role, authenticator;

GRANT EXECUTE ON FUNCTION private.enforce_verified_email()
  TO anon, authenticated, service_role, authenticator;
