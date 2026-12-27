-- Pro is a feature subscription, not a recurring credit allowance.
-- Existing balances are preserved; only future automatic refills are disabled.
UPDATE public.tier_config
SET daily_add = 0,
    max_balance = 2147483647,
    updated_at = now()
WHERE tier IN ('pro', 'premium');
