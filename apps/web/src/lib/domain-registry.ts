import type { CanonicalPhase, DefaultAccountableParty } from '@/lib/domain-model';
import { DOMAIN_DEFAULT_ACCOUNTABLE } from '@/lib/domain-model';
import { supabase } from '@/lib/supabase';

/** Loads `task_canonical_phase_registry`; falls back to {@link DOMAIN_DEFAULT_ACCOUNTABLE} on failure. */
export async function fetchCanonicalPhaseAccountableMap(): Promise<
  Map<CanonicalPhase, DefaultAccountableParty>
> {
  const map = new Map<CanonicalPhase, DefaultAccountableParty>();
  for (const [k, v] of Object.entries(DOMAIN_DEFAULT_ACCOUNTABLE)) {
    map.set(k as CanonicalPhase, v);
  }

  const { data, error } = await supabase
    .from('task_canonical_phase_registry')
    .select('phase, default_accountable_party');

  if (error || !data?.length) {
    return map;
  }

  for (const row of data as {
    phase: CanonicalPhase;
    default_accountable_party: DefaultAccountableParty;
  }[]) {
    map.set(row.phase, row.default_accountable_party);
  }
  return map;
}
