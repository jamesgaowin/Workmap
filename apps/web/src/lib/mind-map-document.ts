/**
 * Mind-map tree stored inside `workmap.mind_maps.mind_map_document` (one JSON file with the schedule and links).
 * Tree shape matches the standalone Project-map editor export (array of MindTreeNode).
 * Outline (indent text) rules: **4 leading spaces** (or tab = 4 space-width units) = one child level (Work Map Text mode).
 */

export type MindTreeNode = {
  id: string;
  label: string;
  parentId: string | null;
  collapsed: boolean;
};

export const MIND_MAP_DOCUMENT_SCHEMA_VERSION = 1 as const;

export type MindMapDocumentV1 = {
  schemaVersion: typeof MIND_MAP_DOCUMENT_SCHEMA_VERSION;
  tree: MindTreeNode[];
  layout?: {
    dir?: 'LR' | 'TB' | 'RL' | 'Text';
    layoutMode?: 'free' | 'auto';
  };
};

const ROOT_ID = 'root';

/** Default starter tree (English labels per product rules). */
export function defaultMindTree(title: string): MindTreeNode[] {
  const t = title.trim() || 'Untitled draft';
  return [
    { id: ROOT_ID, label: t, parentId: null, collapsed: false },
    { id: 'l1', label: 'Section 1', parentId: ROOT_ID, collapsed: false },
    { id: 'l2', label: 'Section 2', parentId: ROOT_ID, collapsed: false },
    { id: 't1', label: 'Task 1', parentId: 'l1', collapsed: false },
    { id: 't2', label: 'Task 2', parentId: 'l1', collapsed: false },
  ];
}

export function defaultMindMapDocument(title: string): MindMapDocumentV1 {
  return {
    schemaVersion: MIND_MAP_DOCUMENT_SCHEMA_VERSION,
    tree: defaultMindTree(title),
    layout: { dir: 'TB', layoutMode: 'auto' },
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function normalizeNode(raw: unknown): MindTreeNode | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id : null;
  const label = typeof raw.label === 'string' ? raw.label : '';
  const parentId = raw.parentId === null || typeof raw.parentId === 'string' ? raw.parentId : null;
  const collapsed = typeof raw.collapsed === 'boolean' ? raw.collapsed : false;
  if (!id) return null;
  return { id, label, parentId, collapsed };
}

/** Ensure single root uses `root` id so `textToTree` / `treeToText` round-trip safely. */
function normalizeRootId(tree: MindTreeNode[]): MindTreeNode[] {
  const roots = tree.filter((n) => n.parentId === null);
  if (roots.length !== 1) return tree;
  const old = roots[0]!.id;
  if (old === ROOT_ID) return tree;
  return tree.map((n) => {
    if (n.id === old) return { ...n, id: ROOT_ID };
    return n.parentId === old ? { ...n, parentId: ROOT_ID } : n;
  });
}

/**
 * Parse DB jsonb into a v1 document. Unknown / legacy shapes fall back to a new default tree
 * whose root label follows `fallbackTitle`.
 */
export function parseMindMapDocument(raw: unknown, fallbackTitle: string): MindMapDocumentV1 {
  if (isRecord(raw) && raw.schemaVersion === MIND_MAP_DOCUMENT_SCHEMA_VERSION && Array.isArray(raw.tree)) {
    const tree = normalizeRootId(raw.tree.map(normalizeNode).filter(Boolean) as MindTreeNode[]);
    const roots = tree.filter((n) => n.parentId === null);
    if (roots.length === 1 && roots[0]) {
      return {
        schemaVersion: MIND_MAP_DOCUMENT_SCHEMA_VERSION,
        tree,
        layout: isRecord(raw.layout) ? (raw.layout as MindMapDocumentV1['layout']) : undefined,
      };
    }
  }
  if (Array.isArray(raw)) {
    const tree = normalizeRootId(raw.map(normalizeNode).filter(Boolean) as MindTreeNode[]);
    const roots = tree.filter((n) => n.parentId === null);
    if (roots.length === 1) {
      return { schemaVersion: MIND_MAP_DOCUMENT_SCHEMA_VERSION, tree };
    }
  }
  return defaultMindMapDocument(fallbackTitle);
}

export function applyRowTitleToDocumentTitle(doc: MindMapDocumentV1, rowTitle: string): MindMapDocumentV1 {
  const title = rowTitle.trim() || 'Untitled draft';
  const tree = doc.tree.map((n) => (n.id === ROOT_ID && n.parentId === null ? { ...n, label: title } : n));
  return { ...doc, tree };
}

/** Leading spaces / tabs before first content character (Text / outline). */
export function outlineLeadingWhitespace(line: string): string {
  let j = 0;
  for (; j < line.length; j++) {
    const c = line[j];
    if (c !== ' ' && c !== '\t') break;
  }
  return line.slice(0, j);
}

/**
 * Outline depth from leading whitespace: **4 spaces** (or tab = 4 space units) = one level.
 * First line of document uses root semantics elsewhere; this only measures the prefix.
 */
export function outlineIndentLevel(line: string): number {
  let units = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === ' ') units++;
    else if (c === '\t') units += 4;
    else break;
  }
  return Math.floor(units / 4);
}

