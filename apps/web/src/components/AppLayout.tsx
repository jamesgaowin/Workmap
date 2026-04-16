import { useCallback, useEffect, useState } from 'react';
import { Navigate, Outlet, useNavigate } from 'react-router-dom';
import { ConfigProvider, Spin } from 'antd';
import enUS from 'antd/es/locale/en_US';
import type { Session } from '@supabase/supabase-js';
import { WorkspaceProvider, type WorkspaceSummary } from '@/context/WorkspaceContext';
import { TaskDrawerProvider } from '@/context/TaskDrawerContext';
import { TaskDetailDrawer } from '@/components/TaskDetailDrawer';
import { ensureDefaultWorkspace } from '@/lib/auth-helpers';
import { fetchUserWorkspaces, setDefaultWorkspace } from '@/lib/workspace-registry';
import { supabase } from '@/lib/supabase';
import { Pc40NavHeader, type AlertPreview } from '@/components/pc40/Pc40NavHeader';

export function AppLayout() {
  const navigate = useNavigate();
  const [session, setSession] = useState<Session | null>(null);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const [recentAlerts, setRecentAlerts] = useState<AlertPreview[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshRecentAlerts = useCallback(async (uid: string, wid: string) => {
    const { data, error } = await supabase
      .from('user_alert_feed')
      .select('id, subject, issued_at, seen_at')
      .eq('recipient_user_id', uid)
      .or(`workspace_id.eq.${wid},workspace_id.is.null`)
      .order('issued_at', { ascending: false })
      .limit(5);
    if (!error && data) setRecentAlerts(data as AlertPreview[]);
  }, []);

  const refreshAlertCount = useCallback(async (uid: string, wid: string) => {
    const { count, error } = await supabase
      .from('user_alert_feed')
      .select('id', { count: 'exact', head: true })
      .eq('recipient_user_id', uid)
      .or(`workspace_id.eq.${wid},workspace_id.is.null`)
      .is('seen_at', null);
    if (!error && count != null) setUnreadAlerts(count);
    await refreshRecentAlerts(uid, wid);
  }, [refreshRecentAlerts]);

  const loadWorkspacesForUser = useCallback(async (userId: string) => {
    const list = await fetchUserWorkspaces(userId);
    setWorkspaces(list);
    return list;
  }, []);

  const bootSession = useCallback(
    async (s: Session) => {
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
      await loadWorkspacesForUser(s.user.id);
      await refreshAlertCount(s.user.id, wid);
    },
    [loadWorkspacesForUser, refreshAlertCount],
  );

  useEffect(() => {
    let cancelled = false;

    const boot = async () => {
      setLoadError(null);
      const {
        data: { session: s },
      } = await supabase.auth.getSession();
      if (cancelled) return;
      if (!s) {
        setSession(null);
        setWorkspaceId(null);
        setWorkspaces([]);
        setLoading(false);
        return;
      }
      setSession(s);
      try {
        await bootSession(s);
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
        setWorkspaces([]);
        navigate('/signin', { replace: true });
        return;
      }
      setSession(s);
      setLoading(true);
      void bootSession(s)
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
  }, [navigate, bootSession]);

  const signOut = async () => {
    await supabase.auth.signOut();
    navigate('/signin', { replace: true });
  };

  const switchWorkspace = useCallback(
    async (nextId: string) => {
      if (!session?.user?.id) return;
      await setDefaultWorkspace(session.user.id, nextId);
      setWorkspaceId(nextId);
      await loadWorkspacesForUser(session.user.id);
      await refreshAlertCount(session.user.id, nextId);
      navigate('/app/projects', { replace: true });
    },
    [session?.user?.id, loadWorkspacesForUser, navigate, refreshAlertCount],
  );

  const refreshWorkspaces = useCallback(async () => {
    if (!session?.user?.id || !workspaceId) return;
    await loadWorkspacesForUser(session.user.id);
    await refreshAlertCount(session.user.id, workspaceId);
  }, [session?.user?.id, workspaceId, loadWorkspacesForUser, refreshAlertCount]);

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
      <WorkspaceProvider
        value={{
          session,
          workspaceId,
          workspaces,
          switchWorkspace,
          refreshWorkspaces,
        }}
      >
        <TaskDrawerProvider>
          <div className="ant4-pc pc40-app-chrome">
            <Pc40NavHeader
              session={session}
              workspaces={workspaces}
              currentWorkspaceId={workspaceId}
              onSwitchWorkspace={switchWorkspace}
              onSignOut={signOut}
              unreadAlerts={unreadAlerts}
              onAlertsOpened={() => void refreshAlertCount(session.user.id, workspaceId)}
              recentAlerts={recentAlerts}
              onRefreshRecentAlerts={() => void refreshRecentAlerts(session.user.id, workspaceId)}
            />
            <main className="pc40-content">
              <div className="pc40-app-shell-main">
                <Outlet />
              </div>
            </main>
          </div>
          <TaskDetailDrawer />
        </TaskDrawerProvider>
      </WorkspaceProvider>
    </ConfigProvider>
  );
}
