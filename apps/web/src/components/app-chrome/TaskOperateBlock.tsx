import {
  DownOutlined,
  FilterOutlined,
  SearchOutlined,
  SortAscendingOutlined,
  TableOutlined,
} from '@ant-design/icons';
import { Dropdown, Input, Menu } from 'antd';
import cn from 'classnames';

export type TaskCenterViewMode = 'list' | 'board' | 'time';

export type TaskOperateBlockProps = {
  scopeDescription: string;
  viewMode: TaskCenterViewMode;
  onViewModeChange: (mode: TaskCenterViewMode) => void;
  searchText: string;
  onSearchTextChange: (value: string) => void;
  onRefresh: () => void;
};

/**
 * Task center toolbar — mirrors the archived Aim.link desktop app `pages/task/index.jsx` + `components/work/operate.bar` layout (`aimlink-operator`).
 */
export function TaskOperateBlock({
  scopeDescription,
  viewMode,
  onViewModeChange,
  searchText,
  onSearchTextChange,
  onRefresh,
}: TaskOperateBlockProps) {
  const viewLabel = viewMode === 'board' ? 'Board' : viewMode === 'time' ? 'Time' : 'List';

  const viewMenu = (
    <Menu
      selectedKeys={[viewMode]}
      onClick={({ key }) => onViewModeChange(key as TaskCenterViewMode)}
    >
      <Menu.Item key="list">List</Menu.Item>
      <Menu.Item key="board">Board</Menu.Item>
      <Menu.Item key="time">Time</Menu.Item>
    </Menu>
  );

  return (
    <div className="aimlink-operator">
      <div className="aimlink-operator-header" title={scopeDescription}>
        <div className="aimlink-operator-title">Tasks</div>
      </div>
      <div className="aimlink-operator-bar">
        <div className="aimlink-operator-bar-left">
          <div className="aimlink-operator-bar-item" title="Sort mode">
            <SortAscendingOutlined />
            <span className="max-w-[180px] truncate">Earliest End time</span>
          </div>

          <div className="aimlink-operator-bar-item aimlink-disabled" title="Grouping">
            <span>No Grouping</span>
          </div>

          <Dropdown overlay={viewMenu} trigger={['click']}>
            <div
              className={cn('aimlink-operator-bar-item', 'cursor-pointer')}
              role="button"
              tabIndex={0}
              onKeyDown={(ev) => {
                if (ev.key === 'Enter' || ev.key === ' ') {
                  ev.preventDefault();
                  (ev.target as HTMLElement).click();
                }
              }}
            >
              <TableOutlined />
              <span>{viewLabel}</span>
            </div>
          </Dropdown>

          <div className="aimlink-operator-bar-item aimlink-disabled" title="Save current view">
            <span>Save View</span>
          </div>
        </div>
        <div className="aimlink-operator-bar-right">
          <div className="aimlink-operator-bar-item--search" style={{ minWidth: 200 }}>
            <SearchOutlined aria-hidden />
            <Input
              allowClear
              placeholder="Search"
              aria-label="Search tasks"
              value={searchText}
              onChange={(e) => onSearchTextChange(e.target.value)}
              bordered={false}
              className="flex-1"
              style={{ flex: 1 }}
            />
          </div>
          <div className="aimlink-operator-bar-item aimlink-disabled" title="Advanced filters (not in v2 scope)">
            <FilterOutlined />
            <span>Filter</span>
          </div>
          <div
            className="aimlink-operator-bar-item cursor-pointer"
            role="button"
            tabIndex={0}
            onClick={onRefresh}
            onKeyDown={(ev) => {
              if (ev.key === 'Enter' || ev.key === ' ') {
                ev.preventDefault();
                onRefresh();
              }
            }}
          >
            <span>Refresh</span>
          </div>
          <div className="aimlink-operator-bar-item aimlink-disabled" title="More actions (not in v2 scope)">
            <span>More</span>
            <DownOutlined />
          </div>
        </div>
      </div>
    </div>
  );
}
