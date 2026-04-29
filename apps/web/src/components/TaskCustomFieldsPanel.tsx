import { WorkspaceCustomFieldsPanel } from '@/components/WorkspaceCustomFieldsPanel';

export type TaskCustomFieldsPanelProps = {
  workspaceId: string;
  taskId: string;
  editorUserId: string;
};

/** Task-level custom fields (`applies_to = task`, `host_record_id = tasks.id`). */
export function TaskCustomFieldsPanel({ workspaceId, taskId, editorUserId }: TaskCustomFieldsPanelProps) {
  return (
    <WorkspaceCustomFieldsPanel
      workspaceId={workspaceId}
      hostRecordId={taskId}
      appliesTo="task"
      editorUserId={editorUserId}
    />
  );
}
