import type { CSSProperties } from 'react';
import type { WorkspaceMemberMention } from '@/lib/workmap';

export function memberLabel(member: WorkspaceMemberMention): string {
  return (member.name?.trim() || member.email.split('@')[0] || '').trim();
}

/** Fuzzy: every character of `query` appears in the member name or email, in order. */
export function memberMatchesQuery(member: WorkspaceMemberMention, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const text = (member.name || member.email).toLowerCase();
  let qi = 0;
  for (let i = 0; i < text.length && qi < q.length; i++) {
    if (text[i] === q[qi]) qi++;
  }
  return qi === q.length;
}

export function findMentionAnchor(text: string, cursor: number): { start: number; query: string } | null {
  for (let i = cursor - 1; i >= 0; i--) {
    if (/\s/.test(text[i] ?? '')) return null;
    if (text[i] === '@' || text[i] === '＠') {
      return { start: i, query: text.slice(i + 1, cursor) };
    }
    if (text[i] === '#' || text[i] === '＃') return null;
  }
  return null;
}

export function findDateAnchor(text: string, cursor: number): { start: number } | null {
  for (let i = cursor - 1; i >= 0; i--) {
    if (/\s/.test(text[i] ?? '')) return null;
    if (text[i] === '#' || text[i] === '＃') {
      return { start: i };
    }
    if (text[i] === '@' || text[i] === '＠') return null;
  }
  return null;
}

export function defaultDatetime(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T18:00`;
}

export function formatDatetimeForToken(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-');
    return `${y}/${m}/${d}`;
  }
  const dt = new Date(value);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}/${pad(dt.getMonth() + 1)}/${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export function withLeadingSpaceForTokenPrefix(before: string): string {
  if (!before) return before;
  return /\s$/.test(before) ? before : `${before} `;
}

export function getCaretPortalStyle(el: HTMLTextAreaElement): CSSProperties {
  const rect = el.getBoundingClientRect();
  const cs = window.getComputedStyle(el);
  const mirror = document.createElement('div');
  mirror.style.position = 'fixed';
  mirror.style.left = `${rect.left}px`;
  mirror.style.top = `${rect.top}px`;
  mirror.style.width = `${rect.width}px`;
  mirror.style.height = `${rect.height}px`;
  mirror.style.visibility = 'hidden';
  mirror.style.whiteSpace = 'pre-wrap';
  mirror.style.wordWrap = 'break-word';
  mirror.style.overflow = 'hidden';
  mirror.style.font = cs.font;
  mirror.style.lineHeight = cs.lineHeight;
  mirror.style.letterSpacing = cs.letterSpacing;
  mirror.style.padding = cs.padding;
  mirror.style.border = cs.border;
  mirror.style.boxSizing = cs.boxSizing;
  mirror.style.tabSize = cs.tabSize;
  const idx = el.selectionStart ?? 0;
  mirror.textContent = el.value.slice(0, idx);
  const caret = document.createElement('span');
  caret.textContent = '\u200b';
  mirror.appendChild(caret);
  document.body.appendChild(mirror);
  const caretRect = caret.getBoundingClientRect();
  document.body.removeChild(mirror);
  return {
    position: 'fixed',
    top: caretRect.bottom + 6,
    left: Math.min(caretRect.left, window.innerWidth - 280),
    zIndex: 99999,
  };
}

export type MentionDisplayPart = { type: 'plain' | 'mention'; text: string };

/** Highlight `@Name` tokens that match a workspace member. Longer names win. */
export function highlightMentions(text: string, members: WorkspaceMemberMention[]): MentionDisplayPart[] {
  const names = [...new Set(members.map(memberLabel).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!names.length || (!text.includes('@') && !text.includes('＠'))) {
    return [{ type: 'plain', text }];
  }
  const out: MentionDisplayPart[] = [];
  let i = 0;
  let plain = '';
  const flush = () => {
    if (!plain) return;
    out.push({ type: 'plain', text: plain });
    plain = '';
  };
  while (i < text.length) {
    const ch = text[i] ?? '';
    if (ch === '@' || ch === '＠') {
      const rest = text.slice(i + 1);
      const hit = names.find((name) => {
        if (!rest.startsWith(name)) return false;
        const boundary = rest[name.length];
        return boundary == null || /[\s@#＠＃]/.test(boundary);
      });
      if (hit) {
        flush();
        out.push({ type: 'mention', text: `@${hit}` });
        i += 1 + hit.length;
        continue;
      }
    }
    plain += ch;
    i += 1;
  }
  flush();
  return out.length ? out : [{ type: 'plain', text }];
}
