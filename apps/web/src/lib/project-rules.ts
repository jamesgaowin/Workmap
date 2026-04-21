/** Parses `projects.project_rules.allowed_task_blueprint_ids` (REQ-DOMAIN-001). */
export function parseAllowedTaskBlueprintIds(projectRules: unknown): string[] | null {
  if (!projectRules || typeof projectRules !== 'object') return null;
  const raw = (projectRules as { allowed_task_blueprint_ids?: unknown }).allowed_task_blueprint_ids;
  if (!Array.isArray(raw)) return null;
  const ids = raw.filter((x): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x));
  return ids.length ? ids : null;
}
