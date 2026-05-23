/**
 * Project WBS mind map ↔ project_lists + tasks (same tree contract as Work Map).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  MIND_MAP_DOCUMENT_SCHEMA_VERSION,
  type MindMapDocumentV1,
  type MindTreeNode,
} from '@/lib/mind-map-document';
import { createWorkTask } from '@/lib/project-workflow';
import { toErrorMessage } from '@/lib/supabase-error';
import {
  formatScheduleTokenForMindMap,
  matchHashScheduleToken,
  normalizeScheduleOrder,
} from '@/lib/task-schedule';

/** Mind map row id used when embedding the editor without a `workmap.mind_maps` row. */
export const PROJECT_WBS_SYNTHETIC_MAP_ID = '__aimlink_project_wbs__';

export const WBS_ROOT_ID = 'root';
export const WBS_SEC_PREFIX = 'wbs:sec:';
export const WBS_TASK_PREFIX = 'wbs:task:';

export type ListRowLite = { id: string; title: string; is_default?: boolean };
export type TaskRowLite = {
  id: string;
  headline: string;
  list_id: string;
  parent_task_id: string | null;
  assignee_user_id?: string | null;
  reviewer_user_id?: string | null;
  planned_start_on?: string | null;
  due_on?: string | null;
};

/** Profile shape used to build `@handle` tokens (aligned with mind-map single-token @mentions). */
export type WbsProfileLite = { full_name: string | null; email?: string | null };

export type BuildProjectWbsDocumentOptions = {
  /** Maps task role user ids to the exact `@token` string (no spaces). */
  atHandleForUserId?: (userId: string | null | undefined) => string | null;
};

/**
 * Display string for `@mention` on the WBS canvas: single segment, no spaces — matches mind-map tokenizer.
 */
export function formatWbsAtHandle(profile: WbsProfileLite | null | undefined): string | null {
  if (!profile) return null;
  const name = profile.full_name?.trim();
  if (name) {
    if (!/\s/.test(name)) return name;
    const email = profile.email?.trim();
    if (email?.includes('@')) {
      const local = email.split('@')[0]?.trim();
      if (local) return local;
    }
    const first = name.split(/\s+/)[0];
    return first || null;
  }
  const email = profile.email?.trim();
  if (email?.includes('@')) {
    const local = email.split('@')[0]?.trim();
    if (local) return local;
  }
  return null;
}

/** Compose task node label: title + optional `@Assignee` `@Reviewer` + `#start` `#end` (planned / due dates). */
export function formatWbsTaskNodeLabel(
  headline: string,
  fields: {
    assigneeUserId?: string | null;
    reviewerUserId?: string | null;
    plannedStartOn?: string | null;
    dueOn?: string | null;
    atHandleForUserId?: (userId: string | null | undefined) => string | null;
  },
): string {
  const h = (headline ?? '').trim();
  const parts: string[] = h ? [h] : [];
  const ah = fields.atHandleForUserId;
  if (ah) {
    const a = ah(fields.assigneeUserId);
    if (a) parts.push(`@${a}`);
    const r = ah(fields.reviewerUserId);
    if (r) parts.push(`@${r}`);
  }
  const ps = formatScheduleTokenForMindMap(fields.plannedStartOn ?? null);
  if (ps) parts.push(`#${ps}`);
  const du = formatScheduleTokenForMindMap(fields.dueOn ?? null);
  if (du) parts.push(`#${du}`);
  return parts.join(' ').trim() || 'Untitled task';
}

export type ParsedWbsTaskMeta = {
  headline: string;
  assigneeUserId: string | null;
  reviewerUserId: string | null;
  plannedStartOn: string | null;
  dueOn: string | null;
};

/**
 * Parse task node label for `@workspaceMember` (assignee first, reviewer second) and `#` schedule tokens
 * (`#YYYY/MM/DD` or `#YYYY-MM-DD`, optional `HH:mm` — same as mind map).
 * - **One** `#` → maps to **due** (`due_on`) only.
 * - **Two** `#` → first = planned start, second = due; if end < start, swapped to align.
 * Unmatched `@` / `#` fragments stay in the headline.
 */
