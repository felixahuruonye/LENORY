# Phase 4 — Authentication and monetisation

## Implemented in this first slice

- Retire LENORY ID lookup/password login from the login UI and API (legacy endpoints return HTTP 410).
- Continue authenticating existing accounts with their existing Supabase email/password or Google credentials.
- Keep the same Supabase user UUIDs and existing profile, chat, credits and product data. The old `lenory_id` metadata/column is retained as legacy data only; it is no longer generated or used to sign in.
- Device trust tokens are now tied to the Supabase user UUID and no longer require a LENORY ID.
- Remove the ₦15,000 Premium option from new pricing and reject new Premium payment initialization. Existing Premium profile values are not mass-edited by this change.
- LENORY Pro is ₦5,000 for exactly 30 days. Pro is a feature subscription; purchased credits remain in the separate shared wallet.
- Prevent the same Paystack reference from repeatedly extending Pro when the webhook and browser callback race, once the payment-reference migration is installed.

## Shared wallet foundation

`migrations/20261227_phase4_shared_wallet.sql` was applied to the existing shared Supabase project on 2026-12-27.

The migration adds:
- `wallet_ledger`: wallet event history with a unique idempotency reference.
- `welcome_grants`: one grant per Supabase user UUID.
- `wallet_settings`: server-owned settings, including `welcome_credit_grant_amount`.
- `processed_payment_references`: shared Paystack webhook/callback idempotency.
- A database trigger that grants welcome credits only when a new `public.users` profile row is inserted.

The welcome amount is deliberately seeded as **0**; the table and new-user trigger are installed, but no welcome credits are issued until the amount is approved. No arbitrary amount is being chosen. After the amount is agreed, set it in Supabase SQL Editor:

```sql
UPDATE public.wallet_settings
SET value_int = <approved_credit_amount>, updated_at = now()
WHERE setting_key = 'welcome_credit_grant_amount';
```

Only new user profile inserts after the setting is enabled receive the one-time grant. Existing users are not silently bulk-credited. The unique `welcome_grants.user_id` key prevents repeat grants.

## Shared identity target

The shared identity provider remains the same Supabase Auth project and user UUIDs. The next identity slice is the central **Login with LENORY** authorization flow for LENORY AI and other LENORY products, using an authorization-code + PKCE pattern, strict redirect allowlists, state/nonce validation and product-specific authorization. The intended public identity host is `auth.lenory.ai`; it needs the Phase 3 Cloudflare DNS/origin setup before it can become the live cross-product login entry point.

## Remaining Phase 4 work

1. Build and integrate the central Login with LENORY authorization flow for the other LENORY products.
2. Finalize the approved one-time welcome credit amount, then disable legacy daily/monthly automatic credit refills. The current daily-credit behaviour is intentionally not changed in this first slice until the welcome allocation is configured.
3. Route every wallet top-up, usage debit, refund and admin adjustment through the shared ledger with atomic balance updates.
4. Complete Pro feature entitlements and expiry enforcement across all V1 feature routes; Pro does not include an automatic credit allowance.
5. Run account migration, payment idempotency, wallet concurrency and cross-product sign-in regression tests before production release.

## Data safety

No existing user UUIDs, passwords, profiles, chats, credit balances or Supabase Storage objects are migrated or deleted by this slice. The legacy LENORY ID values remain stored only for compatibility and support; they are no longer a login credential.

## Paid-plan wallet separation follow-up

The first Phase 4 slice removes credit bundles from Pro activation. A follow-up change now disables automatic daily credit refills for Pro and grandfathered Premium accounts, raises their wallet cap to the integer balance limit, and changes monthly reset to preserve purchased/welcome balances. The matching Supabase migration updates the legacy `tier_config` rows. Free-tier refills remain unchanged until the one-time welcome allocation is approved, so new Free accounts are not unexpectedly left without credits.
