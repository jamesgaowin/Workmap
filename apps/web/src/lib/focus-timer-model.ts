export type FocusStatus = 'idle' | 'running' | 'paused';
export type FocusPhase = 'work' | 'rest';
export type FocusPlacement = 'docked' | 'button' | 'desktop' | 'hidden';

export type FocusPersisted = {
  version: 1;
  workspaceId: string | null;
  userId: string | null;
  sessionId: string | null;
  taskId: string | null;
  taskHeadline: string | null;
  status: FocusStatus;
  phase: FocusPhase;
  workMinutes: number;
  /** Effective rest shown on the dial. Squeezed when work + rest would pass 60. */
  restMinutes: number;
  /** Rest the user set. Restored when work is dragged back, capped at 30. */
  restPreferredMinutes: number;
  phaseAnchorMs: number | null;
  phaseElapsedMs: number;
  sessionAnchorMs: number | null;
  sessionPausedMs: number;
  pauseStartedMs: number | null;
  roundsCompleted: number;
  placement: FocusPlacement;
  /** Web dock/float share this. True is the small dial. */
  compact: boolean;
  /** Set when a phase alarm fires while the UI is hidden; cleared when Focusing is opened again. */
  phaseAlertPending: boolean;
  updatedAt: number;
};

export const FOCUS_FLOAT_FULL = { width: 420, height: 720 };
export const FOCUS_FLOAT_MINI = { width: 240, height: 344 };
/** Picture-in-Picture adds this title bar above the requested height. resizeTo does not. */
export const FOCUS_FLOAT_PIP_CHROME = 34;

export const FOCUS_STORAGE_KEY = 'workmap.focusTimer.v1';
export const FOCUS_LEADER_KEY = 'workmap.focusTimer.leader';
export const FOCUS_CHANNEL = 'workmap-focus-timer';

export function defaultFocusState(): FocusPersisted {
  return {
    version: 1,
    workspaceId: null,
    userId: null,
    sessionId: null,
    taskId: null,
    taskHeadline: null,
    status: 'idle',
    phase: 'work',
    workMinutes: 25,
    restMinutes: 5,
    restPreferredMinutes: 5,
    phaseAnchorMs: null,
    phaseElapsedMs: 0,
    sessionAnchorMs: null,
    sessionPausedMs: 0,
    pauseStartedMs: null,
    roundsCompleted: 0,
    placement: 'docked',
    compact: true,
    phaseAlertPending: false,
    updatedAt: 0,
  };
}

export function clampMinutes(n: number): number {
  if (!Number.isFinite(n)) return 1;
  return Math.min(60, Math.max(1, Math.round(n)));
}

export function clampWorkMinutes(n: number): number {
  return clampMinutes(n);
}

/** User's rest setting, before the 60-minute squeeze. */
export function clampRestPreferred(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(30, Math.max(0, Math.round(n)));
}

/** Rest actually used. Work at 60 means timing only, with no alarm. */
export function effectiveRestMinutes(work: number, preferred: number): number {
  const w = clampWorkMinutes(work);
  if (w >= 60) return 0;
  return Math.min(clampRestPreferred(preferred), 60 - w);
}

export function focusAlarmsEnabled(state: { workMinutes: number }): boolean {
  return state.workMinutes < 60;
}

export function phaseTargetMs(state: FocusPersisted): number {
  const minutes = state.phase === 'work' ? state.workMinutes : state.restMinutes;
  return clampMinutes(minutes) * 60_000;
}

export function phaseElapsedMs(state: FocusPersisted, now: number): number {
  if (state.status === 'paused') return state.phaseElapsedMs;
  if (state.status !== 'running' || state.phaseAnchorMs == null) return state.phaseElapsedMs;
  return state.phaseElapsedMs + Math.max(0, now - state.phaseAnchorMs);
}

export function sessionElapsedMs(state: FocusPersisted, now: number): number {
  if (state.sessionAnchorMs == null || state.status === 'idle') return 0;
  const end = state.status === 'paused' && state.pauseStartedMs != null ? state.pauseStartedMs : now;
  return Math.max(0, end - state.sessionAnchorMs - state.sessionPausedMs);
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hh = Math.floor(total / 3600);
  const mm = Math.floor((total % 3600) / 60);
  const ss = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hh > 0) return `${hh}:${pad(mm)}:${pad(ss)}`;
  return `${pad(mm)}:${pad(ss)}`;
}

