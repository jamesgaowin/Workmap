-- Expose tables to Supabase Realtime so the web task detail drawer can subscribe (RLS still applies to events).
-- Idempotent: skip if publication missing (non-Supabase Postgres) or table already a member.

DO $migration$
DECLARE
  t text;
  tables text[] := ARRAY[
    'tasks',
    'task_thread_messages',
    'activity_timeline_events',
    'task_workflow_history',
    'task_precedence_links',
    'task_checklist_items',
    'workspace_field_values'
  ];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY tables
    LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables pt
        WHERE pt.pubname = 'supabase_realtime'
          AND pt.schemaname = 'public'
          AND pt.tablename = t
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    END LOOP;
  ELSE
    RAISE NOTICE 'publication supabase_realtime not found; skip realtime table registration';
  END IF;
END
$migration$;
