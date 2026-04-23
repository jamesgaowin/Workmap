import type { ReactNode } from 'react';
import cn from 'classnames';
import { formatSidebarCount } from '@/lib/format-count';
import {
  AppstoreOutlined,
  PlusOutlined,
  StarOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';

/**
 * Static left rail matching the archived Aim.link desktop app `pages/project/index.jsx` (LeftDrawer + SideMenu + Archived row).
 * Collapse control: `left.drawer/index.scss` (`.ant4-drawer-collapse`).
 * Sidebar rows: `components/common/side.menu/index.scss`.
 */
export type ProjectMenuKey = 'participating' | 'owned' | 'managed' | 'starred' | 'all' | 'archived';

export type ProjectLeftRailProps = {
  open: boolean;
  onToggleOpen: () => void;
  selected: ProjectMenuKey;
  onSelect: (key: ProjectMenuKey) => void;
  archivedCount: number;
  onNewProject: () => void;
  newProjectDisabled?: boolean;
};

const ITEMS: { key: Exclude<ProjectMenuKey, 'archived'>; title: string; icon: ReactNode }[] = [
  { key: 'participating', title: 'Participating', icon: <TeamOutlined className="ant4-sidebar-menu-icon" /> },
  { key: 'owned', title: 'Owned', icon: <UserOutlined className="ant4-sidebar-menu-icon" /> },
  { key: 'managed', title: 'Managed', icon: <FolderOutlined className="ant4-sidebar-menu-icon" /> },
  { key: 'starred', title: 'Starred', icon: <StarOutlined className="ant4-sidebar-menu-icon" /> },
  { key: 'all', title: 'All Projects', icon: <AppstoreOutlined className="ant4-sidebar-menu-icon" /> },
];

export function ProjectLeftRail({
  open,
  onToggleOpen,
  selected,
  onSelect,
  archivedCount,
  onNewProject,
  newProjectDisabled,
}: ProjectLeftRailProps) {
  return (
    <div className={cn('ant4-drawer', 'ant4-drawer-static', !open && 'ant4-drawer-hidden')}>
      <button
        type="button"
        className="ant4-drawer-collapse"
        onClick={onToggleOpen}
        title={open ? 'Collapse sidebar' : 'Expand sidebar'}
        aria-expanded={open}
      >
        <span className="ant4-drawer-collapse-icon" aria-hidden>
          ‹
        </span>
      </button>
      <div className="ant4-drawer-static-panel">
        <div className="ant4-project-left">
          <div className="aimlink-sidebar-hero">
            <button
              type="button"
              className="aimlink-sidebar-hero-cta"
              disabled={newProjectDisabled}
              aria-label={newProjectDisabled ? 'New Project unavailable in archived view' : 'New Project'}
              title={
                newProjectDisabled
                  ? 'Create is unavailable in archived view (structure placeholder).'
                  : 'Create a new project'
              }
              onClick={onNewProject}
            >
              <PlusOutlined aria-hidden />
              <span>New Project</span>
            </button>
          </div>
          <nav className="ant4-sidebar" aria-label="Project views">
            <ul className="ant4-sidebar-wrapper">
              {ITEMS.map((item) => (
                <li
                  key={item.key}
                  className={cn('ant4-sidebar-menu', selected === item.key && 'ant4-sidebar-menu-selected')}
                >
                  <div
                    className="ant4-sidebar-menu-wrapper"
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelect(item.key)}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        onSelect(item.key);
                      }
                    }}
                  >
                    {item.icon}
                    <div className="ant4-sidebar-menu-title ant4-ellipsis">{item.title}</div>
                  </div>
                </li>
              ))}
            </ul>
            <div className="ant4-sidebar-wrapper">
              <div
                className={cn(
                  'ant4-sidebar-menu',
                  selected === 'archived' && 'ant4-sidebar-menu-selected',
                )}
              >
                <div
                  className="ant4-sidebar-menu-wrapper"
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelect('archived')}
                  onKeyDown={(ev) => {
                    if (ev.key === 'Enter' || ev.key === ' ') {
                      ev.preventDefault();
                      onSelect('archived');
                    }
                  }}
                >
                  <FolderOpenOutlined className="ant4-sidebar-menu-icon" />
                  <div className="ant4-sidebar-menu-title ant4-ellipsis">Archived Projects</div>
                  <div className="ant4-sidebar-menu-txt ant4-sidebar-menu-badge">
                    {formatSidebarCount(archivedCount)}
                  </div>
                </div>
              </div>
            </div>
          </nav>
        </div>
      </div>
    </div>
  );
}
