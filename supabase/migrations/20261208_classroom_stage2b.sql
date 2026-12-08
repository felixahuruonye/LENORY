-- LENORY CLASSROOM Stage 2B Migration
-- Idempotent Supabase Postgres migration: tables, constraints, indexes, and RLS policies.
-- Run in Supabase SQL Editor.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Classrooms
CREATE TABLE IF NOT EXISTS public.classrooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  subject text NOT NULL,
  course_code text,
  description text NOT NULL DEFAULT '',
  institution text,
  image_url text,
  visibility text NOT NULL DEFAULT 'invite-only' CHECK (visibility IN ('private', 'invite-only', 'public')),
  lecturer_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  lecturer_name text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_classrooms_lecturer_id ON public.classrooms (lecturer_id);
CREATE INDEX IF NOT EXISTS idx_classrooms_status ON public.classrooms (status);

-- 2. Classroom Members
CREATE TABLE IF NOT EXISTS public.classroom_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  classroom_id uuid NOT NULL REFERENCES public.classrooms(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'co-lecturer', 'student')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'removed')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT classroom_members_classroom_user_unique UNIQUE (classroom_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_classroom_members_classroom_id ON public.classroom_members (classroom_id, status);
CREATE INDEX IF NOT EXISTS idx_classroom_members_user_id ON public.classroom_members (user_id, status);

-- 3. Classroom Invitations
CREATE TABLE IF NOT EXISTS public.classroom_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  classroom_id uuid NOT NULL REFERENCES public.classrooms(id) ON DELETE CASCADE,
  invited_by_user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  invited_user_id text REFERENCES public.users(id) ON DELETE SET NULL,
  invited_email text,
  invited_lenory_id text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'expired')),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '14 days'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_classroom_invitations_classroom_id ON public.classroom_invitations (classroom_id, status);
CREATE INDEX IF NOT EXISTS idx_classroom_invitations_invited_user_id ON public.classroom_invitations (invited_user_id, status);
CREATE INDEX IF NOT EXISTS idx_classroom_invitations_invited_email ON public.classroom_invitations (lower(invited_email));
CREATE INDEX IF NOT EXISTS idx_classroom_invitations_invited_lenory_id ON public.classroom_invitations (upper(invited_lenory_id));

-- 4. Classroom Sessions
CREATE TABLE IF NOT EXISTS public.classroom_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  classroom_id uuid NOT NULL REFERENCES public.classrooms(id) ON DELETE CASCADE,
  title text NOT NULL,
  subject text NOT NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'live', 'paused', 'ended')),
  scheduled_at timestamptz NOT NULL,
  started_at timestamptz,
  ended_at timestamptz,
  current_file text,
  recording_enabled boolean NOT NULL DEFAULT false,
  created_by text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_classroom_sessions_classroom_id ON public.classroom_sessions (classroom_id, scheduled_at DESC);
CREATE INDEX IF NOT EXISTS idx_classroom_sessions_status ON public.classroom_sessions (status);

