import { supabase } from '@/lib/supabase';
import { describeEntitlementError } from '@/lib/workspace-entitlements';

export type WorkspaceInvitationRole = 'admin' | 'member' | 'guest';
export type WorkspaceInvitationStatus =
  | 'pending'
  | 'accepted'
  | 'declined'
  | 'cancelled'
  | 'expired';

export type WorkspaceInvitationRow = {
  id: string;
  workspace_id: string;
  invited_email: string;
  invited_role: WorkspaceInvitationRole;
  invited_by_user_id: string;
  invited_by_name: string | null;
  invitation_token: string;
  status: WorkspaceInvitationStatus;
  expires_at: string;
  accepted_by_user_id: string | null;
  accepted_at: string | null;
  declined_at: string | null;
  cancelled_at: string | null;
  created_at: string;
};

export type PendingWorkspaceInvitation = {
  id: string;
  workspace_id: string;
  workspace_name: string;
  invited_email: string;
  invited_role: WorkspaceInvitationRole;
  invited_by_user_id: string;
  invited_by_name: string | null;
  invitation_token: string;
  status: WorkspaceInvitationStatus;
  expires_at: string;
  created_at: string;
};

export async function createWorkspaceInvitation(
  workspaceId: string,
  invitedEmail: string,
  invitedRole: WorkspaceInvitationRole,
): Promise<{ invitation_id: string; invitation_token: string; expires_at: string }> {
  const { data, error } = await supabase.rpc('create_workspace_invitation', {
    p_workspace_id: workspaceId,
    p_invited_email: invitedEmail,
    p_invited_role: invitedRole,
    p_expires_in_hours: 24 * 7,
  });
  if (error) {
    const code = error.message?.split(/\s+/)[0];
    const friendly = describeEntitlementError(code);
    throw new Error(
      friendly !== 'This action is not allowed by the current plan.' ? friendly : error.message,
    );
  }
  const row = (data ?? [])[0];
  if (!row?.invitation_id || !row?.invitation_token || !row?.expires_at) {
    throw new Error('Could not create invitation.');
  }
  return row as { invitation_id: string; invitation_token: string; expires_at: string };
}

export async function listWorkspaceInvitations(workspaceId: string): Promise<WorkspaceInvitationRow[]> {
  const { data, error } = await supabase.rpc('list_workspace_invitations', {
    p_workspace_id: workspaceId,
    p_limit: 200,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as WorkspaceInvitationRow[];
}

export async function cancelWorkspaceInvitation(invitationId: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_workspace_invitation', {
    p_invitation_id: invitationId,
  });
  if (error) throw new Error(error.message);
}

export async function getPendingWorkspaceInvitationsForCurrentUser(): Promise<PendingWorkspaceInvitation[]> {
  const { data, error } = await supabase.rpc('get_my_pending_workspace_invitations');
  if (error) throw new Error(error.message);
  return (data ?? []) as PendingWorkspaceInvitation[];
}

export async function getWorkspaceInvitationByToken(token: string): Promise<PendingWorkspaceInvitation | null> {
  const { data, error } = await supabase.rpc('get_workspace_invitation_by_token', {
    p_token: token,
  });
  if (error) throw new Error(error.message);
  const row = (data ?? [])[0] as PendingWorkspaceInvitation | undefined;
  return row ?? null;
}

export async function acceptWorkspaceInvitation(invitationId: string): Promise<void> {
  const { error } = await supabase.rpc('accept_workspace_invitation', {
    p_invitation_id: invitationId,
  });
  if (error) throw new Error(error.message);
}

export async function declineWorkspaceInvitation(invitationId: string): Promise<void> {
  const { error } = await supabase.rpc('decline_workspace_invitation', {
    p_invitation_id: invitationId,
  });
  if (error) throw new Error(error.message);
}

export function hasPendingInvitePromptSkipFlag(): boolean {
  if (typeof window === 'undefined') return false;
  const key = 'aimlink.skipInvitePromptOnce';
  const val = window.sessionStorage.getItem(key);
  if (val === '1') {
    window.sessionStorage.removeItem(key);
    return true;
  }
  return false;
}

export function setPendingInvitePromptSkipFlag(): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem('aimlink.skipInvitePromptOnce', '1');
}
