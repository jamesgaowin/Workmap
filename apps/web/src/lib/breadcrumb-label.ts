/**
 * Breadcrumb / compact title: max `maxLen` Unicode scalars before middle truncation;
 * when longer, show first `edge` + … + last `edge` (defaults align with ~15 Hanzi total, ~7 per end).
 */
export function truncateBreadcrumbSegment(text: string, maxLen = 15, edge = 7): string {
  const s = (text ?? '').trim();
  if (!s) return s;
  const units = Array.from(s);
  if (units.length <= maxLen) return s;
  return `${units.slice(0, edge).join('')}…${units.slice(-edge).join('')}`;
}
