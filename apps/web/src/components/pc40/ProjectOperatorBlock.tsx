import {
  DownOutlined,
  FilterOutlined,
  GroupOutlined,
  PlusOutlined,
  SearchOutlined,
  SortAscendingOutlined,
  TableOutlined,
} from '@ant-design/icons';

/**
 * Matches saas-pc4.0 `pages/project/operate.bar/index.jsx` (ant4-operator header + ant4-operator-bar).
 * Toolbar row styling is shared with legacy naming; interactions are optional placeholders.
 */
export type ProjectOperatorBlockProps = {
  title: string;
  onNewProject: () => void;
  archivedView?: boolean;
};

export function ProjectOperatorBlock({ title, onNewProject, archivedView }: ProjectOperatorBlockProps) {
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
          <div className="ant4-operator-bar-item ant4-disabled" title="Sort (coming soon)">
            <SortAscendingOutlined />
            <span>Recently updated</span>
          </div>

          <div className="ant4-operator-bar-item ant4-disabled" title="Grouping (coming soon)">
            <GroupOutlined />
            <span>No grouping</span>
          </div>

          <div className="ant4-operator-bar-item ant4-disabled" title="View mode (coming soon)">
            <TableOutlined />
            <span>List view</span>
          </div>
        </div>
        <div className="ant4-operator-bar-right">
          <div className="ant4-operator-bar-item ant4-disabled" title="Search (coming soon)">
            <SearchOutlined />
            <span>Search</span>
          </div>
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
