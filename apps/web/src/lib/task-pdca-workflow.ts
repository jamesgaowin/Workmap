/**
 * Default PDCA workflow (planning → doing → checking → archived) helpers.
 * Blueprints expose `task_workflow_status.internal_code` in { planning, doing, checking, archived }.
 * Customization (extra states, labels, actions) will live in blueprint preferences — see PRD REQ-WORKFLOW-PDCA-001.
 */

export type PdcaPhase = 'planning' | 'doing' | 'checking' | 'archived';

export function pdcaPhaseFromWorkflowState(
  states: { id: string; internal_code: string | null }[],
  workflowStateId: string | null,
): PdcaPhase | null {
  if (!workflowStateId) return null;
  const ic = (states.find((s) => s.id === workflowStateId)?.internal_code ?? '').toLowerCase();
  if (ic === 'planning') return 'planning';
  if (ic === 'doing') return 'doing';
  if (ic === 'checking') return 'checking';
  if (ic === 'archived') return 'archived';
  return null;
}

/** First matching row per phase (lowest list_position when duplicates exist). */
export function workflowStateIdForPdcaPhase(
  states: { id: string; internal_code: string | null; list_position?: number | null }[],
  phase: PdcaPhase,
): string | null {
  const rows = states.filter((s) => (s.internal_code ?? '').toLowerCase() === phase);
  if (rows.length === 0) return null;
  rows.sort((a, b) => (a.list_position ?? 0) - (b.list_position ?? 0));
  return rows[0]!.id;
}

export function formatWorkflowOutcomeBody(kindLabel: string, note: string): string {
  const n = note.trim();
  return n ? `[${kindLabel}]\n\n${n}` : `[${kindLabel}]`;
}
