/**
 * Work Map chat → Gemini: turn a free-form brief into an indented outline, then build {@link MindMapDocumentV1}.
 *
 * Model order aligns with **Vouchap** `vouchap-app/src/shared-logic/gemini-helper.ts` ·
 * `GEMINI_PRIMARY_MODEL` / `GEMINI_PRO_FALLBACK_MODEL` / `buildGeminiModelOrder` +
 * `inferComplexGeminiContent` (cost-first Flash, Pro after Flash when the brief is very long).
 * The tail order matches Vouchap’s fallback list, except **`gemini-2.5-flash` is tried before
 * `gemini-2.0-flash`** so new API keys that cannot use 2.0 still succeed without burning retries.
 *
 * **Security:** Keys resolved into `import.meta.env.VITE_GEMINI_API_KEY` are still shipped to the browser bundle.
 * For production, prefer a Supabase Edge Function or other server proxy that holds the key.
 */

import type { MindMapDocumentV1 } from '@/lib/mind-map-document';
import { documentFromOutlinePreservingRoot } from '@/lib/mind-map-document';

/** Same threshold as Vouchap `gemini-helper.ts` · `inferComplexGeminiContent`. */
const LONG_PROMPT_CHARS = 10_000;

/** Vouchap `GEMINI_PRIMARY_MODEL` — cost / latency first when the key still supports it. */
const GEMINI_PRIMARY_MODEL = 'gemini-1.5-flash';

/** Vouchap `GEMINI_PRO_FALLBACK_MODEL` — stronger reasoning for very long briefs. */
const GEMINI_PRO_FALLBACK_MODEL = 'gemini-2.5-pro';

/**
 * Vouchap `GEMINI_MODEL_TAIL` order, with **2.5 Flash before 2.0 Flash** for new-user keys
 * (2.0 Flash may return “no longer available to new users”).
 */
const GEMINI_MODEL_TAIL = [
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-3-flash-preview',
  'gemini-3-pro-preview',
] as const;

function buildWorkMapGeminiModelOrder(promptCharLength: number): string[] {
  const preferProAfterFlash = promptCharLength >= LONG_PROMPT_CHARS;
  const primary = GEMINI_PRIMARY_MODEL;
  const pro = GEMINI_PRO_FALLBACK_MODEL;
  const tail = [...GEMINI_MODEL_TAIL];
  if (preferProAfterFlash) {
    return [primary, pro, ...tail];
  }
  return [primary, ...tail, pro];
}

function uniqueModels(models: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of models) {
    const id = m.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** If true, try the next model in the cascade (model ID or quota / transient upstream). */
function shouldRetryWithNextModel(status: number, apiMessage: string): boolean {
  if (status === 404 || status === 429 || status === 503) return true;
  const m = apiMessage.toLowerCase();
  if (
    /no longer available|not supported for generatecontent|not found|does not exist|invalid.*model|unsupported.*model|model.*not found|resource exhausted|unavailable/i.test(
      m,
    )
  ) {
    return true;
  }
  return false;
}

function explicitModelFromEnv(): string | null {
  const m = import.meta.env.VITE_GEMINI_MODEL;
  return typeof m === 'string' && m.trim() ? m.trim() : null;
}

export function getGeminiApiKeyFromEnv(): string {
  const k = import.meta.env.VITE_GEMINI_API_KEY;
  return typeof k === 'string' ? k.trim() : '';
}

type GeminiGenerateResponse = {
  error?: { message?: string };
  promptFeedback?: { blockReason?: string };
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    finishReason?: string;
  }>;
};

/** Mind-map editor `DATE_TOKEN_PREFIX_RE`: `#YYYY/MM/DD` or `#YYYY-MM-DD`, optional ` HH:mm` (24h). */
const DATE_TOKEN_RULE =
  'Each date token MUST match #YYYY/MM/DD or #YYYY-MM-DD, optionally followed by a space and HH:mm (24h, e.g. #2026/05/20 17:30).';

