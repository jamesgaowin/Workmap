import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MentionPicker } from '@/components/mind-map/TokenPickers';
import { findMentionAnchor, getCaretPortalStyle } from '@/lib/task-discussion-mentions';
import type { WorkspaceMemberMention } from '@/lib/workmap';

type Props = {
  value: string;
  onChange: (next: string) => void;
  members: WorkspaceMemberMention[];
  placeholder?: string;
  minRows?: number;
  className?: string;
  disabled?: boolean;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
};

export function TaskDiscussionComposer({
  value,
  onChange,
  members,
  placeholder = 'Type discussion… Use @ to mention someone.',
  minRows = 3,
  className,
  disabled = false,
  onKeyDown,
}: Props) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const mentionListRef = useRef<HTMLDivElement>(null);
  const blurTimer = useRef<number | null>(null);
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [mentionIdx, setMentionIdx] = useState(0);
  const [portalStyle, setPortalStyle] = useState<React.CSSProperties>({});

  const clearBlurTimer = () => {
    if (blurTimer.current != null) {
      window.clearTimeout(blurTimer.current);
      blurTimer.current = null;
    }
  };

  const updatePortalPos = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    setPortalStyle(getCaretPortalStyle(el));
  }, []);

  const insertMember = (m: WorkspaceMemberMention) => {
    if (!mention) return;
    clearBlurTimer();
    const name = m.name || m.email.split('@')[0];
    const rawBefore = value.slice(0, mention.start);
    const before = rawBefore && !/\s$/.test(rawBefore) ? `${rawBefore} ` : rawBefore;
    const after = value.slice(mention.start + 1 + mention.query.length);
    onChange(`${before}@${name} ${after}`);
    setMention(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    if (disabled) return;
    const val = e.target.value;
    const cursor = e.target.selectionStart ?? val.length;
    onChange(val);

    if ((e.nativeEvent as InputEvent).isComposing) return;
    const nativeEvt = e.nativeEvent as InputEvent;
    const inputChar = nativeEvt.data ?? '';
    const mentionTyped = nativeEvt.inputType === 'insertText' && (inputChar === '@' || inputChar === '＠');

    let ma = mention || mentionTyped ? findMentionAnchor(val, cursor) : null;
    if (ma && ma.query.trim() !== '') {
      const q = ma.query.toLowerCase();
      const hasMatch = members.some((m) => {
        const text = (m.name || m.email).toLowerCase();
        let qi = 0;
        for (let i = 0; i < text.length && qi < q.length; i++) {
          if (text[i] === q[qi]) qi++;
        }
        return qi === q.length;
      });
      if (!hasMatch) ma = null;
    }
    setMention(ma);
    if (ma) updatePortalPos();
  };

  useEffect(() => {
    setMentionIdx(0);
  }, [mention?.query]);

  useEffect(() => {
    const list = mentionListRef.current;
    if (!list) return;
    const active = list.querySelector<HTMLElement>('.mm-dropdown-item--active');
    active?.scrollIntoView({ block: 'nearest' });
  }, [mentionIdx]);

  const filteredMembers = useMemo(() => {
    if (!mention) return [];
    if (!mention.query.trim()) return members;
    const q = mention.query.toLowerCase();
    return members.filter((m) => {
      const text = (m.name || m.email).toLowerCase();
      let qi = 0;
      for (let i = 0; i < text.length && qi < q.length; i++) {
        if (text[i] === q[qi]) qi++;
      }
      return qi === q.length;
    });
  }, [mention, members]);

  useEffect(() => {
    setMentionIdx((idx) => {
      if (filteredMembers.length <= 0) return 0;
      return Math.min(Math.max(idx, 0), filteredMembers.length - 1);
    });
  }, [filteredMembers.length]);

  return (
    <div className={className ?? ''}>
      <textarea
        ref={inputRef}
        className="ant-input aimlink-task-drawer__discussion-textarea"
        value={value}
        rows={minRows}
        disabled={disabled}
        placeholder={placeholder}
        onChange={handleChange}
        onBlur={() => {
          blurTimer.current = window.setTimeout(() => {
            if (mention !== null) return;
            setMention(null);
          }, 180);
        }}
        onKeyDown={(e) => {
          if (mention !== null) {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setMentionIdx((i) => {
                if (filteredMembers.length <= 0) return 0;
                return (i + 1 + filteredMembers.length) % filteredMembers.length;
              });
              return;
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setMentionIdx((i) => {
                if (filteredMembers.length <= 0) return 0;
                return (i - 1 + filteredMembers.length) % filteredMembers.length;
              });
              return;
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              if (filteredMembers.length > 0) {
                insertMember(filteredMembers[Math.min(mentionIdx, filteredMembers.length - 1)]!);
              }
              return;
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              clearBlurTimer();
              setMention(null);
              return;
            }
          }
          onKeyDown?.(e);
        }}
      />
      {mention !== null &&
        createPortal(
          <MentionPicker
            members={filteredMembers}
            activeIndex={mentionIdx}
            style={portalStyle}
            listRef={mentionListRef}
            onHover={setMentionIdx}
            className="aimlink-task-drawer-mention-dropdown"
            headerTitle="Mention (ENTER to confirm)"
            onSelect={(m) => {
              clearBlurTimer();
              insertMember(m);
            }}
          />,
          document.body,
        )}
    </div>
  );
}
