import { supabase } from '@/lib/supabase';
import { toErrorMessage } from '@/lib/supabase-error';
import type { SupabaseClient } from '@supabase/supabase-js';

export async function fetchUserWorkspaces(
  userId: string,
  client: SupabaseClient = supabase,
): Promise<{ id: string; name: string }[]> {
  const { data: mem, error: e1 } = await client
    .from('workspace_memberships')
    .select('workspace_id')
    .eq('member_user_id', userId)
    .order('joined_at', { ascending: true });
  if (e1) throw new Error(e1.message);
  const ids = [...new Set((mem ?? []).map((m) => m.workspace_id))];
  if (!ids.length) return [];
  const { data: ws, error: e2 } = await client.from('workspaces').select('id, name').in('id', ids);
  if (e2) throw new Error(e2.message);
  const order = new Map(ids.map((id, i) => [id, i]));
  return (ws ?? [])
    .map((w) => ({ id: w.id, name: w.name }))
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

export async function setDefaultWorkspace(userId: string, workspaceId: string): Promise<void> {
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
 * Creates a workspace owned by the current user.
 * Prefer RPC `create_workspace_as_owner` (migration 20260417180000): it uses `SET LOCAL row_security = off`
 * so AFTER INSERT triggers can seed memberships and blueprints without nested RLS failures.
 * Falls back to direct `workspaces` insert if the RPC is not deployed (schema cache / PGRST202).
 */
export async function createWorkspaceAsOwner(displayName: string): Promise<string> {
  const trimmed = displayName.trim();
  if (!trimmed) throw new Error('Organization name is required.');

  const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
  if (sessionErr) throw new Error(sessionErr.message);
  const uid = sessionData.session?.user?.id;
  if (!uid) throw new Error('You must be signed in to create an organization.');

  const rpc = await supabase.rpc('create_workspace_as_owner', { p_display_name: trimmed });
  const rpcMsg = rpc.error?.message ?? '';
  const rpcMissing =
    rpcMsg.includes('Could not find the function') ||
    rpcMsg.includes('schema cache') ||
    rpc.error?.code === 'PGRST202';

  if (!rpc.error && rpc.data) {
    return rpc.data as string;
  }

  if (rpcMissing) {
    const { data, error } = await supabase
      .from('workspaces')
      .insert({ name: trimmed, created_by_user_id: uid })
      .select('id')
      .single();
    if (error || !data?.id) {
      throw new Error(
        toErrorMessage(
          error,
          'Could not create organization. Apply migrations 20260417180000_workspace_create_triggers_bypass_rls.sql and 20260714180000_fix_workspace_default_blueprint_pdca.sql on Supabase, then retry.',
        ),
      );
    }
    return data.id as string;
  }

  throw new Error(
    toErrorMessage(
      rpc.error,
      'Could not create organization. Apply migrations 20260417180000_workspace_create_triggers_bypass_rls.sql and 20260714180000_fix_workspace_default_blueprint_pdca.sql on Supabase, then retry.',
    ),
  );
}