export function parseWbsTaskNodeLabel(raw: string, mentionLabelToUserId: Map<string, string>): ParsedWbsTaskMeta {
  const meta: ParsedWbsTaskMeta = {
    headline: '',
    assigneeUserId: null,
    reviewerUserId: null,
    plannedStartOn: null,
    dueOn: null,
  };
  const headlineChunks: string[] = [];
  const scheduleValues: string[] = [];
  const re = /(@[^@#\s]+(?:\s|$)|#[^@#]+|[^@#]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    const v = m[0];
    if (!v) continue;
    if (v.startsWith('@')) {
      const name = v.slice(1).trimEnd();
      const uid = mentionLabelToUserId.get(name);
      if (uid) {
        if (!meta.assigneeUserId) meta.assigneeUserId = uid;
        else if (!meta.reviewerUserId) meta.reviewerUserId = uid;
        continue;
      }
      headlineChunks.push(v);
    } else if (v.startsWith('#')) {
      const hit = matchHashScheduleToken(v);
      if (hit) {
        scheduleValues.push(hit.dbValue);
        const rest = v.slice(hit.consumedLength);
        if (rest.trim()) headlineChunks.push(rest);
        continue;
      }
      headlineChunks.push(v);
    } else {
      headlineChunks.push(v);
    }
  }
  if (scheduleValues.length === 1) {
    meta.dueOn = scheduleValues[0]!;
  } else if (scheduleValues.length >= 2) {
    meta.plannedStartOn = scheduleValues[0]!;
    meta.dueOn = scheduleValues[1]!;
  }
  meta.headline = headlineChunks.join('').replace(/\s+/g, ' ').trim() || 'Untitled task';
  const ord = normalizeScheduleOrder(meta.plannedStartOn, meta.dueOn);
  meta.plannedStartOn = ord.plannedStartOn;
  meta.dueOn = ord.dueOn;
  return meta;
}

export function buildProjectWbsDocument(
  projectTitle: string,
  lists: ListRowLite[],
  tasks: TaskRowLite[],
  options?: BuildProjectWbsDocumentOptions,
): MindMapDocumentV1 {
  const tree: MindTreeNode[] = [];
  const title = projectTitle.trim() || 'Project';
  tree.push({ id: WBS_ROOT_ID, label: title, parentId: null, collapsed: false });

  const byList = new Map<string, TaskRowLite[]>();
  for (const l of lists) byList.set(l.id, []);
  const listIds = new Set(lists.map((l) => l.id));
  const fallbackListId = lists[0]?.id;
  for (const t of tasks) {
    const lid = t.list_id;
    const target = listIds.has(lid) ? lid : fallbackListId;
    if (!target) continue;
    const arr = byList.get(target);
    if (arr) arr.push(t);
  }

  for (const list of lists) {
    const secId = `${WBS_SEC_PREFIX}${list.id}`;
    tree.push({
      id: secId,
      label: (list.title ?? '').trim() || 'Untitled section',
      parentId: WBS_ROOT_ID,
      collapsed: false,
    });
    const listTasks = byList.get(list.id) ?? [];
    const roots = listTasks.filter((x) => !x.parent_task_id);

    const walk = (task: TaskRowLite) => {
      const tid = `${WBS_TASK_PREFIX}${task.id}`;
      const label = formatWbsTaskNodeLabel(task.headline ?? '', {
        assigneeUserId: task.assignee_user_id ?? null,
        reviewerUserId: task.reviewer_user_id ?? null,
        plannedStartOn: task.planned_start_on ?? null,
        dueOn: task.due_on ?? null,
        atHandleForUserId: options?.atHandleForUserId,
      });
      tree.push({
        id: tid,
        label,
        parentId: task.parent_task_id ? `${WBS_TASK_PREFIX}${task.parent_task_id}` : secId,
        collapsed: false,
      });
      const kids = listTasks.filter((x) => x.parent_task_id === task.id);
      for (const k of kids) walk(k);
    };
    for (const rt of roots) walk(rt);
  }

  return {
    schemaVersion: MIND_MAP_DOCUMENT_SCHEMA_VERSION,
    tree,
    layout: { dir: 'TB', layoutMode: 'auto' },
  };
}

/** Stable string for dirty detection (layout + tree). */
export function serializeWbsDocumentForCompare(doc: MindMapDocumentV1): string {
  return JSON.stringify({
    dir: doc.layout?.dir ?? 'TB',
    layoutMode: doc.layout?.layoutMode ?? 'auto',
    tree: doc.tree,
  });
}

const TEMP_ID_RE = /^n\d+$/;

function parseUuidSafe(prefix: string, id: string): string | null {
  if (!id.startsWith(prefix)) return null;
  const rest = id.slice(prefix.length);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(rest)) return null;
  return rest;
}

