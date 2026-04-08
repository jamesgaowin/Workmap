import { supabase } from '@/lib/supabase';

export async function createProjectWithBlueprint(params: {
  workspaceId: string;
  title: string;
  summary?: string;
  createdByUserId: string;
}): Promise<string> {
  const title = params.title.trim();
  if (!title) throw new Error('Title is required.');

  const { data: project, error } = await supabase
    .from('projects')
    .insert({
      workspace_id: params.workspaceId,
      title,
      summary: params.summary?.trim() || null,
      created_by_user_id: params.createdByUserId,
    })
    .select('id')
    .single();

  if (error) throw error;
  if (!project?.id) throw new Error('Project was not created.');

  const { data: bp } = await supabase
    .from('task_blueprints')
    .select('id')
    .eq('workspace_id', params.workspaceId)
    .eq('internal_code', 'general')
    .maybeSingle();

  if (bp?.id) {
    const { error: linkErr } = await supabase.from('project_task_blueprints').insert({
      project_id: project.id,
      blueprint_id: bp.id,
    });
    if (linkErr) console.warn('[createProjectWithBlueprint] link blueprint', linkErr);
  }

  return project.id;
}

export async function getGeneralBlueprintForProject(projectId: string): Promise<{
  blueprintId: string;
  openStateId: string;
} | null> {
  const { data: link } = await supabase
    .from('project_task_blueprints')
    .select('blueprint_id')
    .eq('project_id', projectId)
    .limit(1)
    .maybeSingle();

  const blueprintId = link?.blueprint_id;
  if (!blueprintId) return null;

  const { data: openRow } = await supabase
    .from('task_workflow_states')
    .select('id')
    .eq('blueprint_id', blueprintId)
    .eq('internal_code', 'open')
    .maybeSingle();

  if (!openRow?.id) return null;
  return { blueprintId, openStateId: openRow.id };
}

export async function createWorkTask(params: {
  workspaceId: string;
  projectId: string;
  blueprintId: string;
  openStateId: string;
  headline: string;
  createdByUserId: string;
  assigneeUserId: string | null;
}): Promise<void> {
  const headline = params.headline.trim();
  if (!headline) throw new Error('Task title is required.');

  const { error } = await supabase.from('work_tasks').insert({
    workspace_id: params.workspaceId,
    project_id: params.projectId,
    blueprint_id: params.blueprintId,
    workflow_state_id: params.openStateId,
    headline,
    created_by_user_id: params.createdByUserId,
    reporter_user_id: params.createdByUserId,
    assignee_user_id: params.assigneeUserId,
  });

  if (error) throw error;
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
