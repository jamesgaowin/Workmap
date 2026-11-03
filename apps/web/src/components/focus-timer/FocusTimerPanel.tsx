import { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Expand, PanelRight, Pause, PictureInPicture2, Play, RotateCcw, Shrink, X } from 'lucide-react';
import {
  FOCUS_FLOAT_FULL,
  FOCUS_FLOAT_MINI,
  focusAlarmsEnabled,
  formatClock,
  phaseElapsedMs,
  phaseTargetMs,
  sessionElapsedMs,
} from '@/lib/focus-timer-model';
import { useFocusTimer, type FocusHistoryItem, type FocusTodoOption } from '@/context/FocusTimerContext';
import { FocusDial } from '@/components/focus-timer/FocusDial';
import { FocusDurationSlider } from '@/components/focus-timer/FocusDurationSlider';

function postHint(): string {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  return /Mac|iPhone|iPad/i.test(ua) ? '(CMD+ENTER)' : '(CTRL+ENTER)';
}

function FocusCommentBox({
  id,
  draft,
  setDraft,
  canPost,
  compact,
  onPost,
}: {
  id: string;
  draft: string;
  setDraft: (value: string) => void;
  canPost: boolean;
  compact?: boolean;
  onPost: () => void;
}) {
  return (
    <form
      className={`aimlink-focus-comment${compact ? ' aimlink-focus-comment--mini' : ''}`}
      onSubmit={(e) => {
        e.preventDefault();
        onPost();
      }}
    >
      {compact ? null : <label htmlFor={id}>Comment</label>}
      <div className="aimlink-focus-comment__box">
        <textarea
          id={id}
          rows={compact ? 2 : 3}
          value={draft}
          placeholder="Note this moment"
          title={postHint()}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            if (!e.metaKey && !e.ctrlKey) return;
            e.preventDefault();
            onPost();
          }}
        />
        {draft ? null : <span className="aimlink-focus-comment__hint">{postHint()}</span>}
        <button type="submit" disabled={!canPost}>
          POST
        </button>
      </div>
    </form>
  );
}

