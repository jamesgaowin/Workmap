-- Split default checking→doing transition labels: Recall (assignee) vs Reject (reviewer).
-- Previously both rules used "Reject / Recall" and action_key reject_or_recall.

UPDATE public.task_workflow_rules
SET
  rule_label = CASE
    WHEN (conditions #>> '{visible_roles,0}') = 'assignee' THEN 'Recall'
    WHEN (conditions #>> '{visible_roles,0}') = 'reviewer' THEN 'Reject'
    ELSE rule_label
  END,
  conditions = CASE
    WHEN (conditions #>> '{visible_roles,0}') = 'assignee' THEN
      jsonb_set(conditions, '{action_key}', to_jsonb('recall'::text), true)
    WHEN (conditions #>> '{visible_roles,0}') = 'reviewer' THEN
      jsonb_set(conditions, '{action_key}', to_jsonb('reject'::text), true)
    ELSE conditions
  END
WHERE coalesce(conditions->>'action_key', '') = 'reject_or_recall';
