import { supabase } from '@/lib/supabase';

export function authCallbackUrl(): string {
  return `${window.location.origin}/auth/callback`;
}

export function resetPasswordUrl(): string {
  return `${window.location.origin}/auth/reset-password`;
}

export async function resendSignupConfirmation(email: string): Promise<{ error: Error | null }> {
  const trimmed = email.trim();
  if (!trimmed) return { error: new Error('Email is required.') };
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: trimmed,
    options: { emailRedirectTo: authCallbackUrl() },
  });
  return { error: error ? new Error(error.message) : null };
}

const ensureWorkspaceInFlight = new Map<string, Promise<void>>();

/** Persist default workspace whether the profile row already exists (trigger-created or legacy) or not. */
async function setUserDefaultWorkspace(userId: string, workspaceId: string): Promise<void> {
  const { data: existing, error: selErr } = await supabase
    .from('user_profiles')
    .select('id')
    .eq('id', userId)
    .maybeSingle();

  if (selErr) throw new Error(selErr.message);

  if (existing) {
    const { error } = await supabase
      .from('user_profiles')
      .update({ default_workspace_id: workspaceId })
      .eq('id', userId);
    if (error) throw new Error(error.message);
    return;
  }

  const { error } = await supabase.from('user_profiles').insert({
    id: userId,
    default_workspace_id: workspaceId,
  });
  if (error) throw new Error(error.message);
}

/**
 * Ensures `user_profiles.default_workspace_id` is set:
 * - reuse an existing membership's workspace (invited users with null default), or
 * - create a personal workspace when the user has no memberships.
 */
export async function ensureDefaultWorkspace(userId: string): Promise<void> {
  const pending = ensureWorkspaceInFlight.get(userId);
  if (pending) return pending;

  const run = async () => {
    const { data: profile, error: profileError } = await supabase
      .from('user_profiles')
      .select('default_workspace_id')
      .eq('id', userId)
      .maybeSingle();

    if (profileError) throw new Error(profileError.message);
    if (profile?.default_workspace_id) return;

    const { data: membership, error: memErr } = await supabase
      .from('workspace_memberships')
      .select('workspace_id')
      .eq('member_user_id', userId)
      .order('joined_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (memErr) throw new Error(memErr.message);
    if (membership?.workspace_id) {
      await setUserDefaultWorkspace(userId, membership.workspace_id);
      return;
    }

    const { data: workspace, error: insertError } = await supabase
      .from('workspaces')
      .insert({ name: 'My workspace', created_by_user_id: userId })
      .select('id')
      .single();

    if (insertError || !workspace?.id) {
      throw new Error(insertError?.message ?? 'Could not create workspace.');
    }

    await setUserDefaultWorkspace(userId, workspace.id);
  };

  const p = run().finally(() => {
    ensureWorkspaceInFlight.delete(userId);
  });
  ensureWorkspaceInFlight.set(userId, p);
  return p;
}
