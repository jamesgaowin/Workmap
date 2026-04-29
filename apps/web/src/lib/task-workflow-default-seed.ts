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

function defaultRuleMeta(
  from: string,
  to: string,
): { rule_label: string | null; conditions: Record<string, unknown> } {
  const key = `${from}->${to}`;
  const base: Record<string, { rule_label: string | null; conditions: Record<string, unknown> }> = {
    'planning->doing': {
      rule_label: 'Take on',
      conditions: {
        action_key: 'take_on',
        visible_roles: ['participant'],
        require_comment: false,
      },
    },
    'doing->checking': {
      rule_label: 'Mark as done',
      conditions: {
        action_key: 'mark_done',
        visible_roles: ['assignee'],
        require_comment: true,
      },
    },
    'checking->archived': {
      rule_label: 'Confirm',
      conditions: {
        action_key: 'confirm',
        visible_roles: ['reviewer'],
        require_comment: true,
      },
    },
    'checking->doing': {
      rule_label: 'Reject / Recall',
      conditions: {
        action_key: 'reject_or_recall',
        visible_roles: ['assignee', 'reviewer'],
        require_comment: true,
      },
    },
  };
  const hit = base[key as keyof typeof base];
  return hit ?? { rule_label: null, conditions: {} };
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
    const { data: dup } = await supabase
      .from('task_workflow_rules')
      .select('id')
      .eq('blueprint_id', blueprintId)
      .eq('from_state_id', fromId)
      .eq('to_state_id', toId)
      .maybeSingle();
    if (dup?.id) continue;
    const meta = defaultRuleMeta(fromCode, toCode);
    const { error } = await supabase.from('task_workflow_rules').insert({
      workspace_id: workspaceId,
      blueprint_id: blueprintId,
      from_state_id: fromId,
      to_state_id: toId,
      rule_label: meta.rule_label,
      conditions: meta.conditions,
      list_position: nextPos++,
    });
    if (error) throw error;
  }
}
