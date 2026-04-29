import type { CSSProperties } from 'react';
import type { WorkspaceMemberMention } from '@/lib/workmap';

/** Same anchor rules as mind map node labels (`MindMapEditorPage`). */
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
    zIndex: 100020,
  };
}

function displayForMember(m: WorkspaceMemberMention): string {
  return (m.name?.trim() || m.email.split('@')[0] || '').trim();
}

/** Resolve @DisplayName segments in posted content to user ids (longest match first). */
export function parseMentionedUserIdsFromContent(content: string, members: WorkspaceMemberMention[]): string[] {
  const ids = new Set<string>();
  const sorted = [...members].sort((a, b) => displayForMember(b).length - displayForMember(a).length);
  let i = 0;
  while (i < content.length) {
    const at = content.indexOf('@', i);
    if (at < 0) break;
    const rest = content.slice(at + 1);
    let matched: WorkspaceMemberMention | null = null;
    for (const m of sorted) {
      const d = displayForMember(m);
      if (!d) continue;
      if (!rest.startsWith(d)) continue;
      const next = rest[d.length];
      if (next === undefined || /\s|[,.;:!?]/.test(next)) {
        matched = m;
        break;
      }
    }
    if (matched) {
      ids.add(matched.id);
      i = at + 1 + displayForMember(matched).length;
    } else {
      i = at + 1;
    }
  }
  return [...ids];
}
