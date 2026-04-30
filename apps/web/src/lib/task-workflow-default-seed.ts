import { supabase } from '@/lib/supabase';

/** Canonical PDCA phases stored in `task_workflow_status.internal_code`. */
const DEFAULT_PHASES = [
  {
    internal_code: 'planning',
    display_label: 'Planning',
    list_position: 10,
    is_start_state: true,
    is_end_state: false,
  },
  {
    internal_code: 'doing',
    display_label: 'Doing',
    list_position: 20,
    is_start_state: false,
    is_end_state: false,
  },
  {
    internal_code: 'checking',
    display_label: 'Checking',
    list_position: 30,
    is_start_state: false,
    is_end_state: false,
  },
  {
    internal_code: 'archived',
    display_label: 'Archived',
    list_position: 40,
    is_start_state: false,
    is_end_state: true,
  },
] as const;

/** One role per transition (`visible_roles` length 1). */
function primaryRoleFromConditions(conditions: Record<string, unknown> | null | undefined): string {
  const raw = conditions?.visible_roles;
  if (!Array.isArray(raw) || typeof raw[0] !== 'string') return '';
  return raw[0].toLowerCase();
}

function defaultRulesForPair(
  from: string,
  to: string,
): { rule_label: string | null; conditions: Record<string, unknown> }[] {
  const key = `${from}->${to}`;
  const base: Record<string, { rule_label: string | null; conditions: Record<string, unknown> }[]> = {
    'planning->doing': [
      {
        rule_label: 'Take on',
        conditions: {
          action_key: 'take_on',
          visible_roles: ['participant'],
          require_comment: false,
        },
      },
    ],
    'doing->checking': [
      {
        rule_label: 'Mark as done',
        conditions: {
          action_key: 'mark_done',
          visible_roles: ['assignee'],
          require_comment: true,
        },
      },
    ],
    'checking->archived': [
      {
        rule_label: 'Confirm',
        conditions: {
          action_key: 'confirm',
          visible_roles: ['reviewer'],
          require_comment: true,
        },
      },
    ],
    'checking->doing': [
      {
        rule_label: 'Reject / Recall',
        conditions: {
          action_key: 'reject_or_recall',
          visible_roles: ['assignee'],
          require_comment: true,
        },
      },
      {
        rule_label: 'Reject / Recall',
        conditions: {
          action_key: 'reject_or_recall',
          visible_roles: ['reviewer'],
          require_comment: true,
        },
      },
    ],
  };
  const hit = base[key as keyof typeof base];
  return hit ?? [];
}

/**
 * Ensures the default Open → PDCA-style graph exists for a blueprint (REQ-WORKFLOW-PDCA-001).
 * Safe to call repeatedly: only inserts missing rows / rules.
 */
