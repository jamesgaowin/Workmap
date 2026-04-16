import { supabase } from '@/lib/supabase';

export async function fetchUserWorkspaces(userId: string): Promise<{ id: string; name: string }[]> {
  const { data: mem, error: e1 } = await supabase
    .from('workspace_memberships')
    .select('workspace_id')
    .eq('member_user_id', userId)
    .order('joined_at', { ascending: true });
  if (e1) throw new Error(e1.message);
  const ids = [...new Set((mem ?? []).map((m) => m.workspace_id))];
  if (!ids.length) return [];
  const { data: ws, error: e2 } = await supabase.from('workspaces').select('id, name').in('id', ids);
  if (e2) throw new Error(e2.message);
  const order = new Map(ids.map((id, i) => [id, i]));
  return (ws ?? [])
    .map((w) => ({ id: w.id, name: w.name }))
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

export async function setDefaultWorkspace(userId: string, workspaceId: string): Promise<void> {
  const { error } = await supabase
    .from('user_profiles')
    .update({ default_workspace_id: workspaceId })
    .eq('id', userId);
  if (error) throw new Error(error.message);
}
