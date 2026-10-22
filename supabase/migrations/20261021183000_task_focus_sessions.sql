-- Focus timer sessions. A session may run with no task. Comments land in
-- task_focus_entries; task_thread_messages is written only when a task is linked.

BEGIN;

CREATE TABLE IF NOT EXISTS public.task_focus_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  task_id uuid REFERENCES public.tasks (id) ON DELETE SET NULL,
  status text NOT NULL CHECK (status IN ('running', 'paused', 'stopped')),
  phase text NOT NULL DEFAULT 'work' CHECK (phase IN ('work', 'rest')),
  work_minutes integer NOT NULL CHECK (work_minutes BETWEEN 1 AND 60),
  rest_minutes integer NOT NULL CHECK (rest_minutes BETWEEN 1 AND 60),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  paused_ms bigint NOT NULL DEFAULT 0,
  rounds_completed integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.task_focus_sessions IS
  'Personal focus timer. task_id is optional. work_minutes / rest_minutes are the dial alarm marks (1–60).';

CREATE INDEX IF NOT EXISTS idx_task_focus_sessions_user
  ON public.task_focus_sessions (user_id, started_at DESC);

CREATE TABLE IF NOT EXISTS public.task_focus_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.task_focus_sessions (id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  task_id uuid REFERENCES public.tasks (id) ON DELETE SET NULL,
  author_user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  elapsed_ms bigint NOT NULL CHECK (elapsed_ms >= 0),
  comment text NOT NULL,
  thread_message_id uuid REFERENCES public.task_thread_messages (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.task_focus_entries IS
  'Focus log/comment captured during a session. thread_message_id is set only when the session was linked to a task.';

CREATE INDEX IF NOT EXISTS idx_task_focus_entries_session
  ON public.task_focus_entries (session_id, created_at);

ALTER TABLE public.task_focus_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_focus_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS task_focus_sessions_own ON public.task_focus_sessions;
CREATE POLICY task_focus_sessions_own ON public.task_focus_sessions
  FOR ALL TO authenticated
  USING (
    user_id = auth.uid()
    AND public.is_workspace_participant(workspace_id)
  )
  WITH CHECK (
    user_id = auth.uid()
    AND public.is_workspace_participant(workspace_id)
    AND (
      task_id IS NULL
      OR public.may_open_project((SELECT t.project_id FROM public.tasks t WHERE t.id = task_id))
    )
  );

DROP POLICY IF EXISTS task_focus_entries_own ON public.task_focus_entries;
CREATE POLICY task_focus_entries_own ON public.task_focus_entries
  FOR ALL TO authenticated
  USING (
    author_user_id = auth.uid()
    AND public.is_workspace_participant(workspace_id)
  )
  WITH CHECK (
    author_user_id = auth.uid()
    AND public.is_workspace_participant(workspace_id)
    AND EXISTS (
      SELECT 1 FROM public.task_focus_sessions s
      WHERE s.id = session_id
        AND s.user_id = auth.uid()
        AND s.workspace_id = task_focus_entries.workspace_id
    )
    AND (
      task_id IS NULL
      OR public.may_open_project((SELECT t.project_id FROM public.tasks t WHERE t.id = task_id))
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_focus_sessions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_focus_entries TO authenticated;

COMMIT;