function sortChildrenByTreeIndex(tree: MindTreeNode[], parentId: string | null): MindTreeNode[] {
  return tree
    .filter((n) => n.parentId === parentId)
    .sort((a, b) => tree.findIndex((x) => x.id === a.id) - tree.findIndex((x) => x.id === b.id));
}

export type ParsedWbsSection = {
  nodeId: string;
  listId: string | null;
  title: string;
  taskRoots: ParsedWbsTaskNode[];
};

export type ParsedWbsTaskNode = {
  nodeId: string;
  taskId: string | null;
  /** Full canvas label (may include `@` people / `#` dates). */
  rawLabel: string;
  children: ParsedWbsTaskNode[];
};

function collectTaskSubtree(tree: MindTreeNode[], taskNodeId: string): ParsedWbsTaskNode {
  const node = tree.find((n) => n.id === taskNodeId);
  const rawLabel = (node?.label ?? '').trim() || 'Untitled task';
  const dbId = parseUuidSafe(WBS_TASK_PREFIX, taskNodeId);
  const kids = sortChildrenByTreeIndex(tree, taskNodeId).map((ch) => {
    const cid = ch.id;
    if (parseUuidSafe(WBS_TASK_PREFIX, cid) || TEMP_ID_RE.test(cid)) {
      return collectTaskSubtree(tree, cid);
    }
    // Non-task child: treat as nested task with label only (editor oddity)
    return {
      nodeId: cid,
      taskId: null,
      rawLabel: (ch.label ?? '').trim() || 'Untitled task',
      children: [],
    };
  });
  return { nodeId: taskNodeId, taskId: dbId, rawLabel, children: kids };
}

/**
 * Parse WBS tree: root → sections → tasks → subtasks.
 * Direct children of root must be sections (`wbs:sec:` or temp `n*`).
 * Under each section: tasks (`wbs:task:` or temp).
 */
/**
 * Fix invalid shapes produced by free-form drag (e.g. task parent = root) before DB sync.
 * - Promote `wbs:sec:*` nodes to direct children of root.
 * - Reattach `wbs:task:*` nodes that hang directly under root to the first section under root.
 */
export function normalizeWbsTreeForSync(tree: MindTreeNode[]): MindTreeNode[] {
  const root = tree.find((n) => n.parentId === null);
  if (!root) return tree;
  const rootId = root.id;

  let dirty = false;
  let next = tree.map((n) => {
    const secRest = parseUuidSafe(WBS_SEC_PREFIX, n.id);
    if (secRest && n.parentId !== null && n.parentId !== rootId) {
      dirty = true;
      return { ...n, parentId: rootId };
    }
    return { ...n };
  });

  const sortedRootKids = next
    .filter((n) => n.parentId === rootId && n.id !== rootId)
    .sort((a, b) => next.findIndex((x) => x.id === a.id) - next.findIndex((x) => x.id === b.id));
  const firstSectionNode = sortedRootKids.find(
    (n) => parseUuidSafe(WBS_SEC_PREFIX, n.id) !== null || TEMP_ID_RE.test(n.id),
  );
  if (!firstSectionNode) return dirty ? next : tree;

  next = next.map((n) => {
    if (n.parentId !== rootId || n.id === rootId) return n;
    const taskRest = parseUuidSafe(WBS_TASK_PREFIX, n.id);
    if (taskRest) {
      dirty = true;
      return { ...n, parentId: firstSectionNode.id };
    }
    return n;
  });

  return dirty ? next : tree;
}

export function parseProjectWbsTree(tree: MindTreeNode[]): ParsedWbsSection[] {
  const root = tree.find((n) => n.parentId === null);
  if (!root) return [];
  const rawSections = sortChildrenByTreeIndex(tree, root.id);
  const sections: ParsedWbsSection[] = [];
  for (const sn of rawSections) {
    const listId = parseUuidSafe(WBS_SEC_PREFIX, sn.id);
    const isTempSec = TEMP_ID_RE.test(sn.id);
    if (!listId && !isTempSec) continue;
    const title = (sn.label ?? '').trim() || 'Untitled section';
    const taskNodes = sortChildrenByTreeIndex(tree, sn.id);
    const taskRoots: ParsedWbsTaskNode[] = [];
    for (const tn of taskNodes) {
      if (parseUuidSafe(WBS_TASK_PREFIX, tn.id) || TEMP_ID_RE.test(tn.id)) {
        taskRoots.push(collectTaskSubtree(tree, tn.id));
      }
    }
    sections.push({ nodeId: sn.id, listId, title, taskRoots });
  }
  return sections;
}

