import type { ReactNode } from 'react';
import cn from 'classnames';
import { formatSidebarCount } from '@/lib/format-count';
import { BellOutlined, MessageOutlined, UnorderedListOutlined } from '@ant-design/icons';

export type MessagesNavKey = 'unread' | 'atme' | 'all';

export type MessagesLeftRailProps = {
  open: boolean;
  onToggleOpen: () => void;
  selected: MessagesNavKey;
  onSelect: (key: MessagesNavKey) => void;
  counts: Record<MessagesNavKey, number>;
};

const ITEMS: { key: MessagesNavKey; title: string; icon: ReactNode }[] = [
  { key: 'unread', title: 'Unread', icon: <BellOutlined className="aimlink-sidebar-menu-icon" /> },
  { key: 'atme', title: 'Mentions', icon: <MessageOutlined className="aimlink-sidebar-menu-icon" /> },
  { key: 'all', title: 'All messages', icon: <UnorderedListOutlined className="aimlink-sidebar-menu-icon" /> },
];

export function MessagesLeftRail({ open, onToggleOpen, selected, onSelect, counts }: MessagesLeftRailProps) {
  return (
    <div className={cn('aimlink-drawer', 'aimlink-drawer-static', !open && 'aimlink-drawer-hidden')}>
      <button
        type="button"
        className="aimlink-drawer-collapse"
        onClick={onToggleOpen}
        title={open ? 'Collapse sidebar' : 'Expand sidebar'}
        aria-expanded={open}
      >
        <span className="aimlink-drawer-collapse-icon" aria-hidden>
          ‹
        </span>
      </button>
      <div className="aimlink-drawer-static-panel">
        <div className="aimlink-project-left">
          <nav className="aimlink-sidebar" aria-label="Message views">
            <ul className="aimlink-sidebar-wrapper">
              {ITEMS.map((item) => (
                <li
                  key={item.key}
                  className={cn('aimlink-sidebar-menu', selected === item.key && 'aimlink-sidebar-menu-selected')}
                >
                  <div
                    className="aimlink-sidebar-menu-wrapper"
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
                    <div className="aimlink-sidebar-menu-title aimlink-ellipsis">{item.title}</div>
                    <div className="aimlink-sidebar-menu-txt aimlink-sidebar-menu-badge">
                      {formatSidebarCount(counts[item.key])}
                    </div>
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
