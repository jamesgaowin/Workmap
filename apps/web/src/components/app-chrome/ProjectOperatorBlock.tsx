import {
  DownOutlined,
  FilterOutlined,
  GroupOutlined,
  SearchOutlined,
  SortAscendingOutlined,
  TableOutlined,
} from '@ant-design/icons';
import { Dropdown, Input, Menu } from 'antd';
import cn from 'classnames';

export type ProjectViewMode = 'list' | 'table' | 'card';

/**
 * Matches the archived Aim.link desktop app `pages/project/operate.bar/index.jsx` (aimlink-operator header + aimlink-operator-bar).
 */
export type ProjectOperatorBlockProps = {
  title: string;
  searchText?: string;
  onSearchTextChange?: (value: string) => void;
  viewMode?: ProjectViewMode;
  onViewModeChange?: (mode: ProjectViewMode) => void;
};

export function ProjectOperatorBlock({
  title,
  searchText = '',
  onSearchTextChange,
  viewMode = 'list',
  onViewModeChange,
}: ProjectOperatorBlockProps) {
  const viewLabel = viewMode === 'table' ? 'Table' : viewMode === 'card' ? 'Card' : 'List';

  const viewMenu = (
    <Menu
      selectedKeys={[viewMode]}
      onClick={({ key }) => onViewModeChange?.(key as ProjectViewMode)}
    >
      <Menu.Item key="list">List</Menu.Item>
      <Menu.Item key="table">Table</Menu.Item>
      <Menu.Item key="card">Card</Menu.Item>
    </Menu>
  );

  return (
    <div className="aimlink-operator">
      <div className="aimlink-operator-header">
        <div className="aimlink-operator-title">{title}</div>
      </div>
      <div className="aimlink-operator-bar">
        <div className="aimlink-operator-bar-left">
          <div
            className={cn('aimlink-operator-bar-item', !onViewModeChange && 'aimlink-disabled')}
            role="presentation"
            title={onViewModeChange ? 'Sort by last update' : 'Sort (coming soon)'}
          >
            <SortAscendingOutlined aria-hidden />
            <span>Last Update</span>
          </div>

          <div className="aimlink-operator-bar-item aimlink-disabled" title="Grouping (coming soon)" role="presentation">
            <GroupOutlined aria-hidden />
            <span>No Grouping</span>
          </div>

          {onViewModeChange ? (
            <Dropdown overlay={viewMenu} trigger={['click']}>
              <div
                className="aimlink-operator-bar-item cursor-pointer"
                role="button"
                tabIndex={0}
                title="Switch list / table / card view"
                aria-label={`View mode: ${viewLabel}`}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    (ev.target as HTMLElement).click();
                  }
                }}
              >
                <TableOutlined aria-hidden />
                <span>{viewLabel}</span>
              </div>
            </Dropdown>
          ) : (
            <div className="aimlink-operator-bar-item aimlink-disabled" title="View mode (coming soon)">
              <TableOutlined />
              <span>List</span>
            </div>
          )}
          <div className="aimlink-operator-bar-item aimlink-disabled" title="Save current view (coming soon)">
            <span>Save View</span>
          </div>
        </div>
        <div className="aimlink-operator-bar-right">
          {onSearchTextChange ? (
            <div className="aimlink-operator-bar-item--search" style={{ minWidth: 200 }}>
              <SearchOutlined aria-hidden />
              <Input
                allowClear
                placeholder="Search"
                aria-label="Search projects"
                value={searchText}
                onChange={(e) => onSearchTextChange(e.target.value)}
                bordered={false}
                className="flex-1"
                style={{ flex: 1 }}
              />
            </div>
          ) : (
            <div className="aimlink-operator-bar-item aimlink-disabled" title="Search (coming soon)">
              <SearchOutlined />
              <span>Search</span>
            </div>
          )}
          <div className="aimlink-operator-bar-item aimlink-disabled" title="Filter (coming soon)">
            <FilterOutlined />
            <span>Filter</span>
          </div>
          <div className="aimlink-operator-bar-item aimlink-disabled" title="More (coming soon)">
            <span>More</span>
            <DownOutlined />
          </div>
        </div>
      </div>
    </div>
  );
}
