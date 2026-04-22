import type { CSSProperties } from 'react';
import { useState } from 'react';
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
      <div className="mm-dropdown-title">Assignee (ENTER to confirm)</div>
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
  const [dateOnlyFallback, setDateOnlyFallback] = useState<string>(() => defaultValue.slice(0, 10));

  return (
    <div
      className="mm-dropdown mm-date-wrap"
      style={style}
      tabIndex={-1}
      onMouseDown={(e) => e.preventDefault()}
    >
      <label className="mm-dropdown-title">Due time (ENTER to confirm)</label>
      <input
        ref={inputRef}
        type="datetime-local"
        className="mm-date-input"
        defaultValue={defaultValue}
        autoFocus={autoFocusInput}
        onFocus={() => onInputFocus?.()}
        onChange={(e) => {
          const val = e.currentTarget.value;
          const datePart = val.includes('T') ? val.split('T')[0] : val;
          if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
            setDateOnlyFallback(datePart);
          }
        }}
        onKeyDown={(e) => {
          const currentVal = inputRef?.current?.value ?? '';
          if (e.key === 'Backspace' || e.key === 'Delete') {
            if (currentVal.includes('T')) {
              const datePart = currentVal.split('T')[0] ?? '';
              if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
                setDateOnlyFallback(datePart);
                e.preventDefault();
                if (inputRef?.current) inputRef.current.value = '';
              }
            }
            return;
          }
          if (e.key === 'Enter') {
            e.preventDefault();
            const val = inputRef?.current?.value ?? '';
            if (val) onConfirm(val);
            else if (dateOnlyFallback) onConfirm(dateOnlyFallback);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
        }}
      />
    </div>
  );
}
