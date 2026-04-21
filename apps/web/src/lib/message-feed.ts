/** Maps `user_alert_feed.audience_task_role` to English UI copy. */
export function audienceTaskRoleLabel(role: string | null | undefined): string | null {
  if (!role?.trim()) return null;
  const r = role.trim().toLowerCase();
  const map: Record<string, string> = {
    creator: 'Creator',
    assigner: 'Assigner',
    executor: 'Executor',
    reviewer: 'Reviewer',
    supervisor: 'Supervisor',
  };
  return map[r] ?? role;
}
