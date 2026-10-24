type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
};

type AndroidWindow = Window & {
  ReactNativeWebView?: { postMessage: (message: string) => void };
  __focusPending?: Map<string, Pending>;
  __focusSettle?: (id: string, ok: boolean, payload: unknown) => void;
};

function androidWindow(): AndroidWindow | null {
  if (typeof window === 'undefined') return null;
  const host = window as AndroidWindow;
  return host.ReactNativeWebView ? host : null;
}

export function isAndroidHost(): boolean {
  return androidWindow() !== null;
}

let sequence = 0;

function callAndroid<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const host = androidWindow();
  if (!host?.ReactNativeWebView) return Promise.reject(new Error('Android host is not available.'));
  const pending = host.__focusPending ?? new Map<string, Pending>();
  host.__focusPending = pending;
  if (!host.__focusSettle) {
    host.__focusSettle = (id, ok, payload) => {
      const waiter = pending.get(id);
      if (!waiter) return;
      pending.delete(id);
      if (ok) waiter.resolve(payload);
      else waiter.reject(new Error(typeof payload === 'string' ? payload : 'Android command failed.'));
    };
  }
  const id = String(++sequence);
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: (value) => resolve(value as T), reject });
    host.ReactNativeWebView?.postMessage(JSON.stringify({ id, cmd, args: args ?? {} }));
  });
}

export async function focusInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (androidWindow()) return callAndroid<T>(cmd, args);
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export async function openExternal(url: string): Promise<void> {
  if (androidWindow()) {
    await focusInvoke('open_url', { url });
    return;
  }
  const { openUrl } = await import('@tauri-apps/plugin-opener');
  await openUrl(url);
}

export async function resizeDesktopWindow(mini: boolean): Promise<void> {
  document.documentElement.classList.toggle('focus-desktop-mini', mini);
  if (androidWindow()) return;
  const { getCurrentWindow, LogicalSize } = await import('@tauri-apps/api/window');
  const win = getCurrentWindow();
  await win.setDecorations(!mini);
  await win.setAlwaysOnTop(mini);
  await win.setShadow(!mini);
  const size = mini ? { width: 200, height: 272 } : { width: 420, height: 860 };
  await win.setSize(new LogicalSize(size.width, size.height));
}
