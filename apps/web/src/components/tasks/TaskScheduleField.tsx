import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Popover } from 'antd';
import { CalendarOutlined, SwapOutlined } from '@ant-design/icons';
import cn from 'classnames';
import {
  composeDbSchedule,
  formatTaskScheduleSummary,
  normalizeScheduleOrder,
  parseDbScheduleComponents,
} from '@/lib/task-schedule';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function ymdFromDate(dt: Date): string {
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

/** Lexicographic YYYY-MM-DD sort order equals chronological order for ISO dates. */
function orderedYmdPair(a: string, b: string): { lo: string; hi: string } {
  return a <= b ? { lo: a, hi: b } : { lo: b, hi: a };
}

/** Sunday at end of the week containing `d` (week aligned Monday–Sunday grid). */
function sundayEndOfWeekContaining(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = x.getDay();
  const daysUntilSunday = day === 0 ? 0 : 7 - day;
  x.setDate(x.getDate() + daysUntilSunday);
  return x;
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() + n);
  return x;
}

/** Upcoming Friday (today if already Friday). */
function upcomingFriday(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = x.getDay();
  const fri = 5;
  let add = (fri - day + 7) % 7;
  if (day === fri) add = 0;
  x.setDate(x.getDate() + add);
  return x;
}

function parseTimeInputValue(raw: string): { hh: number; mm: number } {
  const [h, m] = raw.split(':').map((x) => +x);
  return { hh: Number.isFinite(h) ? h : 0, mm: Number.isFinite(m) ? m : 0 };
}

type CalendarCell = { ymd: string; inMonth: boolean; label: number };

/** Fixed 6×7 grid for month view (leading/trailing muted cells). */
function buildCalendarCells(viewYear: number, viewMonth: number): CalendarCell[] {
  const first = new Date(viewYear, viewMonth, 1);
  const startWeekday = (first.getDay() + 6) % 7;
  const dim = new Date(viewYear, viewMonth + 1, 0).getDate();
  const prevDim = new Date(viewYear, viewMonth, 0).getDate();
  const cells: CalendarCell[] = [];
  for (let i = 0; i < startWeekday; i++) {
    const day = prevDim - startWeekday + i + 1;
    const dt = new Date(viewYear, viewMonth - 1, day);
    cells.push({ ymd: ymdFromDate(dt), inMonth: false, label: day });
  }
  for (let d = 1; d <= dim; d++) {
    const dt = new Date(viewYear, viewMonth, d);
    cells.push({ ymd: ymdFromDate(dt), inMonth: true, label: d });
  }
  let tail = 0;
  while (cells.length % 7 !== 0 || cells.length < 42) {
    tail++;
    const dt = new Date(viewYear, viewMonth + 1, tail);
    cells.push({ ymd: ymdFromDate(dt), inMonth: false, label: tail });
  }
  return cells.slice(0, 42);
}

/** Hover preview: ribbon contrast on in-range body cells (not anchor-only). */
const PREVIEW_RIBBON_KINDS = new Set([
  'range-start',
  'range-end',
  'range-anchor-preview-lo',
  'range-anchor-preview-hi',
  'range-between',
]);

type DayVisualKind =
  | 'deadline'
  | 'range-single'
  | 'range-anchor-pending'
  | 'range-anchor-preview-lo'
  | 'range-anchor-preview-hi'
  | 'range-start'
  | 'range-end'
  | 'range-between'
  | null;

type TaskScheduleFieldProps = {
  taskId: string;
  plannedStartOn: string | null;
  dueOn: string | null;
  onCommit: (patch: { planned_start_on: string | null; due_on: string | null }) => void | Promise<void>;
  getPopupContainer?: (node: HTMLElement) => HTMLElement;
};

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const;

