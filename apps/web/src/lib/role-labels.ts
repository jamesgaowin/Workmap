/**
 * Canonical English UI labels for roles vs DB keys.
 * Single source for product copy; see PRD REQ-DOMAIN-001 · Role naming.
 */

/** `project_access_grants.access_level` → UI */
export function projectAccessLevelLabel(level: string | null | undefined): string {
  if (!level?.trim()) return '—';
  const k = level.trim().toLowerCase();
  const map: Record<string, string> = {
    project_manager: 'Project Manager',
    project_assistant: 'Project Assistant',
    project_member: 'Project Member',
    project_observer: 'Project Member',
    owner: 'Project Manager',
    lead: 'Project Assistant',
    contributor: 'Project Member',
    observer: 'Project Member',
  };
  return map[k] ?? level;
}

/** `workspace_memberships.access_role` → UI */
export function workspaceAccessRoleLabel(role: string | null | undefined): string {
  if (!role?.trim()) return '—';
  const k = role.trim().toLowerCase();
  const map: Record<string, string> = {
    primary_admin: 'Admin',
    admin: 'Admin',
    member: 'Member',
    guest: 'Guest',
    owner: 'Admin',
  };
  return map[k] ?? role;
}

/** `workspace_invitations.invited_role` (subset of team roles) */
export function workspaceInvitationRoleLabel(role: string | null | undefined): string {
  if (!role?.trim()) return '—';
  const k = role.trim().toLowerCase();
  const map: Record<string, string> = {
    admin: 'Admin',
    member: 'Member',
    guest: 'Guest',
  };
  return map[k] ?? role;
}

/** `user_alert_feed.audience_task_role` (API / DB text) → UI */
export function audienceTaskRoleLabel(role: string | null | undefined): string | null {
  if (!role?.trim()) return null;
  const r = role.trim().toLowerCase();
  const map: Record<string, string> = {
    creator: 'Creator',
    assigner: 'Assigner',
    assignee: 'Assignee',
    reviewer: 'Reviewer',
    observer: 'Observer',
    executor: 'Assignee',
    supervisor: 'Observer',
  };
  return map[r] ?? role;
}
