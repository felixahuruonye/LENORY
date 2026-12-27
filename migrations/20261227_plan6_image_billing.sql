-- Plan 6: image trial policy and auditable image billing reservations.
-- Additive only. Apply after the Phase 4 wallet/trial migration has been approved.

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

-- The weekly Full FLUX free trial was proposed but not approved; keep it disabled.
INSERT INTO public.feature_trial_config (feature, free_limit, window_days, enabled)
VALUES ('image_full_generation', 0, 7, false)
ON CONFLICT (feature) DO UPDATE
SET free_limit = 0, window_days = 7, enabled = false;

-- Generated images are private. The backend uploads with service_role and
-- returns short-lived signed URLs after checking the owning user.
INSERT INTO storage.buckets (id, name, public)
VALUES ('generated-images', 'generated-images', false)
ON CONFLICT (id) DO UPDATE SET public = false;

CREATE TABLE IF NOT EXISTS public.image_generation_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id text NOT NULL UNIQUE,
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  service_id text NOT NULL,
  model_id text NOT NULL,
  requested_count integer NOT NULL CHECK (requested_count BETWEEN 1 AND 4),
  successful_count integer NOT NULL DEFAULT 0 CHECK (successful_count BETWEEN 0 AND requested_count),
  unit_credits integer NOT NULL CHECK (unit_credits >= 0),
  reserved_credits integer NOT NULL CHECK (reserved_credits >= 0),
  charged_credits integer NOT NULL DEFAULT 0 CHECK (charged_credits >= 0),
  provider_usd_estimate numeric(12,6) NOT NULL DEFAULT 0 CHECK (provider_usd_estimate >= 0),
  status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'settled', 'refunded')),
  failure_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz
);
CREATE INDEX IF NOT EXISTS image_generation_reservations_user_created_idx
  ON public.image_generation_reservations (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS image_generation_reservations_status_created_idx
  ON public.image_generation_reservations (status, created_at);
ALTER TABLE public.image_generation_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.image_generation_reservations FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.image_generation_reservations TO service_role;

CREATE OR REPLACE FUNCTION public.reserve_image_generation(
  p_request_id text,
  p_user_id text,
  p_service_id text,
  p_model_id text,
  p_count integer,
  p_unit_credits integer,
  p_provider_usd_estimate numeric DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.image_generation_reservations%ROWTYPE;
  v_balance integer;
  v_reserved integer;
BEGIN
  IF p_request_id IS NULL OR btrim(p_request_id) = '' OR p_user_id IS NULL OR btrim(p_user_id) = '' THEN
    RAISE EXCEPTION 'request and user identifiers are required';
  END IF;
  IF p_count NOT BETWEEN 1 AND 4 OR p_unit_credits < 0 OR p_provider_usd_estimate < 0 THEN
    RAISE EXCEPTION 'invalid image reservation values';
  END IF;

  SELECT * INTO v_existing
  FROM public.image_generation_reservations
  WHERE request_id = p_request_id
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.user_id <> p_user_id
       OR v_existing.service_id <> p_service_id
       OR v_existing.model_id <> p_model_id
       OR v_existing.requested_count <> p_count THEN
      RAISE EXCEPTION 'image reservation idempotency conflict';
    END IF;
    RETURN to_jsonb(v_existing);
  END IF;

  v_reserved := p_unit_credits * p_count;
  IF v_reserved > 0 THEN
    v_balance := public.apply_wallet_transaction(
      p_user_id,
      -v_reserved,
      'usage_debit',
      'image-reserve:' || p_request_id,
      jsonb_build_object('product', 'lenory_ai', 'feature', 'image_generation_reservation',
        'service_id', p_service_id, 'model_id', p_model_id, 'request_id', p_request_id)
    );
    IF v_balance IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'insufficient_credits');
    END IF;
  END IF;

  INSERT INTO public.image_generation_reservations
    (request_id, user_id, service_id, model_id, requested_count, unit_credits,
     reserved_credits, provider_usd_estimate)
  VALUES
    (p_request_id, p_user_id, p_service_id, p_model_id, p_count, p_unit_credits,
     v_reserved, p_provider_usd_estimate)
  RETURNING * INTO v_existing;

  RETURN to_jsonb(v_existing);
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_image_generation(text, text, text, text, integer, integer, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_image_generation(text, text, text, text, integer, integer, numeric) TO service_role;

CREATE OR REPLACE FUNCTION public.settle_image_generation(
  p_request_id text,
  p_successful_count integer,
  p_failure_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_reservation public.image_generation_reservations%ROWTYPE;
  v_charged integer;
  v_refund integer;
BEGIN
  SELECT * INTO v_reservation
  FROM public.image_generation_reservations
  WHERE request_id = p_request_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'image reservation not found'; END IF;
  IF v_reservation.status <> 'reserved' THEN RETURN to_jsonb(v_reservation); END IF;
  IF p_successful_count < 0 OR p_successful_count > v_reservation.requested_count THEN
    RAISE EXCEPTION 'invalid successful output count';
  END IF;

  v_charged := v_reservation.unit_credits * p_successful_count;
  v_refund := v_reservation.reserved_credits - v_charged;
  IF v_refund > 0 THEN
    PERFORM public.apply_wallet_transaction(
      v_reservation.user_id,
      v_refund,
      'refund',
      'image-refund:' || p_request_id,
      jsonb_build_object('product', 'lenory_ai', 'feature', 'image_generation_failed_output_refund',
        'request_id', p_request_id, 'service_id', v_reservation.service_id)
    );
  END IF;

  UPDATE public.image_generation_reservations
  SET successful_count = p_successful_count,
      charged_credits = v_charged,
      status = CASE WHEN p_successful_count > 0 THEN 'settled' ELSE 'refunded' END,
      failure_reason = CASE WHEN p_successful_count < requested_count THEN left(coalesce(p_failure_reason, 'Some outputs failed'), 300) ELSE NULL END,
      settled_at = now()
  WHERE request_id = p_request_id
  RETURNING * INTO v_reservation;

  RETURN to_jsonb(v_reservation);
END;
$$;
REVOKE ALL ON FUNCTION public.settle_image_generation(text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_image_generation(text, integer, text) TO service_role;
