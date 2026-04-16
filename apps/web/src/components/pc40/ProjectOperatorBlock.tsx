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
 * Matches saas-pc4.0 `pages/project/operate.bar/index.jsx` (ant4-operator header + ant4-operator-bar).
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
  const viewLabel =
    viewMode === 'table' ? 'Table view' : viewMode === 'card' ? 'Card view' : 'List view';

  const viewMenu = (
    <Menu
      selectedKeys={[viewMode]}
      onClick={({ key }) => onViewModeChange?.(key as ProjectViewMode)}
    >
      <Menu.Item key="list">List view</Menu.Item>
      <Menu.Item key="table">Table view</Menu.Item>
      <Menu.Item key="card">Card view</Menu.Item>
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
            title={
              archivedView
                ? 'Create is unavailable in archived view (structure placeholder).'
                : undefined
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
            title={onViewModeChange ? 'Sort: recently created' : 'Sort (coming soon)'}
          >
            <SortAscendingOutlined />
            <span>Recently created</span>
          </div>

          <div className="ant4-operator-bar-item ant4-disabled" title="Grouping (coming soon)">
            <GroupOutlined />
            <span>No grouping</span>
          </div>

          {onViewModeChange ? (
            <Dropdown overlay={viewMenu} trigger={['click']}>
              <div
                className="ant4-operator-bar-item cursor-pointer"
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
          ) : (
            <div className="ant4-operator-bar-item ant4-disabled" title="View mode (coming soon)">
              <TableOutlined />
              <span>List view</span>
            </div>
          )}
        </div>
        <div className="ant4-operator-bar-right">
          {onSearchTextChange ? (
            <div className="ant4-operator-bar-item" style={{ minWidth: 200 }}>
              <SearchOutlined />
              <Input
                allowClear
                placeholder="Search"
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
