import { supabase } from '@/lib/supabase';
import { toErrorMessage } from '@/lib/supabase-error';
import { parseAllowedTaskBlueprintIds } from '@/lib/project-rules';
import { describeEntitlementError } from '@/lib/workspace-entitlements';

export async function createProjectWithBlueprint(params: {
  workspaceId: string;
  title: string;
  summary?: string;
  createdByUserId: string;
}): Promise<string> {
  const title = params.title.trim();
  if (!title) throw new Error('Title is required.');
  const preflight = await supabase.schema('crm').rpc('assert_can_create_project', {
    p_workspace_id: params.workspaceId,
  });
  if (preflight.error && !/Could not find the function|schema cache|PGRST202|Invalid schema|does not exist/i.test(preflight.error.message)) {
    const code = preflight.error.message.split(/\s+/)[0];
    throw new Error(describeEntitlementError(code));
  }

  const summary = params.summary?.trim() || null;

  const rpc = await supabase.rpc('create_workspace_project', {
    p_workspace_id: params.workspaceId,
    p_title: title,
    p_summary: summary,
  });

  const rpcMsg = rpc.error?.message ?? '';
  const rpcMissing =
    rpcMsg.includes('Could not find the function') ||
    rpcMsg.includes('schema cache') ||
    rpc.error?.code === 'PGRST202';

  let projectId: string;

  if (!rpc.error && rpc.data) {
    projectId = rpc.data as string;
  } else if (rpcMissing) {
    const { data: project, error } = await supabase
      .from('projects')
      .insert({
        workspace_id: params.workspaceId,
        title,
        summary,
        created_by_user_id: params.createdByUserId,
      })
      .select('id')
      .single();

    if (error) throw new Error(toErrorMessage(error, 'Could not create project.'));
    if (!project?.id) throw new Error('Project was not created.');
    projectId = project.id;
  } else {
    throw new Error(
      toErrorMessage(
        rpc.error,
        'Could not create project. Apply migration 20260416160000_create_workspace_project_rpc.sql (and 20260416140000_project_insert_triggers_bypass_rls.sql) on Supabase, then retry.',
      ),
    );
  }

  const { data: bp } = await supabase
    .from('task_blueprints')
    .select('id')
    .eq('workspace_id', params.workspaceId)
    .in('internal_code', ['task', 'general'])
    .order('internal_code', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (bp?.id) {
    const { error: linkErr } = await supabase.from('project_task_blueprints').insert({
      project_id: projectId,
      blueprint_id: bp.id,
    });
    if (linkErr) console.warn('[createProjectWithBlueprint] link blueprint', linkErr);
  }

  return projectId;
}

export async function getDefaultListId(projectId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('project_lists')
    .select('id')
    .eq('project_id', projectId)
    .eq('is_default', true)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) {
    console.warn('[getDefaultListId]', error);
    return null;
  }
  return data?.id ?? null;
}

/** Resolves linked blueprint + `open` state, honoring `project_rules.allowed_task_blueprint_ids` when set. */
export async function pickTaskBlueprintOpenState(
  projectId: string,
  allowedBlueprintIds: string[] | null,
): Promise<{ blueprintId: string; openStateId: string } | null> {
  const { data: links, error } = await supabase
    .from('project_task_blueprints')
    .select('blueprint_id')
    .eq('project_id', projectId)
    .order('linked_at', { ascending: true });
  if (error) {
    console.warn('[pickTaskBlueprintOpenState]', error);
    return null;
  }
  let ids = (links ?? []).map((r) => r.blueprint_id as string).filter(Boolean);
  if (allowedBlueprintIds?.length) {
    const allow = new Set(allowedBlueprintIds);
    ids = ids.filter((id) => allow.has(id));
  }
  if (!ids.length) return null;

  const { data: brows, error: bErr } = await supabase
    .from('task_blueprints')
    .select('id, internal_code')
    .in('id', ids)
    .is('retired_at', null);
  if (bErr) {
    console.warn('[pickTaskBlueprintOpenState]', bErr);
    return null;
  }
  const list = brows ?? [];
  if (!list.length) return null;
  const taskId = list.find((b) => b.internal_code === 'task')?.id;
  const generalId = list.find((b) => b.internal_code === 'general')?.id;
  const preferredId = taskId ?? generalId;
  const blueprintId = preferredId && ids.includes(preferredId) ? preferredId : ids[0]!;

  const { data: openRow } = await supabase
    .from('task_workflow_status')
    .select('id')
    .eq('blueprint_id', blueprintId)
    .eq('internal_code', 'planning')
    .order('list_position', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!openRow?.id) return null;
  return { blueprintId, openStateId: openRow.id };
}

