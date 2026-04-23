/**
 * Work Map chat → Gemini: expand user goals into a WBS outline, then build {@link MindMapDocumentV1}.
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
import { documentFromOutlineAndTitle } from '@/lib/mind-map-document';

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
};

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
      ? `Assignable people (the substring AFTER @ on a line must be EXACTLY one of these spellings — no extra characters; no spaces inside the @ token): ${opts.mentionableNames.join(', ')}.`
      : `No space-safe member names were supplied. Do NOT invent @people. Use role words in plain text (e.g. "Owner: Tech lead") without @, or @TBD as a literal placeholder token.`;

  return `You are a senior project planner. The user states goals, constraints, standards, and deliverables for a work-management mind map.

Output contract (must match the Work Map / Mind Map editor):
- Each line in the outline becomes one node label. The editor highlights **@assignee** and **#due / #start** tokens.
- ${DATE_TOKEN_RULE}
- **@assignee**: one token only — pattern @Name where Name has **no spaces** and (when the list below is non-empty) **must exactly match** one of the allowed names. Put @ immediately before the name token. Example leaf: "API contract draft @AlexKim #2026/05/06 #2026/05/12" (start date then due date).
- **Schedule on executable lines**: for every **leaf** work item (smallest actionable node — typically depth 4+ under root, not phase/section headers), append:
  - a **due / design deadline** token: #date (required on leaves),
  - and when you can infer a schedule, also a **start or kickoff** token as a **second** #date earlier than or equal to the due date on the **same line** (format: "... @Assignee #YYYY/MM/DD #YYYY/MM/DD" = start then due).
- Root line (depth 0): program title only — no @ or # required.
- Phase / stream headers (depth 1–2): no @ or # required unless the user explicitly demands dated milestones at that level.
- Use **English** for all outline text.

WBS depth & specificity (critical):
- Produce **28–55** non-empty lines including the root (deeper than a shallow outline).
- Use **at least 4** indentation levels under the root (root → program area → stream/feature bucket → work package → concrete tasks).
- Under each bucket, include **several** concrete, verifiable deliverables (nouns + outcome), acceptance hints, or integration points — not single-word placeholders like "Phase 2" without children.
- Dependencies implied by the user should appear as ordered siblings or deeper children with realistic sequencing in dates.

Planning time horizon:
- Unless the user anchors absolute dates, assume scheduling starts from **${opts.planningAnchorDate}** (local planning day). Choose coherent **start** and **due** dates that respect dependencies and typical lead times (days to a few weeks per leaf unless the user says otherwise).

Outline mechanics:
- First line = root title (no leading spaces). It may match "mapName" or be slightly more descriptive.
- Every nested line MUST use groups of exactly **4 ASCII spaces** per indent level (no tabs).

Respond with ONLY one JSON object (no markdown fences):
{
  "mapName": "Short English title (max 80 chars, file-name friendly)",
  "outline": "First line root\\n    second line... (escape newlines as \\n inside the JSON string)"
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
 * Calls Gemini `generateContent` with JSON output, then {@link documentFromOutlineAndTitle}.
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
      const document = documentFromOutlineAndTitle(outlineRaw, mapName);
      return { mapName, document };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      lastError = `Could not build mind map from outline: ${msg}`;
      if (modelsToTry.length > 1) continue;
      throw new Error(lastError);
    }
  }

  throw new Error(lastError);
}