export function FocusTimerPanel({
  variant,
  onMiniChange,
  pinnedMini = false,
}: {
  variant: 'dock' | 'float' | 'pip' | 'app';
  onMiniChange?: (mini: boolean) => void;
  /** Keep the dial mini on pages that do not host the full sidebar. */
  pinnedMini?: boolean;
}) {
  const timer = useFocusTimer();
  const { state, ownTodos, entries } = timer;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, []);
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [hintOpen, setHintOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [appMini, setAppMini] = useState(false);
  const mini = variant === 'app' ? appMini : pinnedMini || state.compact !== false;
  const [miniToolsOpen, setMiniToolsOpen] = useState(false);
  const [history, setHistory] = useState<FocusHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const hintAnchorRef = useRef<HTMLSpanElement>(null);
  const miniDialRef = useRef<HTMLDivElement>(null);
  const taskRef = useRef<HTMLDivElement>(null);
  const pickerQueryRef = useRef<HTMLInputElement>(null);
  const locked = state.status === 'running';
  const canPickTask = state.status !== 'running';
  const elapsed = sessionElapsedMs(state, now);
  const silent = !focusAlarmsEnabled(state);
  const remainMs = silent ? null : Math.max(0, phaseTargetMs(state) - phaseElapsedMs(state, now));
  const postComment = () => {
    if (!draft.trim() || state.status === 'idle') return;
    const text = draft;
    setDraft('');
    void timer.saveComment(text);
  };
  const detached = variant === 'float' || variant === 'pip';
  const phaseLabel = !silent && state.phase === 'rest' ? 'On Break' : 'FOCUSING';

  const enterMini = () => {
    setHistoryOpen(false);
    if (variant === 'app') {
      setAppMini(true);
      onMiniChange?.(true);
      return;
    }
    timer.setCompact(true);
  };

  const leaveMini = () => {
    if (variant === 'app') {
      setAppMini(false);
      onMiniChange?.(false);
      return;
    }
    timer.setCompact(false);
  };

  useEffect(() => {
    if (!detached) return;
    const size = mini ? FOCUS_FLOAT_MINI : FOCUS_FLOAT_FULL;
    timer.resizeDesktop(size.width, size.height);
  }, [detached, mini, timer.resizeDesktop, variant]);

  useEffect(() => {
    if (!miniToolsOpen) return;
    const close = (event: PointerEvent) => {
      const root = miniDialRef.current;
      if (root && event.target instanceof Node && root.contains(event.target)) return;
      setMiniToolsOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [miniToolsOpen]);

  useEffect(() => {
    if (!hintOpen) return;
    const close = (event: PointerEvent) => {
      const anchor = hintAnchorRef.current;
      if (anchor && event.target instanceof Node && anchor.contains(event.target)) return;
      setHintOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [hintOpen]);

  useEffect(() => {
    if (!pickerOpen) return;
    pickerQueryRef.current?.focus({ preventScroll: true });
    const close = (event: PointerEvent) => {
      const root = taskRef.current;
      if (root && event.target instanceof Node && root.contains(event.target)) return;
      setPickerOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPickerOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [pickerOpen]);

  useEffect(() => {
    if (!historyOpen) return;
    let cancelled = false;
    setHistoryLoading(true);
    void timer.loadHistory().then((rows) => {
      if (cancelled) return;
      setHistory(rows);
      setHistoryLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [historyOpen, timer.loadHistory]);

  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = ownTodos.filter((t) => !q || t.headline.toLowerCase().includes(q));
    if (state.taskId && !list.some((t) => t.id === state.taskId)) {
      return [{ id: state.taskId, headline: state.taskHeadline || 'Current task' }, ...list];
    }
    return list;
  }, [ownTodos, query, state.taskHeadline, state.taskId]);

  const choose = (task: FocusTodoOption | null) => {
    timer.setTask(task);
    setPickerOpen(false);
    setQuery('');
  };

  const canPost = Boolean(draft.trim()) && state.status !== 'idle';

  if (mini && (detached || variant === 'app' || variant === 'dock')) {
    return (
      <section className={`aimlink-focus-panel aimlink-focus-panel--${variant} aimlink-focus-panel--mini`} aria-label="Focus timer">
        {variant === 'dock' ? (
          <button
            type="button"
            className="aimlink-focus-icon-btn aimlink-focus-dock-close"
            aria-label="Close Focusing"
            title="Close Focusing"
            onClick={timer.closeUi}
          >
            <X size={14} strokeWidth={2} />
          </button>
        ) : null}
        <div className="aimlink-focus-mini">
          <div
            ref={miniDialRef}
            className={`aimlink-focus-mini__dial${miniToolsOpen ? ' is-open' : ''}`}
            data-tauri-drag-region="deep"
            onPointerDown={(event) => {
              if (event.target instanceof Element && event.target.closest('button')) return;
              setMiniToolsOpen(true);
            }}
          >
            <FocusDial state={state} now={now} />
            {variant === 'app' ? null : (
              <button
                type="button"
                className="aimlink-focus-icon-btn aimlink-focus-mini__corner aimlink-focus-mini__corner--start"
                aria-label="Full timer"
                onClick={leaveMini}
              >
                <Expand size={16} strokeWidth={1.75} />
              </button>
            )}
            {variant === 'dock' ? (
              <button
                type="button"
                className="aimlink-focus-icon-btn aimlink-focus-mini__corner aimlink-focus-mini__corner--end"
                aria-label="Pop out"
                onClick={() => void timer.popOut()}
              >
                <PictureInPicture2 size={16} strokeWidth={1.75} />
              </button>
            ) : null}
            {variant === 'float' || variant === 'pip' ? (
              <button
                type="button"
                className="aimlink-focus-icon-btn aimlink-focus-mini__corner aimlink-focus-mini__corner--end"
                aria-label="Dock"
                onClick={timer.dock}
              >
                <PanelRight size={16} strokeWidth={1.75} />
              </button>
            ) : null}
            <div className="aimlink-focus-mini__elapsed">
              <span>{phaseLabel}</span>
              <strong>{formatClock(elapsed)}</strong>
            </div>
            <div className="aimlink-focus-mini__tools">
              <button
                type="button"
                className="aimlink-focus-icon-btn"
                aria-label={state.status === 'running' ? 'Pause' : state.status === 'paused' ? 'Resume' : 'Start'}
                onClick={() => void (state.status === 'running' ? timer.pause() : timer.start())}
              >
                {state.status === 'running' ? <Pause size={16} strokeWidth={1.75} /> : <Play size={16} strokeWidth={1.75} />}
              </button>
              <button
                type="button"
                className="aimlink-focus-icon-btn"
                aria-label="Reset"
                disabled={state.status === 'idle'}
                onClick={() => void timer.reset()}
              >
                <RotateCcw size={16} strokeWidth={1.75} />
              </button>
              {variant === 'app' ? (
                <button type="button" className="aimlink-focus-icon-btn" aria-label="Full timer" onClick={leaveMini}>
                  <Expand size={16} strokeWidth={1.75} />
                </button>
              ) : null}
            </div>
          </div>
          <FocusCommentBox
            id={`focus-comment-${variant}-mini`}
            draft={draft}
            setDraft={setDraft}
            canPost={canPost}
            compact
            onPost={postComment}
          />
        </div>
      </section>
    );
  }

  return (
    <section className={`aimlink-focus-panel aimlink-focus-panel--${variant}`} aria-label="Focus timer">
      <header className="aimlink-focus-panel__bar">
        <div className="aimlink-focus-panel__title">
          <h2>Focusing</h2>
          <button
            type="button"
            className={`aimlink-focus-icon-btn${historyOpen ? ' is-on' : ''}`}
            aria-label="Focus history"
            aria-pressed={historyOpen}
            onClick={() => setHistoryOpen((open) => !open)}
          >
            <Clock size={16} strokeWidth={1.75} />
          </button>
        </div>
        <div className="aimlink-focus-panel__bar-actions">
          {variant === 'dock' ? (
            <>
              <button type="button" className="aimlink-focus-icon-btn" aria-label="Minimize" onClick={enterMini}>
                <Shrink size={16} strokeWidth={1.75} />
              </button>
              <button type="button" className="aimlink-focus-icon-btn" aria-label="Pop out" onClick={() => void timer.popOut()}>
                <PictureInPicture2 size={16} strokeWidth={1.75} />
              </button>
              <button type="button" className="aimlink-focus-icon-btn" aria-label="Close Focusing" title="Close Focusing" onClick={timer.closeUi}>
                <X size={16} strokeWidth={1.75} />
              </button>
            </>
          ) : variant === 'app' ? (
            <button type="button" className="aimlink-focus-icon-btn" aria-label="Mini" onClick={enterMini}>
              <Shrink size={16} strokeWidth={1.75} />
            </button>
          ) : (
            <>
              <button type="button" className="aimlink-focus-icon-btn" aria-label="Mini" onClick={enterMini}>
                <Shrink size={16} strokeWidth={1.75} />
              </button>
              <button type="button" className="aimlink-focus-icon-btn" aria-label="Dock" onClick={timer.dock}>
                <PanelRight size={16} strokeWidth={1.75} />
              </button>
            </>
          )}
        </div>
      </header>

      {historyOpen ? (
        <div className="aimlink-focus-history" aria-label="Focus history">
          {historyLoading ? <p className="aimlink-focus-history__empty">Loading…</p> : null}
          {!historyLoading && history.length === 0 ? (
            <p className="aimlink-focus-history__empty">No focus logs yet.</p>
          ) : null}
          <ol>
            {history.map((item) => (
              <li key={item.id}>
                <div className="aimlink-focus-history__meta">
                  <time>{new Date(item.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</time>
                  <span>{formatClock(item.elapsed_ms)}</span>
                </div>
                <p className="aimlink-focus-history__task" title={item.task_headline || 'No task'}>
                  {item.task_headline || 'No task'}
                </p>
                <p className="aimlink-focus-history__comment">{item.comment}</p>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      {historyOpen ? null : (
      <div className="aimlink-focus-body">
      <div className="aimlink-focus-stable">
      <div className="aimlink-focus-task" ref={taskRef}>
        <div className="aimlink-focus-task__head">
          <span
            ref={hintAnchorRef}
            className="aimlink-focus-task__label"
            onPointerEnter={(event) => {
              if (event.pointerType === 'mouse' && !canPickTask) setHintOpen(true);
            }}
            onPointerLeave={(event) => {
              if (event.pointerType === 'mouse') setHintOpen(false);
            }}
            onPointerUp={(event) => {
              if (event.pointerType !== 'touch' || canPickTask) return;
              setHintOpen((open) => !open);
            }}
          >
            Todo
            {hintOpen && !canPickTask ? (
              <span className="aimlink-focus-hint" role="tooltip">
                Pause to choose a different task.
              </span>
            ) : null}
          </span>
        </div>
        <button
          type="button"
          className="aimlink-focus-task__pick"
          disabled={!canPickTask}
          aria-expanded={pickerOpen}
          aria-haspopup="listbox"
          onClick={() => setPickerOpen((v) => !v)}
        >
          {state.taskHeadline?.trim() || 'No task'}
        </button>
        {pickerOpen && canPickTask ? (
          <div className="aimlink-focus-picker" role="listbox" aria-label="Your to-dos">
            <input
              ref={pickerQueryRef}
              value={query}
              placeholder="Search your to-dos"
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search your to-dos"
            />
            <button type="button" className="aimlink-focus-picker__none" onClick={() => choose(null)}>
              No task
            </button>
            <ul>
              {options.length === 0 ? <li className="aimlink-focus-picker__empty">No matching to-dos.</li> : null}
              {options.map((task) => (
                <li key={task.id}>
                  <button type="button" onClick={() => choose(task)}>
                    {task.headline}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <FocusDurationSlider
        work={state.workMinutes}
        preferredRest={state.restPreferredMinutes}
        disabled={locked}
        onChange={timer.setDurations}
      />
      <div className="aimlink-focus-stage">
        <FocusDial state={state} now={now} />
      </div>
      <div className="aimlink-focus-readouts">
        <div>
          <span>{!silent && state.phase === 'rest' ? 'On Break' : 'FOCUSING'}</span>
          <strong className="aimlink-focus-dial__remain">{formatClock(elapsed)}</strong>
        </div>
        <div>
          <span>Remaining</span>
          <strong className="aimlink-focus-dial__remain">{remainMs == null ? '—' : formatClock(remainMs)}</strong>
        </div>
      </div>

      <div className="aimlink-focus-controls">
        <button
          type="button"
          className="is-primary"
          onClick={() => void (state.status === 'running' ? timer.pause() : timer.start())}
        >
          {state.status === 'running' ? 'Pause' : state.status === 'paused' ? 'Resume' : 'Start'}
        </button>
        <button type="button" onClick={() => void timer.reset()} disabled={state.status === 'idle'}>
          Reset
        </button>
      </div>

      <FocusCommentBox
        id={`focus-comment-${variant}`}
        draft={draft}
        setDraft={setDraft}
        canPost={canPost}
        onPost={postComment}
      />

      </div>
      <ol className="aimlink-focus-log" aria-label="Session notes">
        {entries.map((entry) => (
          <li key={entry.id}>
            <time>{formatClock(entry.elapsed_ms)}</time>
            <p>{entry.comment}</p>
          </li>
        ))}
      </ol>
      </div>
      )}
    </section>
  );
}
