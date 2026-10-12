/** Work Map chat → Supabase Edge Function `workmap-ai` → model (currently Gemini), then build {@link MindMapDocumentV1}. */

import type { MindMapDocumentV1 } from '@/lib/mind-map-document';
import { documentFromOutlinePreservingRoot } from '@/lib/mind-map-document';
import { documentsFromGeneratedOutline } from '@/lib/map-view-align';
import type { FlowchartDocumentV1 } from '@/lib/flowchart-document';
import { resolveWorkMapModelPayload, type WorkMapModelJson } from '@/lib/workmap-ai-model-json';
import { supabase } from '@/lib/supabase';
import { FunctionsHttpError } from '@supabase/supabase-js';

type WorkMapGeminiAction = 'generate_wbs' | 'refine_outline';

type WorkMapGeminiEdgeResponse = {
  text?: unknown;
  mapName?: unknown;
  outline?: unknown;
  items?: unknown;
  links?: unknown;
  modelUsed?: unknown;
  error?: unknown;
};

export type WorkMapWbsGeminiOptions = {
  /**
   * Workspace member **display names** that contain **no spaces** — the mind-map UI matches `@` + exact name.
   * Names with spaces cannot be @-mentioned reliably; omit them here and describe those people in plain text in the outline.
   */
  memberMentionNames?: string[];
  /**
   * Earlier **completed** user rounds (before the latest instruction). Gives multi-turn context; outlines may be truncated on the server.
   */
  priorCompletedTurns?: Array<{
    userPrompt: string;
    modelOutlines: Array<{ label: string; body: string }>;
  }>;
  /**
   * Prior model attempts for the **same** user instruction (e.g. Regenerate). Lets the model avoid repeating mistakes.
   */
  priorModelOutputsForSameInstruction?: Array<{
    label: string;
    outlineText?: string;
    errorNote?: string;
  }>;
  /**
   * When `false`, blocks the call (workspace admin disabled third-party Work Map AI). Omitted defaults to allowed.
   */
  workMapAiEnabled?: boolean;
  workspaceId?: string;
};

function assertWorkMapAiAllowed(options?: WorkMapWbsGeminiOptions): void {
  if (options?.workMapAiEnabled === false) {
    throw new Error('Work Map AI is disabled for this workspace.');
  }
}

function formatLocalYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Non-2xx Edge Function bodies are JSON `{ error: string }`; surface that instead of the generic client message. */
async function messageFromEdgeFunctionFailure(
  err: unknown,
  response: Response | undefined,
): Promise<string | null> {
  if (!(err instanceof FunctionsHttpError) || !response) return null;
  try {
    const ct = (response.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
    if (ct === 'application/json') {
      const body = (await response.json()) as { error?: unknown };
      if (typeof body?.error === 'string' && body.error.trim()) {
        return body.error.trim();
      }
    } else {
      const text = (await response.text()).trim();
      if (text) return text.length > 800 ? `${text.slice(0, 800)}…` : text;
    }
  } catch {
    /* ignore */
  }
  return null;
}

function filterMentionableMemberNames(names: string[] | undefined): string[] {
  if (!names?.length) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const n = raw.trim();
    if (!n || /\s/.test(n) || n.includes('@') || n.includes('#')) continue;
    if (seen.has(n)) continue;
    seen.add(n);
    out.push(n);
  }
  return out;
}

async function invokeWorkMapGeminiRaw(params: {
  action: WorkMapGeminiAction;
  userText: string;
  planningAnchorDate: string;
  mentionableNames: string[];
  workspaceId?: string;
  refine?: {
    currentOutlineText: string;
    priorCompletedTurns?: WorkMapWbsGeminiOptions['priorCompletedTurns'];
    priorModelOutputsForSameInstruction?: WorkMapWbsGeminiOptions['priorModelOutputsForSameInstruction'];
  };
}): Promise<WorkMapGeminiEdgeResponse & { modelUsed: string }> {
  const payload: Record<string, unknown> = {
    action: params.action,
    userText: params.userText,
    planningAnchorDate: params.planningAnchorDate,
    mentionableNames: params.mentionableNames,
    workspaceId: params.workspaceId,
  };
  if (params.refine) {
    payload.currentOutlineText = params.refine.currentOutlineText;
    if (params.refine.priorCompletedTurns?.length) {
      payload.priorCompletedTurns = params.refine.priorCompletedTurns;
    }
    if (params.refine.priorModelOutputsForSameInstruction?.length) {
      payload.priorModelOutputsForSameInstruction = params.refine.priorModelOutputsForSameInstruction;
    }
  }

  const { data, error, response } = await supabase.functions.invoke('workmap-ai', {
    body: payload,
  });
  if (error) {
    const detail = await messageFromEdgeFunctionFailure(error, response);
    throw new Error(detail || error.message || 'Could not reach AI service.');
  }

  const raw = (data ?? {}) as WorkMapGeminiEdgeResponse;
  if (typeof raw.error === 'string' && raw.error.trim()) {
    throw new Error(raw.error.trim());
  }

  const modelUsed = typeof raw.modelUsed === 'string' ? raw.modelUsed.trim() : '';
  return { ...raw, modelUsed: modelUsed || 'gemini' };
}

