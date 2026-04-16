import type { ReactNode } from 'react';
import cn from 'classnames';
import { AppstoreOutlined, TeamOutlined, UserOutlined } from '@ant-design/icons';

export type TasksMenuKey = 'mine' | 'participating' | 'workspace';

export type TasksLeftRailProps = {
  open: boolean;
  onToggleOpen: () => void;
  selected: TasksMenuKey;
  onSelect: (key: TasksMenuKey) => void;
};

const ITEMS: { key: TasksMenuKey; title: string; icon: ReactNode }[] = [
  { key: 'mine', title: 'My assignments', icon: <UserOutlined className="ant4-sidebar-menu-icon" /> },
  {
    key: 'participating',
    title: 'Participating',
    icon: <TeamOutlined className="ant4-sidebar-menu-icon" />,
  },
  { key: 'workspace', title: 'All visible', icon: <AppstoreOutlined className="ant4-sidebar-menu-icon" /> },
];

export function TasksLeftRail({ open, onToggleOpen, selected, onSelect }: TasksLeftRailProps) {
  return (
    <div className={cn('ant4-drawer', 'ant4-drawer-static', !open && 'ant4-drawer-hidden')}>
      <button
        type="button"
        className="ant4-drawer-collapse"
        onClick={onToggleOpen}
        title={open ? 'Collapse navigation' : 'Expand navigation'}
        aria-expanded={open}
      >
        <span className="ant4-drawer-collapse-icon" aria-hidden>
          ‹
        </span>
      </button>
      <div className="ant4-drawer-static-panel">
        <div className="ant4-project-left">
          <nav className="ant4-sidebar" aria-label="Task views">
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
          </nav>
        </div>
      </div>
    </div>
  );
}
