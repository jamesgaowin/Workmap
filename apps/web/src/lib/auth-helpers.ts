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

/** First-time users: create a personal workspace when they have no memberships and no default_workspace_id. */
export async function ensureDefaultWorkspace(userId: string): Promise<void> {
  const pending = ensureWorkspaceInFlight.get(userId);
  if (pending) return pending;

  const run = async () => {
    const { data: profile, error: profileError } = await supabase
      .from('user_profiles')
      .select('default_workspace_id')
      .eq('id', userId)
      .maybeSingle();

    if (profileError || profile?.default_workspace_id) return;

    const { count, error: countError } = await supabase
      .from('workspace_memberships')
      .select('*', { count: 'exact', head: true })
      .eq('member_user_id', userId);

    if (countError || (count ?? 0) > 0) return;

    const { data: workspace, error: insertError } = await supabase
      .from('workspaces')
      .insert({ name: 'My workspace', created_by_user_id: userId })
      .select('id')
      .single();

    if (insertError || !workspace?.id) {
      console.warn('[ensureDefaultWorkspace] workspace insert', insertError);
      return;
    }

    const { error: updateError } = await supabase
      .from('user_profiles')
      .update({ default_workspace_id: workspace.id })
      .eq('id', userId);

    if (updateError) console.warn('[ensureDefaultWorkspace] profile update', updateError);
  };

  const p = run().finally(() => {
    ensureWorkspaceInFlight.delete(userId);
  });
  ensureWorkspaceInFlight.set(userId, p);
  return p;
}
