import type { CSSProperties } from 'react';
import type { WorkspaceMemberMention } from '@/lib/workmap';

interface MentionPickerProps {
  members: WorkspaceMemberMention[];
  activeIndex: number;
  style: CSSProperties;
  listRef?: { current: HTMLDivElement | null };
  onHover: (idx: number) => void;
  onSelect: (member: WorkspaceMemberMention) => void;
}

interface DatePickerProps {
  style: CSSProperties;
  inputRef?: { current: HTMLInputElement | null };
  defaultValue: string;
  onConfirm: (value: string) => void;
  onCancel: () => void;
  onInputFocus?: () => void;
  autoFocusInput?: boolean;
}

export function MentionPicker({
  members,
  activeIndex,
  style,
  listRef,
  onHover,
  onSelect,
}: MentionPickerProps) {
  return (
    <div ref={listRef} className="mm-dropdown mm-mention-list" style={style} tabIndex={-1}>
      {members.length === 0 ? (
        <div className="mm-dropdown-empty">No matching members</div>
      ) : (
        members.map((m, i) => (
          <button
            key={m.id}
            className={`mm-dropdown-item${i === activeIndex ? ' mm-dropdown-item--active' : ''}`}
            onMouseEnter={() => onHover(i)}
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect(m);
            }}
          >
            <span className="mm-avatar">{(m.name || m.email)[0].toUpperCase()}</span>
            <span>{m.name || m.email}</span>
          </button>
        ))
      )}
    </div>
  );
}

export function DatePicker({
  style,
  inputRef,
  defaultValue,
  onConfirm,
  onCancel,
  onInputFocus,
  autoFocusInput = true,
}: DatePickerProps) {
  return (
    <div
      className="mm-dropdown mm-date-wrap"
      style={style}
      tabIndex={-1}
      onMouseDown={(e) => e.preventDefault()}
    >
      <label className="mm-date-label">Due date (Enter to confirm)</label>
      <input
        ref={inputRef}
        type="datetime-local"
        className="mm-date-input"
        defaultValue={defaultValue}
        autoFocus={autoFocusInput}
        onFocus={() => onInputFocus?.()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            const val = inputRef?.current?.value ?? '';
            if (val) onConfirm(val);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
        }}
        onBlur={() => {
          const val = inputRef?.current?.value ?? '';
          if (val) onConfirm(val);
          else onCancel();
        }}
      />
    </div>
  );
}
