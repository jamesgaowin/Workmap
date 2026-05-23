import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Spin,
  Switch,
  Table,
  Tabs,
  Typography,
  message,
} from 'antd';
import { supabase } from '@/lib/supabase';
import { toErrorMessage } from '@/lib/supabase-error';
import { fetchProfilesMap } from '@/lib/project-workflow';
import { projectAccessLevelLabel } from '@/lib/role-labels';

const { TabPane } = Tabs;
const { Text } = Typography;

const SELECT_LIST_HEIGHT = 240;

type GrantRow = { id: string; granted_user_id: string; access_level: string };
type MemberRow = { member_user_id: string; access_role: string };

type BpRow = { id: string; title: string | null; internal_code: string | null };

function displayName(map: Map<string, { full_name: string | null }>, userId: string): string {
  const n = map.get(userId)?.full_name;
  if (n && n.trim()) return n.trim();
  return `${userId.slice(0, 8)}…`;
}

/**
 * Portals the Select menu to `document.body`.
 * If we attach under `.aimlink-project-settings-modal`, the menu stays inside `.ant-modal-wrap`,
 * which uses `overflow: auto` — the dropdown is clipped and clicks never reach options (looks like
 * “cannot add task types”).
 */
function getSettingsSelectPopupContainer(): HTMLElement {
  return document.body;
}

async function buildWorkspaceTaskTypeOptions(
  workspaceId: string,
  linkedBlueprintIds: string[],
): Promise<{ value: string; label: string }[]> {
  const { data: tbData } = await supabase
    .from('task_blueprints')
    .select('id, title, internal_code')
    .eq('workspace_id', workspaceId)
    .is('retired_at', null)
    .order('title', { ascending: true });

  const activeRows = (tbData ?? []) as BpRow[];
  const activeIdSet = new Set(activeRows.map((b) => b.id));
  const retiredLinkedIds = linkedBlueprintIds.filter((id) => !activeIdSet.has(id));

  let retiredLinkedRows: BpRow[] = [];
  if (retiredLinkedIds.length > 0) {
    const { data: retiredRows } = await supabase
      .from('task_blueprints')
      .select('id, title, internal_code')
      .eq('workspace_id', workspaceId)
      .in('id', retiredLinkedIds)
      .order('title', { ascending: true });
    retiredLinkedRows = (retiredRows ?? []) as BpRow[];
  }

  const blueprintDisplayName = (b: BpRow) =>
    (b.title ?? '').trim() || (b.internal_code ?? '').trim() || 'Task';

  const retiredFetched = new Set(retiredLinkedRows.map((b) => b.id));
  const orphanRetiredOptions = retiredLinkedIds
    .filter((id) => !retiredFetched.has(id))
    .map((id) => ({
      value: id,
      label: `Unknown type (${id.slice(0, 8)}…) (Inactive)`,
    }));

  return [
    ...activeRows.map((b) => ({
      value: b.id,
      label: blueprintDisplayName(b),
    })),
    ...retiredLinkedRows.map((b) => ({
      value: b.id,
      label: `${blueprintDisplayName(b)} (Inactive)`,
    })),
    ...orphanRetiredOptions,
  ];
}

export type ProjectSettingsModalProps = {
  open: boolean;
  projectId: string | null;
  workspaceId: string;
  onClose: () => void;
  /** Invoked after main Save succeeds (e.g. parent `load()`). */
  onSaved?: () => void | Promise<void>;
};

/**
 * Shared project settings UI (left tabs: General / Task types / Access), same as project detail.
 */
