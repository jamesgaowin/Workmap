import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, Outlet, useNavigate } from 'react-router-dom';
import { ConfigProvider, Layout, Spin } from 'antd';
import enUS from 'antd/es/locale/en_US';
import type { Session } from '@supabase/supabase-js';
import { WorkspaceProvider } from '@/context/WorkspaceContext';
import { ensureDefaultWorkspace } from '@/lib/auth-helpers';
import { supabase } from '@/lib/supabase';

const { Header, Content } = Layout;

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
      <div className="flex min-h-screen items-center justify-center bg-neutral-100">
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
        <Layout className="min-h-screen bg-neutral-100">
          <Header className="flex h-14 items-center justify-between bg-white px-4 shadow-sm">
            <div className="flex items-center gap-6">
              <Link to="/app/projects" className="text-base font-medium text-neutral-900 hover:text-brand">
                aim.link
              </Link>
              <Link to="/app/projects" className="text-sm text-neutral-600 hover:text-brand">
                Projects
              </Link>
            </div>
            <div className="flex items-center gap-4">
              <span className="max-w-[200px] truncate text-sm text-neutral-600">
                {session.user.email ?? session.user.id}
              </span>
              <button
                type="button"
                onClick={signOut}
                className="rounded border border-neutral-300 bg-white px-3 py-1.5 text-sm text-neutral-800 hover:bg-neutral-50"
              >
                Sign out
              </button>
            </div>
          </Header>
          <Content className="p-6">
            <Outlet />
          </Content>
        </Layout>
      </WorkspaceProvider>
    </ConfigProvider>
  );
}