-- 5. Classroom Attendance
CREATE TABLE IF NOT EXISTS public.classroom_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.classroom_sessions(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  duration_minutes integer,
  CONSTRAINT classroom_attendance_session_user_unique UNIQUE (session_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_classroom_attendance_session_id ON public.classroom_attendance (session_id);
CREATE INDEX IF NOT EXISTS idx_classroom_attendance_user_id ON public.classroom_attendance (user_id);

-- 6. Classroom Session Files (live code sync)
CREATE TABLE IF NOT EXISTS public.classroom_session_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.classroom_sessions(id) ON DELETE CASCADE,
  path text NOT NULL,
  name text NOT NULL,
  language text NOT NULL DEFAULT 'plaintext',
  content text NOT NULL DEFAULT '',
  is_published boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT classroom_session_files_session_path_unique UNIQUE (session_id, path)
);

CREATE INDEX IF NOT EXISTS idx_classroom_session_files_session_id ON public.classroom_session_files (session_id, is_published);

-- 7. Classroom Chat Messages
CREATE TABLE IF NOT EXISTS public.classroom_chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.classroom_sessions(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  user_name text NOT NULL,
  role text NOT NULL,
  content text NOT NULL,
  is_announcement boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_classroom_chat_messages_session_id ON public.classroom_chat_messages (session_id, created_at ASC);

-- 8. Classroom Files (shared classroom resources)
CREATE TABLE IF NOT EXISTS public.classroom_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  classroom_id uuid NOT NULL REFERENCES public.classrooms(id) ON DELETE CASCADE,
  uploaded_by text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  file_type text NOT NULL DEFAULT 'file',
  file_size integer,
  file_url text,
  mime_type text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_classroom_files_classroom_id ON public.classroom_files (classroom_id, created_at DESC);

-- 9. Classroom Activities (audit / activity feed)
CREATE TABLE IF NOT EXISTS public.classroom_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  classroom_id uuid NOT NULL REFERENCES public.classrooms(id) ON DELETE CASCADE,
  session_id uuid REFERENCES public.classroom_sessions(id) ON DELETE SET NULL,
  actor_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  actor_name text NOT NULL,
  type text NOT NULL,
  message text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_classroom_activities_classroom_id ON public.classroom_activities (classroom_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_classroom_activities_created_at ON public.classroom_activities (created_at DESC);

-- ─── Helper Functions (SECURITY DEFINER to avoid recursive RLS) ─────────────
CREATE OR REPLACE FUNCTION public.is_classroom_member(p_classroom_id uuid, p_user_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.classroom_members m
    WHERE m.classroom_id = p_classroom_id
      AND m.user_id = p_user_id
      AND m.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_classroom_lecturer(p_classroom_id uuid, p_user_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.classroom_members m
    WHERE m.classroom_id = p_classroom_id
      AND m.user_id = p_user_id
      AND m.status = 'active'
      AND m.role IN ('owner', 'co-lecturer')
  );
$$;

-- ─── Row-Level Security ──────────────────────────────────────────────────────
ALTER TABLE public.classrooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classroom_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classroom_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classroom_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classroom_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classroom_session_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classroom_chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classroom_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classroom_activities ENABLE ROW LEVEL SECURITY;

-- Classrooms: active members can read; lecturers can update; owner can delete
DROP POLICY IF EXISTS classrooms_member_select ON public.classrooms;
CREATE POLICY classrooms_member_select ON public.classrooms
  FOR SELECT USING (public.is_classroom_member(id, auth.uid()::text));

DROP POLICY IF EXISTS classrooms_lecturer_update ON public.classrooms;
CREATE POLICY classrooms_lecturer_update ON public.classrooms
  FOR UPDATE USING (public.is_classroom_lecturer(id, auth.uid()::text))
  WITH CHECK (public.is_classroom_lecturer(id, auth.uid()::text));

DROP POLICY IF EXISTS classrooms_owner_delete ON public.classrooms;
CREATE POLICY classrooms_owner_delete ON public.classrooms
  FOR DELETE USING (lecturer_id = auth.uid()::text);

-- Classroom Members: active members can read peers; lecturers can manage
DROP POLICY IF EXISTS classroom_members_member_select ON public.classroom_members;
CREATE POLICY classroom_members_member_select ON public.classroom_members
  FOR SELECT USING (public.is_classroom_member(classroom_id, auth.uid()::text));

-- Classroom Invitations: lecturers of the classroom OR the invited user can read
DROP POLICY IF EXISTS classroom_invitations_select ON public.classroom_invitations;
CREATE POLICY classroom_invitations_select ON public.classroom_invitations
  FOR SELECT USING (
    public.is_classroom_lecturer(classroom_id, auth.uid()::text)
    OR invited_user_id = auth.uid()::text
  );

-- Classroom Sessions: active members can read
DROP POLICY IF EXISTS classroom_sessions_member_select ON public.classroom_sessions;
CREATE POLICY classroom_sessions_member_select ON public.classroom_sessions
  FOR SELECT USING (public.is_classroom_member(classroom_id, auth.uid()::text));

-- Classroom Attendance: members of the parent classroom can read
DROP POLICY IF EXISTS classroom_attendance_member_select ON public.classroom_attendance;
CREATE POLICY classroom_attendance_member_select ON public.classroom_attendance
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.classroom_sessions s
      WHERE s.id = session_id
        AND public.is_classroom_member(s.classroom_id, auth.uid()::text)
    )
  );

-- Classroom Session Files: lecturers read all; students read published files only
DROP POLICY IF EXISTS classroom_session_files_member_select ON public.classroom_session_files;
CREATE POLICY classroom_session_files_member_select ON public.classroom_session_files
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.classroom_sessions s
      WHERE s.id = session_id
        AND (
          public.is_classroom_lecturer(s.classroom_id, auth.uid()::text)
          OR (is_published = true AND public.is_classroom_member(s.classroom_id, auth.uid()::text))
        )
    )
  );

-- Classroom Chat Messages: active members of parent classroom can read & insert own messages
DROP POLICY IF EXISTS classroom_chat_messages_member_select ON public.classroom_chat_messages;
CREATE POLICY classroom_chat_messages_member_select ON public.classroom_chat_messages
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.classroom_sessions s
      WHERE s.id = session_id
        AND public.is_classroom_member(s.classroom_id, auth.uid()::text)
    )
  );

DROP POLICY IF EXISTS classroom_chat_messages_member_insert ON public.classroom_chat_messages;
CREATE POLICY classroom_chat_messages_member_insert ON public.classroom_chat_messages
  FOR INSERT WITH CHECK (
    user_id = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.classroom_sessions s
      WHERE s.id = session_id
        AND public.is_classroom_member(s.classroom_id, auth.uid()::text)
    )
  );

-- Classroom Files: active members can read
DROP POLICY IF EXISTS classroom_files_member_select ON public.classroom_files;
CREATE POLICY classroom_files_member_select ON public.classroom_files
  FOR SELECT USING (public.is_classroom_member(classroom_id, auth.uid()::text));

-- Classroom Activities: active members can read
DROP POLICY IF EXISTS classroom_activities_member_select ON public.classroom_activities;
CREATE POLICY classroom_activities_member_select ON public.classroom_activities
  FOR SELECT USING (public.is_classroom_member(classroom_id, auth.uid()::text));

-- Grants for Supabase client & server roles
GRANT USAGE ON SCHEMA public TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.classrooms TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.classroom_members TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.classroom_invitations TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.classroom_sessions TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.classroom_attendance TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.classroom_session_files TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.classroom_chat_messages TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.classroom_files TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.classroom_activities TO authenticated, service_role;

-- Enable Supabase Realtime on live classroom tables (idempotent)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.classroom_sessions; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.classroom_session_files; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.classroom_chat_messages; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.classroom_attendance; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.classroom_members; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;