export function ProjectSettingsModal({
  open,
  projectId,
  workspaceId,
  onClose,
  onSaved,
}: ProjectSettingsModalProps) {
  const [settingsForm] = Form.useForm<{
    title: string;
    summary?: string;
    membersOnly: boolean;
    linkedBlueprintIds: string[];
  }>();
  const [addForm] = Form.useForm<{ userId: string }>();

  const [loading, setLoading] = useState(false);
  const [projWorkspaceId, setProjWorkspaceId] = useState<string | null>(null);
  const [grants, setGrants] = useState<GrantRow[]>([]);
  const [memberships, setMemberships] = useState<MemberRow[]>([]);
  const [profileMap, setProfileMap] = useState<Map<string, { full_name: string | null }>>(new Map());
  const [primaryResponsible, setPrimaryResponsible] = useState<string | null>(null);
  const [workspaceTaskTypeOptions, setWorkspaceTaskTypeOptions] = useState<{ value: string; label: string }[]>([]);

  const [addOpen, setAddOpen] = useState(false);
  const [adding, setAdding] = useState(false);

  const grantedSet = useMemo(() => new Set(grants.map((g) => g.granted_user_id)), [grants]);
  const addCandidates = useMemo(
    () => memberships.filter((m) => !grantedSet.has(m.member_user_id)),
    [memberships, grantedSet],
  );

  const participantOptions = useMemo(
    () =>
      grants.map((g) => ({
        value: g.granted_user_id,
        label: displayName(profileMap, g.granted_user_id),
      })),
    [grants, profileMap],
  );

  const addOptions = useMemo(
    () =>
      addCandidates.map((m) => ({
        value: m.member_user_id,
        label: displayName(profileMap, m.member_user_id),
      })),
    [addCandidates, profileMap],
  );

  const reloadModalData = useCallback(async () => {
    if (!projectId || !workspaceId) return;
    setLoading(true);
    try {
      const { data: proj, error: pErr } = await supabase
        .from('projects')
        .select('id, title, summary, workspace_id, primary_responsible_user_id, is_members_only')
        .eq('id', projectId)
        .is('deleted_at', null)
        .maybeSingle();

      if (pErr) throw pErr;
      if (!proj) {
        message.error('Project not found.');
        onClose();
        return;
      }

      const ws = proj.workspace_id as string;
      if (ws !== workspaceId) {
        message.error('This project belongs to another workspace.');
        onClose();
        return;
      }

      setProjWorkspaceId(ws);
      setPrimaryResponsible((proj.primary_responsible_user_id as string | null) ?? null);

      const [{ data: grantRows, error: gErr }, { data: memRows, error: mErr }] = await Promise.all([
        supabase.from('project_access_grants').select('id, granted_user_id, access_level').eq('project_id', projectId),
        supabase.from('workspace_memberships').select('member_user_id, access_role').eq('workspace_id', ws),
      ]);
      if (gErr) throw gErr;
      if (mErr) throw mErr;

      const gs = (grantRows ?? []) as GrantRow[];
      const ms = (memRows ?? []) as MemberRow[];
      setGrants(gs);
      setMemberships(ms);

      const ids = [...new Set([...gs.map((g) => g.granted_user_id), ...ms.map((m) => m.member_user_id)])];
      const pmap = await fetchProfilesMap(ids);
      setProfileMap(pmap);

      const { data: ptpData } = await supabase
        .from('project_task_blueprints')
        .select('blueprint_id')
        .eq('project_id', projectId);
      const linkedBlueprintIds = (ptpData ?? []).map((r) => r.blueprint_id as string).filter(Boolean);

      const options = await buildWorkspaceTaskTypeOptions(ws, linkedBlueprintIds);
      setWorkspaceTaskTypeOptions(options);

      settingsForm.setFieldsValue({
        title: (proj.title as string)?.trim() ?? '',
        summary: (proj.summary as string | null) ?? '',
        membersOnly: Boolean(proj.is_members_only),
        linkedBlueprintIds: linkedBlueprintIds.length ? linkedBlueprintIds : [],
      });
    } catch (e) {
      console.error(e);
      message.error(toErrorMessage(e, 'Could not load project settings.'));
      onClose();
    } finally {
      setLoading(false);
    }
  }, [projectId, workspaceId, settingsForm, onClose]);

  useEffect(() => {
    if (!open || !projectId) return;
    void reloadModalData();
  }, [open, projectId, reloadModalData]);

  const savePrimaryResponsible = async (userId: string | null) => {
    if (!projectId) return;
    if (userId && !grantedSet.has(userId)) {
      message.error('Project Manager must be a project participant.');
      return;
    }
    const { error } = await supabase
      .from('projects')
      .update({ primary_responsible_user_id: userId })
      .eq('id', projectId);
    if (error) {
      message.error(toErrorMessage(error, 'Could not update Project Manager.'));
      await reloadModalData();
      return;
    }
    setPrimaryResponsible(userId);
    message.success('Project Manager updated.');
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
        access_level: 'project_member',
      });
      if (error) throw error;
      message.success('Participant added.');
      setAddOpen(false);
      addForm.resetFields();
      await reloadModalData();
      if (onSaved) await onSaved();
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(toErrorMessage(e, 'Could not add participant.'));
    } finally {
      setAdding(false);
    }
  };

  const saveProjectSettings = async () => {
    if (!projectId) return;
    try {
      const v = await settingsForm.validateFields();

      const nextLinked = (v.linkedBlueprintIds ?? []).filter(Boolean) as string[];
      if (!nextLinked.length) {
        message.error('Select at least one task type for this project.');
        return;
      }

      const { data: taskBpRows, error: tbErr } = await supabase
        .from('tasks')
        .select('blueprint_id')
        .eq('project_id', projectId)
        .is('deleted_at', null);
      if (tbErr) throw tbErr;
      const inUse = new Set((taskBpRows ?? []).map((t) => t.blueprint_id as string).filter(Boolean));
      for (const bid of inUse) {
        if (!nextLinked.includes(bid)) {
          message.error(
            'Cannot remove a task type that is still used by one or more tasks. Reassign those tasks first.',
          );
          return;
        }
      }

      const { data: existingLinks, error: linkReadErr } = await supabase
        .from('project_task_blueprints')
        .select('blueprint_id')
        .eq('project_id', projectId);
      if (linkReadErr) throw linkReadErr;
      const current = new Set((existingLinks ?? []).map((r) => r.blueprint_id as string).filter(Boolean));
      const next = new Set(nextLinked);
      for (const bid of current) {
        if (!next.has(bid)) {
          const { error: delErr } = await supabase
            .from('project_task_blueprints')
            .delete()
            .eq('project_id', projectId)
            .eq('blueprint_id', bid);
          if (delErr) throw delErr;
        }
      }
      for (const bid of next) {
        if (!current.has(bid)) {
          const { error: insErr } = await supabase.from('project_task_blueprints').insert({
            project_id: projectId,
            blueprint_id: bid,
          });
          if (insErr) throw insErr;
        }
      }

      const { error } = await supabase
        .from('projects')
        .update({
          title: v.title.trim(),
          summary: v.summary?.trim() || null,
          is_members_only: v.membersOnly,
        })
        .eq('id', projectId);
      if (error) throw error;

      message.success('Project updated.');
      onClose();
      if (onSaved) await onSaved();
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(toErrorMessage(e, 'Could not save project settings.'));
    }
  };

  return (
    <>
      <Modal
        title="Project settings"
        visible={open && !!projectId}
        onOk={() => void saveProjectSettings()}
        onCancel={onClose}
        destroyOnClose
        keyboard
        maskClosable
        width={920}
        className="aimlink-project-settings-modal"
        bodyStyle={{ paddingTop: 12 }}
      >
        <Spin spinning={loading}>
          <Form form={settingsForm} layout="vertical" className="aimlink-project-settings-modal__form">
            <Tabs
              tabPosition="left"
              className="aimlink-project-settings-modal__tabs"
              defaultActiveKey="general"
              destroyInactiveTabPane={false}
              key={projectId ?? 'none'}
            >
              <TabPane tab="General" key="general">
                <div className="aimlink-project-settings-modal__pane">
                  <Form.Item name="title" label="Title" rules={[{ required: true, message: 'Required' }]}>
                    <Input />
                  </Form.Item>
                  <Form.Item name="summary" label="Summary">
                    <Input.TextArea rows={4} placeholder="Short description" />
                  </Form.Item>
                  <Form.Item
                    name="membersOnly"
                    label="Members-only project"
                    valuePropName="checked"
                    extra="When enabled, only workspace members granted access to this project can see it (not the entire workspace)."
                  >
                    <Switch />
                  </Form.Item>
                </div>
              </TabPane>
              <TabPane tab="Task types" key="task-types" forceRender>
                <div className="aimlink-project-settings-modal__pane">
                  <Form.Item
                    name="linkedBlueprintIds"
                    label="Task types for this project"
                    rules={[
                      {
                        validator: async (_, value: string[] | undefined) => {
                          if (value && value.length > 0) return;
                          throw new Error('Select at least one task type');
                        },
                      },
                    ]}
                    extra="Only types selected here appear in the task drawer and can be assigned to tasks. New projects start with the default Task type; add other workspace types to allow switching. You cannot remove a type that existing tasks still use."
                  >
                    <Select
                      mode="multiple"
                      placeholder="Select task types"
                      options={workspaceTaskTypeOptions}
                      optionFilterProp="label"
                      showSearch
                      getPopupContainer={getSettingsSelectPopupContainer}
                      dropdownStyle={{ zIndex: 1051 }}
                      listHeight={SELECT_LIST_HEIGHT}
                    />
                  </Form.Item>
                </div>
              </TabPane>
              <TabPane tab="Access" key="access">
                <div className="aimlink-project-settings-modal__pane">
                  <section className="aimlink-project-detail-settings-section">
                    <h3>Project Manager</h3>
                    <Space wrap>
                      <Select
                        allowClear
                        placeholder="Unassigned"
                        className="aimlink-project-detail-lead-select"
                        style={{ minWidth: 260 }}
                        value={primaryResponsible ?? undefined}
                        options={participantOptions}
                        onChange={(v) => void savePrimaryResponsible((v as string | undefined) ?? null)}
                        disabled={participantOptions.length === 0}
                        getPopupContainer={getSettingsSelectPopupContainer}
                        dropdownStyle={{ zIndex: 1051 }}
                        listHeight={SELECT_LIST_HEIGHT}
                      />
                    </Space>
                  </section>
                  <section className="aimlink-project-detail-settings-section">
                    <div className="aimlink-project-detail-settings-section__head">
                      <h3>Participants</h3>
                      <Button
                        type="primary"
                        size="small"
                        aria-label="Add project participant"
                        onClick={() => setAddOpen(true)}
                        disabled={addOptions.length === 0}
                      >
                        Add participant
                      </Button>
                    </div>
                    {grants.length === 0 ? (
                      <Text type="secondary">
                        No participants yet. Add workspace members who should access this project.
                      </Text>
                    ) : (
                      <Table<GrantRow>
                        rowKey="id"
                        dataSource={grants}
                        pagination={false}
                        size="small"
                        locale={{ emptyText: 'No data.' }}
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
                            render: (lvl: string) => projectAccessLevelLabel(lvl),
                          },
                        ]}
                      />
                    )}
                  </section>
                </div>
              </TabPane>
            </Tabs>
          </Form>
        </Spin>
      </Modal>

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
        keyboard
        maskClosable
      >
        <Form form={addForm} layout="vertical" className="mt-2">
          <Form.Item name="userId" label="Workspace member" rules={[{ required: true, message: 'Required' }]}>
            <Select
              placeholder="Select user"
              options={addOptions}
              showSearch
              optionFilterProp="label"
              listHeight={SELECT_LIST_HEIGHT}
            />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}
