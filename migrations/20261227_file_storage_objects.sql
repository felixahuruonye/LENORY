-- Additive metadata for provider-backed file objects (Plan 3).
-- DO NOT apply to production without explicit approval and backup.
-- Existing public URLs and Supabase storage objects remain valid.

CREATE TABLE IF NOT EXISTS file_storage_objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  provider text NOT NULL CHECK (provider IN ('supabase', 'r2')),
  bucket text NOT NULL,
  object_key text NOT NULL,
  content_type text,
  size_bytes bigint,
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'public')),
  namespace text,
  original_name text,
  stable_key text,
  public_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, bucket, object_key)
);

ALTER TABLE file_storage_objects ENABLE ROW LEVEL SECURITY;

-- No client-facing policies are created. Only the trusted server service role may access these records.

CREATE INDEX IF NOT EXISTS file_storage_objects_user_id_idx ON file_storage_objects (user_id);
CREATE INDEX IF NOT EXISTS file_storage_objects_namespace_idx ON file_storage_objects (user_id, namespace);

-- Rollback:
-- DROP TABLE IF EXISTS file_storage_objects;
