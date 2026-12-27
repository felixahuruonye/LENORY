# LENORY Ecosystem — Phase 1 Security Findings & Architecture Map

**Branch:** `security/phase-1-containment`  
**Scope:** Inspect + critical containment. No production RLS/policy changes applied.  
**Shared Supabase project:** `almrajoumwliddtmppsm` (shared by design — do not split in Phase 1).

## 1. Repository & application architecture

### LENORY AI (`felixahuruonye/LENORY`)
| Layer | Entry / notes |
|-------|----------------|
| Frontend | Vite + React (`client/src`), main pages Chat, LiveSession, Admin, KB |
| Backend | Express (`server/index.ts` → `registerRoutes` in `server/routes.ts`) |
| Auth | Supabase Auth JWT via `server/supabaseAuth.ts` (`supabase.auth.getUser`) |
| DB | Supabase Postgres via service role server client (`server/db.ts`, `server/storage.ts`) |
| Hosting | Render (`render-build` script); PWA service worker `client/public/sw.js` |
| Payments | Paystack (`server/paystack.ts`) |
| Voice (legacy) | Vapi webhooks under `/api/vapi/*` |

### LENORY Classroom (`felixahuruonye/lenory-classroom`)
| Layer | Notes |
|-------|--------|
| Frontend | Vite + React (Vercel-oriented) |
| Identity | Shared Supabase Auth project (same users) |
| Backend | Largely client + Supabase; integrates with LENORY AI CORS allowlist |

### LENORY Social (Save More Online)
Not present in this workspace clone. Assumed same Supabase project per product brief — treat wallet/payout tables as **product-owned** until mapped with live SQL.

## 2. Shared Supabase dependency map (initial)

| Resource | LENORY AI | Classroom | Social (expected) |
|----------|-----------|-----------|-------------------|
| Auth users | Yes | Yes | Yes |
| `users` profile / tier | Yes (server upsert) | Reads identity | Profile / wallet linkage |
| Chat sessions / messages | AI-owned | No | No |
| KB folders / files / storage | AI-owned | Limited | No |
| Credits / wallet RPCs | AI + possible Social | No | Social wallet |
| CBT questions | AI | Possible classroom exams | No |
| Storage buckets (KB, verification) | AI | Classroom media TBD | Verification docs TBD |

**Rule:** Service-role key stays **server-only**. Frontends use anon key + user JWT + RLS.

## 3. Findings ranked by severity

### Critical
1. **Legacy Vapi webhook and voice routes** — the tool-call endpoint previously trusted webhook metadata when its secret was unset, creating cross-account risk. Phase 1 follow-up disables the Vapi config, tool-call, log-call, end-call, and custom-TTS route registration; Vapi is not part of the approved V1 voice stack.  
2. **`storage.upsertUser`** — Upsert always wrote `role: student` and `subscription_tier: free`, risking **paid-tier / role downgrade** on every login sync.  
3. **Admin routes without consistent admin check** — several `/api/admin/*` handlers relied on ordinary authentication or duplicated inline checks. Phase 1 follow-up now mounts `supabaseAuth` + `requireAdmin` on the entire `/api/admin` namespace before any route modules register, covering existing and future admin endpoints.

### High
4. **Device token** — `SESSION_SECRET` previously fell back to a hardcoded secret and expiry was not enforced. Phase 1 follow-up now requires a strong configured secret and bounded mandatory expiry timestamps.  
5. **Admin email in model prompts** — admin email was injected into model system prompts. Phase 1 follow-up removes the email from those prompt strings.  
6. **No centralized `requireAdmin`** — now addressed by a global `/api/admin/*` authorization mount.  
7. **Broad JSON body limit (~140mb)** — Large attack surface for DoS (document for Phase 1.1; not blindly reduced without media-path analysis).

### Medium
8. CORS allows all `*.vercel.app` HTTPS origins (preview convenience vs strict allowlist).  
9. Missing global rate limits on most API routes (auth paths only in this branch).  
10. Supabase SECURITY DEFINER / RLS (`execute_admin_sql`, wallet RPCs, `user_credits`, verification storage) — **documented only**; requires live SQL audit + approved migration.

### Lower / design
11. Shared identity still product-local sessions (no OIDC `auth.lenory.ai` yet).  
12. Legacy LENORY ID device tokens — migration plan required before removal; the old unsigned/legacy token format is rejected by the new expiry checks.

## 4. Code fixes in this branch

