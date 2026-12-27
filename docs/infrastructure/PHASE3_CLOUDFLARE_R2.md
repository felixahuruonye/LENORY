# Plan 3 — Cloudflare R2 File Storage

## Architecture integrated

- **Auth / DB:** Existing Supabase project (unchanged).
- **Hosting:** Existing Render backend only (`lenory-backend.onrender.com`).
- **Local offline:** Dexie `lenory-local-first` (unchanged; R2 does not replace it).
- **Object storage:** Provider abstraction under `server/fileStorage/`.

## Providers

| Provider | When used |
|----------|-----------|
| `supabase` (default) | `FILE_STORAGE_PROVIDER` unset/missing R2 config |
| `r2` | Explicitly configured with all R2 env vars |

## Environment variables (server-only — never `VITE_`)

```
FILE_STORAGE_PROVIDER=supabase
CLOUDFLARE_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_BUCKET_NAME=
R2_ENDPOINT=
R2_PUBLIC_BASE_URL=
R2_SIGNED_URL_TTL_SECONDS=300
SUPABASE_STORAGE_BUCKET=lenory-kb-media
```

R2 stays inactive until these are set and approved. Default behaviour remains Supabase Storage.

## Security

- Keys are owner-prefixed: `{userId}/{namespace}/...`
- Ownership checks on download/delete/signed URL
- MIME + extension validation, size limits, path traversal rejection
- Private by default for new R2 objects. Public objects require an HTTPS `R2_PUBLIC_BASE_URL`; without it, public KB media stays on the legacy Supabase path. Never persist short-lived presigned URLs as permanent media links.

## Migration

`migrations/20261227_file_storage_objects.sql` is additive and **not applied** to production by this PR.

## Cost note

Cloudflare R2 offers a free tier (see Cloudflare’s published limits for Class A/B operations and storage). This code does not create paid Workers, does not auto-provision buckets, and does not migrate existing objects.

## Render

No new frontend service. Build remains:

```
npm install --legacy-peer-deps
npm run build
```

## Integration coverage in this PR

- The new provider abstraction is wired into **Knowledge Base media uploads** only.
- R2 is opt-in. Public KB media requires an HTTPS custom domain configured through `R2_PUBLIC_BASE_URL` and the additive `file_storage_objects` migration to be applied. Until those are ready, the existing Supabase Storage path remains the fallback.
- Existing Supabase objects are not moved or deleted.
- Chat file analysis, OCR/transcription request bodies, course-material extraction, Live AI document records, generated images, audio recordings, and Classroom file records are not migrated to R2 in this PR. Their current request/metadata flows remain unchanged; separate integrations are required before describing those assets as R2-backed.
- Private object access helpers exist in the abstraction, but a user-facing private-file download API and full lifecycle cleanup for every feature are not part of this first integration slice.
