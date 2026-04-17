import {
  DownOutlined,
  FilterOutlined,
  GroupOutlined,
  PlusOutlined,
  SearchOutlined,
  SortAscendingOutlined,
  TableOutlined,
} from '@ant-design/icons';
import { Dropdown, Input, Menu } from 'antd';
import cn from 'classnames';

export type ProjectViewMode = 'list' | 'table' | 'card';

/**
 * Matches the archived Aim.link desktop app `pages/project/operate.bar/index.jsx` (ant4-operator header + ant4-operator-bar).
 */
export type ProjectOperatorBlockProps = {
  title: string;
  onNewProject: () => void;
  archivedView?: boolean;
  searchText?: string;
  onSearchTextChange?: (value: string) => void;
  viewMode?: ProjectViewMode;
  onViewModeChange?: (mode: ProjectViewMode) => void;
};

export function ProjectOperatorBlock({
  title,
  onNewProject,
  archivedView,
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
    <div className="ant4-operator">
      <div className="ant4-operator-header">
        <div className="ant4-operator-title">{title}</div>
        <div className="ant4-operator-create">
          <button
            type="button"
            className={`ant4-operator-create-left${archivedView ? ' ant4-disabled' : ''}`}
            disabled={archivedView}
            aria-label={archivedView ? 'New project unavailable in archived view' : 'New project'}
            title={
              archivedView
                ? 'Create is unavailable in archived view (structure placeholder).'
                : 'Create a new project'
            }
            onClick={onNewProject}
          >
            <PlusOutlined />
            <span>New project</span>
          </button>
        </div>
      </div>
      <div className="ant4-operator-bar">
        <div className="ant4-operator-bar-left">
          <div
            className={cn('ant4-operator-bar-item', !onViewModeChange && 'ant4-disabled')}
            role="presentation"
            title={onViewModeChange ? 'Sort by last update' : 'Sort (coming soon)'}
          >
            <SortAscendingOutlined aria-hidden />
            <span>Last Update</span>
          </div>

          <div className="ant4-operator-bar-item ant4-disabled" title="Grouping (coming soon)" role="presentation">
            <GroupOutlined aria-hidden />
            <span>No Grouping</span>
          </div>

          {onViewModeChange ? (
            <Dropdown overlay={viewMenu} trigger={['click']}>
              <div
                className="ant4-operator-bar-item cursor-pointer"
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
            <div className="ant4-operator-bar-item ant4-disabled" title="View mode (coming soon)">
              <TableOutlined />
              <span>List</span>
            </div>
          )}
          <div className="ant4-operator-bar-item ant4-disabled" title="Save current view (coming soon)">
            <span>Save View</span>
          </div>
        </div>
        <div className="ant4-operator-bar-right">
          {onSearchTextChange ? (
            <div className="ant4-operator-bar-item ant4-operator-bar-item--search" style={{ minWidth: 200 }}>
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
            <div className="ant4-operator-bar-item ant4-disabled" title="Search (coming soon)">
              <SearchOutlined />
              <span>Search</span>
            </div>
          )}
          <div className="ant4-operator-bar-item ant4-disabled" title="Filter (coming soon)">
            <FilterOutlined />
            <span>Filter</span>
          </div>
          <div className="ant4-operator-bar-item ant4-disabled" title="More (coming soon)">
            <span>More</span>
            <DownOutlined />
          </div>
        </div>
      </div>
    </div>
  );
}
