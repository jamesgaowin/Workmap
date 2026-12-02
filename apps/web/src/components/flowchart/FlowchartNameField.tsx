import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { MentionPicker } from '@/components/mind-map/TokenPickers';
import { fullscreenSafePortalRoot } from '@/lib/fullscreen-portal';
import { isKeyboardEventFromImeComposition } from '@/lib/keyboard-ime';
import { findMentionAnchor, getCaretPortalStyle, memberLabel, memberMatchesQuery } from '@/lib/label-mentions';
import type { WorkspaceMemberMention } from '@/lib/workmap';

export function FlowchartNameField({
  value,
  members,
  onCommit,
  onCancel,
}: {
  value: string;
  members: WorkspaceMemberMention[];
  onCommit: (name: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(value);
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [mentionIdx, setMentionIdx] = useState(0);
  const [portalStyle, setPortalStyle] = useState<CSSProperties>({});
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, []);

  useEffect(() => {
    setMentionIdx(0);
  }, [mention?.query]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    list.querySelector<HTMLElement>('.mm-dropdown-item--active')?.scrollIntoView({ block: 'nearest' });
  }, [mentionIdx, mention]);

  const filtered = useMemo(() => {
    if (!mention) return [];
    return members.filter((member) => memberMatchesQuery(member, mention.query));
  }, [members, mention]);

  const clearBlur = () => {
    if (blurTimer.current) {
      clearTimeout(blurTimer.current);
      blurTimer.current = null;
    }
  };

  const commit = () => {
    clearBlur();
    setMention(null);
    onCommit(draft.replace(/\n+/g, ' ').trim());
  };

  const insertMember = (member: WorkspaceMemberMention) => {
    if (!mention) return;
    clearBlur();
    const name = memberLabel(member);
    const rawBefore = draft.slice(0, mention.start);
    const before = rawBefore && !/\s$/.test(rawBefore) ? `${rawBefore} ` : rawBefore;
    const after = draft.slice(mention.start + 1 + mention.query.length);
    const next = `${before}@${name} ${after}`;
    setDraft(next);
    setMention(null);
    const caret = (before + `@${name} `).length;
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(caret, caret);
    });
  };

  return (
    <div
      className="flowchart-name nodrag"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <textarea
        ref={inputRef}
        className="flowchart-name__input"
        rows={1}
        value={draft}
        placeholder="Task name, @ to assign"
        aria-label="Task name"
        onChange={(e) => {
          const val = e.target.value;
          const cursor = e.target.selectionStart ?? val.length;
          setDraft(val);
          if ((e.nativeEvent as InputEvent).isComposing) return;
          const nativeEvt = e.nativeEvent as InputEvent;
          const inputChar = nativeEvt.data ?? '';
          const mentionTyped = nativeEvt.inputType === 'insertText' && (inputChar === '@' || inputChar === '＠');
          let anchor = mention || mentionTyped ? findMentionAnchor(val, cursor) : null;
          if (anchor && anchor.query.trim() !== '') {
            const hasMatch = members.some((member) => memberMatchesQuery(member, anchor!.query));
            if (!hasMatch) anchor = null;
          }
          setMention(anchor);
          if (anchor && inputRef.current) setPortalStyle(getCaretPortalStyle(inputRef.current));
        }}
        onBlur={() => {
          blurTimer.current = setTimeout(() => {
            if (mention) return;
            commit();
          }, 180);
        }}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (composing.current || isKeyboardEventFromImeComposition(e)) return;
          if (mention) {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setMentionIdx((idx) => (filtered.length ? (idx + 1) % filtered.length : 0));
              return;
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setMentionIdx((idx) => (filtered.length ? (idx - 1 + filtered.length) % filtered.length : 0));
              return;
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              const pick = filtered[Math.min(mentionIdx, Math.max(filtered.length - 1, 0))];
              if (pick) insertMember(pick);
              return;
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              clearBlur();
              setMention(null);
              return;
            }
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            clearBlur();
            onCancel();
            return;
          }
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            commit();
          }
        }}
      />
      {mention
        ? createPortal(
            <MentionPicker
              members={filtered}
              activeIndex={mentionIdx}
              style={portalStyle}
              listRef={listRef}
              onHover={setMentionIdx}
              onSelect={(member) => {
                clearBlur();
                insertMember(member);
              }}
            />,
            fullscreenSafePortalRoot(),
          )
        : null}
    </div>
  );
}
