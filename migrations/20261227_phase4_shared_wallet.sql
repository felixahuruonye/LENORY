-- Phase 4 — shared wallet + one-time welcome grant foundation.
-- Safe to run repeatedly. Existing user IDs, balances and Supabase Storage are preserved.
-- Set wallet_settings.welcome_credit_grant_amount only after the V1 welcome amount is approved.

CREATE TABLE IF NOT EXISTS public.user_credits (
  user_id varchar PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  balance integer NOT NULL DEFAULT 0,
  monthly_used integer NOT NULL DEFAULT 0,
  daily_given integer NOT NULL DEFAULT 0,
  last_daily_reset date NOT NULL DEFAULT CURRENT_DATE,
  last_monthly_reset date NOT NULL DEFAULT CURRENT_DATE,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.wallet_settings (
  setting_key text PRIMARY KEY,
  value_int integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.wallet_settings (setting_key, value_int)
VALUES ('welcome_credit_grant_amount', 0)
ON CONFLICT (setting_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.welcome_grants (
  user_id varchar PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  amount integer NOT NULL CHECK (amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.wallet_ledger (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id varchar NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN (
    'welcome_grant', 'credit_purchase', 'usage_debit',
    'admin_adjustment', 'refund', 'migration'
  )),
  amount integer NOT NULL,
  balance_after integer NOT NULL,
  reference text NOT NULL UNIQUE,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS wallet_ledger_user_created_idx
  ON public.wallet_ledger (user_id, created_at DESC);

-- Paystack webhook + browser callback share this idempotency table.
CREATE TABLE IF NOT EXISTS public.processed_payment_references (
  reference text PRIMARY KEY,
  purpose text NOT NULL,
  user_id varchar NOT NULL,
  amount integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_credits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.welcome_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.processed_payment_references ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_credits FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.wallet_settings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.welcome_grants FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.wallet_ledger FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.processed_payment_references FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.user_credits TO authenticated;
GRANT ALL ON TABLE public.user_credits TO service_role;
GRANT ALL ON TABLE public.wallet_settings TO service_role;
GRANT ALL ON TABLE public.welcome_grants TO service_role;
GRANT ALL ON TABLE public.wallet_ledger TO service_role;
GRANT ALL ON TABLE public.processed_payment_references TO service_role;
REVOKE ALL ON SEQUENCE public.wallet_ledger_id_seq FROM PUBLIC, anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.wallet_ledger_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.grant_welcome_credits(p_user_id text, p_amount integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_balance integer := 0;
  v_inserted integer := 0;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    SELECT COALESCE(balance, 0) INTO v_balance
      FROM public.user_credits WHERE user_id = p_user_id;
    RETURN COALESCE(v_balance, 0);
  END IF;

  INSERT INTO public.welcome_grants (user_id, amount)
  VALUES (p_user_id, p_amount)
  ON CONFLICT (user_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN
    SELECT COALESCE(balance, 0) INTO v_balance
      FROM public.user_credits WHERE user_id = p_user_id;
    RETURN COALESCE(v_balance, 0);
  END IF;

  INSERT INTO public.user_credits (
    user_id, balance, monthly_used, daily_given,
    last_daily_reset, last_monthly_reset, updated_at
  )
  VALUES (p_user_id, p_amount, 0, 0, CURRENT_DATE, CURRENT_DATE, now())
  ON CONFLICT (user_id) DO UPDATE
    SET balance = public.user_credits.balance + EXCLUDED.balance,
        updated_at = now()
  RETURNING balance INTO v_balance;

  INSERT INTO public.wallet_ledger (
    user_id, event_type, amount, balance_after, reference, metadata
  )
  VALUES (
    p_user_id, 'welcome_grant', p_amount, v_balance,
    'welcome:' || p_user_id,
    jsonb_build_object('source', 'new_user_profile_insert')
  )
  ON CONFLICT (reference) DO NOTHING;

  RETURN v_balance;
END;
$$;

REVOKE ALL ON FUNCTION public.grant_welcome_credits(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_welcome_credits(text, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.apply_lenory_welcome_grant_on_user_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_amount integer := 0;
BEGIN
  SELECT value_int INTO v_amount
    FROM public.wallet_settings
    WHERE setting_key = 'welcome_credit_grant_amount';

  IF COALESCE(v_amount, 0) > 0 THEN
    PERFORM public.grant_welcome_credits(NEW.id::text, v_amount);
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_lenory_welcome_grant_on_user_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS lenory_welcome_grant_after_user_insert ON public.users;

CREATE TRIGGER lenory_welcome_grant_after_user_insert
AFTER INSERT ON public.users
FOR EACH ROW
EXECUTE FUNCTION public.apply_lenory_welcome_grant_on_user_insert();

-- Rollback (manual, only if Phase 4 is abandoned):
-- DROP TRIGGER IF EXISTS lenory_welcome_grant_after_user_insert ON public.users;
-- DROP FUNCTION IF EXISTS public.apply_lenory_welcome_grant_on_user_insert();
-- DROP FUNCTION IF EXISTS public.grant_welcome_credits(text, integer);
-- DROP TABLE IF EXISTS public.wallet_ledger;
-- DROP TABLE IF EXISTS public.welcome_grants;
-- DROP TABLE IF EXISTS public.wallet_settings;
-- DROP TABLE IF EXISTS public.processed_payment_references;
