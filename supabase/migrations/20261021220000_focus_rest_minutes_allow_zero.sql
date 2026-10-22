-- Work set to 60 minutes stores rest_minutes = 0 (timing only, no alarm).

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'task_focus_sessions'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%rest_minutes%'
  LOOP
    EXECUTE format('ALTER TABLE public.task_focus_sessions DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.task_focus_sessions
  ADD CONSTRAINT task_focus_sessions_rest_minutes_check
  CHECK (rest_minutes BETWEEN 0 AND 60);
