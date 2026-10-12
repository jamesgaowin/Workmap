/**
 * Types for Canvas mind map **AI assistant** thread (prompts + model versions).
 * Persistence: `workmap.mind_map_ai_turns` / `workmap.mind_map_ai_versions` — see `workmap-mind-map-ai-thread.ts`.
 */

import type { MindMapDocumentV1 } from '@/lib/mind-map-document';

export type MindMapAiVersion = {
  id: string;
  createdAt: string;
  modelName: string;
  /** Full indented outline text returned by the model (immutable snapshot). */
  outlineText: string;
  errorMessage?: string;
  /** Full document JSON at generation time when outline was applied successfully (same mind map file, versioned). */
  documentSnapshot?: MindMapDocumentV1 | null;
  /** Unified file when the snapshot includes schedule and links. */
  storedFile?: unknown;
};

export type MindMapAiTurn = {
  id: string;
  createdAt: string;
  userPrompt: string;
  versions: MindMapAiVersion[];
};

export type MindMapAiThread = {
  mindMapId: string;
  updatedAt: string;
  turns: MindMapAiTurn[];
};