async function invokeWorkMapGemini(params: {
  action: WorkMapGeminiAction;
  userText: string;
  planningAnchorDate: string;
  mentionableNames: string[];
  workspaceId?: string;
  refine?: {
    currentOutlineText: string;
    priorCompletedTurns?: WorkMapWbsGeminiOptions['priorCompletedTurns'];
    priorModelOutputsForSameInstruction?: WorkMapWbsGeminiOptions['priorModelOutputsForSameInstruction'];
  };
}): Promise<{ mapName: string; outline: string; links: WorkMapModelJson['links']; modelUsed: string }> {
  const raw = await invokeWorkMapGeminiRaw(params);
  const resolved = resolveWorkMapModelPayload(raw);
  if (!resolved) {
    throw new Error('Model did not return valid JSON.');
  }
  return { ...resolved, modelUsed: raw.modelUsed };
}

/**
 * Calls Gemini `generateContent` with JSON output, then {@link documentFromOutlinePreservingRoot}.
 * System prompts and model routing run in the Edge Function (API keys and allowlists never enter the web bundle).
 */
function buildDocumentFromModelPayload(
  payload: { mapName: string; outline: string },
  modelUsed: string,
): {
  mapName: string;
  document: MindMapDocumentV1;
  modelUsed: string;
} {
  const outlineRaw = payload.outline.trim();
  if (!outlineRaw) {
    throw new Error('Model returned an empty outline.');
  }

  const firstLine = outlineRaw.split(/\r?\n/).find((l) => l.replace(/^[ \t]+/, '').length > 0);
  const rootGuess = firstLine ? firstLine.replace(/^[ \t]+/, '').trim() : 'Project';
  const mapNameRaw = payload.mapName.trim();
  const mapName = (mapNameRaw || rootGuess).slice(0, 200);

  try {
    const document = documentFromOutlinePreservingRoot(outlineRaw);
    return { mapName, document, modelUsed };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(`Could not build mind map from outline: ${msg}`);
  }
}

export async function generateWorkMapFromGemini(
  userInput: string,
  options?: WorkMapWbsGeminiOptions,
): Promise<{
  mapName: string;
  document: MindMapDocumentV1;
  flow: FlowchartDocumentV1;
  outlineText: string;
  modelUsed: string;
}> {
  assertWorkMapAiAllowed(options);
  const trimmed = userInput.trim();
  if (!trimmed) throw new Error('Input is empty.');
  const mentionableNames = filterMentionableMemberNames(options?.memberMentionNames);
  const modelPayload = await invokeWorkMapGemini({
    action: 'generate_wbs',
    userText: trimmed,
    planningAnchorDate: formatLocalYmd(new Date()),
    mentionableNames,
    workspaceId: options?.workspaceId,
  });
  try {
    const built = documentsFromGeneratedOutline({
      mapName: modelPayload.mapName,
      outline: modelPayload.outline,
      links: modelPayload.links,
    });
    return { ...built, document: built.mind, modelUsed: modelPayload.modelUsed };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(`Could not build work map from outline: ${msg}`);
  }
}

export async function generateWorkMapWbsFromGemini(
  userInput: string,
  options?: WorkMapWbsGeminiOptions,
): Promise<{
  mapName: string;
  document: MindMapDocumentV1;
  /** Model id that produced the returned document (for AI thread / audit). */
  modelUsed: string;
}> {
  const generated = await generateWorkMapFromGemini(userInput, options);
  return { mapName: generated.mapName, document: generated.document, modelUsed: generated.modelUsed };
}

/**
 * Revise an existing mind map from a natural-language instruction and the current outline text.
 * Shares server-side model cascade with {@link generateWorkMapWbsFromGemini}.
 */
export async function refineMindMapOutlineFromGemini(
  userInstruction: string,
  currentOutlineText: string,
  options?: WorkMapWbsGeminiOptions,
): Promise<{
  mapName: string;
  document: MindMapDocumentV1;
  modelUsed: string;
}> {
  assertWorkMapAiAllowed(options);
  const trimmed = userInstruction.trim();
  if (!trimmed) {
    throw new Error('Instruction is empty.');
  }
  const mentionableNames = filterMentionableMemberNames(options?.memberMentionNames);
  const planningAnchorDate = formatLocalYmd(new Date());
  const modelPayload = await invokeWorkMapGemini({
    action: 'refine_outline',
    userText: trimmed,
    planningAnchorDate,
    mentionableNames,
    workspaceId: options?.workspaceId,
    refine: {
      currentOutlineText,
      priorCompletedTurns: options?.priorCompletedTurns,
      priorModelOutputsForSameInstruction: options?.priorModelOutputsForSameInstruction,
    },
  });
  return buildDocumentFromModelPayload(modelPayload, modelPayload.modelUsed);
}