/** Elapsed clock for a focus log line. The task log already shows the absolute time. */
export function formatFocusElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hh = Math.floor(total / 3600);
  const mm = Math.floor((total % 3600) / 60);
  const ss = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
}

export function formatFocusLogLine(text: string, elapsedMs: number): string {
  return `${text.trim()} ${formatFocusElapsed(elapsedMs)}`;
}

/** Advance a running clock across work/rest boundaries. Notifies only the latest boundary. */
export function catchUpFocus(state: FocusPersisted, now: number): { state: FocusPersisted; alarm: FocusPhase | null } {
  if (state.status !== 'running' || !focusAlarmsEnabled(state)) return { state, alarm: null };
  let elapsed = phaseElapsedMs(state, now);
  let phase = state.phase;
  let rounds = state.roundsCompleted;
  let alarm: FocusPhase | null = null;
  const workTarget = clampWorkMinutes(state.workMinutes) * 60_000;
  const restTarget = Math.max(0, state.restMinutes) * 60_000;
  for (let i = 0; i < 500; i += 1) {
    if (phase === 'work') {
      if (elapsed < workTarget) break;
      elapsed -= workTarget;
      alarm = 'work';
      if (restTarget <= 0) {
        phase = 'work';
        rounds += 1;
      } else {
        phase = 'rest';
      }
    } else if (elapsed < restTarget) {
      break;
    } else {
      elapsed -= restTarget;
      phase = 'work';
      rounds += 1;
      alarm = 'rest';
    }
  }
  if (alarm == null) return { state, alarm: null };
  return {
    alarm,
    state: {
      ...state,
      phase,
      roundsCompleted: rounds,
      phaseElapsedMs: 0,
      phaseAnchorMs: now - elapsed,
      updatedAt: now,
    },
  };
}

export function parseFocusState(raw: string | null): FocusPersisted {
  const base = defaultFocusState();
  if (!raw) return base;
  try {
    const p = JSON.parse(raw) as Partial<FocusPersisted>;
    if (!p || p.version !== 1) return base;
    const placement: FocusPlacement =
      p.placement === 'button' ||
      p.placement === 'desktop' ||
      p.placement === 'docked' ||
      p.placement === 'hidden'
        ? p.placement
        : 'docked';
    const status: FocusStatus = p.status === 'running' || p.status === 'paused' ? p.status : 'idle';
    const phase: FocusPhase = p.phase === 'rest' ? 'rest' : 'work';
    return {
      ...base,
      ...p,
      version: 1,
      workspaceId: typeof p.workspaceId === 'string' ? p.workspaceId : null,
      userId: typeof p.userId === 'string' ? p.userId : null,
      sessionId: typeof p.sessionId === 'string' ? p.sessionId : null,
      taskId: typeof p.taskId === 'string' ? p.taskId : null,
      taskHeadline: typeof p.taskHeadline === 'string' ? p.taskHeadline : null,
      status,
      phase,
      workMinutes: clampWorkMinutes(p.workMinutes ?? 25),
      restPreferredMinutes: clampRestPreferred(
        typeof p.restPreferredMinutes === 'number' ? p.restPreferredMinutes : (p.restMinutes ?? 5),
      ),
      restMinutes: effectiveRestMinutes(
        p.workMinutes ?? 25,
        typeof p.restPreferredMinutes === 'number' ? p.restPreferredMinutes : (p.restMinutes ?? 5),
      ),
      phaseAnchorMs: typeof p.phaseAnchorMs === 'number' ? p.phaseAnchorMs : null,
      phaseElapsedMs: typeof p.phaseElapsedMs === 'number' ? Math.max(0, p.phaseElapsedMs) : 0,
      sessionAnchorMs: typeof p.sessionAnchorMs === 'number' ? p.sessionAnchorMs : null,
      sessionPausedMs: typeof p.sessionPausedMs === 'number' ? Math.max(0, p.sessionPausedMs) : 0,
      pauseStartedMs: typeof p.pauseStartedMs === 'number' ? p.pauseStartedMs : null,
      roundsCompleted: typeof p.roundsCompleted === 'number' ? Math.max(0, Math.floor(p.roundsCompleted)) : 0,
      placement,
      compact: typeof p.compact === 'boolean' ? p.compact : true,
      phaseAlertPending: p.phaseAlertPending === true,
      updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : 0,
    };
  } catch {
    return base;
  }
}
