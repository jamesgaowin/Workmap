import { useState, type ReactNode } from 'react';
import cn from 'classnames';
import {
  AppstoreOutlined,
  AuditOutlined,
  CheckSquareOutlined,
  ClockCircleOutlined,
  PlusOutlined,
  ProfileOutlined,
  UserOutlined,
  UserSwitchOutlined,
} from '@ant-design/icons';

export type TasksMenuKey =
  | 'mine'
  | 'pendingExecute'
  | 'pendingReview'
  | 'pendingAssign'
  | 'all'
  | 'createdToday'
  | 'completedToday'
  | 'overdue'
  | 'assignmentRecord';

export type TasksLeftRailProps = {
  open: boolean;
  onToggleOpen: () => void;
  selected: TasksMenuKey;
  onSelect: (key: TasksMenuKey) => void;
  onNewTask: () => void;
  /** Counts for **My Todo** group rows; omitted when the current view is not mine-scoped. */
  counts?: Partial<Record<TasksMenuKey, number>>;
};

const MY_TODO_CHILDREN: { key: TasksMenuKey; title: string; icon: ReactNode }[] = [
  {
    key: 'pendingExecute',
    title: 'Pending Execute',
    icon: <ProfileOutlined className="aimlink-sidebar-menu-icon" />,
  },
  {
    key: 'pendingReview',
    title: 'Pending Review',
    icon: <AuditOutlined className="aimlink-sidebar-menu-icon" />,
  },
  {
    key: 'pendingAssign',
    title: 'Pending Assign',
    icon: <UserSwitchOutlined className="aimlink-sidebar-menu-icon" />,
  },
];

const OTHER_ITEMS: { key: TasksMenuKey; title: string; icon: ReactNode }[] = [
  { key: 'all', title: 'All Tasks', icon: <AppstoreOutlined className="aimlink-sidebar-menu-icon" /> },
  {
    key: 'createdToday',
    title: 'Created Today',
    icon: <ClockCircleOutlined className="aimlink-sidebar-menu-icon" />,
  },
  {
    key: 'completedToday',
    title: 'Completed Today',
    icon: <CheckSquareOutlined className="aimlink-sidebar-menu-icon" />,
  },
  {
    key: 'overdue',
    title: 'Overdue Tasks',
    icon: <ClockCircleOutlined className="aimlink-sidebar-menu-icon" />,
  },
  {
    key: 'assignmentRecord',
    title: 'Assignment Record',
    icon: <CheckSquareOutlined className="aimlink-sidebar-menu-icon" />,
  },
];

function countSlot(key: TasksMenuKey, counts: Partial<Record<TasksMenuKey, number>> | undefined) {
  const n = counts?.[key];
  if (typeof n !== 'number') return null;
  return <div className="aimlink-sidebar-menu-txt">{n}</div>;
}

export function TasksLeftRail({ open, onToggleOpen, selected, onSelect, onNewTask, counts }: TasksLeftRailProps) {
  const [myTodoOpen, setMyTodoOpen] = useState(true);

  const row = (key: TasksMenuKey, title: string, icon: ReactNode, opts?: { nested?: boolean }) => (
    <li
      key={key}
      className={cn(
        'aimlink-sidebar-menu',
        selected === key && 'aimlink-sidebar-menu-selected',
        opts?.nested && 'aimlink-task-sidebar-menu--nested',
      )}
    >
      <div
        className="aimlink-sidebar-menu-wrapper"
        role="button"
        tabIndex={0}
        onClick={() => onSelect(key)}
        onKeyDown={(ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            onSelect(key);
          }
        }}
      >
        {icon}
        <div className="aimlink-sidebar-menu-title aimlink-ellipsis">{title}</div>
        {countSlot(key, counts)}
      </div>
    </li>
  );

  return (
    <div className={cn('aimlink-drawer', 'aimlink-drawer-static', !open && 'aimlink-drawer-hidden')}>
      <button
        type="button"
        className="aimlink-drawer-collapse"
        onClick={onToggleOpen}
        title={open ? 'Collapse navigation' : 'Expand navigation'}
        aria-expanded={open}
      >
        <span className="aimlink-drawer-collapse-icon" aria-hidden>
          ‹
        </span>
      </button>
      <div className="aimlink-drawer-static-panel">
        <div className="aimlink-project-left">
          <div className="aimlink-sidebar-hero">
            <button
              type="button"
              className="aimlink-sidebar-hero-cta"
              aria-label="New Task"
              title="Create a new task"
              onClick={onNewTask}
            >
              <PlusOutlined aria-hidden />
              <span>New Task</span>
            </button>
          </div>
          <nav className="aimlink-sidebar" aria-label="Todo views">
            <ul className="aimlink-sidebar-wrapper">
              <li
                className={cn(
                  'aimlink-sidebar-menu',
                  'aimlink-task-sidebar-my-todo-block',
                  selected === 'mine' && 'aimlink-sidebar-menu-selected',
                )}
              >
                <div className="aimlink-task-sidebar-my-todo-head">
                  <button
                    type="button"
                    className="aimlink-task-sidebar-my-todo-toggle"
                    aria-expanded={myTodoOpen}
                    aria-controls="aimlink-task-sidebar-my-todo-list"
                    onClick={() => setMyTodoOpen((v) => !v)}
                  >
                    <span className="aimlink-task-sidebar-my-todo-chevron" aria-hidden>
                      {myTodoOpen ? '▾' : '▸'}
                    </span>
                  </button>
                  <div
                    className="aimlink-sidebar-menu-wrapper aimlink-task-sidebar-my-todo-root"
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelect('mine')}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        onSelect('mine');
                      }
                    }}
                  >
                    <UserOutlined className="aimlink-sidebar-menu-icon" />
                    <div className="aimlink-sidebar-menu-title aimlink-ellipsis">My Todo</div>
                    {countSlot('mine', counts)}
                  </div>
                </div>
                {myTodoOpen ? (
                  <ul id="aimlink-task-sidebar-my-todo-list" className="aimlink-task-sidebar-nested" role="group">
                    {MY_TODO_CHILDREN.map((item) => row(item.key, item.title, item.icon, { nested: true }))}
                  </ul>
                ) : null}
              </li>
              {OTHER_ITEMS.map((item) => row(item.key, item.title, item.icon))}
            </ul>
          </nav>
        </div>
      </div>
    </div>
  );
}
