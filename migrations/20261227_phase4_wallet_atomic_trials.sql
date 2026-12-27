-- Phase 4/5: atomic wallet transactions, legacy balance preservation and limited free trials.
-- Additive and safe to re-run. Does not delete or reset existing balances or account history.

ALTER TABLE public.wallet_ledger
  ADD COLUMN IF NOT EXISTS balance_before integer,
  ADD COLUMN IF NOT EXISTS product text NOT NULL DEFAULT 'lenory_ai',
  ADD COLUMN IF NOT EXISTS feature text,
  ADD COLUMN IF NOT EXISTS payment_reference text,
  ADD COLUMN IF NOT EXISTS admin_actor text,
  ADD COLUMN IF NOT EXISTS idempotency_key text;

CREATE UNIQUE INDEX IF NOT EXISTS wallet_ledger_idempotency_key_uidx
  ON public.wallet_ledger (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Import every pre-ledger balance once. The existing user_credits rows remain the
-- live balance source, and the import entry documents the opening balance.
INSERT INTO public.wallet_ledger
  (user_id, event_type, amount, balance_before, balance_after, reference,
   idempotency_key, product, feature, metadata)
SELECT
  uc.user_id,
  'migration',
  uc.balance,
  0,
  uc.balance,
  'legacy-balance:' || uc.user_id,
  'legacy-balance:' || uc.user_id,
  'lenory_ai',
  'legacy_wallet_opening_balance',
  jsonb_build_object('source', 'pre_ledger_user_credits', 'monthly_used_at_import', uc.monthly_used)
FROM public.user_credits AS uc
WHERE uc.balance > 0
ON CONFLICT (reference) DO NOTHING;

-- No welcome grant was approved. Keep the installed trigger inert.
UPDATE public.wallet_settings
SET value_int = 0, updated_at = now()
WHERE setting_key = 'welcome_credit_grant_amount';

-- No tier receives recurring credit refills. Preserve existing balances.
UPDATE public.tier_config
SET daily_add = 0, max_balance = 2147483647, updated_at = now()
WHERE tier IN ('free', 'pro', 'premium');

-- Legacy Premium accounts become Pro while retaining their exact expiry timestamp.
UPDATE public.users
SET subscription_tier = 'pro', updated_at = now()
WHERE lower(coalesce(subscription_tier, '')) = 'premium';

-- Server-owned price catalogue used by Admin > Credit Usage.
CREATE TABLE IF NOT EXISTS public.feature_costs (
  feature text PRIMARY KEY,
  cost integer NOT NULL CHECK (cost >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.feature_costs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.feature_costs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.feature_costs TO service_role;

INSERT INTO public.feature_costs (feature, cost) VALUES
  ('chat_fast_simple', 0),
  ('chat_fast_heavy', 0),
  ('chat_vision_simple', 1),
  ('chat_vision_medium', 3),
  ('chat_vision_heavy', 6),
  ('live_ai_turn_simple', 1),
  ('live_ai_turn_tool', 5)
ON CONFLICT (feature) DO UPDATE
SET cost = EXCLUDED.cost, updated_at = now();

-- Atomic, idempotent wallet mutation. Positive amounts credit; negative amounts debit.
-- The row lock serializes concurrent transactions for a user's wallet. A duplicate
-- reference returns the current balance without applying the transaction again.
CREATE OR REPLACE FUNCTION public.apply_wallet_transaction(
  p_user_id text,
  p_amount integer,
  p_event_type text,
  p_reference text,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_balance integer;
  v_existing public.wallet_ledger%ROWTYPE;
  v_metadata jsonb := COALESCE(p_metadata, '{}'::jsonb);
BEGIN
  IF p_user_id IS NULL OR btrim(p_user_id) = '' THEN
    RAISE EXCEPTION 'user_id is required';
  END IF;
  IF p_reference IS NULL OR btrim(p_reference) = '' THEN
    RAISE EXCEPTION 'idempotency reference is required';
  END IF;
  IF p_amount = 0 THEN
    RAISE EXCEPTION 'transaction amount must not be zero';
  END IF;
  IF p_event_type NOT IN ('credit_purchase', 'usage_debit', 'admin_adjustment', 'refund', 'migration') THEN
    RAISE EXCEPTION 'unsupported wallet event type';
  END IF;
  IF (p_event_type = 'usage_debit' AND p_amount > 0)
     OR (p_event_type IN ('credit_purchase', 'refund', 'migration') AND p_amount < 0) THEN
    RAISE EXCEPTION 'wallet amount sign does not match event type';
  END IF;

  INSERT INTO public.user_credits
    (user_id, balance, monthly_used, daily_given, last_daily_reset, last_monthly_reset, updated_at)
  VALUES
    (p_user_id, 0, 0, 0, CURRENT_DATE, to_char(now(), 'YYYY-MM'), now())
  ON CONFLICT (user_id) DO NOTHING;

  SELECT balance INTO v_balance
  FROM public.user_credits
  WHERE user_id = p_user_id
  FOR UPDATE;

  SELECT * INTO v_existing
  FROM public.wallet_ledger
  WHERE reference = p_reference;

  IF FOUND THEN
    IF v_existing.user_id <> p_user_id
       OR v_existing.amount <> p_amount
       OR v_existing.event_type <> p_event_type THEN
      RAISE EXCEPTION 'wallet idempotency reference conflict';
    END IF;
    RETURN v_balance;
  END IF;

  IF p_amount < 0 AND v_balance < (0 - p_amount) THEN
    RETURN NULL;
  END IF;

  UPDATE public.user_credits
  SET balance = v_balance + p_amount,
      monthly_used = CASE WHEN p_amount < 0 THEN monthly_used + (0 - p_amount) ELSE monthly_used END,
      updated_at = now()
  WHERE user_id = p_user_id;

  INSERT INTO public.wallet_ledger
    (user_id, event_type, amount, balance_before, balance_after, reference,
     idempotency_key, product, feature, payment_reference, admin_actor, metadata)
  VALUES
    (p_user_id, p_event_type, p_amount, v_balance, v_balance + p_amount, p_reference,
     p_reference,
     COALESCE(v_metadata->>'product', 'lenory_ai'),
     v_metadata->>'feature',
     v_metadata->>'payment_reference',
     v_metadata->>'admin_actor',
     v_metadata);

  RETURN v_balance + p_amount;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_wallet_transaction(text, integer, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_wallet_transaction(text, integer, text, text, jsonb) TO service_role;

-- Three separate rolling 28-day Free trial counters: generation, editing and Live AI.
CREATE TABLE IF NOT EXISTS public.feature_trial_usage (
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  feature text NOT NULL CHECK (feature IN ('image_generation', 'image_edit', 'live_ai')),
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  window_started_at timestamptz NOT NULL DEFAULT now(),
  resets_at timestamptz NOT NULL DEFAULT (now() + interval '28 days'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, feature)
);
ALTER TABLE public.feature_trial_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.feature_trial_usage FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.feature_trial_usage TO service_role;

CREATE OR REPLACE FUNCTION public.consume_feature_trial(
  p_user_id text,
  p_feature text,
  p_limit integer DEFAULT 3,
  p_window_days integer DEFAULT 28
)
RETURNS TABLE (allowed boolean, used_count integer, resets_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_used integer;
  v_resets timestamptz;
BEGIN
  IF p_user_id IS NULL OR btrim(p_user_id) = '' THEN RAISE EXCEPTION 'user_id is required'; END IF;
  IF p_feature NOT IN ('image_generation', 'image_edit', 'live_ai') THEN RAISE EXCEPTION 'unsupported trial feature'; END IF;
  IF p_limit < 1 OR p_window_days < 1 THEN RAISE EXCEPTION 'trial limit and window must be positive'; END IF;

  INSERT INTO public.feature_trial_usage (user_id, feature)
  VALUES (p_user_id, p_feature)
  ON CONFLICT (user_id, feature) DO NOTHING;

  SELECT used_count, feature_trial_usage.resets_at
  INTO v_used, v_resets
  FROM public.feature_trial_usage
  WHERE user_id = p_user_id AND feature = p_feature
  FOR UPDATE;

  IF v_resets <= now() THEN
    v_used := 0;
    v_resets := now() + make_interval(days => p_window_days);
    UPDATE public.feature_trial_usage
    SET used_count = 0, window_started_at = now(), resets_at = v_resets, updated_at = now()
    WHERE user_id = p_user_id AND feature = p_feature;
  END IF;

  IF v_used >= p_limit THEN
    RETURN QUERY SELECT false, v_used, v_resets;
    RETURN;
  END IF;

  v_used := v_used + 1;
  UPDATE public.feature_trial_usage
  SET used_count = v_used, updated_at = now()
  WHERE user_id = p_user_id AND feature = p_feature;

  RETURN QUERY SELECT true, v_used, v_resets;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_feature_trial(text, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_feature_trial(text, text, integer, integer) TO service_role;
