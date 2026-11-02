/**
 * Soft section fills for Flow map frames. Depth matches the original amber wash
 * (`~0.2` fill, mid border, pale item tint); other hues stay in the same range.
 */

import type { MindTreeNode } from '@/lib/mind-map-document';

export type SectionTone = {
  id: string;
  /** Expanded group wash. */
  fill: string;
  /** Group edge stroke. */
  border: string;
  /** Parent / L1 task chip fill. */
  item: string;
  /** Top-left corner mark. */
  accent: string;
};

/** Amber first — same depth as the legacy single-tone frames. */
export const SECTION_TONES: readonly SectionTone[] = [
  {
    id: 'amber',
    fill: 'rgba(245, 158, 11, 0.2)',
    border: 'rgba(180, 83, 9, 0.55)',
    item: '#fff6ee',
    accent: '#f59e0b',
  },
  {
    id: 'sky',
    fill: 'rgba(14, 165, 233, 0.2)',
    border: 'rgba(3, 105, 161, 0.55)',
    item: '#f0f9ff',
    accent: '#0ea5e9',
  },
  {
    id: 'emerald',
    fill: 'rgba(16, 185, 129, 0.2)',
    border: 'rgba(4, 120, 87, 0.55)',
    item: '#ecfdf5',
    accent: '#10b981',
  },
  {
    id: 'violet',
    fill: 'rgba(139, 92, 246, 0.2)',
    border: 'rgba(91, 33, 182, 0.55)',
    item: '#f5f3ff',
    accent: '#8b5cf6',
  },
  {
    id: 'rose',
    fill: 'rgba(244, 63, 94, 0.18)',
    border: 'rgba(190, 18, 60, 0.55)',
    item: '#fff1f2',
    accent: '#f43f5e',
  },
  {
    id: 'teal',
    fill: 'rgba(20, 184, 166, 0.2)',
    border: 'rgba(15, 118, 110, 0.55)',
    item: '#f0fdfa',
    accent: '#14b8a6',
  },
  {
    id: 'indigo',
    fill: 'rgba(99, 102, 241, 0.18)',
    border: 'rgba(67, 56, 202, 0.55)',
    item: '#eef2ff',
    accent: '#6366f1',
  },
  {
    id: 'lime',
    fill: 'rgba(132, 204, 22, 0.22)',
    border: 'rgba(77, 124, 15, 0.55)',
    item: '#f7fee7',
    accent: '#84cc16',
  },
];

export function toneAt(index: number): SectionTone {
  const list = SECTION_TONES;
  return list[((index % list.length) + list.length) % list.length]!;
}

export function mindRootId(tree: MindTreeNode[]): string | null {
  return tree.find((node) => node.parentId === null)?.id ?? null;
}

/** Direct children of the project root — Work Map sections. */
export function mindSections(tree: MindTreeNode[]): MindTreeNode[] {
  const rootId = mindRootId(tree);
  if (!rootId) return [];
  return tree.filter((node) => node.parentId === rootId);
}

export function sectionToneById(tree: MindTreeNode[]): Map<string, SectionTone> {
  const map = new Map<string, SectionTone>();
  mindSections(tree).forEach((section, index) => {
    map.set(section.id, toneAt(index));
  });
  return map;
}

/** Walk mind parents until the node under root (the section). */
export function sectionIdForNode(nodeId: string, tree: MindTreeNode[]): string | null {
  const byId = new Map(tree.map((node) => [node.id, node]));
  const rootId = mindRootId(tree);
  if (!rootId) return null;
  let cursor = byId.get(nodeId);
  const seen = new Set<string>();
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    if (cursor.parentId === rootId) return cursor.id;
    if (cursor.parentId == null) return null;
    cursor = byId.get(cursor.parentId);
  }
  return null;
}

/** True when the task is a direct child of a section (not a nested subtask). */
export function isSectionTopTask(taskId: string, tree: MindTreeNode[]): boolean {
  const byId = new Map(tree.map((node) => [node.id, node]));
  const rootId = mindRootId(tree);
  const node = byId.get(taskId);
  if (!rootId || !node?.parentId) return false;
  const parent = byId.get(node.parentId);
  return Boolean(parent && parent.parentId === rootId);
}

export function nextSectionLabel(tree: MindTreeNode[]): string {
  const used = new Set(mindSections(tree).map((section) => section.label.trim().toLowerCase()));
  let n = mindSections(tree).length + 1;
  while (used.has(`section ${n}`)) n += 1;
  return `Section ${n}`;
}
