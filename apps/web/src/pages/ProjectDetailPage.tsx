import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Button,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Typography,
  message,
} from 'antd';
import { useWorkspace } from '@/context/WorkspaceContext';
import {
  createWorkTask,
  fetchProfilesMap,
  getGeneralBlueprintForProject,
} from '@/lib/project-workflow';
import { supabase } from '@/lib/supabase';

const { Text } = Typography;

type GrantRow = { id: string; granted_user_id: string; access_level: string };
type MemberRow = { member_user_id: string; access_role: string };
type TaskRow = {
  id: string;
  headline: string;
  assignee_user_id: string | null;
  workflow_state_id: string | null;
};

const ACCESS_LABELS: Record<string, string> = {
  owner: 'Owner',
  lead: 'Lead',
  contributor: 'Contributor',
  observer: 'Observer',
};

function displayName(map: Map<string, { full_name: string | null }>, userId: string): string {
  const n = map.get(userId)?.full_name;
  if (n && n.trim()) return n;
  return `${userId.slice(0, 8)}…`;
}

export function ProjectDetailPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { session, workspaceId } = useWorkspace();

  const [projectTitle, setProjectTitle] = useState('');
  const [projectSummary, setProjectSummary] = useState<string | null>(null);
  const [projWorkspaceId, setProjWorkspaceId] = useState<string | null>(null);
  const [primaryResponsible, setPrimaryResponsible] = useState<string | null>(null);
  const [savingLead, setSavingLead] = useState(false);

  const [grants, setGrants] = useState<GrantRow[]>([]);
  const [memberships, setMemberships] = useState<MemberRow[]>([]);
  const [profileMap, setProfileMap] = useState<Map<string, { full_name: string | null }>>(new Map());

  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [stateLabels, setStateLabels] = useState<Map<string, string>>(new Map());
  const [blueprintReady, setBlueprintReady] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addForm] = Form.useForm<{ userId: string }>();

  const [taskOpen, setTaskOpen] = useState(false);
  const [taskCreating, setTaskCreating] = useState(false);
  const [taskForm] = Form.useForm<{ headline: string; assigneeUserId?: string }>();

  const [pageLoading, setPageLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const load = useCallback(async () => {
    if (!projectId) return;
    setPageLoading(true);
    setNotFound(false);

    const { data: proj, error: pErr } = await supabase
      .from('projects')
      .select('id, title, summary, workspace_id, primary_responsible_user_id')
      .eq('id', projectId)
      .maybeSingle();

    if (pErr || !proj) {
      setNotFound(true);
      setPageLoading(false);
      return;
    }

    setProjectTitle(proj.title);
    setProjectSummary(proj.summary ?? null);
    setProjWorkspaceId(proj.workspace_id);
    setPrimaryResponsible(proj.primary_responsible_user_id ?? null);

    if (proj.workspace_id !== workspaceId) {
      message.error('This project belongs to another workspace.');
      setNotFound(true);
      setPageLoading(false);
      return;
    }

    const { data: grantRows, error: gErr } = await supabase
      .from('project_access_grants')
      .select('id, granted_user_id, access_level')
      .eq('project_id', projectId);

    if (gErr) {
      message.error(gErr.message);
      setPageLoading(false);
      return;
    }

    const gs = (grantRows ?? []) as GrantRow[];
    setGrants(gs);

    const { data: memRows, error: mErr } = await supabase
      .from('workspace_memberships')
      .select('member_user_id, access_role')
      .eq('workspace_id', proj.workspace_id);

    if (mErr) {
      message.error(mErr.message);
      setPageLoading(false);
      return;
    }

    const ms = (memRows ?? []) as MemberRow[];
    setMemberships(ms);

    const ids = [...new Set([...gs.map((g) => g.granted_user_id), ...ms.map((m) => m.member_user_id)])];
    const pmap = await fetchProfilesMap(ids);
    setProfileMap(pmap);

    const bp = await getGeneralBlueprintForProject(projectId);
    setBlueprintReady(!!bp);

    if (bp) {
      const { data: states } = await supabase
        .from('task_workflow_states')
        .select('id, display_label')
        .eq('blueprint_id', bp.blueprintId);
      setStateLabels(new Map((states ?? []).map((s) => [s.id, s.display_label])));

      const { data: taskRows, error: tErr } = await supabase
        .from('work_tasks')
        .select('id, headline, assignee_user_id, workflow_state_id')
        .eq('project_id', projectId)
        .order('created_at', { ascending: false });

      if (tErr) message.error(tErr.message);
      else setTasks((taskRows ?? []) as TaskRow[]);

      const assigneeIds = (taskRows ?? [])
        .map((t) => t.assignee_user_id)
        .filter((x): x is string => !!x);
      if (assigneeIds.length) {
        const extra = await fetchProfilesMap(assigneeIds);
        setProfileMap((prev) => new Map([...prev, ...extra]));
      }
    } else {
      setTasks([]);
      setStateLabels(new Map());
    }

    setPageLoading(false);
  }, [projectId, workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const grantedSet = new Set(grants.map((g) => g.granted_user_id));
  const addCandidates = memberships.filter((m) => !grantedSet.has(m.member_user_id));

  const savePrimaryResponsible = async (userId: string | null) => {
    if (!projectId) return;
    if (userId && !grantedSet.has(userId)) {
      message.error('Project lead must be a project participant.');
      return;
    }
    setSavingLead(true);
    const { error } = await supabase
      .from('projects')
      .update({ primary_responsible_user_id: userId })
      .eq('id', projectId);
    setSavingLead(false);
    if (error) {
      message.error(error.message);
      await load();
      return;
    }
    setPrimaryResponsible(userId);
    message.success('Project lead updated.');
  };

  const onAddParticipant = async () => {
    if (!projectId || !projWorkspaceId) return;
    try {
      const v = await addForm.validateFields();
      setAdding(true);
      const { error } = await supabase.from('project_access_grants').insert({
        project_id: projectId,
        workspace_id: projWorkspaceId,
        granted_user_id: v.userId,
        access_level: 'contributor',
      });
      if (error) throw error;
      message.success('Participant added.');
      setAddOpen(false);
      addForm.resetFields();
      await load();
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(e instanceof Error ? e.message : 'Could not add participant.');
    } finally {
      setAdding(false);
    }
  };

  const onCreateTask = async () => {
    if (!projectId || !projWorkspaceId) return;
    try {
      const v = await taskForm.validateFields();
      const bp = await getGeneralBlueprintForProject(projectId);
      if (!bp) {
        message.error('Task blueprint is not available for this project.');
        return;
      }
      if (v.assigneeUserId && !grantedSet.has(v.assigneeUserId)) {
        message.error('Assignee must be a project participant.');
        return;
      }
      setTaskCreating(true);
      await createWorkTask({
        workspaceId: projWorkspaceId,
        projectId,
        blueprintId: bp.blueprintId,
        openStateId: bp.openStateId,
        headline: v.headline,
        createdByUserId: session.user.id,
        assigneeUserId: v.assigneeUserId ?? null,
      });
      message.success('Task created.');
      setTaskOpen(false);
      taskForm.resetFields();
      await load();
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(e instanceof Error ? e.message : 'Could not create task.');
    } finally {
      setTaskCreating(false);
    }
  };

  if (!projectId) {
    return <Text type="danger">Invalid project.</Text>;
  }

  if (pageLoading) {
    return <Text>Loading…</Text>;
  }

  if (notFound) {
    return (
      <div>
        <Text type="danger">Project not found or access denied.</Text>
        <div className="mt-4">
          <Link to="/app/projects">Back to projects</Link>
        </div>
      </div>
    );
  }

  const participantOptions = grants.map((g) => ({
    value: g.granted_user_id,
    label: displayName(profileMap, g.granted_user_id),
  }));

  const addOptions = addCandidates.map((m) => ({
    value: m.member_user_id,
    label: displayName(profileMap, m.member_user_id),
  }));

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div>
        <Link to="/app/projects" className="text-sm text-brand hover:underline">
          ← Projects
        </Link>
        <h1 className="mt-2 text-2xl font-medium text-neutral-900">{projectTitle}</h1>
        {projectSummary ? <p className="mt-2 text-sm text-neutral-600">{projectSummary}</p> : null}
      </div>

      <section className="rounded-lg border border-neutral-200 bg-white p-6 shadow-sm">
        <h2 className="mb-4 text-lg font-medium text-neutral-900">Project lead</h2>
        <p className="mb-3 text-sm text-neutral-500">
          Maps to the legacy product role &quot;project owner / 项目负责人&quot;. Must be someone already on the project.
        </p>
        <Space wrap>
          <Select
            allowClear
            placeholder="Unassigned"
            className="min-w-[220px]"
            value={primaryResponsible ?? undefined}
            options={participantOptions}
            onChange={(v) => void savePrimaryResponsible((v as string | undefined) ?? null)}
            disabled={savingLead || participantOptions.length === 0}
          />
        </Space>
      </section>

      <section className="rounded-lg border border-neutral-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-medium text-neutral-900">Participants</h2>
            <p className="mt-1 text-sm text-neutral-500">
              Add workspace members to this project (same idea as legacy project roster). Only users who already belong
              to this workspace are listed.
            </p>
          </div>
          <Button type="primary" onClick={() => setAddOpen(true)} disabled={addOptions.length === 0}>
            Add participant
          </Button>
        </div>
        <Table<GrantRow>
          rowKey="id"
          dataSource={grants}
          pagination={false}
          columns={[
            {
              title: 'User',
              dataIndex: 'granted_user_id',
              render: (uid: string) => displayName(profileMap, uid),
            },
            {
              title: 'Access',
              dataIndex: 'access_level',
              width: 160,
              render: (lvl: string) => ACCESS_LABELS[lvl] ?? lvl,
            },
          ]}
        />
        {addOptions.length === 0 ? (
          <p className="mt-3 text-sm text-neutral-500">No additional workspace members to add.</p>
        ) : null}
      </section>

      <section className="rounded-lg border border-neutral-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-medium text-neutral-900">Tasks</h2>
            <p className="mt-1 text-sm text-neutral-500">
              Create work items and assign a responsible person (task assignee / 任务负责人), matching the legacy flow
              after the roster is in place.
            </p>
          </div>
          <Button type="primary" onClick={() => setTaskOpen(true)} disabled={!blueprintReady}>
            New task
          </Button>
        </div>
        {!blueprintReady ? (
          <p className="text-sm text-amber-700">
            No general task blueprint is linked. Run the latest database migration or recreate the project.
          </p>
        ) : (
          <Table<TaskRow>
            rowKey="id"
            dataSource={tasks}
            pagination={false}
            columns={[
              { title: 'Title', dataIndex: 'headline' },
              {
                title: 'Assignee',
                dataIndex: 'assignee_user_id',
                render: (uid: string | null) =>
                  uid ? displayName(profileMap, uid) : <span className="text-neutral-400">Unassigned</span>,
              },
              {
                title: 'State',
                dataIndex: 'workflow_state_id',
                width: 140,
                render: (sid: string | null) =>
                  sid ? (stateLabels.get(sid) ?? sid.slice(0, 8)) : '—',
              },
            ]}
          />
        )}
      </section>

      <Modal
        title="Add participant"
        visible={addOpen}
        onCancel={() => {
          setAddOpen(false);
          addForm.resetFields();
        }}
        onOk={onAddParticipant}
        confirmLoading={adding}
        destroyOnClose
      >
        <Form form={addForm} layout="vertical" className="mt-2">
          <Form.Item name="userId" label="Workspace member" rules={[{ required: true, message: 'Required' }]}>
            <Select placeholder="Select user" options={addOptions} showSearch optionFilterProp="label" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="New task"
        visible={taskOpen}
        onCancel={() => {
          setTaskOpen(false);
          taskForm.resetFields();
        }}
        onOk={onCreateTask}
        confirmLoading={taskCreating}
        destroyOnClose
      >
        <Form form={taskForm} layout="vertical" className="mt-2">
          <Form.Item name="headline" label="Title" rules={[{ required: true, message: 'Required' }]}>
            <Input placeholder="Task title" maxLength={500} />
          </Form.Item>
          <Form.Item name="assigneeUserId" label="Assignee (responsible)">
            <Select
              allowClear
              placeholder="Optional"
              options={participantOptions}
              showSearch
              optionFilterProp="label"
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
