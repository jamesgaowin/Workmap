import { memo, useMemo, useState } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { Link, NavLink } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import {
  AppstoreOutlined,
  BellOutlined,
  BookOutlined,
  CheckSquareOutlined,
  ClusterOutlined,
  DownOutlined,
  QuestionCircleOutlined,
  LineChartOutlined,
  LogoutOutlined,
  MessageOutlined,
  ProjectOutlined,
  SearchOutlined,
  SettingOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import { Badge, Dropdown, Input, Menu } from 'antd';
import type { WorkspaceSummary } from '@/context/WorkspaceContext';
import type { V2FeatureNav } from '@/lib/workspace-preferences';
import headerLogoSvg from '@/assets/web-shell/logo-header.svg';

const HELP_URL = 'https://alidocs.dingtalk.com/i/p/w0oXW58Z166NQG1J';

export type AlertPreview = {
  id: string;
  subject: string;
  issued_at: string;
  seen_at: string | null;
};

export type AppNavHeaderProps = {
  /** Stable imperative navigation from {@link AppLayout} so this header does not subscribe to `useNavigate()` (which re-runs every pathname change under `BrowserRouter`). */
  appNavigate: NavigateFunction;
  session: Session;
  workspaces: WorkspaceSummary[];
  currentWorkspaceId: string;
  featureNav: V2FeatureNav;
  onSwitchWorkspace: (id: string) => void | Promise<void>;
  onSignOut: () => void | Promise<void>;
  unreadAlerts: number;
  onAlertsOpened: () => void;
  recentAlerts: AlertPreview[];
  onRefreshRecentAlerts: () => void | Promise<void>;
};

/**
 * Main chrome: primary nav for retained v2 modules (English only), workspace switcher, alerts, settings entry.
 * Memoized so route changes under {@link Outlet} do not re-render the global header when props are unchanged.
 * Imperative navigation is passed as {@link AppNavHeaderProps.appNavigate} so this module does not call `useNavigate()` (which would subscribe to pathname and force a full header render on every tab switch).
 */
export const AppNavHeader = memo(function AppNavHeader({
  appNavigate: navigate,
  session,
  workspaces,
  currentWorkspaceId,
  featureNav,
  onSwitchWorkspace,
  onSignOut,
  unreadAlerts,
  onAlertsOpened,
  recentAlerts,
  onRefreshRecentAlerts,
}: AppNavHeaderProps) {
  const [searchQ, setSearchQ] = useState('');
  const moreMenu = useMemo(
    () => (
      <Menu onClick={({ key }) => navigate(String(key))}>
        <Menu.Item key="/app/messages" icon={<MessageOutlined />}>
          Messages
        </Menu.Item>
        <Menu.Item key="/app/search" icon={<SearchOutlined />}>
          Search
        </Menu.Item>
        <Menu.Item key="/app/settings/team" icon={<SettingOutlined />}>
          Settings
        </Menu.Item>
        <Menu.Item key="/app/project-map" icon={<ClusterOutlined />}>
          Project map
        </Menu.Item>
      </Menu>
    ),
    [navigate],
  );

  return (
    <header className="ant4-app-chrome-header">
      <div className="ant4-header">
        <div className="ant4-header-left">
          <Link to="/app/todo" className="ant4-header-left-brand" aria-label="aim.link home">
            <img src={headerLogoSvg} alt="" className="ant4-header-left-brand-logo" />
          </Link>
        </div>
        <nav className="ant4-header-nav" aria-label="Main">
          {featureNav.todo ? (
            <NavLink
              to="/app/todo"
              className={({ isActive }) =>
                `ant4-header-nav-menu${isActive ? ' ant4-header-nav-menu-act' : ''}`
              }
            >
              <span className="ant4-header-nav-menu-child">
                <CheckSquareOutlined className="ant4-header-nav-menu-icon" aria-hidden />
                Todo
              </span>
            </NavLink>
          ) : null}
          {featureNav.tasks ? (
            <NavLink
              to="/app/tasks"
              className={({ isActive }) =>
                `ant4-header-nav-menu${isActive ? ' ant4-header-nav-menu-act' : ''}`
              }
            >
              <span className="ant4-header-nav-menu-child">
                <AppstoreOutlined className="ant4-header-nav-menu-icon" aria-hidden />
                Task
              </span>
            </NavLink>
          ) : null}
          {featureNav.projects ? (
            <NavLink
              to="/app/projects"
              className={({ isActive }) =>
                `ant4-header-nav-menu${isActive ? ' ant4-header-nav-menu-act' : ''}`
              }
              end={false}
            >
              <span className="ant4-header-nav-menu-child">
                <ProjectOutlined className="ant4-header-nav-menu-icon" aria-hidden />
                Project
              </span>
            </NavLink>
          ) : null}
          {featureNav.activity ? (
            <NavLink
              to="/app/activity"
              className={({ isActive }) =>
                `ant4-header-nav-menu${isActive ? ' ant4-header-nav-menu-act' : ''}`
              }
            >
              <span className="ant4-header-nav-menu-child">
                <LineChartOutlined className="ant4-header-nav-menu-icon" aria-hidden />
                Timeline
              </span>
            </NavLink>
          ) : null}
          <Dropdown overlay={moreMenu} trigger={['click']} placement="bottomLeft">
            <button type="button" className="ant4-header-nav-menu">
              <span className="ant4-header-nav-menu-child">
                <span>More</span>
                <DownOutlined style={{ marginLeft: 6, fontSize: 11 }} />
              </span>
            </button>
          </Dropdown>
        </nav>
        <div className="ant4-header-right">
          <Input
            allowClear
            size="small"
            placeholder="Search…"
            prefix={<SearchOutlined />}
            className="ant4-header-search"
            style={{ width: 160 }}
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            onPressEnter={() => {
              const q = searchQ.trim();
              if (q) navigate(`/app/search?q=${encodeURIComponent(q)}`);
            }}
          />
          <button
            type="button"
            className="ant4-header-icon-btn"
            aria-label="Help"
            onClick={() => window.open(HELP_URL, '_blank', 'noopener,noreferrer')}
          >
            <QuestionCircleOutlined style={{ fontSize: 16 }} />
          </button>
          <button
            type="button"
            className="ant4-header-icon-btn"
            aria-label="Settings"
            onClick={() => navigate('/app/settings/team')}
          >
            <SettingOutlined style={{ fontSize: 16 }} />
          </button>
          <Dropdown
            onVisibleChange={(open) => {
              if (open) void onRefreshRecentAlerts();
            }}
            overlay={
              <Menu
                onClick={({ key }) => {
                  if (key === 'all' || String(key).startsWith('msg:')) navigate('/app/messages');
                  onAlertsOpened();
                }}
              >
                {recentAlerts.length === 0 ? (
                  <Menu.Item key="empty" disabled>
                    No recent notifications
                  </Menu.Item>
                ) : (
                  recentAlerts.map((a) => (
                    <Menu.Item key={`msg:${a.id}`}>
                      <span className={a.seen_at ? '' : 'font-medium'}>{a.subject}</span>
                      <div className="text-xs text-neutral-500">
                        {new Date(a.issued_at).toLocaleString()}
                      </div>
                    </Menu.Item>
                  ))
                )}
                <Menu.Divider />
                <Menu.Item key="all">Open message center</Menu.Item>
              </Menu>
            }
            placement="bottomRight"
          >
            <button type="button" className="ant4-header-icon-btn" aria-label="Messages">
              <Badge count={unreadAlerts} overflowCount={99} size="small">
                <BellOutlined style={{ fontSize: 18 }} />
              </Badge>
            </button>
          </Dropdown>
          <Dropdown
            overlay={
              <Menu
                onClick={({ key, domEvent }) => {
                  domEvent?.preventDefault();
                  if (key === 'logout') void onSignOut();
                  else if (key === 'org') navigate('/organization');
                  else if (key === 'manual') window.open(HELP_URL, '_blank', 'noopener,noreferrer');
                  else if (key.startsWith('ws:')) void onSwitchWorkspace(key.slice(3));
                  else if (key === 'settings-team') navigate('/app/settings/team');
                  else if (key === 'settings-members') navigate('/app/settings/members');
                  else if (key === 'settings-admins') navigate('/app/settings/admins');
                  else if (key === 'settings-org') navigate('/app/settings/org');
                  else if (key === 'settings-ka-people') navigate('/app/settings/ka-people');
                  else if (key === 'settings-tags') navigate('/app/settings/tags');
                  else if (key === 'settings-recycle') navigate('/app/settings/recycle');
                  else if (key === 'settings-project-access') navigate('/app/settings/project-access');
                  else if (key === 'settings-features') navigate('/app/settings/features');
                  else if (key === 'onboarding') navigate('/app/onboarding');
                }}
              >
                <Menu.ItemGroup title="Workspace">
                  {workspaces.map((w) => (
                    <Menu.Item key={`ws:${w.id}`} disabled={w.id === currentWorkspaceId}>
                      <SwapOutlined /> {w.name}
                      {w.id === currentWorkspaceId ? ' (current)' : ''}
                    </Menu.Item>
                  ))}
                  <Menu.Item key="org">Switch organization…</Menu.Item>
                </Menu.ItemGroup>
                <Menu.Item key="onboarding">New user tour</Menu.Item>
                <Menu.SubMenu key="settings" icon={<SettingOutlined />} title="Settings">
                  <Menu.Item key="settings-team">Team profile</Menu.Item>
                  <Menu.Item key="settings-members">Members & access</Menu.Item>
                  <Menu.Item key="settings-admins">Administrators</Menu.Item>
                  <Menu.Item key="settings-project-access">Project access</Menu.Item>
                  <Menu.Item key="settings-org">Org structure</Menu.Item>
                  <Menu.Item key="settings-ka-people">KA people</Menu.Item>
                  <Menu.Item key="settings-tags">Tags</Menu.Item>
                  <Menu.Item key="settings-features">Feature permissions</Menu.Item>
                  <Menu.Item key="settings-recycle">Recycle bin</Menu.Item>
                </Menu.SubMenu>
                <Menu.Item key="manual" icon={<BookOutlined />}>
                  Product manual
                </Menu.Item>
                <Menu.Item key="logout" icon={<LogoutOutlined />}>
                  Sign out
                </Menu.Item>
              </Menu>
            }
            placement="bottomRight"
            trigger={['click']}
          >
            <button type="button" className="ant4-header-user" aria-label="Account menu">
              <div className="ant4-header-user-avatar" aria-hidden>
                {(session.user.email ?? session.user.id).charAt(0).toUpperCase()}
              </div>
              <div className="ant4-header-user-info">
                <div className="ant4-header-user-name ant4-ellipsis">
                  {session.user.email ?? session.user.id}
                </div>
              </div>
            </button>
          </Dropdown>
        </div>
      </div>
    </header>
  );
});
