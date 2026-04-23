/**
 * workmap schema — folders + mind maps (ported from Project-map).
 * Uses `workspace_id` ↔ `public.workspaces` (replaces legacy `space_id` / `spaces`).
 */

import type { MindMapDocumentV1 } from '@/lib/mind-map-document';
import { fetchProfilesIdentityMap } from '@/lib/project-workflow';
import { supabase } from '@/lib/supabase';

export type PermRole = 'view' | 'edit' | 'manage';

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
  mind_map_document: unknown;
  process_map_document: unknown;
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
  return (data || []) as WorkmapMindMap[];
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
  initialDocument?: MindMapDocumentV1,
) {
  const docId = `mindmap-${crypto.randomUUID()}`;
  const { data, error } = await workmapDb()
    .from('mind_maps')
    .insert({
      workspace_id: workspaceId,
      folder_id: folderId,
      name: name.trim(),
      created_by: createdBy,
      doc_id: docId,
      mind_map_document: (initialDocument ?? {}) as object,
      process_map_document: {},
    })
    .select()
    .single();
  if (error) throw error;
  return data as WorkmapMindMap;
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
  return data as WorkmapMindMap;
}

export async function moveMindMap(mindMapId: string, folderId: string | null) {
  const { data, error } = await workmapDb()
    .from('mind_maps')
    .update({ folder_id: folderId })
    .eq('id', mindMapId)
    .select()
    .single();
  if (error) throw error;
  return data as WorkmapMindMap;
}

export async function getMindMapById(id: string) {
  const { data, error } = await workmapDb().from('mind_maps').select('*').eq('id', id).single();
  if (error) throw error;
  return data as WorkmapMindMap;
}

export async function persistMindMapDocument(
  mindMapId: string,
  payload: { name: string; mindMapDocument: MindMapDocumentV1; processMapDocument?: unknown },
) {
  const { error } = await workmapDb()
    .from('mind_maps')
    .update({
      name: payload.name.trim(),
      mind_map_document: payload.mindMapDocument as object,
      process_map_document: (payload.processMapDocument ?? {}) as object,
    })
    .eq('id', mindMapId);
  if (error) throw error;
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
