import {
  FOCUS_CHANNEL,
  FOCUS_LEADER_KEY,
  FOCUS_STORAGE_KEY,
  type FocusPersisted,
  parseFocusState,
} from '@/lib/focus-timer-model';

export type FocusWire =
  | { kind: 'state'; state: FocusPersisted }
  | { kind: 'close-float' }
  | { kind: 'float-closed' };

type Listener = (state: FocusPersisted) => void;
type WireListener = (msg: FocusWire) => void;

const listeners = new Set<Listener>();
const wireListeners = new Set<WireListener>();

let channel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!channel) {
    channel = new BroadcastChannel(FOCUS_CHANNEL);
    channel.onmessage = (ev: MessageEvent<FocusWire>) => {
      const msg = ev.data;
      if (!msg || typeof msg !== 'object') return;
      wireListeners.forEach((fn) => fn(msg));
      if (msg.kind === 'state') listeners.forEach((fn) => fn(msg.state));
    };
  }
  return channel;
}

export function readFocusState(): FocusPersisted {
  if (typeof localStorage === 'undefined') return parseFocusState(null);
  return parseFocusState(localStorage.getItem(FOCUS_STORAGE_KEY));
}

export function writeFocusState(next: FocusPersisted): void {
  const stamped = { ...next, updatedAt: Date.now() };
  localStorage.setItem(FOCUS_STORAGE_KEY, JSON.stringify(stamped));
  getChannel()?.postMessage({ kind: 'state', state: stamped } satisfies FocusWire);
  listeners.forEach((fn) => fn(stamped));
}

export function postFocusWire(msg: FocusWire): void {
  getChannel()?.postMessage(msg);
  wireListeners.forEach((fn) => fn(msg));
}

export function subscribeFocusState(fn: Listener): () => void {
  listeners.add(fn);
  const onStorage = (ev: StorageEvent) => {
    if (ev.key !== FOCUS_STORAGE_KEY) return;
    fn(parseFocusState(ev.newValue));
  };
  window.addEventListener('storage', onStorage);
  getChannel();
  return () => {
    listeners.delete(fn);
    window.removeEventListener('storage', onStorage);
  };
}

export function subscribeFocusWire(fn: WireListener): () => void {
  wireListeners.add(fn);
  getChannel();
  return () => {
    wireListeners.delete(fn);
  };
}

export function beatFocusLeader(id: string, kind: 'main' | 'float'): void {
  localStorage.setItem(FOCUS_LEADER_KEY, JSON.stringify({ id, kind, at: Date.now() }));
}

export function mainLeaderIsFresh(): boolean {
  try {
    const raw = localStorage.getItem(FOCUS_LEADER_KEY);
    if (!raw) return false;
    const p = JSON.parse(raw) as { kind?: string; at?: number };
    return p.kind === 'main' && typeof p.at === 'number' && Date.now() - p.at < 2500;
  } catch {
    return false;
  }
}
