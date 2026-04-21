import type { ReactNode } from 'react';
import cn from 'classnames';
import {
  AuditOutlined,
  CheckSquareOutlined,
  ProfileOutlined,
  UserSwitchOutlined,
} from '@ant-design/icons';

export type TodoNavKey = 'myTodo' | 'allTask' | 'todayAdd' | 'todayFinish';

export type TodoLeftRailProps = {
  open: boolean;
  onToggleOpen: () => void;
  selected: TodoNavKey;
  onSelect: (key: TodoNavKey) => void;
  counts: Partial<Record<TodoNavKey, number>>;
};

const ITEMS: { key: TodoNavKey; title: string; icon: ReactNode }[] = [
  {
    key: 'myTodo',
    title: 'My To-Do',
    icon: <CheckSquareOutlined className="ant4-sidebar-menu-icon aimlink-todo-rail-icon" />,
  },
  {
    key: 'allTask',
    title: 'Pending Execute',
    icon: <ProfileOutlined className="ant4-sidebar-menu-icon aimlink-todo-rail-icon" />,
  },
  {
    key: 'todayAdd',
    title: 'Pending Review',
    icon: <AuditOutlined className="ant4-sidebar-menu-icon aimlink-todo-rail-icon" />,
  },
  {
    key: 'todayFinish',
    title: 'Pending Assign',
    icon: <UserSwitchOutlined className="ant4-sidebar-menu-icon aimlink-todo-rail-icon" />,
  },
];

export function TodoLeftRail({ open, onToggleOpen, selected, onSelect, counts }: TodoLeftRailProps) {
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
          <nav className="ant4-sidebar" aria-label="To-do views">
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
                    <div className="ant4-sidebar-menu-txt">{counts[item.key] ?? ''}</div>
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