export function TaskScheduleField({
  taskId,
  plannedStartOn,
  dueOn,
  onCommit,
  getPopupContainer,
}: TaskScheduleFieldProps) {
  const [visible, setVisible] = useState(false);
  const [rangeMode, setRangeMode] = useState(false);
  const [showTime, setShowTime] = useState(false);
  const [viewYear, setViewYear] = useState(() => new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => new Date().getMonth());
  const [draftStartYmd, setDraftStartYmd] = useState<string | null>(null);
  const [draftDueYmd, setDraftDueYmd] = useState<string | null>(null);
  const [timeStartHh, setTimeStartHh] = useState(9);
  const [timeStartMm, setTimeStartMm] = useState(0);
  const [timeDueHh, setTimeDueHh] = useState(18);
  const [timeDueMm, setTimeDueMm] = useState(0);
  /** While waiting for the second click, hover previews [anchor … hovered]. */
  const [rangeHoverYmd, setRangeHoverYmd] = useState<string | null>(null);
  const rangeHoverLeaveTimerRef = useRef<number | null>(null);
  const prevTaskIdForRangeUiRef = useRef(taskId);

  const clearRangeHover = useCallback(() => {
    if (rangeHoverLeaveTimerRef.current) {
      clearTimeout(rangeHoverLeaveTimerRef.current);
      rangeHoverLeaveTimerRef.current = null;
    }
    setRangeHoverYmd(null);
  }, []);

  const deferClearRangeHover = useCallback(() => {
    if (rangeHoverLeaveTimerRef.current) clearTimeout(rangeHoverLeaveTimerRef.current);
    rangeHoverLeaveTimerRef.current = window.setTimeout(() => {
      rangeHoverLeaveTimerRef.current = null;
      setRangeHoverYmd(null);
    }, 140);
  }, []);

  const updateRangeHoverFromPointer = useCallback((ymd: string) => {
    if (rangeHoverLeaveTimerRef.current) {
      clearTimeout(rangeHoverLeaveTimerRef.current);
      rangeHoverLeaveTimerRef.current = null;
    }
    setRangeHoverYmd(ymd);
  }, []);

  useEffect(() => () => {
    if (rangeHoverLeaveTimerRef.current) clearTimeout(rangeHoverLeaveTimerRef.current);
  }, []);

  const syncDraftFromProps = useCallback(() => {
    const p = plannedStartOn ? parseDbScheduleComponents(plannedStartOn) : null;
    const d = dueOn ? parseDbScheduleComponents(dueOn) : null;

    setShowTime(!!(p?.hasTime || d?.hasTime));
    setDraftStartYmd(p?.ymd ?? null);
    setDraftDueYmd(d?.ymd ?? null);
    setTimeStartHh(p?.hasTime ? p.hh : 9);
    setTimeStartMm(p?.hasTime ? p.mm : 0);
    setTimeDueHh(d?.hasTime ? d.hh : 18);
    setTimeDueMm(d?.hasTime ? d.mm : 0);
    clearRangeHover();

    const anchor = d ?? p;
    if (anchor) {
      setViewYear(anchor.y);
      setViewMonth(anchor.mo - 1);
    } else {
      const n = new Date();
      setViewYear(n.getFullYear());
      setViewMonth(n.getMonth());
    }
  }, [plannedStartOn, dueOn, clearRangeHover]);

  useEffect(() => {
    if (visible) syncDraftFromProps();
  }, [visible, syncDraftFromProps]);

  useEffect(() => {
    if (!visible) clearRangeHover();
  }, [visible, clearRangeHover]);

  /** Range vs deadline UI from DB — except both empty on same task (Clear): keep toggled mode */
  useEffect(() => {
    const p = plannedStartOn ? parseDbScheduleComponents(plannedStartOn) : null;
    const d = dueOn ? parseDbScheduleComponents(dueOn) : null;
    const taskSwitched = taskId !== prevTaskIdForRangeUiRef.current;
    prevTaskIdForRangeUiRef.current = taskId;

    if (p && d) setRangeMode(true);
    else if (p && !d) setRangeMode(true);
    else if (!p && d) setRangeMode(false);
    else if (!p && !d && taskSwitched) setRangeMode(false);
  }, [taskId, plannedStartOn, dueOn]);

  const summary = useMemo(
    () => formatTaskScheduleSummary(plannedStartOn, dueOn),
    [plannedStartOn, dueOn],
  );

  /** Interval mode: first endpoint chosen, second click still pending. */
  const awaitingRangeEnd = useMemo(
    () => !!(rangeMode && draftStartYmd && !draftDueYmd),
    [rangeMode, draftStartYmd, draftDueYmd],
  );

  const commitDraft = useCallback(() => {
    if (!rangeMode) {
      const du = draftDueYmd
        ? composeDbSchedule(draftDueYmd, showTime, timeDueHh, timeDueMm)
        : null;
      void onCommit({ planned_start_on: null, due_on: du });
      return;
    }
    const pl = draftStartYmd
      ? composeDbSchedule(draftStartYmd, showTime, timeStartHh, timeStartMm)
      : null;
    const du = draftDueYmd
      ? composeDbSchedule(draftDueYmd, showTime, timeDueHh, timeDueMm)
      : null;
    const ord = normalizeScheduleOrder(pl, du);
    void onCommit({ planned_start_on: ord.plannedStartOn, due_on: ord.dueOn });
  }, [
    rangeMode,
    draftStartYmd,
    draftDueYmd,
    showTime,
    timeStartHh,
    timeStartMm,
    timeDueHh,
    timeDueMm,
    onCommit,
  ]);

  const calendarCells = useMemo(
    () => buildCalendarCells(viewYear, viewMonth),
    [viewYear, viewMonth],
  );

  const getDayVisualKind = useCallback(
    (ymd: string): DayVisualKind => {
      if (!rangeMode) {
        return draftDueYmd === ymd ? 'deadline' : null;
      }
      if (draftStartYmd && !draftDueYmd && rangeHoverYmd) {
        const { lo, hi } = orderedYmdPair(draftStartYmd, rangeHoverYmd);
        if (ymd < lo || ymd > hi) return null;
        if (ymd === draftStartYmd) {
          if (lo === hi) return 'range-anchor-pending';
          return draftStartYmd <= rangeHoverYmd ? 'range-anchor-preview-lo' : 'range-anchor-preview-hi';
        }
        if (ymd === lo) return 'range-start';
        if (ymd === hi) return 'range-end';
        return 'range-between';
      }
      if (draftStartYmd === ymd && !draftDueYmd && !rangeHoverYmd) return 'range-anchor-pending';
      if (!draftStartYmd || !draftDueYmd) return null;
      const { lo, hi } = orderedYmdPair(draftStartYmd, draftDueYmd);
      if (ymd < lo || ymd > hi) return null;
      if (lo === hi) return 'range-single';
      if (ymd === lo) return 'range-start';
      if (ymd === hi) return 'range-end';
      return 'range-between';
    },
    [rangeMode, draftStartYmd, draftDueYmd, rangeHoverYmd],
  );

  const onDayClick = useCallback(
    (ymd: string) => {
      if (!rangeMode) {
        setDraftDueYmd(ymd);
        void onCommit({
          planned_start_on: null,
          due_on: composeDbSchedule(ymd, showTime, timeDueHh, timeDueMm),
        });
        return;
      }
      if (!awaitingRangeEnd) {
        setDraftStartYmd(ymd);
        setDraftDueYmd(null);
        clearRangeHover();
        return;
      }
      clearRangeHover();
      const anchor = draftStartYmd!;
      const { lo, hi } = orderedYmdPair(anchor, ymd);
      setDraftStartYmd(lo);
      setDraftDueYmd(hi);
      const pl = composeDbSchedule(lo, showTime, timeStartHh, timeStartMm);
      const du = composeDbSchedule(hi, showTime, timeDueHh, timeDueMm);
      const ord = normalizeScheduleOrder(pl, du);
      void onCommit({ planned_start_on: ord.plannedStartOn, due_on: ord.dueOn });
    },
    [
      rangeMode,
      awaitingRangeEnd,
      draftStartYmd,
      showTime,
      timeDueHh,
      timeDueMm,
      timeStartHh,
      timeStartMm,
      onCommit,
      clearRangeHover,
    ],
  );

  const applyShortcutDue = useCallback(
    (dt: Date) => {
      clearRangeHover();
      const ymd = ymdFromDate(dt);
      if (!rangeMode) {
        setDraftDueYmd(ymd);
        void onCommit({
          planned_start_on: null,
          due_on: composeDbSchedule(ymd, showTime, timeDueHh, timeDueMm),
        });
        return;
      }
      /**
       * Range mode with no start date yet: committing only `due_on` matches deadline-only in DB and
       * the props-driven effect forces `rangeMode` off. Use a same-day interval so both columns stay set.
       */
      if (!draftStartYmd) {
        const pl = composeDbSchedule(ymd, showTime, timeStartHh, timeStartMm);
        const du = composeDbSchedule(ymd, showTime, timeDueHh, timeDueMm);
        const ord = normalizeScheduleOrder(pl, du);
        void onCommit({ planned_start_on: ord.plannedStartOn, due_on: ord.dueOn });
        setDraftStartYmd(ymd);
        setDraftDueYmd(ymd);
        return;
      }
      setDraftDueYmd(ymd);
      const pl = composeDbSchedule(draftStartYmd, showTime, timeStartHh, timeStartMm);
      const du = composeDbSchedule(ymd, showTime, timeDueHh, timeDueMm);
      const ord = normalizeScheduleOrder(pl, du);
      void onCommit({ planned_start_on: ord.plannedStartOn, due_on: ord.dueOn });
    },
    [
      clearRangeHover,
      rangeMode,
      draftStartYmd,
      showTime,
      timeDueHh,
      timeDueMm,
      timeStartHh,
      timeStartMm,
      onCommit,
    ],
  );

  const now = new Date();

  const shortcuts = (
    <div className="aimlink-task-schedule-popover__shortcuts">
      <button type="button" className="aimlink-task-schedule-popover__shortcut" onClick={() => applyShortcutDue(now)}>
        Today
      </button>
      <button
        type="button"
        className="aimlink-task-schedule-popover__shortcut"
        onClick={() => applyShortcutDue(addDays(now, 1))}
      >
        Tomorrow
      </button>
      <button
        type="button"
        className="aimlink-task-schedule-popover__shortcut"
        onClick={() => applyShortcutDue(upcomingFriday(now))}
      >
        Friday
      </button>
      <button
        type="button"
        className="aimlink-task-schedule-popover__shortcut"
        onClick={() => applyShortcutDue(addDays(sundayEndOfWeekContaining(now), 7))}
      >
        Next week
      </button>
    </div>
  );

  const activateTimeInput = useCallback((e: React.MouseEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    el.focus();
    try {
      const withPicker = el as HTMLInputElement & { showPicker?: () => void };
      if (typeof withPicker.showPicker === 'function') withPicker.showPicker();
    } catch {
      /* secure context / unsupported */
    }
  }, []);

  const content = (
    <div
      className="aimlink-task-schedule-popover__inner"
      onMouseDown={(e) => {
        const t = e.target as HTMLElement;
        if (t.closest('input, textarea, select, [contenteditable="true"]')) return;
        e.preventDefault();
      }}
    >
      <div className="aimlink-task-schedule-popover__header">
        <div className="aimlink-task-schedule-popover__header-start">
          <CalendarOutlined className="aimlink-task-schedule-popover__header-icon" aria-hidden />
          <span>Schedule</span>
        </div>
        <button
          type="button"
          className="aimlink-task-schedule-popover__header-mode"
          aria-label={
            rangeMode
              ? 'Switch to deadline-only mode (single due date)'
              : 'Switch to start–due range mode'
          }
          onClick={() => {
            if (!rangeMode) {
              setRangeMode(true);
              clearRangeHover();
              return;
            }
            setRangeMode(false);
            clearRangeHover();
            const ymdFromDue = dueOn ? parseDbScheduleComponents(dueOn)?.ymd : null;
            const ymd = draftDueYmd ?? ymdFromDue ?? null;
            const du = ymd ? composeDbSchedule(ymd, showTime, timeDueHh, timeDueMm) : null;
            void onCommit({ planned_start_on: null, due_on: du });
          }}
        >
          <SwapOutlined className="aimlink-task-schedule-popover__header-mode-icon" aria-hidden />
          <span>{rangeMode ? 'Start-Due mode' : 'Deadline mode'}</span>
        </button>
      </div>
      <div className="aimlink-task-schedule-popover__month-nav">
        <button
          type="button"
          className="aimlink-task-schedule-popover__nav-btn"
          aria-label="Previous month"
          onClick={() => {
            clearRangeHover();
            if (viewMonth === 0) {
              setViewYear((y) => y - 1);
              setViewMonth(11);
            } else setViewMonth((m) => m - 1);
          }}
        >
          ‹
        </button>
        <span className="aimlink-task-schedule-popover__month-label">
          {new Date(viewYear, viewMonth).toLocaleString(undefined, { month: 'long', year: 'numeric' })}
        </span>
        <button
          type="button"
          className="aimlink-task-schedule-popover__nav-btn"
          aria-label="Next month"
          onClick={() => {
            clearRangeHover();
            if (viewMonth === 11) {
              setViewYear((y) => y + 1);
              setViewMonth(0);
            } else setViewMonth((m) => m + 1);
          }}
        >
          ›
        </button>
      </div>
      <div className="aimlink-task-schedule-popover__weekdays">
        {WEEKDAYS.map((w) => (
          <span key={w} className="aimlink-task-schedule-popover__weekday">
            {w}
          </span>
        ))}
      </div>
      <div
        className={cn(
          'aimlink-task-schedule-popover__grid',
          awaitingRangeEnd && 'aimlink-task-schedule-popover__grid--awaiting-range-end',
        )}
        onPointerLeave={deferClearRangeHover}
      >
        {calendarCells.map((c, idx) => {
          const kind = getDayVisualKind(c.ymd);
          const previewRibbon =
            !!rangeHoverYmd &&
            awaitingRangeEnd &&
            kind != null &&
            PREVIEW_RIBBON_KINDS.has(kind);
          return (
            <button
              key={`${c.ymd}-${idx}`}
              type="button"
              className={cn(
                'aimlink-task-schedule-popover__day',
                !c.inMonth && 'aimlink-task-schedule-popover__day--muted',
                kind === 'deadline' && 'aimlink-task-schedule-popover__day--deadline',
                kind === 'range-single' && 'aimlink-task-schedule-popover__day--range-single',
                kind === 'range-anchor-pending' && 'aimlink-task-schedule-popover__day--range-anchor-pending',
                kind === 'range-anchor-preview-lo' &&
                  'aimlink-task-schedule-popover__day--range-anchor-preview-lo',
                kind === 'range-anchor-preview-hi' &&
                  'aimlink-task-schedule-popover__day--range-anchor-preview-hi',
                kind === 'range-start' && 'aimlink-task-schedule-popover__day--range-start',
                kind === 'range-end' && 'aimlink-task-schedule-popover__day--range-end',
                kind === 'range-between' && 'aimlink-task-schedule-popover__day--range-between',
                previewRibbon && 'aimlink-task-schedule-popover__day--range-preview',
              )}
              onPointerEnter={() => {
                if (awaitingRangeEnd) updateRangeHoverFromPointer(c.ymd);
              }}
              onClick={() => onDayClick(c.ymd)}
            >
              <span className="aimlink-task-schedule-popover__day-num">{c.label}</span>
            </button>
          );
        })}
      </div>
      <div className="aimlink-task-schedule-popover__links">
        <div className="aimlink-task-schedule-popover__links-col">
          <button type="button" className="aimlink-task-schedule-popover__link" onClick={() => setShowTime((t) => !t)}>
            {showTime ? 'Hide time' : 'Specific time'}
          </button>
        </div>
        <div className="aimlink-task-schedule-popover__links-col">
          <button
            type="button"
            className="aimlink-task-schedule-popover__link aimlink-task-schedule-popover__link--clear"
            onClick={() => {
              clearRangeHover();
              void onCommit({ planned_start_on: null, due_on: null });
            }}
          >
            Clear
          </button>
        </div>
      </div>
      {showTime ? (
        <div
          className={cn(
            'aimlink-task-schedule-popover__times',
            rangeMode && 'aimlink-task-schedule-popover__times--range-inline',
          )}
        >
          {rangeMode ? (
            <>
              <label className="aimlink-task-schedule-popover__time-row">
                <span className="aimlink-task-schedule-popover__time-label">Start</span>
                <input
                  type="time"
                  className="aimlink-task-schedule-popover__time-input"
                  value={`${pad2(timeStartHh)}:${pad2(timeStartMm)}`}
                  onClick={activateTimeInput}
                  onChange={(e) => {
                    const { hh, mm } = parseTimeInputValue(e.target.value);
                    setTimeStartHh(hh);
                    setTimeStartMm(mm);
                  }}
                  onBlur={() => commitDraft()}
                />
              </label>
              <label className="aimlink-task-schedule-popover__time-row">
                <span className="aimlink-task-schedule-popover__time-label">Due</span>
                <input
                  type="time"
                  className="aimlink-task-schedule-popover__time-input"
                  value={`${pad2(timeDueHh)}:${pad2(timeDueMm)}`}
                  onClick={activateTimeInput}
                  onChange={(e) => {
                    const { hh, mm } = parseTimeInputValue(e.target.value);
                    setTimeDueHh(hh);
                    setTimeDueMm(mm);
                  }}
                  onBlur={() => commitDraft()}
                />
              </label>
            </>
          ) : (
            <label className="aimlink-task-schedule-popover__time-row">
              <span className="aimlink-task-schedule-popover__time-label">Due time</span>
              <input
                type="time"
                className="aimlink-task-schedule-popover__time-input"
                value={`${pad2(timeDueHh)}:${pad2(timeDueMm)}`}
                onClick={activateTimeInput}
                onChange={(e) => {
                  const { hh, mm } = parseTimeInputValue(e.target.value);
                  setTimeDueHh(hh);
                  setTimeDueMm(mm);
                }}
                onBlur={() => commitDraft()}
              />
            </label>
          )}
        </div>
      ) : null}
      {shortcuts}
    </div>
  );

  return (
    <div className="aimlink-task-schedule-field">
      <div className="aimlink-task-drawer__meta-label">Schedule</div>
      <Popover
        trigger="click"
        placement="bottomLeft"
        visible={visible}
        onVisibleChange={setVisible}
        overlayClassName="aimlink-task-schedule-popover"
        getPopupContainer={getPopupContainer}
        content={content}
      >
        <Button
          key={`${taskId}-${plannedStartOn ?? ''}-${dueOn ?? ''}`}
          className="aimlink-task-schedule-field__trigger"
          type="default"
          block
        >
          {summary || 'Set schedule'}
        </Button>
      </Popover>
    </div>
  );
}
