# Phase 3 — Cloudflare and storage readiness

## Integrated architecture

- **Auth and database:** Existing shared Supabase project; unchanged.
- **Application hosting:** Existing Render backend only (`https://lenory-backend.onrender.com`).
- **Offline device storage:** Dexie; unchanged.
- **Object storage:** Provider abstraction in `server/fileStorage/`.
- **Current production default:** Supabase Storage. Existing objects are not moved or deleted.

## Automatic R2 activation

The provider selector now defaults to `auto`:
- If all required R2 server settings are valid, new Knowledge Base media uploads use R2.
- If any required setting is absent or invalid, uploads continue using Supabase Storage.
- Set `FILE_STORAGE_PROVIDER=supabase` to explicitly pin Supabase.
- Set `FILE_STORAGE_PROVIDER=r2` to request R2 explicitly; incomplete configuration still falls back safely.
- No frontend/Vite environment variables are used for secrets.

Required Render environment variables:

```
FILE_STORAGE_PROVIDER=auto
CLOUDFLARE_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_BUCKET_NAME=
R2_PUBLIC_BASE_URL=https://files.your-domain.example
R2_SIGNED_URL_TTL_SECONDS=300
```

`R2_ENDPOINT` is optional; it defaults to the Cloudflare account endpoint. The public base URL must be an HTTPS custom domain attached to the R2 bucket. Keep all credentials server-only in Render environment settings.

## One-time Supabase preparation

**Applied and verified on 2026-12-27.** The `file_storage_objects` table exists in the production shared Supabase project and RLS is enabled with no client policies. This migration is additive and did not move, rewrite, or delete existing Supabase Storage objects:

`migrations/20261227_file_storage_objects.sql`

It creates the server-owned `file_storage_objects` metadata table with RLS enabled and no client policies. It does not move, rewrite, or delete existing Supabase Storage objects. Keep the Supabase service-role key server-only.

## What will happen after setup

1. Create the R2 bucket and attach the HTTPS custom media domain.
2. Add the required Render environment variables and set `FILE_STORAGE_PROVIDER=auto` (this is already the default when the variable is absent).
3. Render restarts the backend; startup selection detects the complete R2 configuration automatically.
4. New Knowledge Base media uses R2. Existing Supabase files and unrelated media flows remain unchanged.

No Vercel frontend or separate Render frontend service is involved. No Cloudflare paid Worker is required by this integration.

## Scope boundary

R2 currently backs Knowledge Base media uploads only. Chat request attachments, generated images, audio, Live AI documents and Classroom attachments are not migrated by this phase. Those require their own explicit integrations.