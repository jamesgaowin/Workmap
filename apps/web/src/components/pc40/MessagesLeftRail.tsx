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
  { key: 'unread', title: 'Unread', icon: <BellOutlined className="ant4-sidebar-menu-icon" /> },
  { key: 'atme', title: 'Mentions', icon: <MessageOutlined className="ant4-sidebar-menu-icon" /> },
  { key: 'all', title: 'All messages', icon: <UnorderedListOutlined className="ant4-sidebar-menu-icon" /> },
];

export function MessagesLeftRail({ open, onToggleOpen, selected, onSelect, counts }: MessagesLeftRailProps) {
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
          <nav className="ant4-sidebar" aria-label="Message views">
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
                    <div className="ant4-sidebar-menu-txt ant4-sidebar-menu-badge">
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
