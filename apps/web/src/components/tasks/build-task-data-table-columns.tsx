import type { MouseEvent } from 'react';
import type { DataTableColumn } from '@/components/vouchap-web/DataTable';
import { TaskTableProjectNameLink } from './TaskTableProjectNameLink';
import { TaskTableTitleLink } from './TaskTableTitleLink';
import type { TaskDataTableRowBase, TaskTableMetrics } from './task-table-types';
import {
  PROJECT_NAME_COL_MAX_WIDTH,
  TASK_TITLE_COL_MAX_WIDTH,
  formatScheduleRange,
  taskTableProfileDisplayName,
  workflowStatusChipToneClass,
} from './task-table-utils';

export type BuildTaskDataTableColumnsOptions<T extends TaskDataTableRowBase> = {
  profileMap: Map<string, { full_name: string | null }>;
  stateLabels: Map<string, string>;
  /** `task_blueprints.id` → display title */
  blueprintLabels: Map<string, string>;
  taskTableMetrics: Record<string, TaskTableMetrics>;
  onTitleOpen: (e: MouseEvent, taskId: string) => void;
  onTitleMouseDownBeforeOpen?: (e: MouseEvent) => void;
  /** Task center: Project column (linked) after title */
  projectColumn?: {
    getProjectId: (row: T) => string;
    getProjectTitle: (row: T) => string | null | undefined;
  };
};

export function buildTaskDataTableColumns<T extends TaskDataTableRowBase>(
  opts: BuildTaskDataTableColumnsOptions<T>,
): DataTableColumn<T>[] {
  const {
    profileMap,
    stateLabels,
    blueprintLabels,
    taskTableMetrics,
    onTitleOpen,
    onTitleMouseDownBeforeOpen,
    projectColumn,
  } = opts;

  const cols: DataTableColumn<T>[] = [
    {
      id: 'headline',
      label: 'Task title',
      stopRowPress: true,
      minWidth: 200,
      maxWidth: TASK_TITLE_COL_MAX_WIDTH,
      getSortValue: (row) => row.headline.toLowerCase(),
      getValue: (row) => (
        <TaskTableTitleLink
          headline={row.headline}
          onMouseDownBeforeOpen={(e) => {
            onTitleMouseDownBeforeOpen?.(e);
          }}
          onOpen={(e) => onTitleOpen(e, row.id)}
        />
      ),
    },
  ];

  if (projectColumn) {
    cols.push({
      id: 'project',
      label: 'Project',
      minWidth: 96,
      maxWidth: PROJECT_NAME_COL_MAX_WIDTH,
      getSortValue: (row) => (projectColumn.getProjectTitle(row) ?? '').toLowerCase(),
      getValue: (row) => {
        const title = projectColumn.getProjectTitle(row);
        const pid = projectColumn.getProjectId(row);
        if (title) {
          return <TaskTableProjectNameLink to={`/app/projects/${pid}`} title={title} />;
        }
        return <span className="text-neutral-400">—</span>;
      },
    });
  }

  cols.push({
    id: 'task_type',
    label: 'Task type',
    minWidth: 96,
    maxWidth: 220,
    getSortValue: (row) =>
      row.blueprint_id
        ? (blueprintLabels.get(row.blueprint_id) ?? row.blueprint_id).toLowerCase()
        : '\uffff',
    getValue: (row) => {
      if (!row.blueprint_id) return <span className="text-neutral-400">—</span>;
      const label = blueprintLabels.get(row.blueprint_id) ?? `${row.blueprint_id.slice(0, 8)}…`;
      return (
        <span className="block min-w-0 truncate" title={label}>
          {label}
        </span>
      );
    },
  });

  cols.push(
    {
      id: 'schedule',
      label: 'Start / end',
      minWidth: 168,
      getSortValue: (row) => `${row.planned_start_on ?? ''}\u0000${row.due_on ?? ''}`,
      getValue: (row) => {
        const t = formatScheduleRange(row.planned_start_on, row.due_on);
        return (
          <span className="aimlink-task-table-schedule-cell" title={t === '—' ? undefined : t}>
            {t}
          </span>
        );
      },
    },
    {
      id: 'status',
      label: 'Status',
      minWidth: 88,
      getSortValue: (row) =>
        row.workflow_state_id
          ? (stateLabels.get(row.workflow_state_id) ?? row.workflow_state_id).toLowerCase()
          : '\uffff',
      getValue: (row) => {
        const label = row.workflow_state_id
          ? (stateLabels.get(row.workflow_state_id) ?? row.workflow_state_id)
          : '—';
        const tone = workflowStatusChipToneClass(label);
        const chipClass =
          label === '—'
            ? 'aimlink-project-detail-state-chip aimlink-project-detail-state-chip--empty'
            : `aimlink-project-detail-state-chip ${tone}`;
        return (
          <span className={chipClass} title={label}>
            {label}
          </span>
        );
      },
    },
    {
      id: 'assignee',
      label: 'Assignee',
      getSortValue: (row) =>
        row.assignee_user_id
          ? taskTableProfileDisplayName(profileMap, row.assignee_user_id).toLowerCase()
          : '\uffff',
      getValue: (row) =>
        row.assignee_user_id ? (
          taskTableProfileDisplayName(profileMap, row.assignee_user_id)
        ) : (
          <span className="text-neutral-400">—</span>
        ),
    },
    {
      id: 'reviewer',
      label: 'Reviewer',
      getSortValue: (row) =>
        row.reviewer_user_id
          ? taskTableProfileDisplayName(profileMap, row.reviewer_user_id).toLowerCase()
          : '\uffff',
      getValue: (row) =>
        row.reviewer_user_id ? (
          taskTableProfileDisplayName(profileMap, row.reviewer_user_id)
        ) : (
          <span className="text-neutral-400">—</span>
        ),
    },
    {
      id: 'subtasks',
      label: 'Subtasks',
      minWidth: 72,
      getSortValue: (row) => taskTableMetrics[row.id]?.subtasks ?? 0,
      getValue: (row) => taskTableMetrics[row.id]?.subtasks ?? 0,
    },
    {
      id: 'predecessors',
      label: 'Predecessors',
      minWidth: 88,
      getSortValue: (row) => taskTableMetrics[row.id]?.predecessors ?? 0,
      getValue: (row) => taskTableMetrics[row.id]?.predecessors ?? 0,
    },
    {
      id: 'discussions',
      label: 'Discussions',
      minWidth: 88,
      getSortValue: (row) => taskTableMetrics[row.id]?.discussions ?? 0,
      getValue: (row) => taskTableMetrics[row.id]?.discussions ?? 0,
    },
  );

  return cols;
}
