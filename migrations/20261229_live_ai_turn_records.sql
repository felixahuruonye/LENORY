-- Durable, server-authored record of each completed Live AI generation.
-- The browser may request settlement, but cannot declare its own lane, task
-- level or tool usage. Only the service role can write/read these records.
CREATE TABLE IF NOT EXISTS public.live_ai_turns (
  session_id text NOT NULL REFERENCES public.live_ai_session_billing(session_id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  turn_id text NOT NULL CHECK (length(turn_id) BETWEEN 8 AND 128),
  lane text NOT NULL CHECK (lane IN ('fast', 'vision')),
  task_level text NOT NULL CHECK (task_level IN ('simple', 'medium', 'heavy')),
  used_tool boolean NOT NULL DEFAULT false,
  answer_chars integer NOT NULL CHECK (answer_chars > 0 AND answer_chars <= 50000),
  answer_hash text NOT NULL CHECK (length(answer_hash) = 64),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, turn_id)
);

CREATE INDEX IF NOT EXISTS live_ai_turns_user_created_idx
  ON public.live_ai_turns (user_id, created_at DESC);

ALTER TABLE public.live_ai_turns ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.live_ai_turns FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.live_ai_turns TO service_role;
