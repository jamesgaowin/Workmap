/**
 * workmap schema — folders + mind maps (ported from Project-map).
 * Uses `workspace_id` ↔ `public.workspaces` (replaces legacy `space_id` / `spaces`).
 */

import type { MindMapDocumentV1 } from '@/lib/mind-map-document';
import { defaultMindMapDocument } from '@/lib/mind-map-document';
import { alignMapDocuments, isUnifiedWorkMapFile, packWorkMapFile, seedFlowchartFromMind } from '@/lib/map-view-align';
import { defaultFlowchartDocument, type FlowchartDocumentV1 } from '@/lib/flowchart-document';
import { fetchProfilesIdentityMap } from '@/lib/project-workflow';
import { supabase } from '@/lib/supabase';

export type PermRole = 'view' | 'edit' | 'manage';

export type WorkmapMapKind = 'mind' | 'flowchart';

export interface WorkmapFolder {
  id: string;
  workspace_id: string;
  parent_id: string | null;
  name: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface WorkmapMindMap {
  id: string;
  workspace_id: string;
  folder_id: string | null;
  name: string;
  created_by: string;
  doc_id: string;
  map_kind: WorkmapMapKind;
  /** Tree, schedule, and predecessor links in one JSON object. */
  mind_map_document: unknown;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceMemberMention {
  id: string;
  name: string | null;
  email: string;
}

const SCHEMA = 'workmap' as const;

function workmapDb() {
  return supabase.schema(SCHEMA);
}

export function isWorkmapSchemaError(err: unknown): boolean {
  const m = (err && typeof err === 'object' && 'message' in err && typeof (err as { message: unknown }).message === 'string'
    ? (err as { message: string }).message
    : ''
  ).toLowerCase();
  return m.includes('workmap') && (m.includes('schema') || m.includes('does not exist') || m.includes('not found'));
}

export async function getFolders(workspaceId: string, parentId: string | null = null) {
  let q = workmapDb().from('folders').select('*').eq('workspace_id', workspaceId);
  if (parentId === null) q = q.is('parent_id', null);
  else q = q.eq('parent_id', parentId);
  const { data, error } = await q.order('name');
  if (error) throw error;
  return (data || []) as WorkmapFolder[];
}

export async function getMindMapsInFolder(workspaceId: string, folderId: string | null) {
  let q = workmapDb().from('mind_maps').select('*').eq('workspace_id', workspaceId);
  if (folderId === null) q = q.is('folder_id', null);
  else q = q.eq('folder_id', folderId);
  const { data, error } = await q.order('name');
  if (error) throw error;
  return (data || []).map(normalizeMindMapRow);
}

export async function createFolder(
  workspaceId: string,
  name: string,
  parentId: string | null,
  createdBy: string,
) {
  const { data, error } = await workmapDb()
    .from('folders')
    .insert({
      workspace_id: workspaceId,
      parent_id: parentId,
      name: name.trim(),
      created_by: createdBy,
    })
    .select()
    .single();
  if (error) throw error;
  return data as WorkmapFolder;
}

export async function createMindMap(
  workspaceId: string,
  name: string,
  folderId: string | null,
  createdBy: string,
  initialDocument?: MindMapDocumentV1 | Record<string, unknown>,
  options?: { kind?: WorkmapMapKind; flow?: FlowchartDocumentV1 },
) {
  const kind: WorkmapMapKind = options?.kind === 'flowchart' ? 'flowchart' : 'mind';
  const trimmed = name.trim();
  const docId = `workmap-${crypto.randomUUID()}`;
  const file = isUnifiedWorkMapFile(initialDocument) && !options?.flow
    ? initialDocument
    : packWorkMapFile(...pairForCreate(trimmed, kind, initialDocument, options?.flow));
  const { data, error } = await workmapDb()
    .from('mind_maps')
    .insert({
      workspace_id: workspaceId,
      folder_id: folderId,
      name: trimmed,
      created_by: createdBy,
      doc_id: docId,
      map_kind: kind,
      mind_map_document: file as object,
    })
    .select()
    .single();
  if (error) throw error;
  return normalizeMindMapRow(data);
}

function pairForCreate(
  name: string,
  kind: WorkmapMapKind,
  initialDocument: MindMapDocumentV1 | Record<string, unknown> | undefined,
  flow: FlowchartDocumentV1 | undefined,
): [MindMapDocumentV1, FlowchartDocumentV1] {
  if (flow && initialDocument && !isUnifiedWorkMapFile(initialDocument)) {
    return [initialDocument as MindMapDocumentV1, flow];
  }
  if (flow && initialDocument && isUnifiedWorkMapFile(initialDocument)) {
    return [initialDocument as MindMapDocumentV1, flow];
  }
  if (kind === 'flowchart' && !initialDocument) {
    const aligned = alignMapDocuments({
      mind: null,
      flow: flow ?? defaultFlowchartDocument(),
      active: 'flowchart',
      title: name,
    });
    return [aligned.mind, aligned.flow];
  }
  const mind = (initialDocument as MindMapDocumentV1 | undefined) ?? defaultMindMapDocument(name);
  return [mind, flow ?? seedFlowchartFromMind(mind, name)];
}

export async function deleteFolder(folderId: string) {
  const { error } = await workmapDb().from('folders').delete().eq('id', folderId);
  if (error) throw error;
}

export async function deleteMindMap(mindMapId: string) {
  const { error } = await workmapDb().from('mind_maps').delete().eq('id', mindMapId);
  if (error) throw error;
}

export async function renameFolder(folderId: string, name: string) {
  const { data, error } = await workmapDb()
    .from('folders')
    .update({ name: name.trim() })
    .eq('id', folderId)
    .select()
    .single();
  if (error) throw error;
  return data as WorkmapFolder;
}

export async function moveFolder(folderId: string, parentId: string | null) {
  const { data, error } = await workmapDb()
    .from('folders')
    .update({ parent_id: parentId })
    .eq('id', folderId)
    .select()
    .single();
  if (error) throw error;
  return data as WorkmapFolder;
}

export async function renameMindMap(mindMapId: string, name: string) {
  const { data, error } = await workmapDb()
    .from('mind_maps')
    .update({ name: name.trim() })
    .eq('id', mindMapId)
    .select()
    .single();
  if (error) throw error;
  return normalizeMindMapRow(data);
}

export async function moveMindMap(mindMapId: string, folderId: string | null) {
  const { data, error } = await workmapDb()
    .from('mind_maps')
    .update({ folder_id: folderId })
    .eq('id', mindMapId)
    .select()
    .single();
  if (error) throw error;
  return normalizeMindMapRow(data);
}

export async function getMindMapById(id: string) {
  const { data, error } = await workmapDb().from('mind_maps').select('*').eq('id', id).single();
  if (error) throw error;
  return normalizeMindMapRow(data);
}

export async function persistMindMapDocument(
  mindMapId: string,
  payload: { mind: MindMapDocumentV1; flow: FlowchartDocumentV1; mapKind?: WorkmapMapKind },
) {
  const patch: { mind_map_document: object; map_kind?: WorkmapMapKind } = {
    mind_map_document: packWorkMapFile(payload.mind, payload.flow),
  };
  if (payload.mapKind) patch.map_kind = payload.mapKind;
  const { error } = await workmapDb().from('mind_maps').update(patch).eq('id', mindMapId);
  if (error) throw error;
}

function normalizeMindMapRow(row: unknown): WorkmapMindMap {
  const data = row as WorkmapMindMap;
  return {
    ...data,
    map_kind: data.map_kind === 'flowchart' ? 'flowchart' : 'mind',
  };
}

/** @mention list — same shape as legacy Project-map `SpaceMember`. */
export async function getWorkspaceMembersForMindMap(workspaceId: string): Promise<WorkspaceMemberMention[]> {
  const { data: rows, error } = await supabase
    .from('workspace_memberships')
    .select('member_user_id')
    .eq('workspace_id', workspaceId);
  if (error || !rows?.length) return [];

  const ids = rows.map((r) => r.member_user_id as string);
  const pmap = await fetchProfilesIdentityMap(ids);
  return ids.map((id) => ({
    id,
    name: pmap.get(id)?.full_name?.trim() || null,
    email: pmap.get(id)?.email?.trim() || '',
  }));
}