async function updateTaskRow(
  supabase: SupabaseClient,
  taskId: string,
  fields: {
    headline: string;
    list_id: string;
    parent_task_id: string | null;
    list_position: number;
    assignee_user_id: string | null;
    reviewer_user_id: string | null;
    planned_start_on: string | null;
    due_on: string | null;
  },
) {
  const { error } = await supabase
    .from('tasks')
    .update({
      headline: fields.headline,
      list_id: fields.list_id,
      parent_task_id: fields.parent_task_id,
      list_position: fields.list_position,
      assignee_user_id: fields.assignee_user_id,
      reviewer_user_id: fields.reviewer_user_id,
      planned_start_on: fields.planned_start_on,
      due_on: fields.due_on,
    })
    .eq('id', taskId);
  if (error) throw error;
}

/**
 * Apply mind map document to DB: sections + tasks (create / update / soft-delete).
 */
export async function syncProjectWbsFromDocument(params: {
  supabase: SupabaseClient;
  projectId: string;
  workspaceId: string;
  userId: string;
  document: MindMapDocumentV1;
  /** Lists currently shown for this project (before sync). */
  existingLists: ListRowLite[];
  /** Tasks currently loaded for this project. */
  existingTasks: TaskRowLite[];
  blueprintId: string;
  openStateId: string;
  /** Maps `@label` → user id for resolving assignee / reviewer from node labels. */
  wbsMemberPairs?: { userId: string; label: string }[];
}): Promise<void> {
  const {
    supabase,
    projectId,
    workspaceId,
    userId,
    document,
    existingLists,
    existingTasks,
    blueprintId,
    openStateId,
    wbsMemberPairs = [],
  } = params;

  const mentionMap = new Map<string, string>();
  for (const p of wbsMemberPairs) {
    if (p.label && !mentionMap.has(p.label)) mentionMap.set(p.label, p.userId);
  }

  const tree = normalizeWbsTreeForSync(document.tree);
  const sections = parseProjectWbsTree(tree);
  if (sections.length === 0) {
    throw new Error('At least one section is required on the WBS map.');
  }

  const desiredListIds = new Set<string>();
  const tempSectionToNewId = new Map<string, string>();
  const tempTaskToNewId = new Map<string, string>();

  let sortOrder = 0;
  for (const sec of sections) {
    if (sec.listId) {
      desiredListIds.add(sec.listId);
    } else {
      const { data, error } = await supabase
        .from('project_lists')
        .insert({
          workspace_id: workspaceId,
          project_id: projectId,
          title: sec.title,
          sort_order: sortOrder,
          is_default: false,
        })
        .select('id')
        .single();
      if (error) throw new Error(toErrorMessage(error, 'Could not create section.'));
      if (!data?.id) throw new Error('Section was not created.');
      tempSectionToNewId.set(sec.nodeId, data.id);
      desiredListIds.add(data.id);
    }
    sortOrder++;
  }

  const resolveListId = (sec: ParsedWbsSection): string => {
    if (sec.listId) return sec.listId;
    const created = tempSectionToNewId.get(sec.nodeId);
    if (!created) throw new Error('Could not resolve new section id.');
    return created;
  };

  sortOrder = 0;
  for (const sec of sections) {
    const lid = resolveListId(sec);
    const { error } = await supabase
      .from('project_lists')
      .update({ title: sec.title, sort_order: sortOrder })
      .eq('id', lid)
      .eq('project_id', projectId);
    if (error) throw new Error(toErrorMessage(error, 'Could not update section.'));
    sortOrder++;
  }

  const desiredTaskIds = new Set<string>();

  const processTaskNode = async (
    node: ParsedWbsTaskNode,
    listId: string,
    parentTaskId: string | null,
    listPosition: number,
  ): Promise<void> => {
    const parsed = parseWbsTaskNodeLabel(node.rawLabel, mentionMap);
    let taskId = node.taskId ?? tempTaskToNewId.get(node.nodeId) ?? null;
    if (!taskId) {
      const row = await createWorkTask({
        workspaceId,
        projectId,
        blueprintId,
        openStateId,
        listId,
        headline: parsed.headline,
        createdByUserId: userId,
        assigneeUserId: parsed.assigneeUserId,
        reviewerUserId: parsed.reviewerUserId,
        parentTaskId,
        dueOn: parsed.dueOn,
        plannedStartOn: parsed.plannedStartOn,
      });
      taskId = row.id;
      tempTaskToNewId.set(node.nodeId, taskId);
    }
    desiredTaskIds.add(taskId);
    await updateTaskRow(supabase, taskId, {
      headline: parsed.headline,
      list_id: listId,
      parent_task_id: parentTaskId,
      list_position: listPosition,
      assignee_user_id: parsed.assigneeUserId,
      reviewer_user_id: parsed.reviewerUserId,
      planned_start_on: parsed.plannedStartOn,
      due_on: parsed.dueOn,
    });

    let childPos = 0;
    for (const ch of node.children) {
      await processTaskNode(ch, listId, taskId, childPos);
      childPos++;
    }
  };

  for (const sec of sections) {
    const listId = resolveListId(sec);
    let pos = 0;
    for (const tr of sec.taskRoots) {
      await processTaskNode(tr, listId, null, pos);
      pos++;
    }
  }

  const existingTaskIdSet = new Set(existingTasks.map((t) => t.id));
  const existingListIdSet = new Set(existingLists.map((l) => l.id));

  for (const tid of existingTaskIdSet) {
    if (!desiredTaskIds.has(tid)) {
      const deletedAt = new Date().toISOString();
      const { error: taskSoftDeleteError } = await supabase
        .from('tasks')
        .update({ deleted_at: deletedAt })
        .eq('id', tid)
        .eq('project_id', projectId)
        .is('deleted_at', null);
      if (taskSoftDeleteError) {
        const { error: taskHardDeleteError } = await supabase
          .from('tasks')
          .delete()
          .eq('id', tid)
          .eq('project_id', projectId);
        if (taskHardDeleteError) throw new Error(toErrorMessage(taskHardDeleteError, 'Could not remove task.'));
      }
    }
  }

  for (const lid of existingListIdSet) {
    if (desiredListIds.has(lid)) continue;
    if (existingLists.length <= 1) continue;

    const deletedAt = new Date().toISOString();
    const { error: taskSoftDeleteError } = await supabase
      .from('tasks')
      .update({ deleted_at: deletedAt })
      .eq('project_id', projectId)
      .eq('list_id', lid)
      .is('deleted_at', null);
    if (taskSoftDeleteError) {
      const { error: taskHardDeleteError } = await supabase
        .from('tasks')
        .delete()
        .eq('project_id', projectId)
        .eq('list_id', lid);
      if (taskHardDeleteError) {
        throw new Error(toErrorMessage(taskHardDeleteError, 'Could not delete tasks in removed section.'));
      }
    }

    const deletedList = existingLists.find((item) => item.id === lid) ?? null;
    const fallbackDefaultList = existingLists.find(
      (item) => item.id !== lid && desiredListIds.has(item.id),
    );

    const { error: listSoftDeleteError } = await supabase
      .from('project_lists')
      .update({ deleted_at: deletedAt })
      .eq('id', lid)
      .eq('project_id', projectId)
      .is('deleted_at', null);
    if (listSoftDeleteError) {
      const { error: listHardDeleteError } = await supabase
        .from('project_lists')
        .delete()
        .eq('id', lid)
        .eq('project_id', projectId);
      if (listHardDeleteError) {
        throw new Error(toErrorMessage(listHardDeleteError, 'Could not remove section.'));
      }
    }

    if (deletedList?.is_default && fallbackDefaultList) {
      const { error: promErr } = await supabase
        .from('project_lists')
        .update({ is_default: true })
        .eq('id', fallbackDefaultList.id)
        .eq('project_id', projectId)
        .is('deleted_at', null);
      if (promErr) {
        // Keep WBS sync successful even if strict list policy disallows default-flag update.
        console.warn('[WBS sync] Could not promote fallback default section:', promErr);
      }
    }
  }
}
