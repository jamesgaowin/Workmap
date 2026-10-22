import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { message } from 'antd';
import {
  beatFocusLeader,
  mainLeaderIsFresh,
  postFocusWire,
  readFocusState,
  subscribeFocusState,
  subscribeFocusWire,
  writeFocusState,
} from '@/lib/focus-timer-bus';
import {
  catchUpFocus,
  clampRestPreferred,
  clampWorkMinutes,
  effectiveRestMinutes,
  formatFocusLogLine,
  sessionElapsedMs,
  type FocusPersisted,
  type FocusPhase,
  type FocusPlacement,
} from '@/lib/focus-timer-model';
import { supabase } from '@/lib/supabase';
import { toErrorMessage } from '@/lib/supabase-error';

export type FocusTodoOption = { id: string; headline: string };

export type FocusEntry = {
  id: string;
  comment: string;
  elapsed_ms: number;
  created_at: string;
  task_id: string | null;
};

export type FocusHistoryItem = FocusEntry & {
  task_headline: string | null;
};

type FocusTimerContextValue = {
  state: FocusPersisted;
  ownTodos: FocusTodoOption[];
  entries: FocusEntry[];
  pipHost: HTMLElement | null;
  setDurations: (work: number, preferredRest: number) => void;
  setTask: (task: FocusTodoOption | null) => void;
  start: () => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  reset: () => Promise<void>;
  saveComment: (text: string) => Promise<void>;
  loadHistory: () => Promise<FocusHistoryItem[]>;
  focusTask: (task: FocusTodoOption) => Promise<void>;
  dock: () => void;
  collapse: () => void;
  popOut: () => Promise<void>;
  desktopWindow: () => Window | null;
  resizeDesktop: (width: number, height: number) => void;
};

const FocusTimerContext = createContext<FocusTimerContextValue | null>(null);

function playChime(kind: FocusPhase) {
  try {
    const ctx = new AudioContext();
    const now = ctx.currentTime;
    const freqs = kind === 'work' ? [523.25, 659.25] : [440, 349.23];
    freqs.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now);
      const start = now + i * 0.18;
      gain.gain.exponentialRampToValueAtTime(0.06, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.4);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.42);
    });
    window.setTimeout(() => void ctx.close(), 1200);
  } catch {
    /* autoplay blocked */
  }
}

function notifyPhase(kind: FocusPhase) {
  playChime(kind);
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const title = kind === 'work' ? 'Work block finished' : 'Rest finished';
  const body = kind === 'work' ? 'Rest has started.' : 'Next work round has started.';
  try {
    new Notification(title, { body });
  } catch {
    /* ignore */
  }
}

async function upsertSession(state: FocusPersisted, patch: Record<string, unknown>) {
  if (!state.sessionId || !state.workspaceId || !state.userId) return;
  const { error } = await supabase
    .from('task_focus_sessions')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', state.sessionId)
    .eq('user_id', state.userId);
  if (error) message.warning(toErrorMessage(error, 'Could not save the focus session.'));
}

async function insertComment(state: FocusPersisted, text: string, elapsed: number): Promise<void> {
  if (!state.sessionId || !state.workspaceId || !state.userId) return;
  const body = formatFocusLogLine(text, elapsed);
  let threadId: string | null = null;
  if (state.taskId) {
    const ins = await supabase
      .from('task_thread_messages')
      .insert({
        workspace_id: state.workspaceId,
        task_id: state.taskId,
        author_user_id: state.userId,
        content: body,
        message_scope: 'focus',
      })
      .select('id')
      .single();
    if (ins.error) throw ins.error;
    threadId = (ins.data?.id as string | undefined) ?? null;
  }
  const row = await supabase.from('task_focus_entries').insert({
    session_id: state.sessionId,
    workspace_id: state.workspaceId,
    task_id: state.taskId,
    author_user_id: state.userId,
    elapsed_ms: Math.max(0, Math.round(elapsed)),
    comment: text.trim(),
    thread_message_id: threadId,
  });
  if (row.error) throw row.error;
}

async function recordFocusLog(state: FocusPersisted, text: string): Promise<void> {
  if (!state.sessionId || !state.workspaceId || !state.userId) return;
  try {
    await insertComment(state, text, sessionElapsedMs(state, Date.now()));
  } catch (err) {
    message.warning(toErrorMessage(err, 'Could not save the focus log.'));
  }
}

function copyStyles(target: Document) {
  document.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => {
    target.head.appendChild(node.cloneNode(true));
  });
}

