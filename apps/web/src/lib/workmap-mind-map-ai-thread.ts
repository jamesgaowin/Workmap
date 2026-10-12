/**
 * Persisted AI assistant thread for Canvas mind maps (`workmap.mind_map_ai_turns` + `mind_map_ai_versions`).
 */

import { isUnifiedWorkMapFile } from '@/lib/map-view-align';
import { supabase } from '@/lib/supabase';
import type { MindMapAiThread, MindMapAiTurn, MindMapAiVersion } from '@/lib/mind-map-ai-thread-storage';
import { parseMindMapDocument, type MindMapDocumentV1 } from '@/lib/mind-map-document';

const SCHEMA = 'workmap' as const;

function workmapDb() {
  return supabase.schema(SCHEMA);
}

type TurnRow = {
  id: string;
  created_at: string;
  user_prompt: string;
};

type VersionRow = {
  id: string;
  turn_id: string;
  created_at: string;
  model_name: string;
  outline_text: string;
  error_message: string | null;
  mind_map_document: unknown | null;
};

const DOC_FALLBACK_TITLE = 'Mind map';

export async function fetchMindMapAiThreadFromDb(mindMapId: string): Promise<MindMapAiThread> {
  const db = workmapDb();
  const { data: turnRows, error: e1 } = await db
    .from('mind_map_ai_turns')
    .select('id, created_at, user_prompt')
    .eq('mind_map_id', mindMapId)
    .order('created_at', { ascending: true });
  if (e1) throw e1;

  const { data: verRows, error: e2 } = await db
    .from('mind_map_ai_versions')
    .select('id, turn_id, created_at, model_name, outline_text, error_message, mind_map_document')
    .eq('mind_map_id', mindMapId)
    .order('created_at', { ascending: true });
  if (e2) throw e2;

  const turns: MindMapAiTurn[] = (turnRows ?? []).map((r: TurnRow) => ({
    id: r.id,
    createdAt: r.created_at,
    userPrompt: r.user_prompt,
    versions: [] as MindMapAiVersion[],
  }));
  const turnById = new Map(turns.map((t) => [t.id, t]));

  for (const r of verRows ?? []) {
    const row = r as VersionRow;
    const t = turnById.get(row.turn_id);
    if (!t) continue;
    const docRaw = row.mind_map_document;
    t.versions.push({
      id: row.id,
      createdAt: row.created_at,
      modelName: row.model_name,
      outlineText: row.outline_text ?? '',
      errorMessage: row.error_message ?? undefined,
      documentSnapshot: docRaw != null ? parseMindMapDocument(docRaw, DOC_FALLBACK_TITLE) : null,
      storedFile: isUnifiedWorkMapFile(docRaw) ? docRaw : undefined,
    });
  }

  return {
    mindMapId,
    updatedAt: new Date().toISOString(),
    turns,
  };
}

export async function insertMindMapAiTurn(params: {
  mindMapId: string;
  workspaceId: string;
  userPrompt: string;
}): Promise<{ id: string; createdAt: string }> {
  const { data, error } = await workmapDb()
    .from('mind_map_ai_turns')
    .insert({
      mind_map_id: params.mindMapId,
      workspace_id: params.workspaceId,
      user_prompt: params.userPrompt,
    })
    .select('id, created_at')
    .single();
  if (error) throw error;
  const row = data as { id: string; created_at: string };
  return { id: row.id, createdAt: row.created_at };
}

export async function insertMindMapAiVersion(params: {
  mindMapId: string;
  turnId: string;
  modelName: string;
  outlineText: string;
  errorMessage?: string | null;
  /** Persisted as jsonb when the model returned a valid map snapshot. */
  mindMapDocument?: MindMapDocumentV1 | Record<string, unknown> | null;
}): Promise<{ id: string; createdAt: string }> {
  const { data, error } = await workmapDb()
    .from('mind_map_ai_versions')
    .insert({
      mind_map_id: params.mindMapId,
      turn_id: params.turnId,
      model_name: params.modelName,
      outline_text: params.outlineText,
      error_message: params.errorMessage ?? null,
      mind_map_document:
        params.mindMapDocument && !params.errorMessage
          ? (JSON.parse(JSON.stringify(params.mindMapDocument)) as Record<string, unknown>)
          : null,
    })
    .select('id, created_at')
    .single();
  if (error) throw error;
  const row = data as { id: string; created_at: string };
  return { id: row.id, createdAt: row.created_at };
}
