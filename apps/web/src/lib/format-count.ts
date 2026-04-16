/** Sidebar / badge: cap display like legacy (99+). */
export function formatSidebarCount(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '0';
  if (n > 99) return '99+';
  return String(n);
}
