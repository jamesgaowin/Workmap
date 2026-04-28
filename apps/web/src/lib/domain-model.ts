/** Product canonical lifecycle (REQ-DOMAIN-001). Mirrors DB enum `task_canonical_phase`. */
export type CanonicalPhase = 'planning' | 'doing' | 'checking' | 'archived';

/** Default accountable party per phase (`task_default_accountable_party` + registry). */
export type DefaultAccountableParty = 'creator_assigner' | 'executor' | 'reviewer' | 'none';

export const CANONICAL_PHASE_OPTIONS: { value: CanonicalPhase; label: string }[] = [
  { value: 'planning', label: 'Planning' },
  { value: 'doing', label: 'Doing' },
  { value: 'checking', label: 'Checking' },
  { value: 'archived', label: 'Archived' },
];

/** English label for `work_tasks.canonical_phase` in list UI. */
export function canonicalPhaseLabel(phase: string | null | undefined): string {
  if (!phase) return '—';
  const hit = CANONICAL_PHASE_OPTIONS.find((o) => o.value === phase);
  return hit?.label ?? phase;
}

/** Single-letter badge for canonical phase (P/D/C/A) in dense table UI. */
export function canonicalPhaseLetter(phase: string | null | undefined): string {
  switch (phase) {
    case 'planning':
      return 'P';
    case 'doing':
      return 'D';
    case 'checking':
      return 'C';
    case 'archived':
      return 'A';
    default:
      return '—';
  }
}

/** Fallback when `task_canonical_phase_registry` is not migrated or unreachable. */
export const DOMAIN_DEFAULT_ACCOUNTABLE: Record<CanonicalPhase, DefaultAccountableParty> = {
  planning: 'creator_assigner',
  doing: 'executor',
  checking: 'reviewer',
  archived: 'none',
};

export function defaultAccountableLabel(party: DefaultAccountableParty): string {
  switch (party) {
    case 'creator_assigner':
      return 'Creator / assigner';
    case 'executor':
      return 'Executor';
    case 'reviewer':
      return 'Reviewer';
    case 'none':
      return 'None';
    default:
      return party;
  }
}