export async function getGeneralBlueprintForProject(projectId: string): Promise<{
  blueprintId: string;
  openStateId: string;
} | null> {
  const { data: proj } = await supabase.from('projects').select('project_rules').eq('id', projectId).maybeSingle();
  const allowed = parseAllowedTaskBlueprintIds(proj?.project_rules ?? null);
  return pickTaskBlueprintOpenState(projectId, allowed);
}

/** Columns returned after insert — aligned with project detail task lists / `TaskRow`. */
export type CreatedWorkTaskRow = {
  id: string;
  headline: string;
  list_id: string;
  parent_task_id: string | null;
  assignee_user_id: string | null;
  reviewer_user_id: string | null;
  workflow_state_id: string | null;
  due_on: string | null;
};

export async function createWorkTask(params: {
  workspaceId: string;
  projectId: string;
  blueprintId: string;
  openStateId: string;
  listId: string;
  headline: string;
  createdByUserId: string;
  assigneeUserId: string | null;
  reviewerUserId?: string | null;
  parentTaskId?: string | null;
  /** `timestamptz`: ISO **UTC** string (use `composeDbSchedule` / device-local wall time → `toISOString()`). */
  dueOn?: string | null;
  /** `timestamptz`: ISO **UTC** string. */
  plannedStartOn?: string | null;
}): Promise<CreatedWorkTaskRow> {
  const headline = params.headline.trim();
  if (!headline) throw new Error('Task title is required.');

  const { data, error } = await supabase
    .from('tasks')
    .insert({
      workspace_id: params.workspaceId,
      project_id: params.projectId,
      blueprint_id: params.blueprintId,
      workflow_state_id: params.openStateId,
      list_id: params.listId,
      parent_task_id: params.parentTaskId ?? null,
      headline,
      creator_user_id: params.createdByUserId,
      reporter_user_id: params.createdByUserId,
      assignee_user_id: params.assigneeUserId,
      reviewer_user_id: params.reviewerUserId ?? null,
      due_on: params.dueOn?.trim() || null,
      planned_start_on: params.plannedStartOn?.trim() || null,
    })
    .select('id, headline, list_id, parent_task_id, assignee_user_id, reviewer_user_id, workflow_state_id, due_on')
    .single();

  if (error) throw error;
  if (!data) throw new Error('Task was not created.');
  return data as CreatedWorkTaskRow;
}

export async function fetchProfilesMap(userIds: string[]): Promise<Map<string, { full_name: string | null }>> {
  const uniq = [...new Set(userIds.filter(Boolean))];
  const map = new Map<string, { full_name: string | null }>();
  if (!uniq.length) return map;

  const { data, error } = await supabase.from('user_profiles').select('id, full_name').in('id', uniq);
  if (error) throw error;
  for (const row of data ?? []) {
    map.set(row.id, { full_name: row.full_name });
  }
  return map;
}

export async function fetchProfilesIdentityMap(
  userIds: string[],
): Promise<Map<string, { full_name: string | null; email: string | null }>> {
  const uniq = [...new Set(userIds.filter(Boolean))];
  const map = new Map<string, { full_name: string | null; email: string | null }>();
  if (!uniq.length) return map;

  const { data, error } = await supabase.from('user_profiles').select('id, full_name, email').in('id', uniq);
  if (error) throw error;
  for (const row of data ?? []) {
    map.set(row.id, {
      full_name: row.full_name,
      email: typeof row.email === 'string' ? row.email.trim() || null : null,
    });
  }
  return map;
}
