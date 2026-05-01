/**
 * Work Map AI proxy (Edge Function). Name is provider-neutral; current implementation uses Google Gemini.
 * Extend with additional providers / routing without renaming the deployed function.
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const LONG_PROMPT_CHARS = 10_000;
const GEMINI_PRIMARY_MODEL = 'gemini-1.5-flash';
const GEMINI_PRO_FALLBACK_MODEL = 'gemini-2.5-pro';
const GEMINI_MODEL_TAIL = [
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-3-flash-preview',
  'gemini-3-pro-preview',
] as const;

type GeminiGenerateResponse = {
  error?: { message?: string };
  promptFeedback?: { blockReason?: string };
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
  }>;
};

type InvokeBody = {
  action?: 'generate_wbs' | 'refine_outline';
  userText?: string;
  systemInstruction?: string;
  modelOverride?: string;
};

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function buildModelOrder(promptCharLength: number): string[] {
  const preferProAfterFlash = promptCharLength >= LONG_PROMPT_CHARS;
  if (preferProAfterFlash) {
    return [GEMINI_PRIMARY_MODEL, GEMINI_PRO_FALLBACK_MODEL, ...GEMINI_MODEL_TAIL];
  }
  return [GEMINI_PRIMARY_MODEL, ...GEMINI_MODEL_TAIL, GEMINI_PRO_FALLBACK_MODEL];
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

function shouldRetryWithNextModel(status: number, apiMessage: string): boolean {
  if (status === 404 || status === 429 || status === 503) return true;
  return /no longer available|not supported for generatecontent|not found|does not exist|invalid.*model|unsupported.*model|model.*not found|resource exhausted|unavailable/i.test(
    apiMessage.toLowerCase(),
  );
}

async function generateContentJsonText(input: {
  model: string;
  userText: string;
  systemInstruction: string;
  apiKey: string;
}): Promise<{ text: string; status: number; apiMessage: string }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(input.model)}:generateContent?key=${encodeURIComponent(input.apiKey)}`;
  const body = {
    contents: [
      {
        role: 'user',
        parts: [{ text: input.systemInstruction }, { text: `User request:\n${input.userText}` }],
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
  if (!res.ok) return { text: '', status: res.status, apiMessage };

  const candidate = raw.candidates?.[0];
  if (!candidate) {
    const blocked = raw.promptFeedback?.blockReason
      ? `Prompt blocked: ${raw.promptFeedback.blockReason}`
      : 'No response candidate from Gemini.';
    return { text: '', status: res.status, apiMessage: blocked };
  }

  const text = candidate.content?.parts?.[0]?.text;
  if (typeof text !== 'string' || !text.trim()) {
    return { text: '', status: res.status, apiMessage: 'Empty model output.' };
  }
  return { text: text.trim(), status: res.status, apiMessage: '' };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  try {
    const apiKey = (Deno.env.get('GEMINI_API_KEY') || '').trim();
    if (!apiKey) {
      return jsonResponse({ error: 'Server is missing GEMINI_API_KEY.' }, 503);
    }

    const body = (await req.json().catch(() => ({}))) as InvokeBody;
    const action = body.action;
    if (action !== 'generate_wbs' && action !== 'refine_outline') {
      return jsonResponse({ error: 'Unsupported action.' }, 400);
    }

    const userText = typeof body.userText === 'string' ? body.userText.trim() : '';
    const systemInstruction =
      typeof body.systemInstruction === 'string' ? body.systemInstruction.trim() : '';
    if (!userText) return jsonResponse({ error: 'userText is required.' }, 400);
    if (!systemInstruction) return jsonResponse({ error: 'systemInstruction is required.' }, 400);

    const override = typeof body.modelOverride === 'string' ? body.modelOverride.trim() : '';
    const modelSeedLength = userText.length + systemInstruction.length;
    const modelsToTry = override
      ? [override]
      : uniqueModels(buildModelOrder(modelSeedLength));

    let lastError = 'All Gemini model attempts failed.';
    for (const model of modelsToTry) {
      const { text, status, apiMessage } = await generateContentJsonText({
        model,
        userText,
        systemInstruction,
        apiKey,
      });
      if (!text) {
        lastError = apiMessage || `Gemini request failed (${model}).`;
        if (/prompt blocked|safety|blocked/i.test(lastError)) {
          return jsonResponse({ error: lastError }, 422);
        }
        const retryEmpty = /empty model output|no response candidate from gemini/i.test(lastError);
        if (modelsToTry.length > 1 && (shouldRetryWithNextModel(status, apiMessage) || retryEmpty)) {
          continue;
        }
        return jsonResponse({ error: lastError }, 502);
      }

      return jsonResponse({ text, modelUsed: model, action });
    }

    return jsonResponse({ error: lastError }, 502);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return jsonResponse({ error: msg }, 500);
  }
});
