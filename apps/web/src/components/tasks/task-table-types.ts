/** Shared with project detail + Todo (task center) DataTable task rows. */
export type TaskTableMetrics = {
  subtasks: number;
  predecessors: number;
  discussions: number;
};

export type TaskDataTableLayout = { orderIds: string[]; visibleIds: string[] };

/** Min row shape for `buildTaskDataTableColumns`. */
export type TaskDataTableRowBase = {
  id: string;
  headline: string;
  blueprint_id: string | null;
  planned_start_on: string | null;
  due_on: string | null;
  workflow_state_id: string | null;
  assignee_user_id: string | null;
  reviewer_user_id: string | null;
};
