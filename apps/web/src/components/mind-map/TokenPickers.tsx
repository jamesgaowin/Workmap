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
  /** Override dropdown header (default: assignee-oriented copy for mind map nodes). */
  headerTitle?: string;
  /** Extra class on the root dropdown (e.g. task drawer–scoped skin). */
  className?: string;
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
  headerTitle = 'Assignee (ENTER to confirm)',
  className,
}: MentionPickerProps) {
  const safeActiveIndex =
    members.length === 0 ? -1 : Math.min(Math.max(activeIndex, 0), members.length - 1);

  return (
    <div
      ref={listRef}
      className={['mm-dropdown', 'mm-mention-list', className].filter(Boolean).join(' ')}
      style={style}
      tabIndex={-1}
      role="listbox"
      aria-label="Assignee options"
    >
      <div className="mm-dropdown-title">{headerTitle}</div>
      {members.length === 0 ? (
        <div className="mm-dropdown-empty">No matching members</div>
      ) : (
        members.map((m, i) => (
          <button
            key={m.id}
            className={`mm-dropdown-item${i === safeActiveIndex ? ' mm-dropdown-item--active' : ''}`}
            aria-selected={i === safeActiveIndex}
            role="option"
            data-active={i === safeActiveIndex ? 'true' : 'false'}
            onMouseEnter={() => onHover(i)}
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect(m);
            }}
          >
            <span className="mm-mention-item-main">{m.name?.trim() || m.email || 'Unknown member'}</span>
            {m.email?.trim() ? <span className="mm-mention-item-sub">{m.email.trim()}</span> : null}
            <span className="mm-mention-item-indicator" aria-hidden="true">
              {i === safeActiveIndex ? '✓' : ''}
            </span>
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
  const normalized = defaultValue.includes('T') ? defaultValue.slice(0, 16) : '';
  const initialDate = defaultValue.slice(0, 10);
  const [value, setValue] = useState<string>(normalized);
  const [dateOnlyFallback, setDateOnlyFallback] = useState<string>(initialDate);
  const [dateOnlyMode, setDateOnlyMode] = useState<boolean>(!defaultValue.includes('T'));

  const commit = () => {
    const datePart = dateOnlyFallback || value.slice(0, 10);
    if (!datePart) return;
    onConfirm(dateOnlyMode ? datePart : value);
  };

  return (
    <div
      className="mm-dropdown mm-date-wrap"
      style={style}
      tabIndex={-1}
      onMouseDown={(e) => e.preventDefault()}
    >
      <label className="mm-dropdown-title">Due time (ENTER to confirm)</label>
      <div className="mm-date-row">
        <div className={`mm-date-input-wrap${dateOnlyMode ? ' mm-date-input-wrap--date-only' : ''}`}>
          <input
            ref={inputRef}
            type="datetime-local"
            lang="en-GB"
            className={`mm-date-input${dateOnlyMode ? ' mm-date-input--date-only' : ''}`}
            value={value}
            autoFocus={autoFocusInput}
            onFocus={() => {
              onInputFocus?.();
            }}
            onChange={(e) => {
              const next = e.currentTarget.value;
              setValue(next);
              if (next) {
                setDateOnlyFallback(next.slice(0, 10));
                setDateOnlyMode(false);
              }
            }}
            onKeyDown={(e) => {
              if ((e.key === 'Backspace' || e.key === 'Delete') && value) {
                const pos = e.currentTarget.selectionStart;
                const inTimeRange = typeof pos === 'number' ? pos >= 11 : true;
                if (inTimeRange) {
                  e.preventDefault();
                  const datePart = value.slice(0, 10) || dateOnlyFallback;
                  if (!datePart) return;
                  setDateOnlyFallback(datePart);
                  setDateOnlyMode(true);
                  setValue(`${datePart}T00:00`);
                  requestAnimationFrame(() => {
                    try {
                      inputRef?.current?.setSelectionRange(11, 16);
                    } catch {
                      // ignore unsupported setSelectionRange on some browsers
                    }
                  });
                  return;
                }
              }
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onCancel();
              }
            }}
          />
        </div>
      </div>
    </div>
  );
}