export type WorkMapWbsGeminiOptions = {
  /**
   * Workspace member **display names** that contain **no spaces** — the mind-map UI matches `@` + exact name.
   * Names with spaces cannot be @-mentioned reliably; omit them here and describe those people in plain text in the outline.
   */
  memberMentionNames?: string[];
  /**
   * Earlier **completed** user rounds (before the latest instruction). Gives multi-turn context; outlines may be truncated in the system block.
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
};

const REFINE_CONTEXT_BLOCK_MAX_CHARS = 10_000;

function truncateRefineContextBlock(text: string, max = REFINE_CONTEXT_BLOCK_MAX_CHARS): string {
  const t = text.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max)}\n…(truncated; ${t.length} characters total)`;
}

function formatLocalYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function buildWbsJsonInstruction(opts: {
  planningAnchorDate: string;
  mentionableNames: string[];
}): string {
  const mentionBlock =
    opts.mentionableNames.length > 0
      ? `Assignable people: the substring after @ on a line must be EXACTLY one of these spellings (no extra characters; no spaces inside the @ token): ${opts.mentionableNames.join(', ')}.`
      : `No space-safe member names were supplied. Do NOT invent @people unless the user explicitly asks for placeholders; prefer plain role words without @.`;

  return `You help users turn a free-form brief into a Work Map mind map outline (indented text). Each non-empty line becomes one node label in the editor.

## Read the user brief first (mandatory)
1) **Output language**: Match the user's language for node labels when they specify one (e.g. "用中文", "in French"). If they do not specify, use **English** for all outline text.
2) **Mode** — pick exactly one:
   - **Summary / outline mode** when the brief is clearly about summarizing, synthesizing, or structuring existing material (book, paper, article, lecture notes, transcript, requirements doc, meeting notes, "读后感", "摘要", "提纲", "知识点", "梳理", "总结"). In this mode, produce a **reading / knowledge outline** (themes, chapters/sections, key claims, definitions, contrasts, open questions). Do **not** force a delivery WBS or fake "sprints" unless the user asks for execution planning.
   - **Execution / WBS mode** otherwise (goals, delivery, rollout, product build, migration, compliance program, etc.).
3) **Depth**: If the user asks for a specific depth or number of levels, obey it. Otherwise:
   - Summary mode: **at least 4** indentation levels under the root where the material supports it; **24–48** non-empty lines including the root (adjust toward the lower end if the brief is thin).
   - Execution mode: **28–55** non-empty lines including the root; **at least 4** indentation levels under the root.

## Editor tokens (mind map highlights)
- The editor highlights **@assignee** and **#** date/time tokens on a line.
- ${DATE_TOKEN_RULE}

## @ people — default vs optional (critical)
- **Default (no contrary instruction in the user brief)**: on **leaf** lines in **execution mode** only, include **at most one** @token (one assignee). If you cannot pick a real assignee from the list below, **omit @** entirely (do not invent names).
- **If the user explicitly asks** for multiple assignees on one item, you may use **several** @ tokens on that same line (still each @Name must match the allow-list when it is non-empty).
- **If the user explicitly asks** for no people / no owners / "不要负责人" / "no assignees", put **zero** @ tokens on all lines.

## # dates — default vs optional (critical)
- **Default (no contrary instruction in the user brief)**: on **leaf** lines in **execution mode** only, include **exactly one** # date token as the **due** (deadline). Do **not** add a second # date for start/end unless the user explicitly asks for a range, milestones, or start+due on leaves.
- **If the user explicitly asks** for a schedule range on a leaf, you may use **two** # tokens on that line: **start then due** (earlier date first), e.g. "... @AlexKim #2026/05/06 #2026/05/20".
- **If the user explicitly asks** for no dates / no deadlines / "不要时间", put **zero** # tokens on all lines.
- **Summary mode**: # tokens are usually **not** appropriate; omit them unless the user ties the summary to a dated plan.

## Line placement rules
- **Root** (first line, no leading spaces): a short title for the map content. It may differ from "mapName"; both should be sensible.
- **Section headers** (early depth): keep them clean — no @ / # unless the user explicitly wants dated milestones at that level.
- **Leaves**: carry the finest granularity (tasks in execution mode; claims/notes/bullets in summary mode).

## Planning time horizon (execution mode only)
- Unless the user anchors absolute dates, assume scheduling starts from **${opts.planningAnchorDate}** (local planning day). Pick one due # per leaf that fits the narrative.

## Outline mechanics (must be machine-parseable)
- First line = root (no leading spaces).
- Every nested line MUST use exactly **4 ASCII spaces** per indent level (no tabs).

Respond with ONLY one JSON object (no markdown fences):
{
  "mapName": "Short title for the file (max 80 chars; file-name friendly; may differ slightly from root)",
  "outline": "First line root\\n    second line... (valid JSON string: use \\n between lines)"
}

${mentionBlock}
`.trim();
}

async function generateContentJsonText(
  model: string,
  userText: string,
  apiKey: string,
  systemInstruction: string,
): Promise<{ text: string; status: number; apiMessage: string }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const body = {
    contents: [
      {
        role: 'user',
        parts: [{ text: systemInstruction }, { text: `User request:\n${userText}` }],
      },
    ],
    generationConfig: {
      temperature: 0.35,
      maxOutputTokens: 16_384,
      responseMimeType: 'application/json',
    },
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const raw = (await res.json()) as GeminiGenerateResponse;
  const apiMessage = raw?.error?.message || `Gemini HTTP ${res.status}`;

  if (!res.ok) {
    return { text: '', status: res.status, apiMessage };
  }

  const candidate = raw.candidates?.[0];
  if (!candidate) {
    const br = raw.promptFeedback?.blockReason;
    const blocked = br ? `Prompt blocked: ${br}` : 'No response candidate from Gemini.';
    return { text: '', status: res.status, apiMessage: blocked };
  }

  const text = candidate.content?.parts?.[0]?.text;
  if (typeof text !== 'string' || !text.trim()) {
    return { text: '', status: res.status, apiMessage: 'Empty model output.' };
  }

  return { text: text.trim(), status: res.status, apiMessage: '' };
}

/**
 * Calls Gemini `generateContent` with JSON output, then {@link documentFromOutlinePreservingRoot}
 * so the outline root line is not overwritten by `mapName`.
 *
 * - **`VITE_GEMINI_MODEL` set:** uses that single model only (no cascade).
 * - **Otherwise:** same priority idea as Vouchap — **`gemini-1.5-flash`** first, **`gemini-2.5-pro`**
 *   immediately after Flash when the user brief is **≥ 10 000** characters, then the Flash tail;
 *   on model-unavailable / overload errors, automatically tries the next ID.
 */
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

export async function generateWorkMapWbsFromGemini(
  userInput: string,
  options?: WorkMapWbsGeminiOptions,
): Promise<{
  mapName: string;
  document: MindMapDocumentV1;
  /** Gemini model id that produced the returned document (for AI thread / audit). */
  modelUsed: string;
}> {
  const trimmed = userInput.trim();
  if (!trimmed) {
    throw new Error('Input is empty.');
  }
  const key = getGeminiApiKeyFromEnv();
  if (!key) {
    throw new Error(
      'Gemini API key is not configured. Set VITE_GEMINI_API_KEY or EXPO_PUBLIC_GEMINI_API_KEY in apps/web/.env (see vite.config).',
    );
  }

  const mentionableNames = filterMentionableMemberNames(options?.memberMentionNames);
  const planningAnchorDate = formatLocalYmd(new Date());
  const systemInstruction = buildWbsJsonInstruction({ planningAnchorDate, mentionableNames });

  const override = explicitModelFromEnv();
  const modelsToTry = override ? [override] : uniqueModels(buildWorkMapGeminiModelOrder(trimmed.length));

  let lastError = 'All Gemini model attempts failed.';

  for (const model of modelsToTry) {
    const { text, status, apiMessage } = await generateContentJsonText(model, trimmed, key, systemInstruction);

    if (!text) {
      lastError = apiMessage || `Gemini request failed (${model}).`;
      if (/prompt blocked|safety|blocked/i.test(lastError)) {
        throw new Error(lastError);
      }
      const retryEmpty = /empty model output|no response candidate from gemini/i.test(lastError);
      if (
        modelsToTry.length > 1 &&
        (shouldRetryWithNextModel(status, apiMessage) || retryEmpty)
      ) {
        continue;
      }
      throw new Error(lastError);
    }

    let parsed: { mapName?: unknown; outline?: unknown };
    try {
      parsed = JSON.parse(text) as { mapName?: unknown; outline?: unknown };
    } catch {
      lastError = 'Model did not return valid JSON.';
      if (modelsToTry.length > 1) continue;
      throw new Error(lastError);
    }

    const mapNameRaw = typeof parsed.mapName === 'string' ? parsed.mapName.trim() : '';
    const outlineRaw = typeof parsed.outline === 'string' ? parsed.outline.trim() : '';
    if (!outlineRaw) {
      lastError = 'Model returned an empty outline.';
      if (modelsToTry.length > 1) continue;
      throw new Error(lastError);
    }

    const firstLine = outlineRaw.split(/\r?\n/).find((l) => l.replace(/^[ \t]+/, '').length > 0);
    const rootGuess = firstLine ? firstLine.replace(/^[ \t]+/, '').trim() : 'Project';
    const mapName = (mapNameRaw || rootGuess).slice(0, 200);

    try {
      const document = documentFromOutlinePreservingRoot(outlineRaw);
      return { mapName, document, modelUsed: model };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      lastError = `Could not build mind map from outline: ${msg}`;
      if (modelsToTry.length > 1) continue;
      throw new Error(lastError);
    }
  }

  throw new Error(lastError);
}

function buildRefineOutlineJsonInstruction(opts: {
  planningAnchorDate: string;
  mentionableNames: string[];
  currentOutlineText: string;
  priorCompletedTurns?: WorkMapWbsGeminiOptions['priorCompletedTurns'];
  priorModelOutputsForSameInstruction?: WorkMapWbsGeminiOptions['priorModelOutputsForSameInstruction'];
}): string {
  const mentionBlock =
    opts.mentionableNames.length > 0
      ? `Assignable people: the substring after @ on a line must be EXACTLY one of these spellings when used: ${opts.mentionableNames.join(', ')}.`
      : `No space-safe member names were supplied. Do NOT invent @people unless the user explicitly asks for placeholders.`;

  const outlineBlock = truncateRefineContextBlock(opts.currentOutlineText.trim() || '(empty map)');

  const priorTurnsBlock =
    opts.priorCompletedTurns && opts.priorCompletedTurns.length > 0
      ? `\n## Earlier conversation (context only; do not undo the latest instruction)\n${opts.priorCompletedTurns
          .map((turn, ti) => {
            const outlines = turn.modelOutlines
              .map(
                (o) =>
                  `### ${o.label}\n<<<OUTLINE\n${truncateRefineContextBlock(o.body)}\nOUTLINE>>>`,
              )
              .join('\n\n');
            return `### Round ${ti + 1} — user\n<<<USER\n${truncateRefineContextBlock(turn.userPrompt)}\nUSER>>>\n\n${outlines || '(no stored outlines)'}`;
          })
          .join('\n\n---\n\n')}\n`
      : '';

  const priorSameBlock =
    opts.priorModelOutputsForSameInstruction && opts.priorModelOutputsForSameInstruction.length > 0
      ? `\n## Previous model outputs for this **same** user instruction (newest last)\nStudy them and produce a **meaningfully improved** outline. Do not merely reorder lines unless the user asked for that. If prior attempts failed, infer what went wrong and fix it.\n${opts.priorModelOutputsForSameInstruction
          .map((p) => {
            if (p.errorNote?.trim()) {
              return `### ${p.label} (error)\n<<<ERROR\n${truncateRefineContextBlock(p.errorNote)}\nERROR>>>`;
            }
            return `### ${p.label}\n<<<OUTLINE\n${truncateRefineContextBlock(p.outlineText ?? '')}\nOUTLINE>>>`;
          })
          .join('\n\n')}\n`
      : '';

  return `You revise an **existing** Work Map mind map outline (indented text, 4 spaces per level). The user will give a short instruction; apply it to the current outline while keeping structure valid.
