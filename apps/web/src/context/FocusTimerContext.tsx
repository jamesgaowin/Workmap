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
  FOCUS_FLOAT_FULL,
  FOCUS_FLOAT_MINI,
  FOCUS_FLOAT_PIP_CHROME,
  clampRestPreferred,
  clampWorkMinutes,
  effectiveRestMinutes,
  sessionElapsedMs,
  type FocusPersisted,
  type FocusPhase,
  type FocusPlacement,
} from '@/lib/focus-timer-model';
import { supabaseFocusLogStore, type FocusLogStore, type FocusSessionPatch } from '@/lib/focus-log-store';
import type { FocusEntry, FocusHistoryItem, FocusTodoOption } from '@/lib/focus-log-store';
import { toErrorMessage } from '@/lib/supabase-error';

export type { FocusEntry, FocusHistoryItem, FocusTodoOption };

function fitDesktopWindow(win: Window, width: number, height: number) {
  if (win.closed) return;
  try {
    win.resizeTo(width, height);
  } catch {
    /* resizeTo needs the same user gesture that opened the window */
  }
}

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
  /** Hide Focusing UI; timer keeps running. */
  closeUi: () => void;
  /** Show Focusing again (docked) and clear the phase alert badge. */
  openUi: () => void;
  popOut: () => Promise<void>;
  setCompact: (compact: boolean) => void;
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
  store,
  host = 'web',
}: {
  children: ReactNode;
  role: 'main' | 'float';
  workspaceId?: string | null;
  userId?: string | null;
  store?: FocusLogStore;
  /** `app` is the desktop shell: no route changes, offline timing is allowed. */
  host?: 'web' | 'app';
}) {
  const navigate = useNavigate();
  const logStore = store ?? supabaseFocusLogStore;
  const storeRef = useRef(logStore);
  storeRef.current = logStore;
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
    void storeRef.current.saveRuntime?.(next);
  }, []);

  useEffect(() => subscribeFocusState(setState), []);

  useEffect(() => {
    let cancelled = false;
    void storeRef.current.loadRuntime?.().then((saved) => {
      if (cancelled || !saved) return;
      if (saved.updatedAt >= stateRef.current.updatedAt) commit(saved);
    });
    return () => {
      cancelled = true;
    };
  }, [commit]);

  const warnSession = useCallback((err: unknown) => {
    message.warning(toErrorMessage(err, 'Could not save the focus session.'));
  }, []);

  const updateSession = useCallback(
    async (state: FocusPersisted, patch: FocusSessionPatch) => {
      if (!state.sessionId) return;
      if (!storeRef.current.allowsOffline && (!state.workspaceId || !state.userId)) return;
      try {
        await storeRef.current.updateSession(state.sessionId, state.userId, patch);
      } catch (err) {
        warnSession(err);
      }
    },
    [warnSession],
  );

  const recordFocusLog = useCallback(async (state: FocusPersisted, text: string) => {
    if (!state.sessionId) return;
    if (!storeRef.current.allowsOffline && (!state.workspaceId || !state.userId)) return;
    try {
      await storeRef.current.insertEntry(state, text, sessionElapsedMs(state, Date.now()));
    } catch (err) {
      message.warning(toErrorMessage(err, 'Could not save the focus log.'));
    }
  }, []);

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
      const withBadge =
        next.placement === 'hidden' ? { ...next, phaseAlertPending: true } : next;
      commit(withBadge);
      notifyPhase(alarm);
      void updateSession(withBadge, {
        phase: withBadge.phase,
        roundsCompleted: withBadge.roundsCompleted,
        status: 'running',
      });
    }, 250);
    return () => window.clearInterval(id);
  }, [isLeader, commit, updateSession]);

  useEffect(() => {
    const wid = state.workspaceId;
    const uid = state.userId;
    if (!wid || !uid) {
      setOwnTodos([]);
      return;
    }
    let cancelled = false;
    void (async () => {
    try {
      const rows = await storeRef.current.listOwnTodos(wid, uid);
      if (!cancelled) setOwnTodos(rows);
    } catch {
      /* keep the previous list */
    }
    })();
    return () => {
      cancelled = true;
    };
  }, [state.workspaceId, state.userId]);

  useEffect(() => {
    const refresh = () => {
      const wid = stateRef.current.workspaceId;
      const uid = stateRef.current.userId;
      if (!wid || !uid) return;
      void storeRef.current.listOwnTodos(wid, uid).then(setOwnTodos).catch(() => undefined);
    };
    window.addEventListener('focus-todos-refresh', refresh);
    return () => window.removeEventListener('focus-todos-refresh', refresh);
  }, []);

  const loadEntries = useCallback(async (sessionId: string | null) => {
    if (!sessionId) {
      setEntries([]);
      return;
    }
    try {
      setEntries(await storeRef.current.listSessionEntries(sessionId));
    } catch {
      /* keep the previous list */
    }
  }, []);

  useEffect(() => {
    void loadEntries(state.sessionId);
  }, [state.sessionId, loadEntries]);

  useEffect(() => {
    return subscribeFocusWire((msg) => {
      if (role === 'main' && msg.kind === 'float-closed' && !pipRef.current) {
        const cur = stateRef.current;
        // Closing the independent window dismisses the UI; the timer keeps running.
        if (cur.placement === 'desktop') commit({ ...cur, placement: 'hidden' });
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
        void updateSession(next, { workMinutes, restMinutes });
      }
    },
    [commit, updateSession],
  );

  const setTask = useCallback(
    (task: FocusTodoOption | null) => {
      const cur = stateRef.current;
      if (cur.status === 'running') return;
      const next = { ...cur, taskId: task?.id ?? null, taskHeadline: task?.headline ?? null };
      commit(next);
      if (cur.sessionId && cur.status === 'paused') {
        void updateSession(next, { taskId: next.taskId });
      }
    },
    [commit, updateSession],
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
      await updateSession(next, {
        status: 'running',
        pausedMs: next.sessionPausedMs,
        phase: next.phase,
        taskId: next.taskId,
      });
      await recordFocusLog(next, 'Resume focusing.');
      await loadEntries(next.sessionId);
      return;
    }
    if (cur.status !== 'idle') return;
    if (!storeRef.current.allowsOffline && (!cur.workspaceId || !cur.userId)) {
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
    let saved = false;
    try {
      await storeRef.current.insertSession({
        id: sessionId,
        workspaceId: cur.workspaceId,
        userId: cur.userId,
        taskId: cur.taskId,
        status: 'running',
        phase: 'work',
        workMinutes: cur.workMinutes,
        restMinutes: cur.restMinutes,
        startedAt: new Date(t).toISOString(),
        pausedMs: 0,
        roundsCompleted: 0,
      });
      saved = true;
    } catch (err) {
      message.warning(toErrorMessage(err, 'Timer started locally. The session was not saved.'));
    }
    if (saved) await recordFocusLog(next, 'Start focusing.');
    commit(next);
    if (saved) await loadEntries(sessionId);
  }, [commit, loadEntries, recordFocusLog]);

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
    await updateSession(next, { status: 'paused', pausedMs: next.sessionPausedMs, phase: next.phase });
    await recordFocusLog(next, 'Pause focusing.');
    if (next.sessionId) await loadEntries(next.sessionId);
  }, [commit, loadEntries, recordFocusLog, updateSession]);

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
      await updateSession(cur, { status: 'stopped', endedAt: new Date().toISOString() });
    }
    commit(next);
    setEntries([]);
  }, [commit, recordFocusLog, updateSession]);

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
        await storeRef.current.insertEntry(cur, trimmed, elapsed);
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
    commit({ ...cur, placement: 'docked', phaseAlertPending: false });
    if (host === 'web' && role === 'main') navigate('/app/todo');
    else if (role !== 'main') postFocusWire({ kind: 'close-float' });
    if (pipRef.current) {
      pipRef.current.close();
      pipRef.current = null;
      setPipHost(null);
    }
  }, [commit, host, navigate, role]);

  const collapse = useCallback(() => {
    commit({ ...stateRef.current, placement: 'button', phaseAlertPending: false });
  }, [commit]);

  const closeUi = useCallback(() => {
    const cur = stateRef.current;
    if (pipRef.current) {
      pipRef.current.close();
      pipRef.current = null;
      setPipHost(null);
    }
    if (role === 'main' && cur.placement === 'desktop') {
      postFocusWire({ kind: 'close-float' });
    }
    commit({ ...cur, placement: 'hidden' });
    if (role === 'float') window.close();
  }, [commit, role]);

  const openUi = useCallback(() => {
    const cur = stateRef.current;
    commit({ ...cur, placement: 'docked', phaseAlertPending: false });
  }, [commit]);

  const setCompact = useCallback((compact: boolean) => {
    const cur = stateRef.current;
    const placement = !compact && cur.placement === 'button' ? 'docked' : cur.placement;
    commit({ ...cur, compact, placement, updatedAt: Date.now() });
    if (!compact && host === 'web' && role === 'main' && !window.location.pathname.startsWith('/app/todo')) {
      navigate('/app/todo');
    }
  }, [commit, host, navigate, role]);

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
    const pipApi = (window as Window & {
      documentPictureInPicture?: {
        requestWindow: (o?: { width?: number; height?: number; preferInitialWindowPlacement?: boolean }) => Promise<Window>;
      };
    }).documentPictureInPicture;
    const mini = stateRef.current.compact !== false;
    const size = mini ? FOCUS_FLOAT_MINI : FOCUS_FLOAT_FULL;
    if (pipApi?.requestWindow) {
      try {
        const pip = await pipApi.requestWindow({
          width: size.width,
          height: mini ? size.height - FOCUS_FLOAT_PIP_CHROME : size.height,
          preferInitialWindowPlacement: true,
        });
        fitDesktopWindow(pip, size.width, size.height);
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
          if (cur.placement === 'desktop') commit({ ...cur, placement: 'hidden' });
        });
        return;
      } catch {
        /* fall through to a popup window */
      }
    }
    const named = window.open('', 'workmap-focus');
    if (named && !named.closed) named.close();
    const popup = window.open(
      '/focus-float',
      'workmap-focus',
      `popup=yes,width=${size.width},height=${size.height}`,
    );
    if (!popup) {
      message.warning('The browser blocked the timer window.');
      return;
    }
    fitDesktopWindow(popup, size.width, size.height);
    commit({ ...stateRef.current, placement: 'desktop' });
  }, [commit]);

  const focusTask = useCallback(
    async (task: FocusTodoOption) => {
      const cur = stateRef.current;
      if (cur.status === 'running') {
        await saveComment('Switch focus to other tasks.', { silent: true });
        if (cur.sessionId) {
          await updateSession(cur, { status: 'stopped', endedAt: new Date().toISOString() });
        }
        const t = Date.now();
        const sessionId = crypto.randomUUID();
        const keepDesktop = cur.placement === 'desktop' || host === 'app';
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
          phaseAlertPending: false,
        };
        let started = false;
        if (storeRef.current.allowsOffline || (cur.workspaceId && cur.userId)) {
          try {
            await storeRef.current.insertSession({
              id: sessionId,
              workspaceId: cur.workspaceId,
              userId: cur.userId,
              taskId: task.id,
              status: 'running',
              phase: 'work',
              workMinutes: cur.workMinutes,
              restMinutes: cur.restMinutes,
              startedAt: new Date(t).toISOString(),
              pausedMs: 0,
              roundsCompleted: 0,
            });
            started = true;
          } catch (err) {
            message.warning(toErrorMessage(err, 'New timer started locally.'));
          }
        }
        commit(next);
        if (started) {
          await recordFocusLog(next, 'Start focusing.');
          await loadEntries(sessionId);
        }
        if (host === 'web' && role === 'main') navigate('/app/todo');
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
        await updateSession(cur, { status: 'stopped', endedAt: new Date().toISOString() });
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
      if (!desktopOpen && host === 'web' && role === 'main') navigate('/app/todo');
    },
    [commit, host, loadEntries, navigate, recordFocusLog, role, saveComment, start, updateSession],
  );

  const loadHistory = useCallback(async (): Promise<FocusHistoryItem[]> => {
    const cur = stateRef.current;
    if (!storeRef.current.allowsOffline && (!cur.userId || !cur.workspaceId)) return [];
    try {
      return await storeRef.current.listHistory(cur.workspaceId ?? '', cur.userId ?? '');
    } catch (err) {
      message.warning(toErrorMessage(err, 'Could not load focus history.'));
      return [];
    }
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
      closeUi,
      openUi,
      popOut,
      setCompact,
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
      closeUi,
      openUi,
      popOut,
      setCompact,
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
