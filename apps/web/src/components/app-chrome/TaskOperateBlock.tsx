import {
  DownOutlined,
  FilterOutlined,
  PlusOutlined,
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
  onNewTask: () => void;
  onRefresh: () => void;
};

/**
 * Task center toolbar — mirrors the archived Aim.link desktop app `pages/task/index.jsx` + `components/work/operate.bar` layout (`ant4-operator`).
 */
export function TaskOperateBlock({
  scopeDescription,
  viewMode,
  onViewModeChange,
  searchText,
  onSearchTextChange,
  onNewTask,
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
    <div className="ant4-operator">
      <div className="ant4-operator-header" title={scopeDescription}>
        <div className="ant4-operator-title">Tasks</div>
        <div className="ant4-operator-create">
          <button
            type="button"
            className="ant4-operator-create-left"
            onClick={onNewTask}
            aria-label="Create new task"
          >
            <PlusOutlined aria-hidden />
            <span>New task</span>
          </button>
        </div>
      </div>
      <div className="ant4-operator-bar">
        <div className="ant4-operator-bar-left">
          <div className="ant4-operator-bar-item" title="Sort mode">
            <SortAscendingOutlined />
            <span className="max-w-[180px] truncate">Earliest End time</span>
          </div>

          <div className="ant4-operator-bar-item ant4-disabled" title="Grouping">
            <span>No Grouping</span>
          </div>

          <Dropdown overlay={viewMenu} trigger={['click']}>
            <div
              className={cn('ant4-operator-bar-item', 'cursor-pointer')}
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

          <div className="ant4-operator-bar-item ant4-disabled" title="Save current view">
            <span>Save View</span>
          </div>
        </div>
        <div className="ant4-operator-bar-right">
          <div className="ant4-operator-bar-item ant4-operator-bar-item--search" style={{ minWidth: 200 }}>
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
          <div className="ant4-operator-bar-item ant4-disabled" title="Advanced filters (not in v2 scope)">
            <FilterOutlined />
            <span>Filter</span>
          </div>
          <div
            className="ant4-operator-bar-item cursor-pointer"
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
          <div className="ant4-operator-bar-item ant4-disabled" title="More actions (not in v2 scope)">
            <span>More</span>
            <DownOutlined />
          </div>
        </div>
      </div>
    </div>
  );
}