${priorTurnsBlock}${priorSameBlock}
## Current outline (authoritative baseline)
<<<CURRENT_OUTLINE
${outlineBlock}
CURRENT_OUTLINE>>>

## Read the user instruction first
1) **Output language**: Match the user's language when they specify one; otherwise keep the same language as the bulk of the current outline (or English if unclear).
2) Preserve intent of unchanged branches unless the user asks to replace everything.
3) **@ / # tokens** — same rules as new maps: ${DATE_TOKEN_RULE}
4) **Execution vs summary**: infer from the existing outline style; do not force fake @/# on summary-style maps unless the user asks for execution fields.

## Planning time horizon (when adding or adjusting # dates)
Unless the user anchors absolute dates, assume scheduling starts from **${opts.planningAnchorDate}** (local planning day).

## Outline mechanics (must be machine-parseable)
- First line = root (no leading spaces).
- Every nested line MUST use exactly **4 ASCII spaces** per indent level (no tabs).

Respond with ONLY one JSON object (no markdown fences):
{
  "mapName": "Short title for the file (max 80 chars; may mirror root)",
  "outline": "First line root\\n    second line... (valid JSON string: use \\n between lines)"
}

${mentionBlock}
`.trim();
}

/**
 * Gemini: revise an existing mind map from a natural-language instruction and the current outline text.
 * Shares model cascade / key resolution with {@link generateWorkMapWbsFromGemini}.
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
  const trimmed = userInstruction.trim();
  if (!trimmed) {
    throw new Error('Instruction is empty.');
  }
  const key = getGeminiApiKeyFromEnv();
  if (!key) {
    throw new Error(
      'Gemini API key is not configured. Set VITE_GEMINI_API_KEY or EXPO_PUBLIC_GEMINI_API_KEY in apps/web/.env (see vite.config).',
    );
  }

  const mentionableNames = filterMentionableMemberNames(options?.memberMentionNames);
  const planningAnchorDate = formatLocalYmd(new Date());
  const systemInstruction = buildRefineOutlineJsonInstruction({
    planningAnchorDate,
    mentionableNames,
    currentOutlineText,
    priorCompletedTurns: options?.priorCompletedTurns,
    priorModelOutputsForSameInstruction: options?.priorModelOutputsForSameInstruction,
  });

  const combinedLen = trimmed.length + systemInstruction.length;
  const override = explicitModelFromEnv();
  const modelsToTry = override ? [override] : uniqueModels(buildWorkMapGeminiModelOrder(combinedLen));

  let lastError = 'All Gemini model attempts failed.';

  for (const model of modelsToTry) {
    const { text, status, apiMessage } = await generateContentJsonText(model, trimmed, key, systemInstruction);

    if (!text) {
      lastError = apiMessage || `Gemini request failed (${model}).`;
      if (/prompt blocked|safety|blocked/i.test(lastError)) {
        throw new Error(lastError);
      }
      const retryEmpty = /empty model output|no response candidate from gemini/i.test(lastError);
      if (modelsToTry.length > 1 && (shouldRetryWithNextModel(status, apiMessage) || retryEmpty)) {
        continue;
      }
      throw new Error(lastError);
    }

    let parsed: { mapName?: unknown; outline?: unknown };
    try {
      parsed = JSON.parse(text) as { mapName?: unknown; outline?: unknown };
    } catch {
      lastError = 'Model did not return valid JSON.';
      if (modelsToTry.length > 1) continue;
      throw new Error(lastError);
    }

    const mapNameRaw = typeof parsed.mapName === 'string' ? parsed.mapName.trim() : '';
    const outlineRaw = typeof parsed.outline === 'string' ? parsed.outline.trim() : '';
    if (!outlineRaw) {
      lastError = 'Model returned an empty outline.';
      if (modelsToTry.length > 1) continue;
      throw new Error(lastError);
    }

    const firstLine = outlineRaw.split(/\r?\n/).find((l) => l.replace(/^[ \t]+/, '').length > 0);
    const rootGuess = firstLine ? firstLine.replace(/^[ \t]+/, '').trim() : 'Project';
    const mapName = (mapNameRaw || rootGuess).slice(0, 200);

    try {
      const document = documentFromOutlinePreservingRoot(outlineRaw);
      return { mapName, document, modelUsed: model };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      lastError = `Could not build mind map from outline: ${msg}`;
      if (modelsToTry.length > 1) continue;
      throw new Error(lastError);
    }
  }

  throw new Error(lastError);
}
