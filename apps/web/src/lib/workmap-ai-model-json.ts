/**
 * Client-side normalization for Work Map AI model JSON ({ mapName, outline }).
 * Mirrors `supabase/functions/workmap-ai/parse-model-json.ts`.
 */

export type WorkMapModelLink = {
  from: number;
  to: number;
  type: 'FS' | 'FF' | 'SS' | 'SF';
  lag: number;
};

export type WorkMapModelJson = {
  mapName: string;
  outline: string;
  links: WorkMapModelLink[];
};

const LINK_TYPES = new Set(['FS', 'FF', 'SS', 'SF']);

function asInt(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Math.trunc(Number(value));
  return fallback;
}

export function normalizeWorkMapLinks(value: unknown): WorkMapModelLink[] {
  if (!Array.isArray(value)) return [];
  const links: WorkMapModelLink[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const link = raw as Record<string, unknown>;
    const typeRaw = typeof link.type === 'string' ? link.type.trim().toUpperCase() : 'FS';
    const type = LINK_TYPES.has(typeRaw) ? (typeRaw as WorkMapModelLink['type']) : 'FS';
    links.push({
      from: asInt(link.from, -1),
      to: asInt(link.to, -1),
      type,
      lag: asInt(link.lag, 0),
    });
  }
  return links;
}

function stripMarkdownJsonFence(raw: string): string {
  let t = raw.trim();
  const fence = /^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```\s*$/i;
  const m = t.match(fence);
  if (m?.[1]) t = m[1].trim();
  return t;
}

function extractOutermostJsonObject(raw: string): string | null {
  const start = raw.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i]!;
    if (inString) {
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === '\\') {
        escape = true;
        continue;
      }
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return raw.slice(start, i + 1);
    }
  }
  return null;
}

function normalizeOutlineValue(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) {
    return value
      .map((line) => (typeof line === 'string' ? line : ''))
      .join('\n')
      .trim();
  }
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    for (const key of ['outline', 'lines', 'content', 'text']) {
      const nested = o[key];
      if (typeof nested === 'string' && nested.trim()) return nested.trim();
      if (Array.isArray(nested)) return normalizeOutlineValue(nested);
    }
  }
  return '';
}

export function parseWorkMapModelJson(rawText: string): WorkMapModelJson | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const candidates = [stripMarkdownJsonFence(trimmed)];
  const extracted = extractOutermostJsonObject(trimmed);
  if (extracted) candidates.push(extracted);

  for (const candidate of candidates) {
    if (!candidate) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(candidate);
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
    const o = parsed as Record<string, unknown>;
    const outline = normalizeOutlineValue(o.outline);
    if (!outline) continue;
    const mapNameRaw = typeof o.mapName === 'string' ? o.mapName.trim() : '';
    return { mapName: mapNameRaw, outline, links: normalizeWorkMapLinks(o.links) };
  }
  return null;
}

export function resolveWorkMapModelPayload(raw: {
  text?: unknown;
  mapName?: unknown;
  outline?: unknown;
  links?: unknown;
}): WorkMapModelJson | null {
  const outlineDirect = normalizeOutlineValue(raw.outline);
  if (outlineDirect) {
    const mapNameRaw = typeof raw.mapName === 'string' ? raw.mapName.trim() : '';
    return { mapName: mapNameRaw, outline: outlineDirect, links: normalizeWorkMapLinks(raw.links) };
  }
  if (typeof raw.text === 'string' && raw.text.trim()) {
    return parseWorkMapModelJson(raw.text);
  }
  return null;
}
