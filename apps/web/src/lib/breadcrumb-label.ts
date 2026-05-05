/** Project detail top bar / breadcrumb project name: max 40 Unicode scalars; ends ~19 + … + ~19 when truncating. */
export const PROJECT_DETAIL_TOPBAR_TITLE_MAX_UNITS = 40;
export const PROJECT_DETAIL_TOPBAR_TITLE_TRUNC_EDGE = 19;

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

let measureCanvas: HTMLCanvasElement | null = null;

function measureTextWidth(text: string, font: string): number {
  if (typeof document === 'undefined') return text.length * 8;
  measureCanvas ??= document.createElement('canvas');
  const ctx = measureCanvas.getContext('2d');
  if (!ctx) return text.length * 8;
  ctx.font = font;
  return ctx.measureText(text).width;
}

/**
 * Middle truncate by rendered width (px), not by fixed char count.
 * Keeps both ends and inserts `…` only when text exceeds `maxWidthPx`.
 */
export function truncateMiddleByWidth(text: string, maxWidthPx: number, font = '500 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif'): string {
  const s = (text ?? '').trim();
  if (!s) return s;
  const units = Array.from(s);
  if (units.length <= 2) return s;
  if (measureTextWidth(s, font) <= maxWidthPx) return s;

  const ellipsis = '…';
  let low = 1;
  let high = Math.floor((units.length - 1) / 2);
  let best = `${units[0]}${ellipsis}${units[units.length - 1]}`;

  while (low <= high) {
    const keep = Math.floor((low + high) / 2);
    const candidate = `${units.slice(0, keep).join('')}${ellipsis}${units.slice(-keep).join('')}`;
    if (measureTextWidth(candidate, font) <= maxWidthPx) {
      best = candidate;
      low = keep + 1;
    } else {
      high = keep - 1;
    }
  }

  return best;
}
