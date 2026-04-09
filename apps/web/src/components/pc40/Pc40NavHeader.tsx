import { Link, NavLink } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import { AppstoreOutlined, BarChartOutlined, LogoutOutlined, ProjectOutlined } from '@ant-design/icons';
import { Dropdown, Menu } from 'antd';

/**
 * Structural shell matching saas-pc4.0 `layouts/header/index.jsx` + child layout classes.
 * Source styles: aim.link/saas-pc4.0/src/layouts/header/index.scss
 */
export type Pc40NavHeaderProps = {
  session: Session;
  onSignOut: () => void | Promise<void>;
};

export function Pc40NavHeader({ session, onSignOut }: Pc40NavHeaderProps) {
  return (
    <header className="ant4-app-chrome-header">
      <div className="ant4-header">
        <div className="ant4-header-left">
          <Link to="/app/projects" className="ant4-header-left-brand">
            aim.link
          </Link>
        </div>
        <nav className="ant4-header-nav" aria-label="Main">
          <NavLink
            to="/app/projects"
            className={({ isActive }) =>
              `ant4-header-nav-menu${isActive ? ' ant4-header-nav-menu-act' : ''}`
            }
            end={false}
          >
            <span className="ant4-header-nav-menu-child">
              <ProjectOutlined className="ant4-header-nav-menu-icon" aria-hidden />
              Projects
            </span>
          </NavLink>
          <span
            className="ant4-header-nav-menu ant4-header-nav-menu--disabled"
            title="Planned parity with PC 4.0 task views"
          >
            <span className="ant4-header-nav-menu-child">
              <AppstoreOutlined className="ant4-header-nav-menu-icon" aria-hidden />
              Tasks
            </span>
          </span>
          <span
            className="ant4-header-nav-menu ant4-header-nav-menu--disabled"
            title="Planned parity with PC 4.0 statistics"
          >
            <span className="ant4-header-nav-menu-child">
              <BarChartOutlined className="ant4-header-nav-menu-icon" aria-hidden />
              Statistics
            </span>
          </span>
        </nav>
        <div className="ant4-header-right">
          <Dropdown
            overlay={
              <Menu
                onClick={({ key, domEvent }) => {
                  domEvent?.preventDefault();
                  if (key === 'logout') void onSignOut();
                }}
              >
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
}
