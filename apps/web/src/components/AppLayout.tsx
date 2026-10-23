import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { NavigateFunction, NavigateOptions, To } from 'react-router-dom';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ConfigProvider, Spin } from 'antd';
import enUS from 'antd/es/locale/en_US';
import type { AuthChangeEvent, Session } from '@supabase/supabase-js';
import {
  WorkspaceProvider,
  type WorkspaceContextValue,
  type WorkspaceSummary,
} from '@/context/WorkspaceContext';
import { TaskDrawerProvider } from '@/context/TaskDrawerContext';
import { FocusTimerProvider } from '@/context/FocusTimerContext';
import { FocusTimerChrome } from '@/components/focus-timer/FocusTimerChrome';
import { TaskDetailDrawer } from '@/components/TaskDetailDrawer';
import {
  repairInvalidDefaultWorkspaceProfile,
  shouldOpenWorkspaceOrganization,
} from '@/lib/workspace-gate';
import { fetchUserWorkspaces, setDefaultWorkspace } from '@/lib/workspace-registry';
import { supabase } from '@/lib/supabase';
import { toErrorMessage } from '@/lib/supabase-error';
import { AppNavHeader, type AlertPreview } from '@/components/app-chrome/AppNavHeader';
import { LEGACY_APP_DOCUMENT_TITLE } from '@/lib/document-meta';
import {
  effectiveTodoNavEnabled,
  parseWorkspaceFeatureNav,
  parseWorkspaceWorkMapAiEnabled,
  type V2FeatureNav,
} from '@/lib/workspace-preferences';

function profileSelectMissingPreferencesColumn(err: { message?: string } | null): boolean {
  const m = (err?.message ?? '').toLowerCase();
  return (
    m.includes('preferences') &&
    (m.includes('does not exist') || m.includes('schema cache') || m.includes('could not find'))
  );
}

function firstAllowedAppPath(fn: V2FeatureNav): string {
  if (effectiveTodoNavEnabled(fn)) return '/app/todo';
  if (fn.projects) return '/app/projects';
  if (fn.activity) return '/app/activity';
  if (fn.projectMap) return '/app/work-map';
  return '/app/settings/team';
}

function pathViolatesFeatureNav(pathname: string, fn: V2FeatureNav): boolean {
  if (pathname.startsWith('/app/todo') || pathname.startsWith('/app/tasks')) {
    return !effectiveTodoNavEnabled(fn);
  }
  if (pathname.startsWith('/app/projects')) return !fn.projects;
  if (pathname.startsWith('/app/activity')) return !fn.activity;
  if (pathname.startsWith('/app/work-map')) return !fn.projectMap;
  return false;
}

