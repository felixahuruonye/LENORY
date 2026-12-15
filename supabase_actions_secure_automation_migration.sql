-- LENORY Secure Automation Engine: atomic usage + capacity reservations.
-- Additive RPC; it reuses the existing action_browser_slots and action_usage tables.
create or replace function public.reserve_action_browser_slot(
  p_user_id text,
  p_session_hint text,
  p_reserved_minutes integer,
  p_estimated_cost_usd numeric,
  p_global_limit integer,
  p_daily_limit integer,
  p_monthly_limit integer,
  p_global_monthly_spend_ceiling numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_now timestamptz := now();
  v_day_start timestamptz := date_trunc('day', timezone('utc', v_now)) at time zone 'utc';
  v_month_start timestamptz := date_trunc('month', timezone('utc', v_now)) at time zone 'utc';
  v_global_open integer := 0;
  v_daily_used numeric := 0;
  v_daily_reserved numeric := 0;
  v_monthly_used numeric := 0;
  v_monthly_reserved numeric := 0;
  v_global_spend numeric := 0;
  v_global_reserved numeric := 0;
  v_daily_remaining integer := 0;
  v_monthly_remaining integer := 0;
  v_spend_remaining numeric := 0;
  v_cost_per_minute numeric := 0;
  v_reserved_minutes integer := 0;
  v_estimated_cost_usd numeric := 0;
  v_spend_minutes integer := 0;
  v_slot_id text := 'slot_' || gen_random_uuid()::text;
begin
  if p_user_id is null or btrim(p_user_id) = '' then
    return jsonb_build_object('ok', false, 'reason', 'Authenticated user required.');
  end if;
  if coalesce(p_reserved_minutes, 0) <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'No remaining browser allowance.');
  end if;

  -- Serialize global capacity and per-user quota checks across Render instances.
  perform pg_advisory_xact_lock(731902, 1);
  perform pg_advisory_xact_lock(hashtext(p_user_id), 2);

  select count(*) into v_global_open
  from public.action_browser_slots
  where open is true;

  if coalesce(p_global_limit, 0) <= 0 or v_global_open >= p_global_limit then
    return jsonb_build_object('ok', false, 'reason', 'LENORY cloud browser capacity is currently full.');
  end if;

  select coalesce(sum(duration_sec), 0)::numeric / 60
  into v_daily_used
  from public.action_usage
  where user_id = p_user_id and created_at >= v_day_start;

  select coalesce(sum(
    case
      when split_part(session_hint, '::', 2) ~ '^[0-9]+$'
      then split_part(session_hint, '::', 2)::integer
      else 0
    end
  ), 0)
  into v_daily_reserved
  from public.action_browser_slots
  where user_id = p_user_id and open is true and created_at >= v_day_start;

  select coalesce(sum(duration_sec), 0)::numeric / 60
  into v_monthly_used
  from public.action_usage
  where user_id = p_user_id and created_at >= v_month_start;

  select coalesce(sum(
    case
      when split_part(session_hint, '::', 2) ~ '^[0-9]+$'
      then split_part(session_hint, '::', 2)::integer
      else 0
    end
  ), 0)
  into v_monthly_reserved
  from public.action_browser_slots
  where user_id = p_user_id and open is true and created_at >= v_month_start;

  v_daily_remaining := floor(coalesce(p_daily_limit, 0) - v_daily_used - v_daily_reserved)::integer;
  v_monthly_remaining := floor(coalesce(p_monthly_limit, 0) - v_monthly_used - v_monthly_reserved)::integer;
  v_reserved_minutes := least(p_reserved_minutes, v_daily_remaining, v_monthly_remaining);

  if v_reserved_minutes <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'Daily or monthly browser allowance is reserved or used.');
  end if;

  v_cost_per_minute := case
    when p_reserved_minutes > 0 then greatest(coalesce(p_estimated_cost_usd, 0), 0) / p_reserved_minutes
    else 0
  end;

  select coalesce(sum(estimated_cost_usd), 0)
  into v_global_spend
  from public.action_usage
  where created_at >= v_month_start;

  select coalesce(sum(
    case
      when split_part(session_hint, '::', 3) ~ '^[0-9]+([.][0-9]+)?$'
      then split_part(session_hint, '::', 3)::numeric
      else 0
    end
  ), 0)
  into v_global_reserved
  from public.action_browser_slots
  where open is true and created_at >= v_month_start;

  v_spend_remaining := coalesce(p_global_monthly_spend_ceiling, 0) - v_global_spend - v_global_reserved;
  if v_spend_remaining <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'LENORY monthly automation budget is reserved or used.');
  end if;

  if v_cost_per_minute > 0 then
    v_spend_minutes := floor(v_spend_remaining / v_cost_per_minute)::integer;
    v_reserved_minutes := least(v_reserved_minutes, v_spend_minutes);
  end if;

  if v_reserved_minutes <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'LENORY monthly automation budget is reserved or used.');
  end if;

  v_estimated_cost_usd := round(v_reserved_minutes * v_cost_per_minute, 6);

  insert into public.action_browser_slots (id, user_id, session_hint, open, created_at)
  values (
    v_slot_id,
    p_user_id,
    coalesce(p_session_hint, '') || '::' || v_reserved_minutes::text || '::' || v_estimated_cost_usd::text,
    true,
    v_now
  );

  return jsonb_build_object(
    'ok', true,
    'slot_id', v_slot_id,
    'reserved_minutes', v_reserved_minutes,
    'estimated_cost_usd', v_estimated_cost_usd
  );
exception
  when others then
    return jsonb_build_object('ok', false, 'reason', 'LENORY could not verify browser capacity. Please retry shortly.');
end;
$$;

revoke all on function public.reserve_action_browser_slot(text, text, integer, numeric, integer, integer, integer, numeric) from public, anon, authenticated;
grant execute on function public.reserve_action_browser_slot(text, text, integer, numeric, integer, integer, integer, numeric) to service_role;
