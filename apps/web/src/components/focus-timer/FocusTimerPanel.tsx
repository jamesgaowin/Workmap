import { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Minus, PanelRight, PictureInPicture2 } from 'lucide-react';
import { focusAlarmsEnabled, formatClock, phaseElapsedMs, phaseTargetMs, sessionElapsedMs } from '@/lib/focus-timer-model';
import { useFocusTimer, type FocusHistoryItem, type FocusTodoOption } from '@/context/FocusTimerContext';
import { FocusDial } from '@/components/focus-timer/FocusDial';
import { FocusDurationSlider } from '@/components/focus-timer/FocusDurationSlider';

export function FocusTimerPanel({ variant }: { variant: 'dock' | 'float' | 'pip' }) {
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
  const [history, setHistory] = useState<FocusHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const hintAnchorRef = useRef<HTMLSpanElement>(null);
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

  return (
    <section className={`aimlink-focus-panel aimlink-focus-panel--${variant}`} aria-label="Focus timer">
      <header className="aimlink-focus-panel__bar">
        <div className="aimlink-focus-panel__title">
          <h2>Focus on</h2>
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
              <button type="button" className="aimlink-focus-icon-btn" aria-label="Pop out" onClick={() => void timer.popOut()}>
                <PictureInPicture2 size={16} strokeWidth={1.75} />
              </button>
              <button type="button" className="aimlink-focus-icon-btn" aria-label="Minimize" onClick={timer.collapse}>
                <Minus size={16} strokeWidth={1.75} />
              </button>
            </>
          ) : (
            <button type="button" className="aimlink-focus-icon-btn" aria-label="Dock" onClick={timer.dock}>
              <PanelRight size={16} strokeWidth={1.75} />
            </button>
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
      <div className="aimlink-focus-task">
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
            current work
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
          title={state.taskHeadline?.trim() || 'No task'}
          onClick={() => setPickerOpen((v) => !v)}
        >
          {state.taskHeadline?.trim() || 'No task'}
        </button>
        {pickerOpen && canPickTask ? (
          <div className="aimlink-focus-picker">
            <input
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
                  <button type="button" title={task.headline} onClick={() => choose(task)}>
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
          <span>{!silent && state.phase === 'rest' ? 'On Break' : 'Focused'}</span>
          <strong className="aimlink-focus-dial__remain">{formatClock(elapsed)}</strong>
        </div>
        <div>
          <span>Remaining</span>
          <strong className="aimlink-focus-dial__remain">{remainMs == null ? '—' : formatClock(remainMs)}</strong>
        </div>
      </div>

      <div className="aimlink-focus-controls">
        {state.status === 'running' ? (
          <button type="button" className="is-primary" onClick={() => void timer.pause()}>
            Pause
          </button>
        ) : (
          <button type="button" className="is-primary" onClick={() => void timer.start()}>
            {state.status === 'paused' ? 'Resume' : 'Start'}
          </button>
        )}
        <button type="button" onClick={() => void timer.reset()} disabled={state.status === 'idle'}>
          Reset
        </button>
      </div>

      <form
        className="aimlink-focus-comment"
        onSubmit={(e) => {
          e.preventDefault();
          postComment();
        }}
      >
        <label htmlFor={`focus-comment-${variant}`}>Comment</label>
        <div className="aimlink-focus-comment__box">
          <textarea
            id={`focus-comment-${variant}`}
            rows={3}
            value={draft}
            placeholder="Note this moment"
            title="Ctrl+Enter or ⌘+Enter to post"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              if (!e.metaKey && !e.ctrlKey) return;
              e.preventDefault();
              postComment();
            }}
          />
          <button type="submit" disabled={!draft.trim() || state.status === 'idle'}>
            POST
          </button>
        </div>
      </form>

      {entries.length > 0 ? (
        <ol className="aimlink-focus-log">
          {entries.map((entry) => (
            <li key={entry.id}>
              <time>{formatClock(entry.elapsed_ms)}</time>
              <p>{entry.comment}</p>
            </li>
          ))}
        </ol>
      ) : null}
      </div>
      )}
    </section>
  );
}