export function AppLayout() {
  const navigate = useNavigate();
  /** Under BrowserRouter, `useNavigate()` returns a new function when `pathname` changes, which would break `useCallback` deps and `AppNavHeader` memo. */
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const stableNavigate = useCallback((to: To | number, options?: NavigateOptions) => {
    if (typeof to === 'number') navigateRef.current(to);
    else navigateRef.current(to, options);
  }, []) as NavigateFunction;
  const location = useLocation();
  const [session, setSession] = useState<Session | null>(null);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [featureNav, setFeatureNav] = useState<V2FeatureNav>(() => parseWorkspaceFeatureNav({}));
  const [workMapAiEnabled, setWorkMapAiEnabled] = useState(true);
  const [userPreferences, setUserPreferences] = useState<Record<string, unknown> | null>(null);
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const [recentAlerts, setRecentAlerts] = useState<AlertPreview[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  /** Last authed user id — used to treat duplicate `SIGNED_IN` as a soft session sync (tab resume). */
  const sessionUserIdRef = useRef<string | null>(null);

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

  const refreshWorkspaceFlags = useCallback(async (wid: string) => {
    const { data: ws, error } = await supabase
      .from('workspaces')
      .select('preferences')
      .eq('id', wid)
      .maybeSingle();
    if (error) throw error;
    setFeatureNav(parseWorkspaceFeatureNav(ws?.preferences));
    setWorkMapAiEnabled(parseWorkspaceWorkMapAiEnabled(ws?.preferences));
  }, []);

  const refreshUserPreferences = useCallback(async (uid: string) => {
    let row = await supabase.from('user_profiles').select('preferences').eq('id', uid).maybeSingle();
    if (row.error && profileSelectMissingPreferencesColumn(row.error)) {
      setUserPreferences({});
      return;
    }
    if (row.error) throw row.error;
    const p = row.data?.preferences;
    setUserPreferences(p && typeof p === 'object' && !Array.isArray(p) ? (p as Record<string, unknown>) : {});
  }, []);

  const bootSession = useCallback(
    async (s: Session): Promise<boolean> => {
      await repairInvalidDefaultWorkspaceProfile(s.user.id);
      if (await shouldOpenWorkspaceOrganization(s.user.id)) {
        navigateRef.current('/organization', { replace: true });
        return true;
      }
      let prof:
        | { default_workspace_id: string | null; preferences?: unknown }
        | null
        | undefined;
      {
        const r1 = await supabase
          .from('user_profiles')
          .select('default_workspace_id, preferences')
          .eq('id', s.user.id)
          .maybeSingle();
        if (r1.error && profileSelectMissingPreferencesColumn(r1.error)) {
          const r2 = await supabase
            .from('user_profiles')
            .select('default_workspace_id')
            .eq('id', s.user.id)
            .maybeSingle();
          if (r2.error) throw r2.error;
          prof = r2.data ? { ...r2.data, preferences: {} } : null;
        } else {
          if (r1.error) throw r1.error;
          prof = r1.data;
        }
      }
      const wid = prof?.default_workspace_id;
      if (!wid) throw new Error('No default workspace. Try signing out and back in.');
      const p = prof?.preferences;
      setUserPreferences(p && typeof p === 'object' && !Array.isArray(p) ? (p as Record<string, unknown>) : {});
      setWorkspaceId(wid);
      await refreshWorkspaceFlags(wid);
      await loadWorkspacesForUser(s.user.id);
      await refreshAlertCount(s.user.id, wid);
      return false;
    },
    [loadWorkspacesForUser, refreshAlertCount, refreshWorkspaceFlags],
  );

  useEffect(() => {
    let cancelled = false;
    let removeAuthListener: (() => void) | null = null;

    const runFullBoot = async (opts?: { showSpinner?: boolean }) => {
      const showSpinner = opts?.showSpinner ?? true;
      if (showSpinner) setLoading(true);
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
        sessionUserIdRef.current = null;
        return;
      }
      setSession(s);
      try {
        await bootSession(s);
      } catch (e) {
        if (!cancelled) {
          setLoadError(toErrorMessage(e, 'Failed to load workspace.'));
          setWorkspaceId(null);
        }
      } finally {
        // Always clear: `bootSession` may `navigate` to `/organization` (unmount) or hang; skipping this
        // left `loading` true and trapped users under Ant Design Spin after BFCache/back navigation.
        if (!cancelled) {
          setLoading(false);
          sessionUserIdRef.current = s.user.id;
        }
      }
    };

    const onPageShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      if (!window.location.pathname.startsWith('/app')) return;
      // BFCache restore: re-sync React session state; do not re-run workspace boot (avoids subtree churn).
      void (async () => {
        const {
          data: { session: s },
        } = await supabase.auth.getSession();
        if (!cancelled && s) {
          setSession(s);
          sessionUserIdRef.current = s.user.id;
        }
      })();
    };
    window.addEventListener('pageshow', onPageShow);

    const attachAuthListener = () => {
      const { data } = supabase.auth.onAuthStateChange((event: AuthChangeEvent, s) => {
        if (!s) {
          if (event !== 'SIGNED_OUT') return;
          setSession(null);
          setWorkspaceId(null);
          setWorkspaces([]);
          setLoading(false);
          sessionUserIdRef.current = null;
          navigateRef.current('/signin', { replace: true });
          return;
        }

        // Tab resume / token rotation / duplicate sign-in for same user:
        // only update session in React — do NOT toggle global `loading` (would unmount `/app` and reset pages).
        if (
          event === 'TOKEN_REFRESHED' ||
          event === 'USER_UPDATED' ||
          event === 'INITIAL_SESSION' ||
          (event === 'SIGNED_IN' && s.user.id === sessionUserIdRef.current)
        ) {
          setSession(s);
          sessionUserIdRef.current = s.user.id;
          return;
        }

        void runFullBoot({ showSpinner: true });
      });
      removeAuthListener = () => data.subscription.unsubscribe();
    };

    void (async () => {
      await runFullBoot({ showSpinner: true });
      if (cancelled) return;
      attachAuthListener();
    })();

    return () => {
      cancelled = true;
      removeAuthListener?.();
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [bootSession]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    navigateRef.current('/signin', { replace: true });
  }, []);

  const switchWorkspace = useCallback(
    async (nextId: string) => {
      if (!session?.user?.id) return;
      await setDefaultWorkspace(session.user.id, nextId);
      setWorkspaceId(nextId);
      await refreshWorkspaceFlags(nextId);
      await loadWorkspacesForUser(session.user.id);
      await refreshAlertCount(session.user.id, nextId);
      navigateRef.current('/app/projects', { replace: true });
    },
    [session?.user?.id, loadWorkspacesForUser, refreshAlertCount, refreshWorkspaceFlags],
  );

  const refreshWorkspaces = useCallback(async () => {
    if (!session?.user?.id || !workspaceId) return;
    await loadWorkspacesForUser(session.user.id);
    await refreshAlertCount(session.user.id, workspaceId);
  }, [session?.user?.id, workspaceId, loadWorkspacesForUser, refreshAlertCount]);

  const refreshWorkspaceFlagsForContext = useCallback(async () => {
    if (workspaceId) await refreshWorkspaceFlags(workspaceId);
  }, [workspaceId, refreshWorkspaceFlags]);

  const refreshUserPreferencesForContext = useCallback(async () => {
    if (session?.user?.id) await refreshUserPreferences(session.user.id);
  }, [session?.user?.id, refreshUserPreferences]);

  const onHeaderAlertsOpened = useCallback(() => {
    if (!session?.user?.id || !workspaceId) return;
    void refreshAlertCount(session.user.id, workspaceId);
  }, [session?.user?.id, workspaceId, refreshAlertCount]);

  const onHeaderRefreshRecentAlerts = useCallback(() => {
    if (!session?.user?.id || !workspaceId) return;
    void refreshRecentAlerts(session.user.id, workspaceId);
  }, [session?.user?.id, workspaceId, refreshRecentAlerts]);

  useEffect(() => {
    if (session) {
      document.title = LEGACY_APP_DOCUMENT_TITLE;
    }
  }, [session]);

  const workspaceContextValue = useMemo((): WorkspaceContextValue | undefined => {
    if (!session || !workspaceId) return undefined;
    return {
      session,
      workspaceId,
      workspaces,
      featureNav,
      workMapAiEnabled,
      userPreferences,
      switchWorkspace,
      refreshWorkspaces,
      refreshWorkspaceFlags: refreshWorkspaceFlagsForContext,
      refreshUserPreferences: refreshUserPreferencesForContext,
    };
  }, [
    session,
    workspaceId,
    workspaces,
    featureNav,
    workMapAiEnabled,
    userPreferences,
    switchWorkspace,
    refreshWorkspaces,
    refreshWorkspaceFlagsForContext,
    refreshUserPreferencesForContext,
  ]);

  useEffect(() => {
    if (loading || !session?.user || !workspaceId || loadError) return;
    if (location.pathname.startsWith('/app/onboarding')) return;
    if (
      location.pathname.startsWith('/app/settings') ||
      location.pathname.startsWith('/app/search') ||
      location.pathname.startsWith('/app/messages')
    ) {
      return;
    }
    if (pathViolatesFeatureNav(location.pathname, featureNav)) {
      navigateRef.current(firstAllowedAppPath(featureNav), { replace: true });
    }
  }, [loading, session, workspaceId, loadError, location.pathname, featureNav]);

  useLayoutEffect(() => {
    const el = document.getElementById('main-content');
    if (el) el.scrollTop = 0;
  }, [location.pathname]);

  if (loading) {
    return (
      <div className="aimlink-web-app-spin">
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
        <p className="aimlink-app-boot-error max-w-md text-center text-sm">
          {loadError ?? 'Workspace unavailable.'}
        </p>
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
      <WorkspaceProvider value={workspaceContextValue!}>
        <FocusTimerProvider role="main" workspaceId={workspaceId} userId={session?.user.id ?? null}>
        <TaskDrawerProvider>
          <div className="aimlink-pc aimlink-web-app-chrome">
            <a href="#main-content" className="aimlink-web-skip-to-content">
              Skip to content
            </a>
            <AppNavHeader
              appNavigate={stableNavigate}
              session={session}
              workspaces={workspaces}
              currentWorkspaceId={workspaceId}
              featureNav={featureNav}
              onSwitchWorkspace={switchWorkspace}
              onSignOut={signOut}
              unreadAlerts={unreadAlerts}
              onAlertsOpened={onHeaderAlertsOpened}
              recentAlerts={recentAlerts}
              onRefreshRecentAlerts={onHeaderRefreshRecentAlerts}
            />
            <main id="main-content" className="aimlink-web-content" tabIndex={-1}>
              <div className="aimlink-web-app-shell-main">
                <Outlet />
              </div>
            </main>
          </div>
          <TaskDetailDrawer />
          <FocusTimerChrome />
        </TaskDrawerProvider>
        </FocusTimerProvider>
      </WorkspaceProvider>
    </ConfigProvider>
  );
}
