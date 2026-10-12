/**
 * Work Map AI proxy (Edge Function). Name is provider-neutral; current implementation uses Google Gemini.
 * Security: system prompts are assembled only on the server; clients must not send systemInstruction.
 *
 * Env:
 * - GEMINI_API_KEY (required)
 * - WORKMAP_AI_ALLOWED_ORIGINS: comma-separated origins, or empty / "*" for Access-Control-Allow-Origin: *
 * - GEMINI_MODEL_ALLOWLIST: optional comma-separated model ids; if set, only these may run (after cascade order)
 * - GEMINI_MODEL_FIXED: optional single model id; if set, only this model is used (blocked/retired ids remap to gemini-3.5-flash)
 * - GEMINI_MODEL_DEFAULT: optional default when fixed/allowlist not set (do not use gemini-1.5-flash — 404)
 *
 * Deploy: supabase functions deploy workmap-ai (see supabase/config.toml verify_jwt).
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  buildFreeTierModelOrder,
  filterFreeTierModels,
  normalizeGeminiModelId,
  pickAllowedGeminiModel,
} from './gemini-free-tier-models.ts';
import { parseWorkMapModelJson } from './parse-model-json.ts';

const LONG_PROMPT_CHARS = 10_000;

const MAX_USER_TEXT_CHARS = 48_000;
const MAX_OUTLINE_CHARS = 120_000;
const MAX_MENTION_NAMES = 200;
const MAX_MENTION_NAME_LEN = 200;
const REFINE_CONTEXT_BLOCK_MAX_CHARS = 10_000;

const DATE_TOKEN_RULE =
  'Each date token MUST match #YYYY/MM/DD or #YYYY-MM-DD, optionally followed by a space and HH:mm (24h, e.g. #2026/05/20 17:30).';

type GeminiContentPart = {
  text?: string;
  /** Present on thinking-model reasoning parts; must not be treated as the JSON payload. */
  thought?: boolean;
};

type GeminiGenerateResponse = {
  error?: { message?: string };
  promptFeedback?: { blockReason?: string };
  candidates?: Array<{
    finishReason?: string;
    content?: { parts?: GeminiContentPart[] };
  }>;
};

type PriorCompletedTurn = {
  userPrompt: string;
  modelOutlines: Array<{ label: string; body: string }>;
};

type PriorSameOutput = {
  label: string;
  outlineText?: string;
  errorNote?: string;
};

type InvokeBody = {
  action?: 'generate_wbs' | 'refine_outline';
  workspaceId?: string;
  userText?: string;
  planningAnchorDate?: string;
  mentionableNames?: unknown;
  currentOutlineText?: string;
  priorCompletedTurns?: unknown;
  priorModelOutputsForSameInstruction?: unknown;
  /** @deprecated Ignored. Use GEMINI_MODEL_FIXED / GEMINI_MODEL_ALLOWLIST on the server. */
  systemInstruction?: string;
  /** @deprecated Ignored. */
  modelOverride?: string;
};

function baseCorsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
}

function corsForRequest(req: Request): { headers: Record<string, string>; originAllowed: boolean } {
  const raw = (Deno.env.get('WORKMAP_AI_ALLOWED_ORIGINS') || '').trim();
  const base = baseCorsHeaders();
  if (!raw || raw === '*') {
    return { headers: { ...base, 'Access-Control-Allow-Origin': '*' }, originAllowed: true };
  }
  const allowedOrigins = raw.split(',').map((s) => s.trim()).filter(Boolean);
  if (allowedOrigins.length === 0) {
    return { headers: { ...base, 'Access-Control-Allow-Origin': '*' }, originAllowed: true };
  }
  const origin = req.headers.get('Origin');
  if (!origin) {
    const fallback = allowedOrigins[0] ?? '*';
    return { headers: { ...base, 'Access-Control-Allow-Origin': fallback }, originAllowed: true };
  }
  if (!allowedOrigins.includes(origin)) {
    return { headers: base, originAllowed: false };
  }
  return { headers: { ...base, 'Access-Control-Allow-Origin': origin }, originAllowed: true };
}

function jsonResponse(
  payload: unknown,
  status: number,
  cors: Record<string, string>,
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

async function requireAuthenticatedUser(
  req: Request,
  corsHeaders: Record<string, string>,
): Promise<{ userId: string } | Response> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Unauthorized' }, 401, corsHeaders);
  }
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !anonKey) {
    return jsonResponse({ error: 'Server misconfigured.' }, 503, corsHeaders);
  }
  const supabase = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user?.id) {
    return jsonResponse({ error: 'Unauthorized' }, 401, corsHeaders);
  }
  return { userId: user.id };
}

