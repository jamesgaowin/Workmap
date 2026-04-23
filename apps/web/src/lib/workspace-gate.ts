import type { NavigateFunction } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { fetchUserWorkspaces } from '@/lib/workspace-registry';
import {
  getPendingWorkspaceInvitationsForCurrentUser,
  hasPendingInvitePromptSkipFlag,
} from '@/lib/workspace-invitations';

/**
 * Clears `user_profiles.default_workspace_id` when it points at a missing workspace
 * or one the user is no longer a member of.
 */
export async function repairInvalidDefaultWorkspaceProfile(userId: string): Promise<void> {
  const { data: profile, error: profileError } = await supabase
    .from('user_profiles')
    .select('default_workspace_id')
    .eq('id', userId)
    .maybeSingle();

  if (profileError) throw new Error(profileError.message);

  const wid = profile?.default_workspace_id;
  if (!wid) return;

  const { data: ws, error: wsErr } = await supabase.from('workspaces').select('id').eq('id', wid).maybeSingle();
  if (wsErr) throw new Error(wsErr.message);
  if (!ws?.id) {
    const { error: clearErr } = await supabase
      .from('user_profiles')
      .update({ default_workspace_id: null })
      .eq('id', userId);
    if (clearErr) throw new Error(clearErr.message);
    return;
  }

  const { data: mem, error: memErr } = await supabase
    .from('workspace_memberships')
    .select('workspace_id')
    .eq('workspace_id', wid)
    .eq('member_user_id', userId)
    .maybeSingle();

  if (memErr) throw new Error(memErr.message);
  if (mem) return;

  const { error: clearErr } = await supabase
    .from('user_profiles')
    .update({ default_workspace_id: null })
    .eq('id', userId);
  if (clearErr) throw new Error(clearErr.message);
}

/**
 * When `true`, user must pass `/organization` (choose or create workspace) before `/app`.
 * When `false`, `user_profiles.default_workspace_id` is set and still valid for a membership.
 */
export async function shouldOpenWorkspaceOrganization(userId: string): Promise<boolean> {
  const workspaces = await fetchUserWorkspaces(userId);
  const { data: prof, error } = await supabase
    .from('user_profiles')
    .select('default_workspace_id')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw new Error(error.message);

  const def = prof?.default_workspace_id ?? null;
  if (workspaces.length === 0) return true;
  if (!def) return true;
  return !workspaces.some((w) => w.id === def);
}

/** After email/password or OAuth session is ready — land on org gate or main app. */
export async function navigateToPostAuthLanding(
  navigate: NavigateFunction,
  userId: string,
  opts?: { redirectTo?: string | null },
): Promise<void> {
  const redirectTo = opts?.redirectTo?.trim() || '';
  if (redirectTo.startsWith('/')) {
    navigate(redirectTo, { replace: true });
    return;
  }

  await repairInvalidDefaultWorkspaceProfile(userId);

  if (!hasPendingInvitePromptSkipFlag()) {
    try {
      const pending = await getPendingWorkspaceInvitationsForCurrentUser();
      if (pending.length > 0) {
        navigate('/handle-invitations', { replace: true });
        return;
      }
    } catch {
      // Non-blocking: invite query failure should not block sign-in landing.
    }
  }

  const needOrg = await shouldOpenWorkspaceOrganization(userId);
  navigate(needOrg ? '/organization' : '/app', { replace: true });
}
