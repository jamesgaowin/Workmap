import { useCallback, useEffect, useState } from 'react';
import { Form, Input, Modal, Select, message } from 'antd';
import { useWorkspace } from '@/context/WorkspaceContext';
import {
  createWorkTask,
  fetchProfilesMap,
  getDefaultListId,
  getGeneralBlueprintForProject,
} from '@/lib/project-workflow';
import { supabase } from '@/lib/supabase';
import { toErrorMessage } from '@/lib/supabase-error';

export type TaskCreateCenterModalProps = {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
};

type ProjOpt = { id: string; title: string };

function displayName(map: Map<string, { full_name: string | null }>, userId: string): string {
  const n = map.get(userId)?.full_name;
  if (n && n.trim()) return n;
  return `${userId.slice(0, 8)}…`;
}

/**
 * Create task from task center (pick project) — persists to `work_tasks`.
 */
export function TaskCreateCenterModal({ open, onClose, onCreated }: TaskCreateCenterModalProps) {
  const { session, workspaceId } = useWorkspace();
  const [form] = Form.useForm<{
    projectId: string;
    headline: string;
    dueOn?: string;
    assigneeUserId?: string;
    confirmerUserId?: string;
  }>();
  const [projects, setProjects] = useState<ProjOpt[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [participantIds, setParticipantIds] = useState<string[]>([]);
  const [profileMap, setProfileMap] = useState<Map<string, { full_name: string | null }>>(new Map());

  const loadProjects = useCallback(async () => {
    setLoadingProjects(true);
    try {
      const { data, error } = await supabase
        .from('projects')
        .select('id, title')
        .eq('workspace_id', workspaceId)
        .is('deleted_at', null)
        .is('archived_at', null)
        .order('title', { ascending: true });
      if (error) throw error;
      setProjects((data ?? []) as ProjOpt[]);
    } catch (e) {
      message.error(toErrorMessage(e, 'Could not load projects.'));
    } finally {
      setLoadingProjects(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    if (open) void loadProjects();
  }, [open, loadProjects]);

  const loadParticipants = async (projectId: string) => {
    const { data, error } = await supabase
      .from('project_access_grants')
      .select('granted_user_id')
      .eq('project_id', projectId);
    if (error) {
      message.error(error.message);
      setParticipantIds([]);
      return;
    }
    const ids = [...new Set((data ?? []).map((r) => r.granted_user_id as string))];
    setParticipantIds(ids);
    if (ids.length) setProfileMap(await fetchProfilesMap(ids));
    else setProfileMap(new Map());
  };

  const onProjectChange = (projectId: string) => {
    form.setFieldsValue({ assigneeUserId: undefined, confirmerUserId: undefined });
    void loadParticipants(projectId);
  };

  const onOk = async () => {
    try {
      const v = await form.validateFields();
      const bp = await getGeneralBlueprintForProject(v.projectId);
      if (!bp) {
        message.error('This project has no task blueprint.');
        return;
      }
      const listId = await getDefaultListId(v.projectId);
      if (!listId) {
        message.error('Could not resolve default list for project.');
        return;
      }
      if (v.assigneeUserId && !participantIds.includes(v.assigneeUserId)) {
        message.error('Assignee must be a project participant.');
        return;
      }
      if (v.confirmerUserId && !participantIds.includes(v.confirmerUserId)) {
        message.error('Confirmer must be a project participant.');
        return;
      }
      setSubmitting(true);
      await createWorkTask({
        workspaceId,
        projectId: v.projectId,
        blueprintId: bp.blueprintId,
        openStateId: bp.openStateId,
        listId,
        headline: v.headline,
        createdByUserId: session.user.id,
        assigneeUserId: v.assigneeUserId ?? null,
        confirmerUserId: v.confirmerUserId ?? null,
        dueOn: v.dueOn?.trim() || null,
      });
      message.success('Task created.');
      form.resetFields();
      setParticipantIds([]);
      onClose();
      onCreated();
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(toErrorMessage(e, 'Could not create task.'));
    } finally {
      setSubmitting(false);
    }
  };

  const participantOptions = participantIds.map((id) => ({
    value: id,
    label: displayName(profileMap, id),
  }));

  return (
    <Modal
      title="New Task"
      visible={open}
      onCancel={() => {
        form.resetFields();
        setParticipantIds([]);
        onClose();
      }}
      onOk={() => void onOk()}
      confirmLoading={submitting}
      destroyOnClose
      width={560}
    >
      <Form form={form} layout="vertical" className="mt-2">
        <Form.Item name="projectId" label="Project" rules={[{ required: true, message: 'Required' }]}>
          <Select
            showSearch
            optionFilterProp="label"
            placeholder="Select project"
            loading={loadingProjects}
            options={projects.map((p) => ({ value: p.id, label: p.title }))}
            onChange={(v) => onProjectChange(v as string)}
          />
        </Form.Item>
        <Form.Item name="headline" label="Title" rules={[{ required: true, message: 'Required' }]}>
          <Input placeholder="Task title" maxLength={500} />
        </Form.Item>
        <Form.Item name="dueOn" label="Due date (optional)">
          <Input type="date" />
        </Form.Item>
        <Form.Item name="assigneeUserId" label="Responsible (optional)">
          <Select allowClear showSearch optionFilterProp="label" options={participantOptions} />
        </Form.Item>
        <Form.Item name="confirmerUserId" label="Confirmer (optional)">
          <Select allowClear showSearch optionFilterProp="label" options={participantOptions} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