function buildModelOrder(promptCharLength: number): string[] {
  return buildFreeTierModelOrder(promptCharLength >= LONG_PROMPT_CHARS);
}

function uniqueModels(models: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of models) {
    const id = raw.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function parseModelAllowlist(): string[] | null {
  const raw = (Deno.env.get('GEMINI_MODEL_ALLOWLIST') || '').trim();
  if (!raw) return null;
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}

function filterModelsByAllowlist(models: string[], allowlist: string[] | null): string[] {
  if (!allowlist || allowlist.length === 0) return models;
  const allow = new Set(allowlist);
  return models.filter((m) => allow.has(m));
}

function resolveModelsToTry(systemInstruction: string, userText: string): string[] {
  const envDefault = (Deno.env.get('GEMINI_MODEL_DEFAULT') || '').trim();
  const fixed = (Deno.env.get('GEMINI_MODEL_FIXED') || '').trim();
  const allowlist = parseModelAllowlist();
  if (fixed) {
    const one = filterModelsByAllowlist(
      [pickAllowedGeminiModel(fixed, envDefault)],
      allowlist,
    );
    return one;
  }
  const seedLen = systemInstruction.length + userText.length;
  const ordered = filterFreeTierModels(uniqueModels(buildModelOrder(seedLen)));
  return filterModelsByAllowlist(ordered, allowlist);
}

function shouldRetryWithNextModel(status: number, apiMessage: string): boolean {
  if (status === 400 || status === 404 || status === 429 || status === 503) return true;
  return /no longer available|not supported for generatecontent|not found|does not exist|invalid.*model|unsupported.*model|model.*not found|resource exhausted|unavailable|response_schema|response schema|thinking/i.test(
    apiMessage.toLowerCase(),
  );
}

/** Prefer non-thought parts; JSON payload is often the last non-thought text part. */
function extractGeminiResponseText(
  candidate: NonNullable<GeminiGenerateResponse['candidates']>[number] | undefined,
): string {
  const parts = candidate?.content?.parts ?? [];
  const nonThought = parts
    .filter((p) => !p.thought && typeof p.text === 'string' && p.text.trim())
    .map((p) => p.text!.trim());
  if (nonThought.length > 0) return nonThought[nonThought.length - 1]!;
  for (let i = parts.length - 1; i >= 0; i--) {
    const t = parts[i]?.text;
    if (typeof t === 'string' && t.trim()) return t.trim();
  }
  return '';
}

function truncateRefineContextBlock(text: string, max = REFINE_CONTEXT_BLOCK_MAX_CHARS): string {
  const t = text.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max)}\n…(truncated; ${t.length} characters total)`;
}

function filterMentionableMemberNames(names: unknown): string[] {
  if (!Array.isArray(names)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    if (typeof raw !== 'string') continue;
    const n = raw.trim().slice(0, MAX_MENTION_NAME_LEN);
    if (!n || /\s/.test(n) || n.includes('@') || n.includes('#')) continue;
    if (seen.has(n)) continue;
    seen.add(n);
    out.push(n);
    if (out.length >= MAX_MENTION_NAMES) break;
  }
  return out;
}

function parsePriorCompletedTurns(raw: unknown): PriorCompletedTurn[] | null {
  if (raw == null) return [];
  if (!Array.isArray(raw)) return null;
  const out: PriorCompletedTurn[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const o = item as Record<string, unknown>;
    const userPrompt = typeof o.userPrompt === 'string' ? o.userPrompt : '';
    const outlinesRaw = o.modelOutlines;
    if (!Array.isArray(outlinesRaw)) return null;
    const modelOutlines: Array<{ label: string; body: string }> = [];
    for (const mo of outlinesRaw) {
      if (!mo || typeof mo !== 'object') return null;
      const m = mo as Record<string, unknown>;
      const label = typeof m.label === 'string' ? m.label : '';
      const body = typeof m.body === 'string' ? m.body : '';
      modelOutlines.push({ label, body });
    }
    out.push({ userPrompt, modelOutlines });
  }
  return out;
}

function parsePriorSame(raw: unknown): PriorSameOutput[] | null {
  if (raw == null) return [];
  if (!Array.isArray(raw)) return null;
  const out: PriorSameOutput[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const o = item as Record<string, unknown>;
    const label = typeof o.label === 'string' ? o.label : '';
    const outlineText = typeof o.outlineText === 'string' ? o.outlineText : undefined;
    const errorNote = typeof o.errorNote === 'string' ? o.errorNote : undefined;
    out.push({ label, outlineText, errorNote });
  }
  return out;
}

function buildWbsJsonInstruction(opts: { planningAnchorDate: string; mentionableNames: string[] }): string {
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
- Direct children of the root (exactly 4 leading spaces) are **sections**.
- Every deeper line is a **task**. Parent-child is the outline indent, not a link.

## Predecessor links (execution mode — second pass, after the WBS)
The outline order is the work breakdown, not the order work happens. After the outline is finished, walk every task again and write the real process dependencies. A chain that only follows outline order is incomplete.

\`from\` is the predecessor (work that must happen first). \`to\` is the successor (work that waits).
- \`from\` and \`to\` are **zero-based indexes of task lines only**, counted top to bottom. Skip the root and the section lines.
- Outline index is not time. \`from\` may be **greater than** \`to\`. If task 0 cannot start until task 7 finishes, the link is \`{ "from": 7, "to": 0, "type": "FS", "lag": 0 }\`. Do not reverse it, and do not drop it because 7 is written lower in the outline.
- Do not link a task only to the next line. Neighbors in the outline are often siblings, not a sequence.
- Do not invent a link for every pair. Do not link a parent with its own child; indent already says that.
- For each task, ask what must already be finished or started before this task can start or finish. Search the **whole** task list, including tasks in later branches and later sections. If the business logic has that dependency, add the link. A task may have several predecessors.
- Check these misses explicitly:
  - An earlier branch consumes an output that a later branch produces (data, design, access, environment, content, approval).
  - A task near the top of the outline is actually late in the process (integration, review, UAT, launch, handover) and waits on tasks listed below it.
  - Parallel branches join. The join task waits on every branch, including branches written underneath it.
- Prefer FS with lag 0 when the successor can start as soon as the predecessor finishes. Use SS, FF, SF, or a positive lag only when the timing really is shared start, shared finish, or a waiting period.
- \`type\` is exactly one of FS, FF, SS, SF.
- \`lag\` is an integer number of **days**. Positive delays the successor. FS with lag 3 means the successor starts 3 days after the predecessor finishes.
- No self-links. No duplicate from/to pairs.
- Summary mode should return \`"links": []\` unless the user asks for a sequence.

Respond with ONLY one JSON object (no markdown fences):
{
  "mapName": "Short title for the file (max 80 chars; file-name friendly; may differ slightly from root)",
  "outline": "First line root\\n    section\\n        task... (valid JSON string: use \\n between lines)",
  "links": [{ "from": 7, "to": 0, "type": "FS", "lag": 0 }, { "from": 0, "to": 2, "type": "FS", "lag": 0 }]
}

${mentionBlock}
`.trim();
}

