import { useCallback, useEffect, useMemo, useState, type Key, type MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { RightOutlined, SettingOutlined } from '@ant-design/icons';
import { Button, Form, Input, Modal, Spin, Table, message } from 'antd';
import {
  ProjectLeftRail,
  type ProjectMenuKey,
} from '@/components/app-chrome/ProjectLeftRail';
import {
  ProjectOperatorBlock,
  type ProjectViewMode,
} from '@/components/app-chrome/ProjectOperatorBlock';
import { useWorkspace } from '@/context/WorkspaceContext';
import { createProjectWithBlueprint } from '@/lib/project-workflow';
import { supabase } from '@/lib/supabase';
import { toErrorMessage } from '@/lib/supabase-error';

type ProjectRow = {
  id: string;
  title: string;
  summary: string | null;
  created_at: string;
  archived_at: string | null;
};

type ProjectStat = {
  total: number;
  completed: number;
  overdue: number;
};

const SECTION_TITLES: Record<ProjectMenuKey, string> = {
  participating: 'Participating',
  owned: 'Owned',
  managed: 'Managed',
  starred: 'Starred',
  all: 'All Projects',
  archived: 'Archived',
};

/** DOM/classes mirror the archived Aim.link desktop app project page + operate.bar + list.view. */
export function ProjectListPage() {
  const navigate = useNavigate();
  const { session, workspaceId } = useWorkspace();
  const [rows, setRows] = useState<ProjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form] = Form.useForm<{ title: string; summary?: string }>();

  const [drawerOpen, setDrawerOpen] = useState(true);
  const [menuKey, setMenuKey] = useState<ProjectMenuKey>('all');
  const [archivedCount, setArchivedCount] = useState(0);
  const [searchText, setSearchText] = useState('');
  const [viewMode, setViewMode] = useState<ProjectViewMode>('list');
  const [selectedRowKeys, setSelectedRowKeys] = useState<Key[]>([]);
  const [archiving, setArchiving] = useState(false);
  const [quickProject, setQuickProject] = useState<ProjectRow | null>(null);
  const [quickSaving, setQuickSaving] = useState(false);
  const [quickForm] = Form.useForm<{ title: string; summary?: string }>();
  const [projectStats, setProjectStats] = useState<Map<string, ProjectStat>>(new Map());

  const sectionTitle = useMemo(() => SECTION_TITLES[menuKey], [menuKey]);

  const displayRows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        (r.summary ?? '').toLowerCase().includes(q),
    );
  }, [rows, searchText]);

  const loadArchivedCount = useCallback(async () => {
    const { count, error } = await supabase
      .from('projects')
      .select('id', { count: 'exact', head: true })
      .eq('workspace_id', workspaceId)
      .is('deleted_at', null)
      .not('archived_at', 'is', null);
    if (!error && count != null) setArchivedCount(count);
  }, [workspaceId]);

  const load = useCallback(async () => {
    setLoading(true);
    let q = supabase
      .from('projects')
      .select('id, title, summary, created_at, created_by_user_id, archived_at')
      .eq('workspace_id', workspaceId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });

    if (menuKey === 'archived') {
      q = q.not('archived_at', 'is', null);
    } else {
      q = q.is('archived_at', null);
    }

    const uid = session.user.id;
    if (menuKey === 'owned' || menuKey === 'managed') {
      q = q.eq('created_by_user_id', uid);
    } else if (menuKey === 'starred') {
      q = q.eq('created_by_user_id', uid);
    } else if (menuKey === 'participating') {
      const { data: gs, error: ge } = await supabase
        .from('project_access_grants')
        .select('project_id')
        .eq('granted_user_id', uid);
      if (ge) {
        message.error(ge.message);
        setLoading(false);
        return;
      }
      const ids = [...new Set((gs ?? []).map((g) => g.project_id))];
      if (ids.length === 0) {
        setRows([]);
        setLoading(false);
        return;
      }
      q = q.in('id', ids);
    }

    const { data, error } = await q;
    setLoading(false);
    if (error) {
      message.error(error.message);
      return;
    }
    const projects = (data ?? []) as ProjectRow[];
    setRows(projects);
    const projectIds = projects.map((p) => p.id);
    if (projectIds.length === 0) {
      setProjectStats(new Map());
      return;
    }
    const { data: allStates } = await supabase
      .from('task_workflow_status')
      .select('id, display_label');
    const completedStates = new Set(
      ((allStates ?? []) as { id: string; display_label: string }[])
        .filter((s) => {
          const label = s.display_label.toLowerCase();
          return label.includes('done') || label.includes('complete') || label.includes('completed');
        })
        .map((s) => s.id),
    );
    const { data: taskRows } = await supabase
      .from('tasks')
      .select('project_id, due_on, workflow_state_id')
      .in('project_id', projectIds)
      .is('deleted_at', null);
    const now = new Date();
    const stats = new Map<string, ProjectStat>();
    for (const id of projectIds) {
      stats.set(id, { total: 0, completed: 0, overdue: 0 });
    }
    for (const row of (taskRows ?? []) as {
      project_id: string;
      due_on: string | null;
      workflow_state_id: string | null;
    }[]) {
      const curr = stats.get(row.project_id);
      if (!curr) continue;
      curr.total += 1;
      if (row.workflow_state_id && completedStates.has(row.workflow_state_id)) curr.completed += 1;
      if (row.due_on) {
        const due = new Date(`${row.due_on}T23:59:59`);
        if (!Number.isNaN(due.getTime()) && due < now) curr.overdue += 1;
      }
    }
    setProjectStats(stats);
  }, [workspaceId, menuKey, session.user.id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setSelectedRowKeys([]);
  }, [menuKey, viewMode]);

  useEffect(() => {
    void loadArchivedCount();
  }, [loadArchivedCount]);

  const archiveSelected = async () => {
    if (selectedRowKeys.length === 0 || menuKey === 'archived') return;
    setArchiving(true);
    try {
      const { error } = await supabase
        .from('projects')
        .update({ archived_at: new Date().toISOString() })
        .in('id', selectedRowKeys as string[])
        .is('deleted_at', null);
      if (error) throw error;
      message.success('Selected projects archived.');
      setSelectedRowKeys([]);
      await load();
      await loadArchivedCount();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Archive failed.');
    } finally {
      setArchiving(false);
    }
  };

  const openQuickSettings = (r: ProjectRow, e?: MouseEvent) => {
    e?.stopPropagation();
    e?.preventDefault();
    setQuickProject(r);
    quickForm.setFieldsValue({ title: r.title, summary: r.summary ?? '' });
  };

  const saveQuickSettings = async () => {
    if (!quickProject) return;
    try {
      const v = await quickForm.validateFields();
      setQuickSaving(true);
      const { error } = await supabase
        .from('projects')
        .update({ title: v.title, summary: v.summary ?? null })
        .eq('id', quickProject.id)
        .is('deleted_at', null);
      if (error) throw error;
      message.success('Project updated.');
      setQuickProject(null);
      await load();
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(e instanceof Error ? e.message : 'Update failed.');
    } finally {
      setQuickSaving(false);
    }
  };

  const toggleArchiveQuick = async () => {
    if (!quickProject) return;
    setQuickSaving(true);
    try {
      const nextArchived = quickProject.archived_at ? null : new Date().toISOString();
      const { error } = await supabase
        .from('projects')
        .update({ archived_at: nextArchived })
        .eq('id', quickProject.id)
        .is('deleted_at', null);
      if (error) throw error;
      message.success(quickProject.archived_at ? 'Project restored.' : 'Project archived.');
      setQuickProject(null);
      await load();
      await loadArchivedCount();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not change archive state.');
    } finally {
      setQuickSaving(false);
    }
  };

  const onCreate = async () => {
    try {
      const v = await form.validateFields();
      setCreating(true);
      const id = await createProjectWithBlueprint({
        workspaceId,
        title: v.title,
        summary: v.summary,
        createdByUserId: session.user.id,
      });
      message.success('Project created.');
      setModalOpen(false);
      form.resetFields();
      await load();
      await loadArchivedCount();
      navigate(`/app/projects/${id}`);
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(toErrorMessage(e, 'Could not create project.'));
    } finally {
      setCreating(false);
    }
  };

  const projectInitial = (title: string) => title.trim().charAt(0).toUpperCase() || 'P';

  return (
    <div className="aimlink-project">
      <ProjectLeftRail
        open={drawerOpen}
        onToggleOpen={() => setDrawerOpen((v) => !v)}
        selected={menuKey}
        onSelect={setMenuKey}
        archivedCount={archivedCount}
        onNewProject={() => setModalOpen(true)}
        newProjectDisabled={menuKey === 'archived'}
      />
      <div className="aimlink-project-wrapper">
        <div className="aimlink-project-filter">
          <ProjectOperatorBlock
            title={sectionTitle}
            searchText={searchText}
            onSearchTextChange={setSearchText}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
          />
        </div>

        <div className="aimlink-project-list">
          <Spin spinning={loading} wrapperClassName="aimlink-project-list-spin">
            <div className="aimlink-project-list-wrapper">
              {displayRows.length === 0 && !loading ? (
                <div className="aimlink-project-list-empty">
                  {menuKey === 'archived'
                    ? 'No archived projects.'
                    : searchText.trim()
                      ? 'No projects match your search.'
                      : 'No projects in this view. Create a project or pick another filter.'}
                </div>
              ) : viewMode === 'table' ? (
                <div>
                  {menuKey !== 'archived' ? (
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <Button
                        type="default"
                        disabled={selectedRowKeys.length === 0}
                        loading={archiving}
                        onClick={() => void archiveSelected()}
                      >
                        Archive selected
                      </Button>
                      <span className="text-sm text-neutral-500">
                        Bulk archive (retained operate-bar capability, table view).
                      </span>
                    </div>
                  ) : null}
                  <Table<ProjectRow>
                    rowKey="id"
                    dataSource={displayRows}
                    locale={{ emptyText: 'No data.' }}
                    pagination={{ pageSize: 20 }}
                    rowSelection={
                      menuKey === 'archived'
                        ? undefined
                        : {
                            selectedRowKeys,
                            onChange: (keys) => setSelectedRowKeys(keys),
                          }
                    }
                    onRow={(r) => ({
                      onClick: () => navigate(`/app/projects/${r.id}`),
                      style: { cursor: 'pointer' },
                    })}
                    columns={[
                    {
                      title: '',
                      key: 'settings',
                      width: 48,
                      render: (_: unknown, r: ProjectRow) => (
                        <Button
                          type="text"
                          size="small"
                          className="aimlink-project-card-settings"
                          icon={<SettingOutlined />}
                          aria-label="Project settings"
                          onClick={(e) => openQuickSettings(r, e)}
                        />
                      ),
                    },
                    {
                      title: 'Title',
                      dataIndex: 'title',
                      render: (t: string) => (
                        <span className="font-medium text-neutral-900">{t}</span>
                      ),
                    },
                    {
                      title: 'Summary',
                      dataIndex: 'summary',
                      render: (s: string | null) => s?.trim() || '—',
                    },
                    {
                      title: 'Created',
                      dataIndex: 'created_at',
                      width: 200,
                      render: (d: string) => new Date(d).toLocaleString(),
                    },
                    ]}
                  />
                </div>
              ) : viewMode === 'card' ? (
                <div className="aimlink-project-card-grid">
                  {displayRows.map((r) => (
                    <div key={r.id} className="aimlink-project-card-item">
                      <button
                        type="button"
                        className="aimlink-project-card-item__main"
                        onClick={() => navigate(`/app/projects/${r.id}`)}
                      >
                        <div className="aimlink-project-card-item__title aimlink-ellipsis">{r.title}</div>
                        <div className="aimlink-project-card-item__summary aimlink-ellipsis">
                          {r.summary?.trim() ? r.summary : '—'}
                        </div>
                        <div className="aimlink-project-card-item__time">{new Date(r.created_at).toLocaleString()}</div>
                      </button>
                      <div className="aimlink-project-card-item__tools">
                        <Button
                          type="text"
                          size="small"
                          className="aimlink-project-card-settings"
                          icon={<SettingOutlined />}
                          aria-label="Project settings"
                          onClick={(e) => openQuickSettings(r, e)}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <>
                  <div className="aimlink-project-list-head">
                    <span>Project</span>
                    <span>Status</span>
                    <span>Progress</span>
                  </div>
                  {displayRows.map((r) => {
                    const stat = projectStats.get(r.id) ?? { total: 0, completed: 0, overdue: 0 };
                    const progressPct =
                      stat.total > 0 ? Math.round((stat.completed / Math.max(1, stat.total)) * 100) : 0;
                    return (
                    <div key={r.id} className="aimlink-project-list-item">
                    <div className="flex w-full items-stretch">
                      <div
                        className="aimlink-project-list-item__wrapper min-w-0 flex-1"
                        role="button"
                        tabIndex={0}
                        onClick={() => navigate(`/app/projects/${r.id}`)}
                        onKeyDown={(ev) => {
                          if (ev.key === 'Enter' || ev.key === ' ') {
                            ev.preventDefault();
                            navigate(`/app/projects/${r.id}`);
                          }
                        }}
                      >
                        <div className="aimlink-project-list-item__avatar" aria-hidden>
                          {projectInitial(r.title)}
                        </div>
                        <div className="aimlink-project-list-item__info">
                          <div className="aimlink-project-list-item__name aimlink-ellipsis">{r.title}</div>
                          <div className="aimlink-project-list-item__extra">
                            <span>{r.summary?.trim() ? r.summary : '—'}</span>
                            <span>{new Date(r.created_at).toLocaleDateString()}</span>
                          </div>
                        </div>
                        <div className="aimlink-project-list-item__status">
                          <div className="aimlink-project-list-item__status-line aimlink-project-list-item__status-line--overdue">
                            <span className="aimlink-project-list-item__status-value">{stat.overdue}</span>
                            <span className="aimlink-project-list-item__status-label">Overdue</span>
                          </div>
                          <div className="aimlink-project-list-item__status-line">
                            <span className="aimlink-project-list-item__status-value">
                              {stat.completed}/{stat.total}
                            </span>
                            <span className="aimlink-project-list-item__status-label">Completed/all</span>
                          </div>
                        </div>
                        <div className="aimlink-project-list-item__progress-col">
                          <div className="aimlink-project-list-item__progress-text">Progress: {progressPct}%</div>
                          <div className="aimlink-project-list-item__progress">
                            <span
                              style={{
                                width: `${progressPct}%`,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                      <div className="aimlink-project-list-item__actions">
                        <Button
                          type="text"
                          size="small"
                          className="aimlink-project-card-settings"
                          icon={<SettingOutlined />}
                          aria-label="Project settings"
                          onClick={(e) => openQuickSettings(r, e)}
                        />
                        <RightOutlined className="aimlink-project-list-item__trail-icon" aria-hidden />
                      </div>
                    </div>
                    </div>
                  )})}
                </>
              )}
            </div>
          </Spin>
        </div>
      </div>

      <Modal
        title="Quick project settings"
        visible={!!quickProject}
        onCancel={() => setQuickProject(null)}
        onOk={() => void saveQuickSettings()}
        confirmLoading={quickSaving}
        destroyOnClose
        footer={[
          <Button
            key="archive"
            danger={!quickProject?.archived_at}
            loading={quickSaving}
            onClick={() => void toggleArchiveQuick()}
          >
            {quickProject?.archived_at ? 'Restore from archive' : 'Archive project'}
          </Button>,
          <Button key="cancel" onClick={() => setQuickProject(null)}>
            Cancel
          </Button>,
          <Button key="ok" type="primary" loading={quickSaving} onClick={() => void saveQuickSettings()}>
            Save
          </Button>,
        ]}
      >
        <Form form={quickForm} layout="vertical" className="mt-2">
          <Form.Item name="title" label="Title" rules={[{ required: true, message: 'Required' }]}>
            <Input placeholder="Project name" maxLength={200} />
          </Form.Item>
          <Form.Item name="summary" label="Summary">
            <Input.TextArea placeholder="Optional description" rows={3} maxLength={2000} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="New Project"
        visible={modalOpen}
        onCancel={() => {
          setModalOpen(false);
          form.resetFields();
        }}
        onOk={onCreate}
        confirmLoading={creating}
        destroyOnClose
      >
        <Form form={form} layout="vertical" className="mt-2">
          <Form.Item name="title" label="Title" rules={[{ required: true, message: 'Required' }]}>
            <Input placeholder="Project name" maxLength={200} />
          </Form.Item>
          <Form.Item name="summary" label="Summary">
            <Input.TextArea placeholder="Optional description" rows={3} maxLength={2000} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