export function FocusTimerProvider({
  children,
  role,
  workspaceId = null,
  userId = null,
}: {
  children: ReactNode;
  role: 'main' | 'float';
  workspaceId?: string | null;
  userId?: string | null;
}) {
  const navigate = useNavigate();
  const tabId = useRef(crypto.randomUUID());
  const [state, setState] = useState<FocusPersisted>(() => readFocusState());
  const [ownTodos, setOwnTodos] = useState<FocusTodoOption[]>([]);
  const [entries, setEntries] = useState<FocusEntry[]>([]);
  const [pipHost, setPipHost] = useState<HTMLElement | null>(null);
  const [isLeader, setIsLeader] = useState(role === 'main');
  const stateRef = useRef(state);
  stateRef.current = state;
  const pipRef = useRef<Window | null>(null);
  const alarmLock = useRef<string | null>(null);

  const commit = useCallback((next: FocusPersisted) => {
    stateRef.current = next;
    writeFocusState(next);
  }, []);

  useEffect(() => subscribeFocusState(setState), []);

  useEffect(() => {
    if (role !== 'main') return;
    const cur = stateRef.current;
    if (cur.placement === 'desktop' && !pipRef.current) {
      commit({ ...cur, placement: 'docked' });
    }
  }, [role, commit]);

  useEffect(() => {
    if (role === 'main') {
      const beat = () => beatFocusLeader(tabId.current, 'main');
      beat();
      const id = window.setInterval(beat, 1000);
      return () => window.clearInterval(id);
    }
    const beat = () => {
      if (!mainLeaderIsFresh()) beatFocusLeader(tabId.current, 'float');
    };
    beat();
    const id = window.setInterval(beat, 1000);
    return () => window.clearInterval(id);
  }, [role]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (role === 'main') setIsLeader(true);
      else setIsLeader(!mainLeaderIsFresh());
    }, 500);
    return () => window.clearInterval(id);
  }, [role]);

  useEffect(() => {
    if (role !== 'main' || !workspaceId || !userId) return;
    const cur = stateRef.current;
    if (cur.workspaceId === workspaceId && cur.userId === userId) return;
    if (cur.status !== 'idle' && cur.workspaceId) return;
    commit({ ...cur, workspaceId, userId });
  }, [role, workspaceId, userId, commit]);

  useEffect(() => {
    if (!isLeader) return;
    const id = window.setInterval(() => {
      const cur = stateRef.current;
      if (cur.status !== 'running') return;
      const { state: next, alarm } = catchUpFocus(cur, Date.now());
      if (!alarm) return;
      const token = `${next.sessionId}:${next.roundsCompleted}:${next.phase}:${alarm}`;
      if (alarmLock.current === token) return;
      alarmLock.current = token;
      commit(next);
      notifyPhase(alarm);
      void upsertSession(next, {
        phase: next.phase,
        rounds_completed: next.roundsCompleted,
        status: 'running',
      });
    }, 250);
    return () => window.clearInterval(id);
  }, [isLeader, commit]);

  useEffect(() => {
    const wid = state.workspaceId;
    const uid = state.userId;
    if (!wid || !uid) {
      setOwnTodos([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      const { data, error } = await supabase
        .from('tasks')
        .select('id, headline')
        .eq('workspace_id', wid)
        .is('deleted_at', null)
        .or(`assignee_user_id.eq.${uid},reviewer_user_id.eq.${uid}`)
        .order('updated_at', { ascending: false })
        .limit(200);
      if (cancelled || error) return;
      setOwnTodos(
        (data ?? []).map((row) => ({
          id: row.id as string,
          headline: ((row.headline as string | null) ?? '').trim() || 'Untitled',
        })),
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [state.workspaceId, state.userId]);

  const loadEntries = useCallback(async (sessionId: string | null) => {
    if (!sessionId) {
      setEntries([]);
      return;
    }
    const { data, error } = await supabase
      .from('task_focus_entries')
      .select('id, comment, elapsed_ms, created_at, task_id')
      .eq('session_id', sessionId)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) return;
    setEntries((data ?? []) as FocusEntry[]);
  }, []);

  useEffect(() => {
    void loadEntries(state.sessionId);
  }, [state.sessionId, loadEntries]);

  useEffect(() => {
    return subscribeFocusWire((msg) => {
      if (role === 'main' && msg.kind === 'float-closed' && !pipRef.current) {
        const cur = stateRef.current;
        if (cur.placement === 'desktop') commit({ ...cur, placement: 'docked' });
      }
      if (role === 'float' && msg.kind === 'close-float') window.close();
    });
  }, [role, commit]);

  const setDurations = useCallback(
    (work: number, preferredRest: number) => {
      const cur = stateRef.current;
      if (cur.status === 'running') return;
      const workMinutes = clampWorkMinutes(work);
      const restPreferredMinutes = clampRestPreferred(preferredRest);
      const restMinutes = effectiveRestMinutes(workMinutes, restPreferredMinutes);
      const next = { ...cur, workMinutes, restMinutes, restPreferredMinutes };
      commit(next);
      if (cur.sessionId) {
        void upsertSession(next, { work_minutes: workMinutes, rest_minutes: restMinutes });
      }
    },
    [commit],
  );

  const setTask = useCallback(
    (task: FocusTodoOption | null) => {
      const cur = stateRef.current;
      if (cur.status === 'running') return;
      const next = { ...cur, taskId: task?.id ?? null, taskHeadline: task?.headline ?? null };
      commit(next);
      if (cur.sessionId && cur.status === 'paused') {
        void upsertSession(next, { task_id: next.taskId });
      }
    },
    [commit],
  );

  const start = useCallback(async () => {
    const cur = stateRef.current;
    if (cur.status === 'paused') {
      const t = Date.now();
      const pausedExtra = cur.pauseStartedMs != null ? t - cur.pauseStartedMs : 0;
      const next: FocusPersisted = {
        ...cur,
        status: 'running',
        pauseStartedMs: null,
        sessionPausedMs: cur.sessionPausedMs + pausedExtra,
        phaseAnchorMs: t,
      };
      commit(next);
      await upsertSession(next, {
        status: 'running',
        paused_ms: next.sessionPausedMs,
        phase: next.phase,
        task_id: next.taskId,
      });
      await recordFocusLog(next, 'Resume focusing.');
      await loadEntries(next.sessionId);
      return;
    }
    if (cur.status !== 'idle') return;
    if (!cur.workspaceId || !cur.userId) {
      message.warning('Sign in to a workspace before starting the timer.');
      return;
    }
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      void Notification.requestPermission();
    }
    const t = Date.now();
    const sessionId = crypto.randomUUID();
    const next: FocusPersisted = {
      ...cur,
      sessionId,
      status: 'running',
      phase: 'work',
      phaseAnchorMs: t,
      phaseElapsedMs: 0,
      sessionAnchorMs: t,
      sessionPausedMs: 0,
      pauseStartedMs: null,
      roundsCompleted: 0,
    };
    const { error } = await supabase.from('task_focus_sessions').insert({
      id: sessionId,
      workspace_id: cur.workspaceId,
      user_id: cur.userId,
      task_id: cur.taskId,
      status: 'running',
      phase: 'work',
      work_minutes: cur.workMinutes,
      rest_minutes: cur.restMinutes,
      started_at: new Date(t).toISOString(),
      paused_ms: 0,
      rounds_completed: 0,
    });
    if (error) message.warning(toErrorMessage(error, 'Timer started locally. The session was not saved.'));
    else await recordFocusLog(next, 'Start focusing.');
    commit(next);
    if (!error) await loadEntries(sessionId);
  }, [commit, loadEntries]);

  const pause = useCallback(async () => {
    const cur = stateRef.current;
    if (cur.status !== 'running' || cur.phaseAnchorMs == null) return;
    const t = Date.now();
    const next: FocusPersisted = {
      ...cur,
      status: 'paused',
      phaseElapsedMs: cur.phaseElapsedMs + Math.max(0, t - cur.phaseAnchorMs),
      phaseAnchorMs: null,
      pauseStartedMs: t,
    };
    commit(next);
    await upsertSession(next, { status: 'paused', paused_ms: next.sessionPausedMs, phase: next.phase });
    await recordFocusLog(next, 'Pause focusing.');
    if (next.sessionId) await loadEntries(next.sessionId);
  }, [commit, loadEntries]);

  const resume = useCallback(async () => {
    await start();
  }, [start]);

  const reset = useCallback(async () => {
    const cur = stateRef.current;
    const ended = cur.sessionId;
    const next: FocusPersisted = {
      ...cur,
      sessionId: null,
      status: 'idle',
      phase: 'work',
      phaseAnchorMs: null,
      phaseElapsedMs: 0,
      sessionAnchorMs: null,
      sessionPausedMs: 0,
      pauseStartedMs: null,
      roundsCompleted: 0,
    };
    if (ended && cur.status !== 'idle') {
      await recordFocusLog(cur, 'Stop focusing.');
      if (cur.userId) await upsertSession(cur, { status: 'stopped', ended_at: new Date().toISOString() });
    }
    commit(next);
    setEntries([]);
  }, [commit]);

  const saveComment = useCallback(
    async (text: string, opts?: { silent?: boolean }) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const cur = stateRef.current;
      if (!cur.sessionId || cur.status === 'idle') {
        if (!opts?.silent) message.warning('Start the timer before adding a comment.');
        return;
      }
      const at = new Date();
      const elapsed = sessionElapsedMs(cur, at.getTime());
      try {
        await insertComment(cur, trimmed, elapsed);
        await loadEntries(cur.sessionId);
        if (!opts?.silent) message.success(cur.taskId ? 'Comment added to the task.' : 'Comment saved.');
      } catch (err) {
        message.error(toErrorMessage(err, 'Could not save the comment.'));
      }
    },
    [loadEntries],
  );

  const goDock = useCallback(() => {
    const cur = stateRef.current;
    commit({ ...cur, placement: 'docked' });
    if (role === 'main') navigate('/app/todo');
    else postFocusWire({ kind: 'close-float' });
    if (pipRef.current) {
      pipRef.current.close();
      pipRef.current = null;
      setPipHost(null);
    }
  }, [commit, navigate, role]);

  const collapse = useCallback(() => {
    commit({ ...stateRef.current, placement: 'button' });
  }, [commit]);

  const desktopWindow = useCallback(() => {
    const pip = pipRef.current;
    if (pip && !pip.closed) return pip;
    if (role === 'float') return window;
    return null;
  }, [role]);

  const resizeDesktop = useCallback(
    (width: number, height: number) => {
      const win = desktopWindow();
      if (!win) return;
      if (win === window && !window.opener) return;
      try {
        win.resizeTo(Math.round(width), Math.round(height));
      } catch {
        /* the browser can refuse to resize a picture-in-picture or popup window */
      }
    },
    [desktopWindow],
  );

  const popOut = useCallback(async () => {
    const pipApi = (window as Window & { documentPictureInPicture?: { requestWindow: (o?: { width?: number; height?: number }) => Promise<Window> } }).documentPictureInPicture;
    if (pipApi?.requestWindow) {
      try {
        const pip = await pipApi.requestWindow({ width: 420, height: 720 });
        copyStyles(pip.document);
        pip.document.documentElement.classList.add('aimlink-focus-standalone');
        pip.document.body.className = 'aimlink-focus-pip-body';
        pip.document.body.style.margin = '0';
        const host = pip.document.createElement('div');
        host.id = 'aimlink-focus-pip-root';
        pip.document.body.appendChild(host);
        pipRef.current = pip;
        setPipHost(host);
        commit({ ...stateRef.current, placement: 'desktop' });
        pip.addEventListener('pagehide', () => {
          pipRef.current = null;
          setPipHost(null);
          const cur = stateRef.current;
          if (cur.placement === 'desktop') commit({ ...cur, placement: 'docked' });
        });
        return;
      } catch {
        /* fall through to a popup window */
      }
    }
    const popup = window.open('/focus-float', 'workmap-focus', 'popup=yes,width=420,height=720');
    if (!popup) {
      message.warning('The browser blocked the timer window.');
      return;
    }
    commit({ ...stateRef.current, placement: 'desktop' });
  }, [commit]);

  const focusTask = useCallback(
    async (task: FocusTodoOption) => {
      const cur = stateRef.current;
      if (cur.status === 'running') {
        await saveComment('Switch focus to other tasks.', { silent: true });
        if (cur.sessionId && cur.userId) {
          await upsertSession(cur, { status: 'stopped', ended_at: new Date().toISOString() });
        }
        const t = Date.now();
        const sessionId = crypto.randomUUID();
        const keepDesktop = cur.placement === 'desktop';
        const next: FocusPersisted = {
          ...cur,
          sessionId,
          taskId: task.id,
          taskHeadline: task.headline,
          status: 'running',
          phase: 'work',
          phaseAnchorMs: t,
          phaseElapsedMs: 0,
          sessionAnchorMs: t,
          sessionPausedMs: 0,
          pauseStartedMs: null,
          roundsCompleted: 0,
          placement: keepDesktop ? 'desktop' : 'docked',
        };
        let started = false;
        if (cur.workspaceId && cur.userId) {
          const { error } = await supabase.from('task_focus_sessions').insert({
            id: sessionId,
            workspace_id: cur.workspaceId,
            user_id: cur.userId,
            task_id: task.id,
            status: 'running',
            phase: 'work',
            work_minutes: cur.workMinutes,
            rest_minutes: cur.restMinutes,
            started_at: new Date(t).toISOString(),
            paused_ms: 0,
            rounds_completed: 0,
          });
          if (error) message.warning(toErrorMessage(error, 'New timer started locally.'));
          else started = true;
        }
        commit(next);
        if (started) {
          await recordFocusLog(next, 'Start focusing.');
          await loadEntries(sessionId);
        }
        if (role === 'main') navigate('/app/todo');
        return;
      }
      const desktopOpen = (() => {
        if (pipRef.current && !pipRef.current.closed) {
          pipRef.current.focus();
          return true;
        }
        if (cur.placement !== 'desktop' || role !== 'main') return false;
        const existing = window.open('', 'workmap-focus');
        if (existing && !existing.closed && existing.location.href.includes('/focus-float')) {
          existing.focus();
          return true;
        }
        if (existing && !existing.closed && existing.location.href === 'about:blank') existing.close();
        return false;
      })();
      const placement = desktopOpen ? cur.placement : ('docked' as FocusPlacement);
      const bound = { ...cur, taskId: task.id, taskHeadline: task.headline, placement };
      if (cur.status === 'paused' && cur.sessionId && cur.taskId !== task.id) {
        await recordFocusLog(cur, 'Stop focusing.');
        if (cur.userId) await upsertSession(cur, { status: 'stopped', ended_at: new Date().toISOString() });
        commit({
          ...bound,
          sessionId: null,
          status: 'idle',
          phase: 'work',
          phaseAnchorMs: null,
          phaseElapsedMs: 0,
          sessionAnchorMs: null,
          sessionPausedMs: 0,
          pauseStartedMs: null,
          roundsCompleted: 0,
        });
      } else {
        commit(bound);
      }
      await start();
      if (!desktopOpen && role === 'main') navigate('/app/todo');
    },
    [commit, loadEntries, navigate, role, saveComment, start],
  );

  const loadHistory = useCallback(async (): Promise<FocusHistoryItem[]> => {
    const cur = stateRef.current;
    if (!cur.userId || !cur.workspaceId) return [];
    const { data, error } = await supabase
      .from('task_focus_entries')
      .select('id, comment, elapsed_ms, created_at, task_id')
      .eq('author_user_id', cur.userId)
      .eq('workspace_id', cur.workspaceId)
      .order('created_at', { ascending: false })
      .limit(300);
    if (error) {
      message.warning(toErrorMessage(error, 'Could not load focus history.'));
      return [];
    }
    const rows = (data ?? []) as FocusHistoryItem[];
    const taskIds = [...new Set(rows.map((row) => row.task_id).filter((id): id is string => Boolean(id)))];
    const titles = new Map<string, string>();
    if (taskIds.length > 0) {
      const { data: tasks } = await supabase.from('tasks').select('id, headline').in('id', taskIds);
      for (const task of tasks ?? []) {
        const row = task as { id: string; headline: string | null };
        if (row.headline?.trim()) titles.set(row.id, row.headline.trim());
      }
    }
    return rows.map((row) => ({
      ...row,
      task_headline: row.task_id ? titles.get(row.task_id) ?? null : null,
    }));
  }, []);

  const dock = useCallback(() => {
    goDock();
  }, [goDock]);

  const value = useMemo<FocusTimerContextValue>(
    () => ({
      state,
      ownTodos,
      entries,
      pipHost,
      setDurations,
      setTask,
      start,
      pause,
      resume,
      reset,
      saveComment: (text) => saveComment(text),
      loadHistory,
      focusTask,
      dock,
      collapse,
      popOut,
      desktopWindow,
      resizeDesktop,
    }),
    [
      state,
      ownTodos,
      entries,
      pipHost,
      setDurations,
      setTask,
      start,
      pause,
      resume,
      reset,
      saveComment,
      loadHistory,
      focusTask,
      dock,
      collapse,
      popOut,
      desktopWindow,
      resizeDesktop,
    ],
  );

  return <FocusTimerContext.Provider value={value}>{children}</FocusTimerContext.Provider>;
}

export function useFocusTimer(): FocusTimerContextValue {
  const ctx = useContext(FocusTimerContext);
  if (!ctx) throw new Error('useFocusTimer must be used within FocusTimerProvider');
  return ctx;
}
