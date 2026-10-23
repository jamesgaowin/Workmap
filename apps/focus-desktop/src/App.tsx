import { useEffect, useMemo, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window';
import { openUrl } from '@tauri-apps/plugin-opener';
import { invoke } from '@tauri-apps/api/core';
import { FocusTimerPanel } from '@/components/focus-timer/FocusTimerPanel';
import { FocusTimerProvider } from '@/context/FocusTimerContext';
import { fetchUserWorkspaces } from '@/lib/workspace-registry';
import { createDesktopFocusStore } from './desktop-focus-store';
import { supabase, webOrigin } from './supabase';
import { claimLocalFocus, countLocalFocus, rememberWorkspaceId, rememberedWorkspaceId, syncFocus } from './sync';

const FULL_SIZE = { width: 420, height: 860 };
const MINI_SIZE = { width: 200, height: 272 };

async function resizeWindow(mini: boolean) {
  const win = getCurrentWindow();
  document.documentElement.classList.toggle('focus-desktop-mini', mini);
  await win.setDecorations(!mini);
  await win.setAlwaysOnTop(mini);
  await win.setShadow(!mini);
  const size = mini ? MINI_SIZE : FULL_SIZE;
  await win.setSize(new LogicalSize(size.width, size.height));
}

export function App() {
  const [userId, setUserId] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [cabinet, setCabinet] = useState('local');
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [workspaces, setWorkspaces] = useState<{ id: string; name: string }[]>([]);
  const [authOpen, setAuthOpen] = useState(false);
  const [claimOpen, setClaimOpen] = useState(false);
  const [mini, setMini] = useState(false);
  const store = useMemo(() => createDesktopFocusStore(cabinet), [cabinet]);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      const user = data.session?.user;
      setUserId(user?.id ?? null);
      setEmail(user?.email ?? null);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null);
      setEmail(session?.user.email ?? null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!userId) {
      setClaimOpen(false);
      setCabinet('local');
      setWorkspaces([]);
      setWorkspaceId(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const localCount = await countLocalFocus();
      if (cancelled) return;
      const dismissed = Number(localStorage.getItem(`focusing.claimDismissed.${userId}`) ?? '0');
      if (localCount > dismissed) setClaimOpen(true);
      else setCabinet(userId);
      const rows = await fetchUserWorkspaces(userId, supabase);
      if (cancelled) return;
      setWorkspaces(rows);
      const remembered = rememberedWorkspaceId(userId);
      const next = rows.find((row) => row.id === remembered)?.id ?? rows[0]?.id ?? null;
      if (next) {
        rememberWorkspaceId(userId, next);
        setWorkspaceId(next);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    if (!userId || !workspaceId || cabinet !== userId) return;
    void syncFocus(workspaceId);
    const id = window.setInterval(() => void syncFocus(workspaceId), 20000);
    const onOnline = () => void syncFocus(workspaceId);
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('online', onOnline);
    };
  }, [userId, workspaceId]);

  return (
    <MemoryRouter>
      <div className="focus-desktop">
        {mini ? null : (
          <div className="focus-desktop__account">
            <span>{email ?? 'Offline'}</span>
            <span>
              {workspaces.length > 1 ? (
                <select
                  value={workspaceId ?? ''}
                  onChange={(event) => {
                    if (userId) rememberWorkspaceId(userId, event.target.value);
                    setWorkspaceId(event.target.value);
                  }}
                >
                  {workspaces.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                </select>
              ) : null}
              {userId ? (
                <button type="button" onClick={() => void supabase.auth.signOut()}>
                  Sign out
                </button>
              ) : (
                <button type="button" onClick={() => setAuthOpen(true)}>
                  Sign in
                </button>
              )}
            </span>
          </div>
        )}
        <div className="focus-desktop__panel">
          <FocusTimerProvider
            key={cabinet}
            host="app"
            role="main"
            store={store}
            userId={cabinet === 'local' ? null : userId}
            workspaceId={cabinet === 'local' ? null : workspaceId}
          >
            <FocusTimerPanel
              variant="app"
              onMiniChange={(next) => {
                setMini(next);
                void resizeWindow(next);
              }}
            />
          </FocusTimerProvider>
        </div>
        {authOpen ? <AuthDialog onClose={() => setAuthOpen(false)} /> : null}
        {claimOpen && userId ? (
          <ClaimDialog
            canAssign={Boolean(workspaceId)}
            onAssign={() => {
              if (!workspaceId) return;
              void claimLocalFocus(userId, workspaceId).then(() => {
                setClaimOpen(false);
                setCabinet(userId);
              });
            }}
            onKeep={() => {
              void countLocalFocus().then((count) => {
                localStorage.setItem(`focusing.claimDismissed.${userId}`, String(count));
                setClaimOpen(false);
                setCabinet(userId);
              });
            }}
          />
        ) : null}
      </div>
    </MemoryRouter>
  );
}

function ClaimDialog({
  canAssign,
  onAssign,
  onKeep,
}: {
  canAssign: boolean;
  onAssign: () => void;
  onKeep: () => void;
}) {
  return (
    <div className="focus-desktop-auth">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onAssign();
        }}
      >
        <h2>Assign local logs?</h2>
        <p>Focus logs saved on this computer before sign-in are separate from this account.</p>
        <div className="actions">
          <button type="submit" disabled={!canAssign}>
            Assign to this account
          </button>
          <button type="button" className="secondary" onClick={onKeep}>
            Keep separate
          </button>
        </div>
      </form>
    </div>
  );
}

function AuthDialog({ onClose }: { onClose: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const signIn = async () => {
    setBusy(true);
    setError(null);
    const { error: authError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setBusy(false);
    if (authError) {
      setError(authError.message);
      return;
    }
    onClose();
  };

  const signInGoogle = async () => {
    setBusy(true);
    setError(null);
    const redirectTo = 'http://127.0.0.1:47321/auth/callback';
    const { data, error: authError } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { skipBrowserRedirect: true, redirectTo },
    });
    if (authError || !data.url) {
      setBusy(false);
      setError(authError?.message ?? 'Google sign-in did not start.');
      return;
    }
    const captured = invoke<string>('capture_oauth');
    await openUrl(data.url);
    try {
      const callback = await captured;
      const code = new URL(callback).searchParams.get('code');
      if (!code) throw new Error('Google sign-in was cancelled.');
      const exchanged = await supabase.auth.exchangeCodeForSession(code);
      if (exchanged.error) throw exchanged.error;
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="focus-desktop-auth">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void signIn();
        }}
      >
        <h2>Sign in</h2>
        <label htmlFor="focus-email">Email</label>
        <input id="focus-email" type="email" value={email} autoComplete="username" onChange={(event) => setEmail(event.target.value)} />
        <label htmlFor="focus-password">Password</label>
        <input
          id="focus-password"
          type="password"
          value={password}
          autoComplete="current-password"
          onChange={(event) => setPassword(event.target.value)}
        />
        {error ? <p>{error}</p> : null}
        <div className="actions">
          <button type="submit" disabled={busy || !email.trim() || !password}>
            Sign in
          </button>
          <button type="button" className="secondary" disabled={busy} onClick={() => void signInGoogle()}>
            Continue with Google
          </button>
          <button type="button" className="secondary" onClick={onClose}>
            Not now
          </button>
        </div>
        <div className="links">
          <button type="button" onClick={() => void openUrl(`${webOrigin}/signin`)}>
            Create an account
          </button>
          <button type="button" onClick={() => void openUrl(`${webOrigin}/signin`)}>
            Forgot password
          </button>
        </div>
      </form>
    </div>
  );
}