function buildRefineOutlineJsonInstruction(opts: {
  planningAnchorDate: string;
  mentionableNames: string[];
  currentOutlineText: string;
  priorCompletedTurns?: PriorCompletedTurn[];
  priorModelOutputsForSameInstruction?: PriorSameOutput[];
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

function validateYmd(s: string): string {
  const t = s.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) {
    throw new Error('planningAnchorDate must be YYYY-MM-DD.');
  }
  return t;
}

function buildSystemInstruction(body: InvokeBody): { ok: true; systemInstruction: string } | { ok: false; error: string } {
  const action = body.action;
  const mentionableNames = filterMentionableMemberNames(body.mentionableNames);

  if (action === 'generate_wbs') {
    const planningRaw = typeof body.planningAnchorDate === 'string' ? body.planningAnchorDate.trim() : '';
    let planningAnchorDate: string;
    try {
      planningAnchorDate = planningRaw ? validateYmd(planningRaw) : new Date().toISOString().slice(0, 10);
    } catch {
      return { ok: false, error: 'Invalid planningAnchorDate.' };
    }
    return { ok: true, systemInstruction: buildWbsJsonInstruction({ planningAnchorDate, mentionableNames }) };
  }

  if (action === 'refine_outline') {
    const planningRaw = typeof body.planningAnchorDate === 'string' ? body.planningAnchorDate.trim() : '';
    let planningAnchorDate: string;
    try {
      planningAnchorDate = planningRaw ? validateYmd(planningRaw) : new Date().toISOString().slice(0, 10);
    } catch {
      return { ok: false, error: 'Invalid planningAnchorDate.' };
    }
    const outline =
      typeof body.currentOutlineText === 'string' ? body.currentOutlineText : '';
    if (outline.length > MAX_OUTLINE_CHARS) {
      return { ok: false, error: 'currentOutlineText is too large.' };
    }
    const priorCompletedTurns = parsePriorCompletedTurns(body.priorCompletedTurns);
    if (priorCompletedTurns === null) return { ok: false, error: 'Invalid priorCompletedTurns shape.' };
    const priorModelOutputsForSameInstruction = parsePriorSame(body.priorModelOutputsForSameInstruction);
    if (priorModelOutputsForSameInstruction === null) {
      return { ok: false, error: 'Invalid priorModelOutputsForSameInstruction shape.' };
    }
    return {
      ok: true,
      systemInstruction: buildRefineOutlineJsonInstruction({
        planningAnchorDate,
        mentionableNames,
        currentOutlineText: outline,
        priorCompletedTurns,
        priorModelOutputsForSameInstruction,
      }),
    };
  }

  return { ok: false, error: 'Unsupported action.' };
}

const OUTLINE_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    mapName: { type: 'STRING' },
    outline: { type: 'STRING' },
  },
  required: ['mapName', 'outline'],
};