/** Serialize tree as indented text (Project-map Text mode). */
export function treeToText(tree: MindTreeNode[]): string {
  const root = tree.find((n) => !n.parentId);
  if (!root) return '';

  function buildText(id: string, indent: number): string[] {
    const node = tree.find((n) => n.id === id);
    if (!node) return [];
    const lines: string[] = [];
    const indentStr = '    '.repeat(indent);
    lines.push(indentStr + node.label);
    const children = tree.filter((n) => n.parentId === id);
    for (const child of children) {
      lines.push(...buildText(child.id, indent + 1));
    }
    return lines;
  }

  const children = tree.filter((n) => n.parentId === root.id);
  const lines: string[] = [];
  lines.push(root.label || '');
  for (const child of children) {
    lines.push(...buildText(child.id, 1));
  }
  return lines.join('\n');
}

/**
 * Parse indented text into a tree. First line = root label; each **4 spaces** (tab = 4 units) = one depth level.
 * (Ported from Project-map `MindMapEditor` `textToTree`.)
 */
export function textToTree(text: string, rootId: string = ROOT_ID): MindTreeNode[] {
  const lines = text.split(/\r?\n/);
  const nodes: MindTreeNode[] = [];
  const rootLabel = lines.length > 0 && lines[0] ? lines[0] : '';
  nodes.push({ id: rootId, label: rootLabel, parentId: null, collapsed: false });
  if (lines.length <= 1) return nodes;

  const stack: Array<{ id: string; indentLevel: number }> = [{ id: rootId, indentLevel: -1 }];
  let nextId = 1000;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!;
    const indent = outlineIndentLevel(line);
    const label = line.replace(/^[ \t]*/, '');
    if (!label && indent === 0) continue;

    while (stack.length > 1 && stack[stack.length - 1]!.indentLevel >= indent) {
      stack.pop();
    }
    const parent = stack[stack.length - 1];
    if (!parent) {
      const id = `n${nextId++}`;
      nodes.push({ id, label, parentId: rootId, collapsed: false });
      stack.push({ id, indentLevel: indent });
      continue;
    }
    const id = `n${nextId++}`;
    nodes.push({ id, label, parentId: parent.id, collapsed: false });
    stack.push({ id, indentLevel: indent });
  }
  return nodes;
}

/** Merge UI title into tree root before persisting. */
export function documentFromOutlineAndTitle(outline: string, title: string): MindMapDocumentV1 {
  const tree = textToTree(outline, ROOT_ID);
  const root = tree.find((n) => n.parentId === null);
  const t = title.trim() || 'Untitled draft';
  if (root) root.label = t;
  return {
    schemaVersion: MIND_MAP_DOCUMENT_SCHEMA_VERSION,
    tree,
    layout: { dir: 'TB', layoutMode: 'auto' },
  };
}

/**
 * Build a persisted mind map document from an outline **without** overwriting the root line.
 * Use when the outline’s first line is already the intended root label (e.g. Gemini WBS where `mapName` is only the file name).
 */
export function documentFromOutlinePreservingRoot(outline: string): MindMapDocumentV1 {
  const tree = textToTree(outline, ROOT_ID);
  return {
    schemaVersion: MIND_MAP_DOCUMENT_SCHEMA_VERSION,
    tree,
    layout: { dir: 'TB', layoutMode: 'auto' },
  };
}

/** Persisted shape for the React Flow mind map editor (Project-map parity). */
export function documentFromEditorTree(
  tree: MindTreeNode[],
  layout: { dir: 'LR' | 'TB' | 'RL' | 'Text'; layoutMode: 'free' | 'auto' },
): MindMapDocumentV1 {
  return {
    schemaVersion: MIND_MAP_DOCUMENT_SCHEMA_VERSION,
    tree: JSON.parse(JSON.stringify(tree)) as MindTreeNode[],
    layout,
  };
}
