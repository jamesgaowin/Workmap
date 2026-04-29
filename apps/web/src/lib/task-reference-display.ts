import { toErrorMessage } from '@/lib/supabase-error';

/** Fallback when `tasks.reference_code` is unset or column not migrated: `YYYYMMDD` + `00` + last 6 hex chars of task id. */
export function buildDefaultTaskReferenceCode(taskId: string, createdAtIso?: string | null): string {
  const compact = taskId.replace(/-/g, '').toLowerCase();
  const tail = compact.slice(-6).toUpperCase();
  const d = createdAtIso ? new Date(createdAtIso) : new Date();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}${m}${day}00${tail}`;
}

export function resolveTaskReferenceDisplay(
  taskId: string,
  referenceCode: string | null | undefined,
  createdAtIso?: string | null,
): string {
  const trimmed = typeof referenceCode === 'string' ? referenceCode.trim() : '';
  if (trimmed) return trimmed;
  return buildDefaultTaskReferenceCode(taskId, createdAtIso);
}

export function isSupabaseMissingTasksReferenceCodeColumn(err: unknown): boolean {
  const msg = toErrorMessage(err, '');
  if (!msg.includes('reference_code')) return false;
  return msg.includes('does not exist') || msg.includes('schema cache');
}