export async function ensureDefaultPdcaWorkflow(workspaceId: string, blueprintId: string): Promise<void> {
  for (const row of DEFAULT_PHASES) {
    const { data: exists } = await supabase
      .from('task_workflow_status')
      .select('id')
      .eq('blueprint_id', blueprintId)
      .eq('internal_code', row.internal_code)
      .limit(1)
      .maybeSingle();
    if (exists?.id) continue;
    const ins = await supabase.from('task_workflow_status').insert({
      workspace_id: workspaceId,
      blueprint_id: blueprintId,
      internal_code: row.internal_code,
      display_label: row.display_label,
      list_position: row.list_position,
      is_start_state: row.is_start_state,
      is_end_state: row.is_end_state,
      canonical_phase_anchor: row.internal_code,
    });
    if (ins.error) throw ins.error;
  }

  const stateIdByCode: Partial<Record<(typeof DEFAULT_PHASES)[number]['internal_code'], string>> = {};
  for (const row of DEFAULT_PHASES) {
    const { data } = await supabase
      .from('task_workflow_status')
      .select('id')
      .eq('blueprint_id', blueprintId)
      .eq('internal_code', row.internal_code)
      .order('list_position', { ascending: true })
      .limit(1)
      .maybeSingle();
    if (data?.id) stateIdByCode[row.internal_code] = data.id as string;
  }

  const pairs: [keyof typeof stateIdByCode, keyof typeof stateIdByCode][] = [
    ['planning', 'doing'],
    ['doing', 'checking'],
    ['checking', 'archived'],
    ['checking', 'doing'],
  ];

  let nextPos = 0;
  const { data: existingRules } = await supabase
    .from('task_workflow_rules')
    .select('list_position')
    .eq('blueprint_id', blueprintId)
    .order('list_position', { ascending: false })
    .limit(1);
  if (existingRules?.length && typeof existingRules[0]?.list_position === 'number') {
    nextPos = (existingRules[0].list_position as number) + 1;
  }

  for (const [fromCode, toCode] of pairs) {
    const fromId = stateIdByCode[fromCode];
    const toId = stateIdByCode[toCode];
    if (!fromId || !toId) continue;
    const specs = defaultRulesForPair(fromCode, toCode);
    const { data: existingRows } = await supabase
      .from('task_workflow_rules')
      .select('id, conditions')
      .eq('blueprint_id', blueprintId)
      .eq('from_state_id', fromId)
      .eq('to_state_id', toId);
    const existingRoles = new Set(
      (existingRows ?? []).map((row) => primaryRoleFromConditions(row.conditions as Record<string, unknown>)),
    );
    for (const spec of specs) {
      const role = primaryRoleFromConditions(spec.conditions);
      if (!role || existingRoles.has(role)) continue;
      const { error } = await supabase.from('task_workflow_rules').insert({
        workspace_id: workspaceId,
        blueprint_id: blueprintId,
        from_state_id: fromId,
        to_state_id: toId,
        rule_label: spec.rule_label,
        conditions: spec.conditions,
        list_position: nextPos++,
      });
      if (error) throw error;
      existingRoles.add(role);
    }
  }

  await migrateLegacyOpenDoneWorkflowStates(workspaceId, blueprintId);
}

/**
 * Legacy workspaces seeded Open/Done before PDCA (`planning`/`archived`).
 * After `DEFAULT_PHASES` exist, move tasks still on `open`/`done` state rows onto canonical phases.
 */
async function migrateLegacyOpenDoneWorkflowStates(workspaceId: string, blueprintId: string): Promise<void> {
  const { data: rows, error } = await supabase
    .from('task_workflow_status')
    .select('id, internal_code')
    .eq('blueprint_id', blueprintId)
    .in('internal_code', ['open', 'done', 'planning', 'archived']);

  if (error) {
    console.warn('[migrateLegacyOpenDoneWorkflowStates]', error);
    return;
  }

  const byCode = new Map<string, string>();
  for (const r of rows ?? []) {
    const code = (r as { internal_code?: string }).internal_code;
    const id = (r as { id?: string }).id;
    if (typeof code === 'string' && typeof id === 'string') byCode.set(code, id);
  }

  const openId = byCode.get('open');
  const doneId = byCode.get('done');
  const planningId = byCode.get('planning');
  const archivedId = byCode.get('archived');

  if (openId && planningId) {
    const { error: u1 } = await supabase
      .from('tasks')
      .update({ workflow_state_id: planningId })
      .eq('workspace_id', workspaceId)
      .eq('blueprint_id', blueprintId)
      .eq('workflow_state_id', openId);
    if (u1) console.warn('[migrateLegacyOpenDoneWorkflowStates] open→planning', u1);
  }

  if (doneId && archivedId) {
    const { error: u2 } = await supabase
      .from('tasks')
      .update({ workflow_state_id: archivedId })
      .eq('workspace_id', workspaceId)
      .eq('blueprint_id', blueprintId)
      .eq('workflow_state_id', doneId);
    if (u2) console.warn('[migrateLegacyOpenDoneWorkflowStates] done→archived', u2);
  }
}
