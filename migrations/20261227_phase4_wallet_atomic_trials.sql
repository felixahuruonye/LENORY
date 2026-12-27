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

-- Live AI sessions track whether the user is spending a Free trial or wallet credits.
CREATE TABLE IF NOT EXISTS public.live_ai_session_billing (
  session_id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  is_trial boolean NOT NULL DEFAULT false,
  trial_resets_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE INDEX IF NOT EXISTS live_ai_session_billing_user_created_idx
  ON public.live_ai_session_billing (user_id, created_at DESC);
ALTER TABLE public.live_ai_session_billing ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.live_ai_session_billing FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.live_ai_session_billing TO service_role;

-- Pro payment idempotency and entitlement update commit in one transaction.
-- A duplicate verified reference never adds another 30 days.
CREATE OR REPLACE FUNCTION public.apply_pro_purchase(
  p_user_id text,
  p_reference text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $
DECLARE
  v_existing public.processed_payment_references%ROWTYPE;
  v_inserted integer;
BEGIN
  IF p_user_id IS NULL OR btrim(p_user_id) = '' OR p_reference IS NULL OR btrim(p_reference) = '' THEN
    RAISE EXCEPTION 'user_id and payment reference are required';
  END IF;

  INSERT INTO public.processed_payment_references (reference, purpose, user_id, amount)
  VALUES (p_reference, 'tier_upgrade', p_user_id, 500000)
  ON CONFLICT (reference) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  IF v_inserted = 0 THEN
    SELECT * INTO v_existing
    FROM public.processed_payment_references
    WHERE reference = p_reference;
    IF v_existing.purpose = 'tier_upgrade'
       AND v_existing.user_id = p_user_id
       AND v_existing.amount = 500000 THEN
      RETURN 'duplicate';
    END IF;
    RAISE EXCEPTION 'Paystack reference is already associated with a different transaction';
  END IF;

  UPDATE public.users
  SET subscription_tier = 'pro',
      subscription_expires_at = GREATEST(COALESCE(subscription_expires_at, now()), now()) + interval '30 days',
      updated_at = now()
  WHERE id = p_user_id;

  IF NOT FOUND THEN RAISE EXCEPTION 'User account not found'; END IF;
  RETURN 'applied';
END;
$;

REVOKE ALL ON FUNCTION public.apply_pro_purchase(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_pro_purchase(text, text) TO service_role;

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
  feature text NOT NULL CHECK (feature IN ('image_generation', 'image_edit', 'live_ai', 'cbt_generation', 'study_plan_generation')),
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  window_started_at timestamptz NOT NULL DEFAULT now(),
  resets_at timestamptz NOT NULL DEFAULT (now() + interval '28 days'),
  reset_notice_sent_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, feature)
);
ALTER TABLE public.feature_trial_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.feature_trial_usage FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.feature_trial_usage TO service_role;

-- Central server-owned catalogue for feature prices and switches.
CREATE TABLE IF NOT EXISTS public.feature_costs (
  feature text PRIMARY KEY,
  cost integer NOT NULL CHECK (cost >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.feature_costs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.feature_costs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.feature_costs TO service_role;

-- Initial customer tariffs for the fal image catalogue. Existing admin overrides win.
INSERT INTO public.feature_costs (feature, cost, updated_at) VALUES
  ('img_master', 1, now()),
  ('img_flux_2_flash', 1, now()), ('img_on_flux_2_flash', 1, now()),
  ('img_flux_2_flash_edit', 1, now()), ('img_on_flux_2_flash_edit', 1, now()),
  ('img_flux_standard', 3, now()), ('img_on_flux_standard', 1, now()),
  ('img_flux_ultra', 4, now()), ('img_on_flux_ultra', 1, now()),
  ('img_flux_edit', 3, now()), ('img_on_flux_edit', 1, now()),
  ('img_flux_upscale', 1, now()), ('img_on_flux_upscale', 1, now()),
  ('img_flux_remove_bg', 1, now()), ('img_on_flux_remove_bg', 1, now()),
  ('img_flux_inpaint', 3, now()), ('img_on_flux_inpaint', 1, now()),
  ('img_flux_canny', 3, now()), ('img_on_flux_canny', 1, now()),
  ('img_flux_depth', 3, now()), ('img_on_flux_depth', 1, now()),
  ('img_nano_banana_2', 4, now()), ('img_on_nano_banana_2', 1, now()),
  ('img_nano_banana_pro', 8, now()), ('img_on_nano_banana_pro', 1, now()),
  ('img_svg_diagram', 0, now()), ('img_on_svg_diagram', 1, now()),
  ('chat_vision_simple', 1, now()), ('chat_vision_medium', 3, now()), ('chat_vision_heavy', 6, now()),
  ('live_ai_turn_simple', 1, now()), ('live_ai_turn_tool', 5, now())
ON CONFLICT (feature) DO NOTHING;

-- Trial policy is admin-configurable; the initial Free allowance is three
-- generations, three edits and three Live AI sessions per rolling 28 days.
CREATE TABLE IF NOT EXISTS public.feature_trial_config (
  feature text PRIMARY KEY CHECK (feature IN ('image_generation', 'image_edit', 'live_ai', 'cbt_generation', 'study_plan_generation')),
  free_limit integer NOT NULL CHECK (free_limit >= 0),
  window_days integer NOT NULL CHECK (window_days >= 1),
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.feature_trial_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.feature_trial_config FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.feature_trial_config TO service_role;

INSERT INTO public.feature_trial_config (feature, free_limit, window_days, enabled) VALUES
  ('image_generation', 3, 28, true),
  ('image_edit', 3, 28, true),
  ('live_ai', 3, 28, true),
  ('cbt_generation', 5, 28, true),
  ('study_plan_generation', 5, 28, true)
ON CONFLICT (feature) DO NOTHING;

CREATE OR REPLACE FUNCTION public.consume_feature_trial(
  p_user_id text,
  p_feature text
)
RETURNS TABLE (allowed boolean, used_count integer, resets_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit integer;
  v_window_days integer;
  v_enabled boolean;
  v_used integer;
  v_resets timestamptz;
BEGIN
  IF p_user_id IS NULL OR btrim(p_user_id) = '' THEN RAISE EXCEPTION 'user_id is required'; END IF;
  IF p_feature NOT IN ('image_generation', 'image_edit', 'live_ai', 'cbt_generation', 'study_plan_generation') THEN RAISE EXCEPTION 'unsupported trial feature'; END IF;

  SELECT free_limit, window_days, enabled
  INTO v_limit, v_window_days, v_enabled
  FROM public.feature_trial_config
  WHERE feature = p_feature;

  IF NOT FOUND OR NOT v_enabled OR v_limit = 0 THEN
    RETURN QUERY SELECT false, 0, NULL::timestamptz;
    RETURN;
  END IF;

  INSERT INTO public.feature_trial_usage (user_id, feature)
  VALUES (p_user_id, p_feature)
  ON CONFLICT (user_id, feature) DO NOTHING;

  SELECT feature_trial_usage.used_count, feature_trial_usage.resets_at
  INTO v_used, v_resets
  FROM public.feature_trial_usage
  WHERE user_id = p_user_id AND feature = p_feature
  FOR UPDATE;

  IF v_resets <= now() THEN
    v_used := 0;
    v_resets := now() + make_interval(days => v_window_days);
    UPDATE public.feature_trial_usage
    SET used_count = 0, window_started_at = now(), resets_at = v_resets,
        reset_notice_sent_at = NULL, updated_at = now()
    WHERE user_id = p_user_id AND feature = p_feature;
  END IF;

  IF v_used >= v_limit THEN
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

REVOKE ALL ON FUNCTION public.consume_feature_trial(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_feature_trial(text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.release_feature_trial(
  p_user_id text,
  p_feature text,
  p_resets_at timestamptz
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.feature_trial_usage
  SET used_count = GREATEST(0, used_count - 1), updated_at = now()
  WHERE user_id = p_user_id AND feature = p_feature
    AND resets_at = p_resets_at AND used_count > 0;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.release_feature_trial(text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_feature_trial(text, text, timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_trial_reset_notice(
  p_user_id text,
  p_feature text,
  p_resets_at timestamptz
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.feature_trial_usage
  SET reset_notice_sent_at = now(), updated_at = now()
  WHERE user_id = p_user_id AND feature = p_feature
    AND resets_at = p_resets_at AND reset_notice_sent_at IS NULL;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_trial_reset_notice(text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_trial_reset_notice(text, text, timestamptz) TO service_role;

-- Plan 6: a single weekly Full FLUX 3 Image free test. The limit is admin-adjustable.
ALTER TABLE public.feature_trial_usage
  DROP CONSTRAINT IF EXISTS feature_trial_usage_feature_check;
ALTER TABLE public.feature_trial_usage
  ADD CONSTRAINT feature_trial_usage_feature_check
  CHECK (feature IN ('image_generation', 'image_edit', 'image_full_generation', 'live_ai', 'cbt_generation', 'study_plan_generation'));

ALTER TABLE public.feature_trial_config
  DROP CONSTRAINT IF EXISTS feature_trial_config_feature_check;
ALTER TABLE public.feature_trial_config
  ADD CONSTRAINT feature_trial_config_feature_check
  CHECK (feature IN ('image_generation', 'image_edit', 'image_full_generation', 'live_ai', 'cbt_generation', 'study_plan_generation'));

INSERT INTO public.feature_trial_config (feature, free_limit, window_days, enabled)
VALUES ('image_full_generation', 1, 7, true)
ON CONFLICT (feature) DO NOTHING;
