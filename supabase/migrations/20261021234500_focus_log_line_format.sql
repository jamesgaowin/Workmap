-- Task-log focus notes: keep the action text and elapsed clock on one line.
-- The log header already shows the absolute time and the Focus type.

UPDATE public.task_thread_messages
SET content = regexp_replace(
  content,
  '^\[Focus\][[:space:]]+([0-9]{2}:[0-9]{2}:[0-9]{2})[[:space:]]+·[[:space:]]+[^\n]*\n[[:space:]]*(.*)$',
  '\2 \1'
)
WHERE message_scope = 'focus'
  AND content ~ '^\[Focus\]';
