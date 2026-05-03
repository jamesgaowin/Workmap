import { useCallback, useState } from 'react';

/** One shared map for all task DataTables (Todo + project detail); survives data/realtime refreshes. */
export const SHARED_TASK_TABLE_COLUMN_WIDTHS_KEY = 'aimlink_task_table_column_widths_v1';

const KNOWN_COLUMN_IDS = new Set([
  'headline',
  'project',
  'task_type',
  'schedule',
  'status',
  'assignee',
  'reviewer',
  'subtasks',
  'predecessors',
  'discussions',
]);

function sanitizeWidths(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!KNOWN_COLUMN_IDS.has(k)) continue;
    const n = typeof v === 'number' ? v : Number(v);
    if (Number.isFinite(n) && n >= 40 && n <= 2000) out[k] = Math.round(n);
  }
  return out;
}

export function readSharedTaskTableColumnWidths(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(SHARED_TASK_TABLE_COLUMN_WIDTHS_KEY);
    if (!raw) return {};
    return sanitizeWidths(JSON.parse(raw));
  } catch {
    return {};
  }
}

function writeStorage(next: Record<string, number>): void {
  try {
    localStorage.setItem(SHARED_TASK_TABLE_COLUMN_WIDTHS_KEY, JSON.stringify(next));
  } catch {
    /* ignore quota / private mode */
  }
}

export function useSharedTaskTableColumnWidths(): {
  columnWidthsPx: Record<string, number>;
  onColumnWidthChange: (columnId: string, widthPx: number) => void;
} {
  const [columnWidthsPx, setColumnWidthsPx] = useState<Record<string, number>>(readSharedTaskTableColumnWidths);

  const onColumnWidthChange = useCallback((columnId: string, widthPx: number) => {
    if (!KNOWN_COLUMN_IDS.has(columnId)) return;
    const w = Math.round(widthPx);
    if (!Number.isFinite(w)) return;
    setColumnWidthsPx((prev) => {
      const next = { ...prev, [columnId]: w };
      writeStorage(next);
      return next;
    });
  }, []);

  return { columnWidthsPx, onColumnWidthChange };
}
