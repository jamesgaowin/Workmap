import { useCallback, useEffect, useState } from 'react';
import { Navigate, Outlet, useNavigate } from 'react-router-dom';
import { ConfigProvider, Spin } from 'antd';
import enUS from 'antd/es/locale/en_US';
import type { Session } from '@supabase/supabase-js';
import { WorkspaceProvider } from '@/context/WorkspaceContext';
import { ensureDefaultWorkspace } from '@/lib/auth-helpers';
import { supabase } from '@/lib/supabase';
import { Pc40NavHeader } from '@/components/pc40/Pc40NavHeader';

export function AppLayout() {
  const navigate = useNavigate();
  const [session, setSession] = useState<Session | null>(null);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshWorkspace = useCallback(async (s: Session) => {
    await ensureDefaultWorkspace(s.user.id);
    const { data: prof, error } = await supabase
      .from('user_profiles')
      .select('default_workspace_id')
      .eq('id', s.user.id)
      .maybeSingle();

    if (error) throw error;
    const wid = prof?.default_workspace_id;
    if (!wid) throw new Error('No default workspace. Try signing out and back in.');
    setWorkspaceId(wid);
  }, []);

  useEffect(() => {
    let cancelled = false;

    const boot = async () => {
      setLoadError(null);
      const { data: { session: s } } = await supabase.auth.getSession();
      if (cancelled) return;
      if (!s) {
        setSession(null);
        setWorkspaceId(null);
        setLoading(false);
        return;
      }
      setSession(s);
      try {
        await refreshWorkspace(s);
      } catch (e) {
        if (!cancelled) {
          setLoadError(e instanceof Error ? e.message : 'Failed to load workspace.');
          setWorkspaceId(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void boot();

    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      if (!s) {
        setSession(null);
        setWorkspaceId(null);
        navigate('/signin', { replace: true });
        return;
      }
      setSession(s);
      setLoading(true);
      void refreshWorkspace(s)
        .catch((e) => {
          setLoadError(e instanceof Error ? e.message : 'Failed to load workspace.');
          setWorkspaceId(null);
        })
        .finally(() => setLoading(false));
    });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [navigate, refreshWorkspace]);

  const signOut = async () => {
    await supabase.auth.signOut();
    navigate('/signin', { replace: true });
  };

  if (loading) {
    return (
      <div className="pc40-app-spin">
        <Spin size="large" />
      </div>
    );
  }

  if (!session) {
    return <Navigate to="/signin" replace />;
  }

  if (loadError || !workspaceId) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-neutral-100 px-4">
        <p className="max-w-md text-center text-sm text-red-600">{loadError ?? 'Workspace unavailable.'}</p>
        <button
          type="button"
          onClick={signOut}
          className="rounded bg-neutral-200 px-4 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-300"
        >
          Sign out
        </button>
      </div>
    );
  }

  return (
    <ConfigProvider locale={enUS}>
      <WorkspaceProvider value={{ session, workspaceId, refreshWorkspace: () => refreshWorkspace(session) }}>
        <div className="ant4-pc pc40-app-chrome">
          <Pc40NavHeader session={session} onSignOut={signOut} />
          <main className="pc40-content">
            <div className="pc40-app-shell-main">
              <Outlet />
            </div>
          </main>
        </div>
      </WorkspaceProvider>
    </ConfigProvider>
  );
}