| Fix | File(s) |
|-----|---------|
| Fail-closed Vapi tool-call without secret | `server/routes.ts` |
| `requireAdmin` middleware | `server/supabaseAuth.ts` |
| Global admin guard for every `/api/admin/*` route (including image, CBT, credit, user, provider, and payment admin endpoints) | `server/routes.ts` |
| Device token: require `SESSION_SECRET`, mandatory bounded `iat`/`exp`, timing-safe verify | `server/supabaseAuth.ts` |
| Vapi tool execution disabled unconditionally (HTTP 410) | `server/routes.ts` |
| User profile lookup errors fail closed; new accounts always start student/free | `server/storage.ts` |
| Admin source-contract tests assert the actual source files, not copied helper logic | `server/security/phase1.security.test.mjs` |
| `upsertUser` preserves existing role + subscription | `server/storage.ts` |
| Security headers + disable `X-Powered-By` | `server/index.ts` |
| Light rate limit on auth/account-lookup paths | `server/index.ts` |
| Remove admin email from AI system prompts | `server/routes.ts` |

## 5. Database changes proposed (NOT applied)

Do **not** run against production until approved + backup.

1. Audit and restrict `execute_admin_sql` (SECURITY DEFINER) to service role only.  
2. Review `user_credits` / wallet RPCs — revoke anon execute.  
3. Tighten Storage policies on verification + private KB objects (signed URLs).  
4. Map `active_users_view`, `video_jobs`, `withdrawal_requests` per product.

Each change needs: migration SQL, rollback SQL, Classroom + Social smoke tests.

## 6. Shared identity architecture (design for next phase)

Target UX: **Login with LENORY** on `auth.lenory.ai` (OIDC-style, PKCE, state, nonce).

- IdP: existing Supabase Auth project (same user IDs).  
- Products request scopes; product authorization stays local (Classroom lecturer ≠ AI admin).  
- Account linking: only verified emails; never merge on unverified string match.  
- Preserve UUIDs, tiers, credits, history.

## 7. Unresolved risks / external config still required

- Set a strong unique `SESSION_SECRET` (at least 32 random characters recommended) on Render. Vapi tool execution is disabled and does not require `VAPI_SERVER_SECRET`.  
- Live Supabase policy dump + RLS review with backup.  
- Confirm Social app table ownership.  
- CAPTCHA on public auth (Turnstile) — integration point only.  
- CI: enforce `tsc` + security unit tests on PR.  
- Preview origin CORS narrowing.

## 8. Tests

See `server/security/phase1.security.test.mjs` — source-contract tests that inspect the actual route, auth, and storage implementation. These are static regression checks, not a substitute for runtime integration tests or a production smoke test.


## Live database audit — 2026-12-27

The production Supabase project was inspected read-only before preparing the final migration.

Confirmed issues:
- `public.user_credits` had a policy named `Service role can do anything` whose role was actually `public` and whose predicate was `true`; it allowed client writes. A second policy allowed users to update their own balance.
- `public.users` had an `ALL` policy for the current user, allowing a user to modify their own `role`, `subscription_tier`, and other protected fields.
- `public.active_users_view` used SECURITY DEFINER semantics and exposed active user fields without applying the caller's base-table RLS.
- `public.execute_admin_sql(text)` was executable by anonymous and authenticated roles and did not verify an admin identity.
- Several SECURITY DEFINER functions that move balances or process external reward callbacks were executable by client roles.
- The Supabase advisor reported 99 SECURITY DEFINER functions. The count includes trigger functions; the migration applies a role allowlist rather than treating every function as an exposed RPC.

The accompanying migration:
- Changes `users` to self-read plus limited profile-column updates; service role retains server writes.
- Makes `user_credits` server-write-only, with self-read for authenticated users.
- Sets `active_users_view` to SECURITY INVOKER.
- Restricts admin SQL, maintenance, payment and reward callbacks to service_role.
- Adds authenticated viewer checks and ownership/price validation to paid-view functions.
- Removes anonymous execution from SECURITY DEFINER functions by default, then explicitly restores only approved public read/telemetry RPCs.

The migration is additive to user data; it changes policies, grants and function guards only. It must pass the migration and Phase 1 verification checks before deployment.


## Follow-up database function audit — 2026-12-27

A second read-only review found three additional SECURITY DEFINER helpers that accepted caller-supplied user IDs or changed usage/accounting records without binding the caller identity. Their EXECUTE grants are restricted to service_role. Classroom membership and chat-block helper functions are now bound to the authenticated user's own UUID so they remain usable in RLS policies without cross-user membership probing.

The database advisor's 12 mutable-search-path warnings were traced to legacy helper/trigger functions. The follow-up migration pins each to the public schema. The one non-trigger balance helper, `increment_checkin_balance`, is service_role-only.

The remaining authenticated SECURITY DEFINER warnings are retained only for user-scoped or admin-gated RPCs; admin operations contain their own role checks. Six anonymous SECURITY DEFINER functions remain intentionally public for public profile/task reads and telemetry. Supabase Auth's leaked-password protection and OTP-expiry settings remain dashboard-level settings; the available project connector cannot change those Auth settings.