const MAP_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    mapName: { type: 'STRING' },
    outline: { type: 'STRING' },
    links: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          from: { type: 'INTEGER' },
          to: { type: 'INTEGER' },
          type: { type: 'STRING' },
          lag: { type: 'INTEGER' },
        },
        required: ['from', 'to', 'type', 'lag'],
      },
    },
  },
  required: ['mapName', 'outline', 'links'],
};

async function generateContentJsonText(input: {
  model: string;
  userText: string;
  systemInstruction: string;
  apiKey: string;
  responseSchema: Record<string, unknown>;
}): Promise<{ text: string; status: number; apiMessage: string; finishReason: string }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(input.model)}:generateContent`;
  // Use top-level `systemInstruction` (Content) per GenerateContentRequest; some models + JSON mode
  // reject or mis-handle “two user text parts” in a single content block.
  const body = {
    systemInstruction: {
      parts: [{ text: input.systemInstruction }],
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: `User request:\n${input.userText}` }],
      },
    ],
    generationConfig: {
      temperature: 0.35,
      maxOutputTokens: 16_384,
      responseMimeType: 'application/json',
      responseSchema: input.responseSchema,
    },
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': input.apiKey,
    },
    body: JSON.stringify(body),
  });
  const raw = (await res.json()) as GeminiGenerateResponse;
  const apiMessage = raw?.error?.message || `Gemini HTTP ${res.status}`;
  if (!res.ok) return { text: '', status: res.status, apiMessage, finishReason: '' };

  const candidate = raw.candidates?.[0];
  if (!candidate) {
    const blocked = raw.promptFeedback?.blockReason
      ? `Prompt blocked: ${raw.promptFeedback.blockReason}`
      : 'No response candidate from Gemini.';
    return { text: '', status: res.status, apiMessage: blocked, finishReason: '' };
  }

  const finishReason = typeof candidate.finishReason === 'string' ? candidate.finishReason : '';
  const text = extractGeminiResponseText(candidate);
  if (!text) {
    return { text: '', status: res.status, apiMessage: 'Empty model output.', finishReason };
  }
  return { text, status: res.status, apiMessage: '', finishReason };
}

Deno.serve(async (req) => {
  const { headers: corsHeaders, originAllowed } = corsForRequest(req);

  if (req.method === 'OPTIONS') {
    if (!originAllowed) {
      return new Response(null, { status: 403, headers: corsHeaders });
    }
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405, corsHeaders);
  }
  if (!originAllowed) {
    return jsonResponse({ error: 'Origin not allowed.' }, 403, corsHeaders);
  }

  try {
    const auth = await requireAuthenticatedUser(req, corsHeaders);
    if (auth instanceof Response) return auth;

    const apiKey = (Deno.env.get('GEMINI_API_KEY') || '').trim();
    if (!apiKey) {
      return jsonResponse({ error: 'Server is missing GEMINI_API_KEY.' }, 503, corsHeaders);
    }

    const body = (await req.json().catch(() => ({}))) as InvokeBody;
    const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : '';
    if (workspaceId) {
      const supabaseUrl = Deno.env.get('SUPABASE_URL');
      const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
      const authHeader = req.headers.get('Authorization') ?? '';
      if (supabaseUrl && anonKey) {
        const sb = createClient(supabaseUrl, anonKey, {
          global: { headers: { Authorization: authHeader } },
          auth: { autoRefreshToken: false, persistSession: false },
        });
        const { error: quotaError } = await sb.schema('crm').rpc('consume_workmap_ai_turn', {
          p_workspace_id: workspaceId,
        });
        if (quotaError) {
          const code = quotaError.message.split(/\s+/)[0];
          const friendly =
            code === 'SUBSCRIPTION_REQUIRED'
              ? 'An active workspace subscription is required.'
              : code === 'WORKMAP_AI_DISABLED'
                ? 'Work Map AI is not included in the current plan.'
                : code === 'WORKMAP_AI_QUOTA'
                  ? 'Work Map AI quota is exhausted for this billing period.'
                  : quotaError.message;
          return jsonResponse({ error: friendly }, 402, corsHeaders);
        }
      }
    }
    const action = body.action;
    if (action !== 'generate_wbs' && action !== 'refine_outline') {
      return jsonResponse({ error: 'Unsupported action.' }, 400, corsHeaders);
    }

    const userText = typeof body.userText === 'string' ? body.userText.trim() : '';
    if (!userText) return jsonResponse({ error: 'userText is required.' }, 400, corsHeaders);
    if (userText.length > MAX_USER_TEXT_CHARS) {
      return jsonResponse({ error: 'userText exceeds size limit.' }, 400, corsHeaders);
    }

    const built = buildSystemInstruction(body);
    if (!built.ok) {
      return jsonResponse({ error: built.error }, 400, corsHeaders);
    }
    const { systemInstruction } = built;

    const modelsToTry = resolveModelsToTry(systemInstruction, userText);
    if (modelsToTry.length === 0) {
      return jsonResponse(
        { error: 'No Gemini models available after GEMINI_MODEL_ALLOWLIST / GEMINI_MODEL_FIXED configuration.' },
        503,
        corsHeaders,
      );
    }

    let lastError = 'All Gemini model attempts failed.';
    for (const requestedModel of modelsToTry) {
      const model = pickAllowedGeminiModel(
        requestedModel,
        (Deno.env.get('GEMINI_MODEL_DEFAULT') || '').trim(),
      );
      if (normalizeGeminiModelId(requestedModel) !== normalizeGeminiModelId(model)) {
        console.info(
          '[workmap-ai] remapped Gemini model',
          JSON.stringify({ requested: requestedModel, used: model }),
        );
      }
      const { text, status, apiMessage, finishReason } = await generateContentJsonText({
        model,
        userText,
        systemInstruction,
        apiKey,
        responseSchema: action === 'generate_wbs' ? MAP_RESPONSE_SCHEMA : OUTLINE_RESPONSE_SCHEMA,
      });
      if (!text) {
        lastError = apiMessage || `Gemini request failed (${model}).`;
        if (/prompt blocked|safety|blocked/i.test(lastError)) {
          return jsonResponse({ error: lastError }, 422, corsHeaders);
        }
        const retryEmpty = /empty model output|no response candidate from gemini/i.test(lastError);
        if (modelsToTry.length > 1 && (shouldRetryWithNextModel(status, apiMessage) || retryEmpty)) {
          continue;
        }
        return jsonResponse({ error: lastError }, 502, corsHeaders);
      }

      const parsed = parseWorkMapModelJson(text);
      if (!parsed) {
        lastError =
          finishReason === 'MAX_TOKENS'
            ? 'Model output was truncated (MAX_TOKENS). Try a shorter brief or retry.'
            : 'Model did not return valid Work Map JSON (mapName + outline).';
        const retryJson =
          modelsToTry.length > 1 &&
          (finishReason === 'MAX_TOKENS' || shouldRetryWithNextModel(status, lastError));
        if (retryJson) continue;
        return jsonResponse({ error: lastError }, 502, corsHeaders);
      }

      const normalizedText = JSON.stringify({ mapName: parsed.mapName, outline: parsed.outline, links: parsed.links });
      return jsonResponse(
        {
          text: normalizedText,
          mapName: parsed.mapName,
          outline: parsed.outline,
          links: parsed.links,
          modelUsed: model,
          action,
        },
        200,
        corsHeaders,
      );
    }

    return jsonResponse({ error: lastError }, 502, corsHeaders);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return jsonResponse({ error: msg }, 500, corsHeaders);
  }
});
